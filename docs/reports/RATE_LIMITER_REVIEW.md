# RATE LIMITER REVIEW — HEALPATH / SANJEEVANCARE

**Branch:** `security/critical-remediation`  
**Status:** **Redis Lua Implementation & Fallbacks: PASS | Live External Redis Server: NOT TESTED**

---

## 1. Architecture Summary

Reviewed and upgraded [rate_limit.py](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/rate_limit.py) and added `redis>=5.2.0` (`redis-8.2.0` installed in `backend/venv`) to [requirements.txt](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/requirements.txt).

[`HybridRateLimiter`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/rate_limit.py#L71-L199) supports two explicit modes without misreporting local limiting as distributed:

1. **Distributed Mode (`REDIS_URL` configured & connected):**
   - Connects via `redis.Redis.from_url(..., socket_connect_timeout=1.5, socket_timeout=1.5)` and executes an atomic Lua script (`_REDIS_FIXED_WINDOW_LUA`, lines 23–30):
     ```lua
     local current = redis.call("INCR", KEYS[1])
     if current == 1 then
         redis.call("PEXPIRE", KEYS[1], tonumber(ARGV[1]))
     end
     local ttl_ms = redis.call("PTTL", KEYS[1])
     return {current, ttl_ms}
     ```
   - Key namespace: `healpath:rl:<scope>:<client_key>:<window_seconds>`.
   - Guarantees atomic increment + key TTL initialization across multiple Gunicorn/Uvicorn workers and container restarts.
2. **Process-Local Fallback Mode (`REDIS_URL` unset or unreachable with `RATE_LIMIT_FAIL_CLOSED=false`):**
   - Uses thread-safe [`SlidingWindowRateLimiter`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/rate_limit.py#L33-L68) (`deque` timestamps under `threading.Lock`, periodic eviction).
   - **Limitation Explicitly Exposed:** Process-local limits are isolated to a single worker process and reset on server restart.

---

## 2. HTTP `429`, `Retry-After`, and Failover Behavior

| Scenario | Behavior | HTTP Status & Headers | Reported `status()["distributed"]` |
| --- | --- | --- | --- |
| Within quota (Redis or Memory) | Request allowed | Downstream response | `true` (Redis) / `false` (Memory) |
| Quota exceeded (Redis or Memory) | Request rejected | `429 Too Many Requests` + `Retry-After: <seconds>` | Accurate live backend flag |
| `REDIS_URL` unreachable + `RATE_LIMIT_FAIL_CLOSED=false` (default) | Logs exception class only, throttles reconnect retries (`10.0s`), falls back to local sliding window | Allowed / `429` locally | `false` (`backend="memory_process_local"`) |
| `REDIS_URL` unreachable + `RATE_LIMIT_FAIL_CLOSED=true` | Fails closed to prevent distributed bypass across workers | `503 Service Unavailable` | `false` (`redis_configured=true`, `redis_connected=false`) |

---

## 3. Honesty & Configuration Inspection (`status()`)

`rate_limiter.status()` checks real connectivity (`self._ensure_redis()` / `self._redis_connected`) before returning:
```json
{
  "backend": "redis" | "memory_process_local",
  "distributed": true | false,
  "redis_configured": true | false,
  "redis_connected": true | false,
  "fail_closed": true | false
}
```
When `REDIS_URL` is unset or offline, this application explicitly reports `distributed: false` and `backend: "memory_process_local"`.

---

## 4. Verification Results

| Check | Result | Notes |
| --- | --- | --- |
| Unconfigured default reports `distributed=False` | **PASS** | Verified in `test_17` ([test_security_suite.py](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/test_security_suite.py#L734-L785)) |
| Atomic Lua counter increment & window expiry args | **PASS** | Verified via `_FakeRedis` mock in `test_17` |
| Consistent `429` + accurate `Retry-After` header | **PASS** | `Retry-After: 45` verified in `test_17` and HTTP IP limit in `test_12` |
| Connection error fallback (`RATE_LIMIT_FAIL_CLOSED=false`) | **PASS** | Verified via `_BrokenRedis` in `test_17` (`distributed` flips to `False`) |
| Strict fail-closed mode (`RATE_LIMIT_FAIL_CLOSED=true` -> `503`) | **PASS** | Verified via `_BrokenRedis` in `test_17` |
| Real remote Redis TCP/TLS (`rediss://`) multi-worker test | **NOT TESTED** | No local `redis-server`; requires managed Redis in staging |
