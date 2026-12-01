import os
import sys
from unittest.mock import patch
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.db import SessionLocal
from backend.main import app
from backend.models import Doctor, PatientOTP
from backend.rate_limit import rate_limiter
from backend.services.otp_service import DevMockOTPProvider, clear_dev_otps, get_dev_otp_for_testing

client = TestClient(app)


def _staff_headers(username: str, password: str) -> dict:
    r = client.post("/api/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, f"Login failed for {username}: {r.text}"
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _patient_headers(phone: str) -> dict:
    with SessionLocal() as db:
        db.query(PatientOTP).filter(PatientOTP.phone == phone).delete()
        db.commit()
    with patch("backend.services.otp_service.get_otp_provider", return_value=DevMockOTPProvider()):
        r_req = client.post("/api/patient/auth/otp/request", json={"phone": phone})
        assert r_req.status_code == 200
        otp = get_dev_otp_for_testing(phone)
        r_ver = client.post("/api/patient/auth/otp/verify", json={"phone": phone, "otp": otp})
        assert r_ver.status_code == 200
        return {"Authorization": f"Bearer {r_ver.json()['access_token']}"}


def run_critical_alerts_tests():
    print("=" * 60)
    print("RUNNING UNIFIED COMMAND CENTER CRITICAL ALERTS VERIFICATION")
    print("=" * 60)
    rate_limiter.clear()
    clear_dev_otps()

    admin_h = _staff_headers("admin", "admin123")
    r_reset = client.post("/api/demo/reset", headers=admin_h)
    assert r_reset.status_code == 200

    # 1. Auth & RBAC enforcement
    assert client.get("/api/alerts/critical").status_code == 401
    assert client.post("/api/alerts/acknowledge", json={"alert_key": "x"}).status_code == 401
    assert client.post("/api/alerts/custom", json={"title": "Test", "description": "Testing", "severity": "high"}).status_code == 401

    pat_h = _patient_headers("9876543210")
    assert client.get("/api/alerts/critical", headers=pat_h).status_code == 403
    print("  [OK] Unauthenticated & patient RBAC blocks verified (401/403)")

    # 2. Multi-domain aggregation after clean seed
    r_alerts = client.get("/api/alerts/critical", headers=admin_h)
    assert r_alerts.status_code == 200, f"Alerts fetch failed: {r_alerts.text}"
    assert "no-store" in r_alerts.headers.get("cache-control", "").lower()
    data = r_alerts.json()

    assert data["summary"]["unacknowledged_total"] >= 4
    assert len(data["system_health"]) == 6
    categories_found = {a["category"] for a in data["alerts"]}
    assert "emergency" in categories_found, "Expected emergency waiting alert"
    assert "hardware" in categories_found, "Expected offline hardware DISP-CABIN-105 alert"
    assert "clinical_lab" in categories_found, "Expected flagged lab report alert"
    assert "finance" in categories_found, "Expected pending emergency billing alert"
    print(f"  [OK] Unified aggregator surfaced {len(data['alerts'])} multi-domain alerts: {sorted(categories_found)}")

    # 3. Zero-Doctor Queue Coverage Gap Detection
    with SessionLocal() as db:
        ent_docs = db.query(Doctor).filter(Doctor.department_id == 5).all()
        for doc in ent_docs:
            doc.duty_status = "off_duty"
        db.commit()

    r_doc_gap = client.get("/api/alerts/critical?category=queue", headers=admin_h)
    assert r_doc_gap.status_code == 200
    assert any(a["alert_key"] == "queue_no_doctor:dept:5" and a["severity"] == "critical" for a in r_doc_gap.json()["alerts"])
    print("  [OK] Real-time Zero-Doctor Queue Gap critical alert verified")

    # 4. Acknowledge & Resolve Lifecycle
    hw_key = "hardware_offline:DISP-CABIN-105"
    r_ack = client.post(
        "/api/alerts/acknowledge",
        headers=admin_h,
        json={"alert_key": hw_key, "note": "Technician dispatched to Cabin 105"},
    )
    assert r_ack.status_code == 200
    assert r_ack.json()["state"] == "acknowledged"

    r_unack_only = client.get("/api/alerts/critical?include_acknowledged=false", headers=admin_h).json()
    assert not any(a["alert_key"] == hw_key for a in r_unack_only["alerts"])

    r_res = client.post(
        "/api/alerts/resolve",
        headers=admin_h,
        json={"alert_key": hw_key, "note": "Router rebooted"},
    )
    assert r_res.status_code == 200
    assert r_res.json()["state"] == "resolved"

    r_after_resolve = client.get("/api/alerts/critical?include_acknowledged=true", headers=admin_h).json()
    assert not any(a["alert_key"] == hw_key for a in r_after_resolve["alerts"])
    print("  [OK] Persistent Acknowledge -> Filter -> Resolve alert lifecycle verified")

    # 5. Raise Custom Operational / Low Pharmacy Stock Alert
    r_custom = client.post(
        "/api/alerts/custom",
        headers=admin_h,
        json={
            "title": "Low Stock Alert: Regular Insulin Vials",
            "description": "Only 4 vials left in Emergency Pharmacy fridge; reorder urgent.",
            "severity": "critical",
            "category": "facility_stock",
        },
    )
    assert r_custom.status_code == 201
    custom_key = r_custom.json()["alert_key"]

    r_check_custom = client.get("/api/alerts/critical?category=facility_stock", headers=admin_h).json()
    assert any(a["alert_key"] == custom_key and a["is_custom"] is True for a in r_check_custom["alerts"])

    # Resolve custom alert cleanly
    assert client.post("/api/alerts/resolve", headers=admin_h, json={"alert_key": custom_key}).status_code == 200
    print("  [OK] Custom operational / stock incident broadcast & resolution verified")
    print("=" * 60)
    print("ALL COMMAND CENTER CRITICAL ALERTS TESTS PASSED SUCCESSFULLY!")
    print("=" * 60)


if __name__ == "__main__":
    run_critical_alerts_tests()
