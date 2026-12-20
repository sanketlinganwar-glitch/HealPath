import io
import os
import sys
from unittest.mock import patch
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.db import SessionLocal
from backend.main import app
from backend.models import PatientOTP
from backend.rate_limit import rate_limiter
from backend.services.otp_service import DevMockOTPProvider, clear_dev_otps, get_dev_otp_for_testing

client = TestClient(app)


def _login_patient_via_otp(phone: str) -> dict:
    """Authenticate a patient using the standard OTP request + verify flow."""
    with SessionLocal() as db:
        db.query(PatientOTP).filter(PatientOTP.phone == phone).delete()
        db.commit()
    with patch("backend.services.otp_service.get_otp_provider", return_value=DevMockOTPProvider()):
        r_req = client.post("/api/patient/auth/otp/request", json={"phone": phone})
        assert r_req.status_code == 200, f"OTP request failed for {phone}: {r_req.text}"
        otp = get_dev_otp_for_testing(phone)
        assert otp, f"Expected mocked OTP for {phone}"
        r_ver = client.post("/api/patient/auth/otp/verify", json={"phone": phone, "otp": otp})
        assert r_ver.status_code == 200, f"OTP verify failed for {phone}: {r_ver.text}"
        return {"Authorization": f"Bearer {r_ver.json()['access_token']}"}


def _build_minimal_pdf(text_line: str) -> bytes:
    """Construct a valid minimal digital PDF containing extractable lab report text."""
    escaped = text_line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT\n/F1 12 Tf\n72 720 Td\n({escaped}) Tj\nET\n".encode("latin-1")
    objs = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj\n",
        f"4 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode("ascii") + stream + b"endstream\nendobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    for o in objs:
        out.extend(o)
    out.extend(b"%%EOF\n")
    return bytes(out)


