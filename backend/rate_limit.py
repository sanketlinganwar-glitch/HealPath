"""Rate limiting module supporting Redis shared atomic counters and safe in-memory fallback.

Uses an atomic Redis Lua script (`INCR` + `PEXPIRE` + `PTTL`) when `REDIS_URL` is configured
and reachable, falling back cleanly to process-local sliding-window tracking otherwise.
"""

from __future__ import annotations

from collections import defaultdict, deque
import ipaddress
import logging
import os
import threading
import time
from typing import Any, Callable, Optional

from fastapi import HTTPException, Request, status

import backend.config as app_config

logger = logging.getLogger("healpath.ratelimit")

# Atomic increment + key expiration Lua script for multi-worker Redis enforcement
_REDIS_FIXED_WINDOW_LUA = """
local current = redis.call("INCR", KEYS[1])
if current == 1 then
    redis.call("PEXPIRE", KEYS[1], tonumber(ARGV[1]))
end
local ttl_ms = redis.call("PTTL", KEYS[1])
if ttl_ms == -1 then
    redis.call("PEXPIRE", KEYS[1], tonumber(ARGV[1]))
    ttl_ms = tonumber(ARGV[1])
end
return {current, ttl_ms}
"""


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding window rate limiter (process-local fallback)."""

    def __init__(self):
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._last_cleanup = time.monotonic()

    def _evict_expired(self, now: float, max_window: float = 3600.0) -> None:
        if now - self._last_cleanup < 120:
            return
        stale_keys = [k for k, dq in self._buckets.items() if not dq or (now - dq[-1]) > max_window]
        for k in stale_keys:
            del self._buckets[k]
        self._last_cleanup = now

    def check(self, key: str, max_requests: int, window_seconds: int) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            self._evict_expired(now)
            dq = self._buckets[key]
            while dq and dq[0] <= cutoff:
                dq.popleft()
            if len(dq) >= max_requests:
                retry_after = min(max(1, int(window_seconds)), max(1, int(window_seconds - (now - dq[0])) + 1))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Rate limit exceeded. Please wait before retrying.",
                    headers={"Retry-After": str(retry_after)},
                )
            dq.append(now)

    def clear(self) -> None:
        with self._lock:
            self._buckets.clear()


class HybridRateLimiter:
    """Distributed Redis rate limiter with explicit health reporting and safe fallback."""

    def __init__(self):
        self._memory = SlidingWindowRateLimiter()
        self._lock = threading.Lock()
        self._redis_client: Any = None
        self._lua_script: Any = None
        self._configured_url: str = ""
        self._redis_connected: bool = False
        self._last_connect_attempt: float = 0.0

    def _get_redis_url(self) -> str:
        return (os.getenv("REDIS_URL") or app_config.REDIS_URL or "").strip()

    def _is_fail_closed(self) -> bool:
        raw = os.getenv("RATE_LIMIT_FAIL_CLOSED")
        if raw is not None and raw.strip() != "":
            return raw.strip().lower() == "true"
        if app_config.is_production() and bool(self._get_redis_url()):
            return True
        return app_config.RATE_LIMIT_FAIL_CLOSED

    def get_redis_client(self) -> Any:
        """Expose verified shared Redis client for multi-worker stores (None if unconfigured/unreachable)."""
        return self._ensure_redis()

    def configure_redis_client_for_test(self, client: Any | None) -> None:
        """Inject a mock or disposable Redis client for deterministic unit testing."""
        with self._lock:
            self._redis_client = client
            self._lua_script = None
            if client is not None:
                self._configured_url = "redis://injected-client"
                self._redis_connected = True
                if hasattr(client, "register_script"):
                    self._lua_script = client.register_script(_REDIS_FIXED_WINDOW_LUA)
            else:
                self._configured_url = ""
                self._redis_connected = False

    def _ensure_redis(self) -> Any:
        redis_url = self._get_redis_url()
        with self._lock:
            if self._configured_url == "redis://injected-client" and self._redis_client is not None:
                return self._redis_client
            if not redis_url:
                self._redis_client = None
                self._lua_script = None
                self._redis_connected = False
                self._configured_url = ""
                return None

            now = time.monotonic()
            if self._redis_client is not None and self._configured_url == redis_url and self._redis_connected:
                return self._redis_client
            if (now - self._last_connect_attempt) < 10.0 and self._configured_url == redis_url and not self._redis_connected:
                return None

            self._last_connect_attempt = now
            self._configured_url = redis_url
            try:
                import redis as redis_lib

                client = redis_lib.Redis.from_url(
                    redis_url,
                    socket_connect_timeout=1.5,
                    socket_timeout=1.5,
                    decode_responses=False,
                )
                client.ping()
                self._redis_client = client
                self._lua_script = client.register_script(_REDIS_FIXED_WINDOW_LUA)
                self._redis_connected = True
                logger.info("Connected to shared Redis rate limiter backend.")
                return client
            except Exception as exc:
                logger.warning("Redis rate limiter unavailable (%s); using fallback.", type(exc).__name__)
                self._redis_client = None
                self._lua_script = None
                self._redis_connected = False
                return None

    def check(self, key: str, max_requests: int, window_seconds: int) -> None:
        redis_url = self._get_redis_url()
        client = self._ensure_redis()
        if client is not None:
            redis_key = f"healpath:rl:{key}:{window_seconds}"
            window_ms = max(1000, int(window_seconds * 1000))
            try:
                if self._lua_script is not None:
                    res = self._lua_script(keys=[redis_key], args=[window_ms])
                else:
                    res = client.eval(_REDIS_FIXED_WINDOW_LUA, 1, redis_key, window_ms)
                count = int(res[0])
                ttl_ms = int(res[1])
                if count > max_requests:
                    retry_after = max(1, (ttl_ms + 999) // 1000) if ttl_ms > 0 else window_seconds
                    raise HTTPException(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        detail="Rate limit exceeded. Please wait before retrying.",
                        headers={"Retry-After": str(retry_after)},
                    )
                return
            except HTTPException:
                raise
            except Exception as exc:
                logger.warning("Redis rate-limit execution error (%s); triggering failover.", type(exc).__name__)
                with self._lock:
                    self._redis_connected = False

        if redis_url and self._is_fail_closed():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Rate limiting service temporarily unavailable.",
            )

        self._memory.check(key=key, max_requests=max_requests, window_seconds=window_seconds)

    def clear(self) -> None:
        self._memory.clear()

    def mark_redis_unavailable(self) -> None:
        """Mark the shared Redis client disconnected so health checks & reconnect backoff trigger safely."""
        with self._lock:
            self._redis_connected = False
            self._redis_client = None
            self._lua_script = None
            self._last_connect_attempt = time.monotonic()

    def status(self) -> dict[str, Any]:
        redis_url = self._get_redis_url()
        with self._lock:
            is_injected = self._configured_url == "redis://injected-client" and self._redis_client is not None
            client = self._redis_client if (self._redis_connected or is_injected) else None
        if client is not None and hasattr(client, "ping"):
            try:
                client.ping()
            except Exception:
                self.mark_redis_unavailable()
        elif redis_url:
            self._ensure_redis()
        with self._lock:
            is_redis = bool(self._redis_connected and self._redis_client is not None)
        return {
            "backend": "redis" if is_redis else "memory_process_local",
            "distributed": is_redis,
            "redis_configured": bool(redis_url or self._configured_url == "redis://injected-client"),
            "redis_connected": is_redis,
            "fail_closed": self._is_fail_closed(),
        }


rate_limiter = HybridRateLimiter()


def _is_trusted_proxy_ip(ip_str: Optional[str]) -> bool:
    if not ip_str:
        return False
    try:
        addr = ipaddress.ip_address(ip_str.strip())
    except ValueError:
        return False
    for cidr in app_config.TRUSTED_PROXY_CIDRS:
        try:
            if addr in ipaddress.ip_network(cidr, strict=False):
                return True
        except ValueError:
            continue
    return False


def get_client_ip(request: Request) -> str:
    """Extract client IP safely without trusting client-spoofed X-Forwarded-For on untrusted peers."""
    peer_host = request.client.host if request.client else ""
    if _is_trusted_proxy_ip(peer_host):
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            # Walk right-to-left skipping known internal proxy hops to resist leftmost client spoofing
            hops = [hop.strip() for hop in forwarded.split(",") if hop.strip()]
            for hop in reversed(hops):
                try:
                    ipaddress.ip_address(hop)
                except ValueError:
                    continue
                if not _is_trusted_proxy_ip(hop):
                    return hop
        cf_ip = (request.headers.get("cf-connecting-ip") or "").strip()
        if cf_ip:
            try:
                ipaddress.ip_address(cf_ip)
                return cf_ip
            except ValueError:
                pass
    return peer_host or "unknown"


def rate_limit(
    *,
    scope: str,
    max_requests: int,
    window_seconds: int,
    key_extractor: Optional[Callable[[Request], str]] = None,
):
    """FastAPI dependency enforcing per-scope rate limits (Redis atomic or local fallback)."""

    def _dependency(request: Request) -> None:
        ident = key_extractor(request) if key_extractor else get_client_ip(request)
        rate_limiter.check(f"{scope}:{ident}", max_requests=max_requests, window_seconds=window_seconds)

    return _dependency
