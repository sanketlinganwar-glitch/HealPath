import os
import json
import logging
import threading
import time
from datetime import datetime, timedelta
from typing import Optional, Dict, Any, List
from sqlalchemy.orm import Session

from backend.config import get_hospital_now
from backend.models import HardwareDevice

logger = logging.getLogger(__name__)

class HardwareGatewayService:
    """
    Physical Calling Hardware Gateway Service for Hospital Cabin LED 7-Segment Displays:
    - Standardized event protocol: CALL_NEXT, NOW_SERVING, RECALL, CANCEL, HEARTBEAT, DEVICE_STATUS
    - In-memory & DB device heartbeat tracking
    - HTTP polling event buffer with ACK confirmation
    - MQTT payload serializer (Topic: hospital/sanjeevan/cabin/{cabin_id}/display)
    - Zero patient names / PHI transmitted (displays show token number & cabin only)
    """

    PROTOCOL_VERSION = "v1.1"

    def __init__(self):
        self._lock = threading.Lock()
        self._event_seq = 0
        # In-memory pending event queue: { device_id/cabin_id: [event_payload, ...] }
        self._pending_events: Dict[str, List[Dict[str, Any]]] = {}
        # Recent broadcast event history (last 50 events)
        self._event_history: List[Dict[str, Any]] = []

    def build_mqtt_topic(self, cabin_id: str) -> str:
        """Build canonical zero-PHI MQTT display topic for a cabin unit."""
        clean_cabin = str(cabin_id).strip().replace("/", "_").replace("+", "_").replace("#", "_")
        return f"hospital/sanjeevan/cabin/{clean_cabin}/display"

    def publish_mqtt_event(self, topic: str, payload: Dict[str, Any]) -> bool:
        """Publish a standardized JSON display event when MQTT broker + paho-mqtt are configured."""
        status = self.get_mqtt_status()
        if not status["mqtt_configured"]:
            return False
        broker_url = (os.getenv("MQTT_BROKER_URL") or "").strip()
        try:
            from urllib.parse import urlparse
            import paho.mqtt.publish as mqtt_publish

            parsed = urlparse(broker_url if "://" in broker_url else f"mqtt://{broker_url}")
            host = parsed.hostname
            if not host:
                return False
            port = parsed.port or (8883 if parsed.scheme in ("mqtts", "ssl") else 1883)
            auth = (
                {"username": parsed.username, "password": parsed.password or ""}
                if parsed.username
                else None
            )
            mqtt_publish.single(
                topic=topic,
                payload=json.dumps(payload),
                hostname=host,
                port=port,
                auth=auth,
                qos=1,
            )
            return True
        except Exception as exc:
            logger.warning("MQTT publish skipped/failed (%s); HTTP poll queue preserved.", type(exc).__name__)
            return False

    def dispatch_display_event(
        self,
        event_type: str,  # "CALL_NEXT" | "NOW_SERVING" | "RECALL" | "CANCEL"
        token_number: str,
        cabin_id: str,
        department_id: Optional[int] = None,
        device_id: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Creates and queues a standardized hardware display event.
        Guarantees zero PHI (only token_number and cabin_id are sent).
        Publishes via MQTT only when broker URL + paho-mqtt are available.
        """
        target_device = device_id or f"DISP-CABIN-{cabin_id}"
        mqtt_topic = self.build_mqtt_topic(cabin_id)
        with self._lock:
            self._event_seq += 1
            event_id = f"EVT-{int(time.time()*1000)}-{self._event_seq}-{cabin_id}"

            payload = {
                "event_id": event_id,
                "device_id": target_device,
                "department_id": department_id,
                "cabin_id": str(cabin_id),
                "token_number": str(token_number),
                "event_type": event_type,
                "mqtt_topic": mqtt_topic,
                "timestamp": get_hospital_now().isoformat(),
                "protocol_version": self.PROTOCOL_VERSION,
                "display_data": {
                    "token": str(token_number),
                    "cabin": str(cabin_id),
                    "mode": "BLINK_THEN_SOLID" if event_type in ["CALL_NEXT", "RECALL"] else "SOLID",
                    "chime_duration_ms": 1500 if event_type in ["CALL_NEXT", "RECALL"] else 500,
                    "display_duration_sec": 45
                }
            }

            # Queue for cabin and target device
            key = str(cabin_id)
            if key not in self._pending_events:
                self._pending_events[key] = []
            self._pending_events[key].append(payload)

            # Maintain max 10 pending events per cabin
            if len(self._pending_events[key]) > 10:
                self._pending_events[key].pop(0)

            # Append to history
            self._event_history.insert(0, payload)
            if len(self._event_history) > 50:
                self._event_history.pop()

        payload["mqtt_published"] = self.publish_mqtt_event(mqtt_topic, payload)
        logger.info(f"Hardware display event {event_type} queued for cabin {cabin_id}: Token {token_number}")
        return payload

    def poll_events(self, cabin_id: Optional[str] = None, device_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """
        Returns pending events strictly scoped to the requested cabin_id or device_id.
        Never leaks events belonging to another cabin when a filter is supplied.
        """
        has_filter = bool(cabin_id or device_id)
        key = str(cabin_id).strip() if cabin_id else None
        if not key and device_id and device_id.startswith("DISP-CABIN-"):
            key = device_id.replace("DISP-CABIN-", "", 1).strip()

        with self._lock:
            if has_filter:
                if key and key in self._pending_events:
                    events = list(self._pending_events[key])
                    if device_id:
                        matching = [e for e in events if not e.get("device_id") or e.get("device_id") == device_id]
                        return matching
                    return events
                if device_id:
                    matched = []
                    for events in self._pending_events.values():
                        matched.extend(e for e in events if e.get("device_id") == device_id)
                    return matched
                return []

            # Unfiltered global monitor poll only
            if self._event_history:
                return [self._event_history[0]]
            return []

    def acknowledge_event(self, event_id: str, device_id: str) -> bool:
        """
        Removes an acknowledged event from the pending queue, verifying device ownership.
        """
        with self._lock:
            for _key, events in self._pending_events.items():
                for i, evt in enumerate(events):
                    if evt.get("event_id") == event_id:
                        evt_dev = evt.get("device_id")
                        if device_id and evt_dev and evt_dev != device_id:
                            return False
                        events.pop(i)
                        logger.info(f"Event {event_id} acknowledged by device {device_id}")
                        return True
        return False

    def record_heartbeat(
        self,
        db: Session,
        device_id: str,
        department_id: Optional[int] = None,
        cabin_id: Optional[str] = None,
        ip_address: Optional[str] = None,
        rssi: Optional[int] = None,
        firmware_version: Optional[str] = "v1.1.0"
    ) -> Dict[str, Any]:
        """
        Registers or updates physical hardware device heartbeat in SQLite or PostgreSQL.
        """
        device = db.query(HardwareDevice).filter(HardwareDevice.device_id == device_id).first()
        now = get_hospital_now()

        if not device:
            device = HardwareDevice(
                device_id=device_id,
                department_id=department_id,
                cabin_id=cabin_id,
                device_type="led_7segment",
                status="online",
                last_heartbeat=now,
                firmware_version=firmware_version or "v1.1.0",
                ip_address=ip_address
            )
            db.add(device)
        else:
            device.status = "online"
            device.last_heartbeat = now
            if cabin_id:
                device.cabin_id = cabin_id
            if department_id:
                device.department_id = department_id
            if ip_address:
                device.ip_address = ip_address
            if firmware_version:
                device.firmware_version = firmware_version

        db.commit()
        db.refresh(device)
        return {
            "device_id": device.device_id,
            "status": device.status,
            "cabin_id": device.cabin_id,
            "last_heartbeat": device.last_heartbeat.isoformat()
        }

    def get_registered_devices(self, db: Session) -> List[Dict[str, Any]]:
        """
        Returns all registered display devices with live online/offline status (offline if no heartbeat for > 60s).
        """
        devices = db.query(HardwareDevice).all()
        now = get_hospital_now()
        results = []

        for d in devices:
            is_recent = d.last_heartbeat and (now - d.last_heartbeat).total_seconds() < 90
            d_status = "online" if is_recent else "offline"
            results.append({
                "id": d.id,
                "device_id": d.device_id,
                "cabin_id": d.cabin_id,
                "department_id": d.department_id,
                "device_type": d.device_type,
                "status": d_status,
                "last_heartbeat": d.last_heartbeat.isoformat() if d.last_heartbeat else None,
                "firmware_version": d.firmware_version,
                "ip_address": d.ip_address
            })
        return results

    def get_mqtt_status(self) -> Dict[str, Any]:
        """Report real MQTT broker integration readiness without fabricating connections."""
        broker_url = (os.getenv("MQTT_BROKER_URL") or "").strip()
        try:
            import importlib.util
            paho_installed = bool(importlib.util.find_spec("paho.mqtt"))
        except Exception:
            paho_installed = False
        return {
            "mqtt_configured": bool(broker_url and paho_installed),
            "broker_set": bool(broker_url),
            "client_library_installed": paho_installed,
            "mode": "mqtt+http" if (broker_url and paho_installed) else "http_polling_only",
        }

    def get_event_history(self) -> List[Dict[str, Any]]:
        """Returns the last 50 hardware calling events."""
        with self._lock:
            return list(self._event_history)

hardware_gateway = HardwareGatewayService()