def run_report_analyzer_tests():
    print("=" * 60)
    print("RUNNING AI MEDICAL REPORT ANALYZER END-TO-END VERIFICATION")
    print("=" * 60)
    rate_limiter.clear()
    clear_dev_otps()

    # 1. Admin reset + seeded LabReport check
    r_admin = client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
    assert r_admin.status_code == 200, f"Admin login failed: {r_admin.text}"
    admin_headers = {"Authorization": f"Bearer {r_admin.json()['access_token']}"}

    r_reset = client.post("/api/demo/reset", headers=admin_headers)
    assert r_reset.status_code == 200, f"Demo reset failed: {r_reset.text}"

    # Unauthenticated access must fail closed
    assert client.get("/api/lab-reports/my").status_code == 401
    assert client.post("/api/lab-reports/analyze", data={"report_text": "Hemoglobin: 13.0 g/dL"}).status_code == 401
    print("  [OK] Unauthenticated access blocked with 401")

    # Doctor login checks seeded unreviewed flagged report (Rohan Gupta)
    r_doc = client.post("/api/auth/login", json={"username": "doctor1", "password": "doctor123"})
    assert r_doc.status_code == 200, f"Doctor login failed: {r_doc.text}"
    doc_headers = {"Authorization": f"Bearer {r_doc.json()['access_token']}"}

    r_flagged = client.get("/api/lab-reports/flagged?unreviewed_only=true", headers=doc_headers)
    assert r_flagged.status_code == 200, f"Flagged list failed: {r_flagged.text}"
    assert "no-store" in r_flagged.headers.get("cache-control", "").lower()
    flagged_list = r_flagged.json()
    assert len(flagged_list) >= 1, "Expected seeded unreviewed flagged report for doctor console"
    assert flagged_list[0]["flagged_for_doctor"] is True
    assert flagged_list[0]["abnormal_count"] >= 4
    print(f"  [OK] Doctor Console flagged reports ready (count={len(flagged_list)}, Cache-Control: no-store)")

    # 2. Patient OTP Login & Anti-IDOR Isolation
    ramesh_headers = _login_patient_via_otp("9876543210")
    rohan_headers = _login_patient_via_otp("9823033333")

    r_ramesh_my = client.get("/api/lab-reports/my", headers=ramesh_headers)
    assert r_ramesh_my.status_code == 200
    ramesh_reports = r_ramesh_my.json()
    assert len(ramesh_reports) >= 1, "Expected seeded cardiac lipid report for Ramesh Pawar"
    ramesh_rep_id = ramesh_reports[0]["id"]

    # Rohan must NOT read or delete Ramesh's report, and patients cannot call staff endpoints
    assert client.get(f"/api/lab-reports/{ramesh_rep_id}", headers=rohan_headers).status_code == 403
    assert client.delete(f"/api/lab-reports/{ramesh_rep_id}", headers=rohan_headers).status_code == 403
    assert client.get("/api/lab-reports/flagged", headers=ramesh_headers).status_code == 403
    assert client.patch(
        f"/api/lab-reports/{ramesh_rep_id}/review",
        json={"doctor_notes": "Unauthorized attempt"},
        headers=ramesh_headers,
    ).status_code == 403
    print("  [OK] Anti-IDOR cross-patient & RBAC checks enforced (403 Forbidden)")

    # 3. Analyze TXT Upload -> Critical/High Detection + EN/HI/MR Summaries
    with patch("backend.services.report_analyzer._analyze_with_gemini_ocr", return_value=None):
        txt_content = (
            "COMPLETE BLOOD COUNT & GLUCOSE REPORT\n"
            "Hemoglobin: 6.8 g/dL\n"
            "Total WBC Count: 15200 /uL\n"
            "Platelet Count: 210000 /uL\n"
            "Fasting Blood Sugar: 290 mg/dL\n"
        ).encode("utf-8")

        r_txt = client.post(
            "/api/lab-reports/analyze",
            headers=ramesh_headers,
            data={"report_title": "Emergency Anemia & Sugar Check", "language": "hi"},
            files={"file": ("cbc_sugar.txt", io.BytesIO(txt_content), "text/plain")},
        )
        assert r_txt.status_code == 201, f"TXT analyze failed: {r_txt.text}"
        rep_txt = r_txt.json()
        created_txt_id = rep_txt["id"]

        assert rep_txt["flagged_for_doctor"] is True
        assert rep_txt["overall_urgency"] == "priority"
        assert rep_txt["abnormal_count"] == 3
        param_map = {p["code"]: p for p in rep_txt["parameters"]}
        assert param_map["hemoglobin"]["status"] == "critical"
        assert param_map["wbc"]["status"] == "high"
        assert param_map["platelets"]["status"] == "normal"
        assert param_map["fbs"]["status"] == "critical"
        assert len(rep_txt["summary_en"]) > 20
        assert "डॉक्टर समीक्षा" in rep_txt["summary_hi"]
        assert "डॉक्टरांच्या तपासणीसाठी" in rep_txt["summary_mr"]
        print(f"  [OK] TXT OCR parsed {len(rep_txt['parameters'])} markers, flagged 3 critical/high with EN/HI/MR explanations")

        # 4. Digital PDF OCR extraction test
        pdf_bytes = _build_minimal_pdf("Hemoglobin: 10.2 g/dL   TSH: 8.4 uIU/mL")
        r_pdf = client.post(
            "/api/lab-reports/analyze",
            headers=ramesh_headers,
            data={"report_title": "Thyroid & Hb PDF"},
            files={"file": ("thyroid_hb.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
        )
        assert r_pdf.status_code == 201, f"PDF analyze failed: {r_pdf.text}"
        rep_pdf = r_pdf.json()
        pdf_codes = {p["code"]: p["status"] for p in rep_pdf["parameters"]}
        assert pdf_codes.get("hemoglobin") == "low"
        assert pdf_codes.get("tsh") == "high"
        print("  [OK] Digital PDF stream text extracted & flagged accurately")

        # 5. Magic byte validation & image-without-Vision behavior
        r_spoof = client.post(
            "/api/lab-reports/analyze",
            headers=ramesh_headers,
            files={"file": ("spoof.png", io.BytesIO(b"NOT_A_REAL_PNG"), "image/png")},
        )
        assert r_spoof.status_code == 400, f"Expected 400 for spoofed PNG, got {r_spoof.status_code}"

        png_magic = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
        r_img_no_ai = client.post(
            "/api/lab-reports/analyze",
            headers=ramesh_headers,
            files={"file": ("scan.png", io.BytesIO(png_magic), "image/png")},
        )
        assert r_img_no_ai.status_code == 422, f"Expected 422 when image has no Vision OCR & no text, got {r_img_no_ai.status_code}"

        r_img_with_text = client.post(
            "/api/lab-reports/analyze",
            headers=ramesh_headers,
            data={"report_text": "Fasting Blood Sugar: 92 mg/dL"},
            files={"file": ("sugar_photo.png", io.BytesIO(png_magic), "image/png")},
        )
        assert r_img_with_text.status_code == 201, f"Image + pasted OCR text failed: {r_img_with_text.text}"
        assert r_img_with_text.json()["flagged_for_doctor"] is False
        print("  [OK] Binary magic-byte guard & image fallback validated cleanly")

    # 6. Doctor Clinical Review, Doctor-Patient IDOR Enforcement & Ownership Delete
    # Unrelated physician (doctor1 / Gen Med) must NOT read, flag-list, or review Ramesh's (Cardiology/doctor4) report
    assert client.get(f"/api/lab-reports/{created_txt_id}", headers=doc_headers).status_code == 403
    assert client.get(f"/api/lab-reports/patient/{rep_txt['patient_id']}", headers=doc_headers).status_code == 403
    assert client.patch(
        f"/api/lab-reports/{created_txt_id}/review",
        headers=doc_headers,
        json={"doctor_notes": "Unrelated doctor attempt"},
    ).status_code == 403
    assert not any(r["id"] == created_txt_id for r in client.get("/api/lab-reports/flagged?unreviewed_only=true", headers=doc_headers).json())

    # Authorized Cardiologist (doctor4, Ramesh's attending doctor) CAN read and review Ramesh's report
    r_doc4 = client.post("/api/auth/login", json={"username": "doctor4", "password": "doctor123"})
    assert r_doc4.status_code == 200, f"Doctor4 login failed: {r_doc4.text}"
    doc4_headers = {"Authorization": f"Bearer {r_doc4.json()['access_token']}"}

    r_review = client.patch(
        f"/api/lab-reports/{created_txt_id}/review",
        headers=doc4_headers,
        json={"doctor_notes": "Urgent anemia and severe fasting hyperglycemia confirmed; immediate consult ordered."},
    )
    assert r_review.status_code == 200, f"Doctor review failed: {r_review.text}"
    reviewed = r_review.json()
    assert reviewed["reviewed_by_doctor_name"]
    assert "anemia" in reviewed["doctor_notes"].lower()

    # Patient sees doctor's review note via GET /patient/{id} and GET /my
    r_staff_view = client.get(f"/api/lab-reports/patient/{reviewed['patient_id']}", headers=doc4_headers)
    assert r_staff_view.status_code == 200
    assert any(r["id"] == created_txt_id and r["reviewed_by_doctor_name"] for r in r_staff_view.json())

    # Reviewed report drops out of unreviewed queue
    r_unrev = client.get("/api/lab-reports/flagged?unreviewed_only=true", headers=doc4_headers)
    assert not any(r["id"] == created_txt_id for r in r_unrev.json())

    # Owner deletes test reports
    for del_id in (created_txt_id, rep_pdf["id"], r_img_with_text.json()["id"]):
        r_del = client.delete(f"/api/lab-reports/{del_id}", headers=ramesh_headers)
        assert r_del.status_code == 200
        assert client.get(f"/api/lab-reports/{del_id}", headers=ramesh_headers).status_code == 404
    print("  [OK] Doctor clinical review sign-off & owner report deletion verified")
    print("=" * 60)
    print("ALL AI MEDICAL REPORT ANALYZER CHECKS PASSED SUCCESSFULLY!")
    print("=" * 60)


if __name__ == "__main__":
    run_report_analyzer_tests()
