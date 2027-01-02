"""Unit & API tests for WhatsApp turn-alert webhook templates."""
from __future__ import annotations

import os
import tempfile
import unittest

_IMPORT_TMPDIR = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ.setdefault(
    "DATABASE_URL",
    f"sqlite:///{os.path.join(_IMPORT_TMPDIR.name, 'wa_tpl_import.db').replace(os.sep, '/')}",
)

from fastapi.testclient import TestClient

from backend.main import app
from backend.services.notification import notification_service


class TestTurnAlertTemplates(unittest.TestCase):
    def test_en_hi_mr_payload_structure(self) -> None:
        for code in ("en", "hi", "mr"):
            tpl = notification_service.build_turn_alert_template_payload(
                to_phone="919876543210",
                token_number="C-014",
                people_ahead=2,
                est_wait_min=14,
                room_label="Room 201",
                department_name="Cardiology",
                lang=code,
            )
            self.assertEqual(tpl["template_name"], "healpath_turn_approaching")
            self.assertIn("C-014", tpl["preview_text"])
            self.assertIn("2", tpl["preview_text"])
            payload = tpl["meta_webhook_payload"]
            self.assertEqual(payload["messaging_product"], "whatsapp")
            self.assertEqual(payload["type"], "template")
            params = payload["template"]["components"][0]["parameters"]
            self.assertEqual([p["text"] for p in params], ["C-014", "2", "14", "Room 201", "Cardiology"])

    def test_public_templates_endpoint_never_leaks_secrets(self) -> None:
        client = TestClient(app)
        res = client.get("/api/notifications/templates")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertIn(body["gateway_mode"], ("live_meta_cloud_api", "simulation_fallback"))
        self.assertEqual([t["language"] for t in body["templates"]], ["en", "hi", "mr"])
        raw = res.text.lower()
        self.assertNotIn("bearer ", raw)
        self.assertNotIn("app_secret", raw)


if __name__ == "__main__":
    unittest.main()
