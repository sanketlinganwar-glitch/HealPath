import sys
import os
from datetime import date, timedelta
from unittest.mock import patch
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.main import app
from backend.rate_limit import rate_limiter
from backend.services.otp_service import clear_dev_otps, get_dev_otp_for_testing

client = TestClient(app)


def run_qr_checkin_tests():
    print("=" * 60)
    print("RUNNING QR SELF CHECK-IN END-TO-END VERIFICATION")
    print("=" * 60)
    rate_limiter.clear()
    clear_dev_otps()

    # 1. Authenticate admin and reset demo DB
    r_boot_admin = client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
    assert r_boot_admin.status_code == 200, f"Admin login failed: {r_boot_admin.text}"
    admin_headers = {"Authorization": f"Bearer {r_boot_admin.json()['access_token']}"}
    r = client.post("/api/demo/reset", headers=admin_headers)
    assert r.status_code == 200, f"Reset failed: {r.text}"

    # 2. Pick tomorrow slot to guarantee availability
    tomorrow = (date.today() + timedelta(days=1)).strftime("%Y-%m-%d")
    r_docs = client.get("/api/doctors?department_id=2")
    assert r_docs.status_code == 200
    doc = next(d for d in r_docs.json() if d["status"] != "off")

    r_slots = client.get(f"/api/appointments/slots?doctor_id={doc['id']}&date_str={tomorrow}")
    assert r_slots.status_code == 200
    avail = [s for s in r_slots.json() if s["is_available"]]
    assert len(avail) > 0, "Expected available slot tomorrow"

    # 3. Book appointment
    book_payload = {
        "name": "Meena Deshpande",
        "phone": "9812345678",
        "age": 44,
        "gender": "female",
        "department_id": 2,
        "doctor_id": doc["id"],
        "slot_time": avail[0]["slot_datetime"],
        "notes": "QR check-in verification appointment",
        "source": "online",
    }
    r_book = client.post("/api/appointments/book", json=book_payload)
    assert r_book.status_code == 201, f"Booking failed: {r_book.text}"
    appt = r_book.json()
    appt_code = appt["appointment_code"]
    print(f"  [OK] Appointment booked: {appt_code}")

    # 4. Phone mismatch should fail with 400
    r_bad_phone = client.post(
        "/api/checkin/verify",
        json={"code": appt_code, "phone": "9999999999"},
    )
    assert r_bad_phone.status_code == 400, f"Expected 400 mismatch, got {r_bad_phone.status_code}"
    print("  [OK] Mismatched phone rejected with 400")

    # 5. Scan full GitHub Pages QR URL to check in
    scanned_url = f"https://sanketlinganwar-glitch.github.io/HealPath/#/checkin?code={appt_code}"
    r_scan = client.post("/api/checkin/verify", json={"code": scanned_url})
    assert r_scan.status_code == 200, f"QR check-in failed: {r_scan.text}"
    chk = r_scan.json()
    assert chk["status"] == "checked_in"
    assert chk["already_checked_in"] is False
    assert chk["token"]["source"] == "appointment"
    tok_id = chk["token"]["id"]
    tok_num = chk["token"]["token_number"]
    sec_hash = chk["token"]["secure_hash"]
    print(f"  [OK] Full QR URL checked in -> Token {tok_num} (ID={tok_id})")

    # 6. Duplicate scan returns already_checked_in cleanly without issuing a second token
    r_dup = client.post("/api/checkin/verify", json={"code": appt_code})
    assert r_dup.status_code == 200, f"Duplicate scan failed: {r_dup.text}"
    dup = r_dup.json()
    assert dup["status"] == "already_checked_in"
    assert dup["already_checked_in"] is True
    assert dup["token"]["id"] == tok_id
    print(f"  [OK] Repeat QR scan idempotent -> Same Token {tok_num}")

    # 7. Skip token via reception, then scan token's secure_hash URL to restore
    r_admin = client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
    headers = {"Authorization": f"Bearer {r_admin.json()['access_token']}"}
    r_skip = client.post(f"/api/tokens/{tok_id}/skip", headers=headers)
    assert r_skip.status_code == 200

    token_qr_url = f"https://sanketlinganwar-glitch.github.io/HealPath/#/checkin?secure={sec_hash}"
    r_requeue = client.post("/api/checkin/verify", json={"code": token_qr_url})
    assert r_requeue.status_code == 200, f"Skipped QR scan failed: {r_requeue.text}"
    req_data = r_requeue.json()
    assert req_data["status"] == "requeued"
    assert req_data["token"]["status"] == "waiting"
    print(f"  [OK] Skipped token auto-restored on QR scan: {req_data['token']['token_number']}")

    # 8. UHID QR Check-in for a second booked appointment
    r_book2 = client.post(
        "/api/appointments/book",
        json={
            "name": "Suresh Kale",
            "phone": "9812349999",
            "age": 52,
            "gender": "male",
            "department_id": 2,
            "doctor_id": doc["id"],
            "slot_time": avail[1]["slot_datetime"],
            "source": "online",
        },
    )
    assert r_book2.status_code == 201
    # Ensure patient UHID exists via OTP-authenticated patient login
    r_otp_req = client.post("/api/patient/auth/otp/request", json={"phone": "9812349999"})
    assert r_otp_req.status_code == 200, f"OTP request failed: {r_otp_req.text}"
    otp_code = get_dev_otp_for_testing("9812349999")
    assert otp_code is not None
    r_plog = client.post("/api/patient/auth/otp/verify", json={"phone": "9812349999", "otp": otp_code})
    assert r_plog.status_code == 200, f"OTP verify failed: {r_plog.text}"
    uhid = r_plog.json()["uhid"]
    signed_uhid_path = r_plog.json().get("uhid_checkin_url")
    assert signed_uhid_path and "sig=" in signed_uhid_path, "Expected HMAC-signed UHID check-in URL"

    # Unauthenticated bare phone and unsigned predictable UHID MUST be rejected (P0-A)
    assert client.post("/api/checkin/verify", json={"phone": "9812349999"}).status_code == 401
    assert client.post("/api/checkin/verify", json={"code": uhid}).status_code == 401

    # Patient A cannot check in Patient B's appointment using Patient B's code
    r_p_a_otp = client.post("/api/patient/auth/otp/request", json={"phone": "9812345678"})
    assert r_p_a_otp.status_code == 200
    p_a_otp = get_dev_otp_for_testing("9812345678")
    p_a_log = client.post("/api/patient/auth/otp/verify", json={"phone": "9812345678", "otp": p_a_otp})
    p_a_headers = {"Authorization": f"Bearer {p_a_log.json()['access_token']}"}
    r_cross = client.post("/api/checkin/verify", json={"code": uhid, "sig": signed_uhid_path.split("sig=")[-1]}, headers=p_a_headers)
    assert r_cross.status_code == 403

    uhid_url = f"https://sanketlinganwar-glitch.github.io/HealPath/#{signed_uhid_path}"
    r_uhid = client.post("/api/checkin/verify", json={"code": uhid_url})
    assert r_uhid.status_code == 200, f"UHID QR check-in failed: {r_uhid.text}"
    assert r_uhid.json()["status"] == "checked_in"
    assert r_uhid.json()["appointment"]["patient"]["age"] == 0
    print(f"  [OK] Signed UHID QR check-in succeeded & bare/cross-patient UHID rejected: {uhid} -> {r_uhid.json()['token_number']}")

    # 9. Cancelled appointment scan returns 410
    r_book3 = client.post(
        "/api/appointments/book",
        json={
            "name": "Anil Mane",
            "phone": "9812340000",
            "age": 31,
            "gender": "male",
            "department_id": 2,
            "doctor_id": doc["id"],
            "slot_time": avail[2]["slot_datetime"],
            "source": "online",
        },
    )
    assert r_book3.status_code == 201
    appt3_id = r_book3.json()["id"]
    appt3_code = r_book3.json()["appointment_code"]

    r_otp3 = client.post("/api/patient/auth/otp/request", json={"phone": "9812340000"})
    assert r_otp3.status_code == 200
    otp3_code = get_dev_otp_for_testing("9812340000")
    r_plog3 = client.post("/api/patient/auth/otp/verify", json={"phone": "9812340000", "otp": otp3_code})
    assert r_plog3.status_code == 200
    patient3_headers = {"Authorization": f"Bearer {r_plog3.json()['access_token']}"}

    r_cancel = client.post(
        f"/api/appointments/{appt3_id}/cancel",
        json={"reason": "Unable to travel"},
        headers=patient3_headers,
    )
    assert r_cancel.status_code == 200
    r_canc_scan = client.post("/api/checkin/verify", json={"code": appt3_code})
    assert r_canc_scan.status_code == 410
    print("  [OK] Cancelled appointment QR scan rejected cleanly with 410 Gone")

    # 10. Unknown code returns 404
    r_unk = client.post("/api/checkin/verify", json={"code": "APT-INVALID-999"})
    assert r_unk.status_code == 404
    print("  [OK] Unknown code rejected cleanly with 404 Not Found")

    # Restore seeded demo DB cleanly at end
    client.post("/api/demo/reset", headers=admin_headers)
    print("\n[SUCCESS] All QR check-in tests passed!")


if __name__ == "__main__":
    with patch.dict(
        os.environ,
        {
            "TWILIO_ACCOUNT_SID": "",
            "TWILIO_AUTH_TOKEN": "",
            "TWILIO_FROM_NUMBER": "",
            "FAST2SMS_API_KEY": "",
            "BREVO_API_KEY": "",
            "RESEND_API_KEY": "",
            "OTP_FROM_EMAIL": "",
        },
        clear=False,
    ):
        run_qr_checkin_tests()
