"""Thread-safe, non-blocking in-process SSE event bus for real-time queue push.

Strictly carries non-PII invalidation signals only (never patient names, phones,
or clinical fields). Clients refetch /api/display or /api/broadcasts/active upon
receiving an event, keeping RBAC, masking, and caching guarantees intact.
"""

from __future__ import annotations

import asyncio
import json
import threading
import time
from typing import Dict, List, Optional, Tuple

MAX_SUBSCRIBERS = 64
SUBSCRIBER_QUEUE_MAX = 32


class RealtimeEventBus:
    def __init__(self, max_subscribers: int = MAX_SUBSCRIBERS) -> None:
        self._lock = threading.Lock()
        self._max_subscribers = max_subscribers
        self._subscribers: List[Tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = []

    def subscribe(self) -> Optional[Tuple[asyncio.AbstractEventLoop, asyncio.Queue]]:
        loop = asyncio.get_running_loop()
        q: asyncio.Queue = asyncio.Queue(maxsize=SUBSCRIBER_QUEUE_MAX)
        with self._lock:
            if len(self._subscribers) >= self._max_subscribers:
                return None
            entry = (loop, q)
            self._subscribers.append(entry)
            return entry

    def unsubscribe(self, entry: Tuple[asyncio.AbstractEventLoop, asyncio.Queue]) -> None:
        with self._lock:
            try:
                self._subscribers.remove(entry)
            except ValueError:
                pass

    def subscriber_count(self) -> int:
        with self._lock:
            return len(self._subscribers)

    @staticmethod
    def _enqueue_drop_oldest(q: asyncio.Queue, message: Tuple[str, str]) -> None:
        if q.full():
            try:
                q.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            q.put_nowait(message)
        except asyncio.QueueFull:
            pass

    def publish(self, event_type: str, data: Optional[Dict] = None) -> int:
        """Broadcast a non-PII event to all connected SSE subscribers without blocking."""
        payload = {"ts": int(time.time() * 1000)}
        if data:
            payload.update(data)
        encoded = json.dumps(payload, separators=(",", ":"))
        msg = (event_type, encoded)

        with self._lock:
            targets = list(self._subscribers)

        delivered = 0
        for loop, q in targets:
            try:
                if loop.is_closed():
                    continue
                loop.call_soon_threadsafe(self._enqueue_drop_oldest, q, msg)
                delivered += 1
            except RuntimeError:
                continue
        return delivered


event_bus = RealtimeEventBus()


def publish_queue_event(department_id: Optional[int] = None, reason: str = "update") -> int:
    """Signal display boards and queue trackers that queue state changed."""
    data: Dict = {"reason": reason}
    if department_id is not None:
        data["department_id"] = int(department_id)
    try:
        return event_bus.publish("queue_updated", data)
    except Exception:
        return 0


def publish_broadcast_event(action: str = "update") -> int:
    """Signal banners and TV boards that live OPD broadcasts changed."""
    try:
        return event_bus.publish("broadcast_updated", {"action": action})
    except Exception:
        return 0


def publish_beds_event(ward_id: Optional[int] = None, action: str = "update") -> int:
    """Signal bed availability screens that non-PII ward counts changed."""
    data: Dict = {"action": action}
    if ward_id is not None:
        data["ward_id"] = int(ward_id)
    try:
        return event_bus.publish("beds_updated", data)
    except Exception:
        return 0


def publish_pharmacy_event(token_number: Optional[str] = None, action: str = "update") -> int:
    """Signal pharmacy queue boards that non-PII pickup state changed."""
    data: Dict = {"action": action}
    if token_number:
        data["token_number"] = token_number
    try:
        return event_bus.publish("pharmacy_updated", data)
    except Exception:
        return 0


def publish_ambulance_event(dispatch_code: Optional[str] = None, action: str = "update") -> int:
    """Signal ambulance fleet & desk boards that non-PII dispatch state changed."""
    data: Dict = {"action": action}
    if dispatch_code:
        data["dispatch_code"] = dispatch_code
    try:
        return event_bus.publish("ambulance_updated", data)
    except Exception:
        return 0
