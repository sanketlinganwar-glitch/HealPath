import time
import threading
from collections import defaultdict, deque
from typing import Callable, Optional
from fastapi import HTTPException, Request, status


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding window rate limiter with bounded bucket cleanup."""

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
                retry_after = max(1, int(window_seconds - (now - dq[0])) + 1)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Rate limit exceeded. Please wait before retrying.",
                    headers={"Retry-After": str(retry_after)},
                )
            dq.append(now)

    def clear(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


def get_client_ip(request: Request) -> str:
    """Extract client IP safely (first hop from X-Forwarded-For or direct socket host)."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first_ip = forwarded.split(",")[0].strip()
        if first_ip:
            return first_ip
    return request.client.host if request.client else "unknown"


def rate_limit(
    *,
    scope: str,
    max_requests: int,
    window_seconds: int,
    key_extractor: Optional[Callable[[Request], str]] = None,
):
    """FastAPI dependency enforcing per-scope sliding window rate limits."""

    def _dependency(request: Request) -> None:
        ident = key_extractor(request) if key_extractor else get_client_ip(request)
        rate_limiter.check(f"{scope}:{ident}", max_requests=max_requests, window_seconds=window_seconds)

    return _dependency
