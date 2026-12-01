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
        assert r_req.status_code == 200, f"OTP request failed: {r_req.text}"
        otp = get_dev_otp_for_testing(phone)
        r_ver = client.post("/api/patient/auth/otp/verify", json={"phone": phone, "otp": otp})
        assert r_ver.status_code == 200, f"OTP verify failed: {r_ver.text}"
        return {"Authorization": f"Bearer {r_ver.json()['access_token']}"}


def run_finance_tests():
    print("=" * 60)
    print("RUNNING REVENUE & EXPENSES FINANCIAL MODULE VERIFICATION")
    print("=" * 60)
    rate_limiter.clear()
    clear_dev_otps()

    admin_h = _staff_headers("admin", "admin123")
    r_reset = client.post("/api/demo/reset", headers=admin_h)
    assert r_reset.status_code == 200, f"Reset failed: {r_reset.text}"

    # 1. Seeded P&L Summary & Cache-Control Header
    r_sum = client.get("/api/finance/summary?range=30d", headers=admin_h)
    assert r_sum.status_code == 200, f"Finance summary failed: {r_sum.text}"
    assert "no-store" in r_sum.headers.get("cache-control", "").lower()
    summary = r_sum.json()
    assert summary["gross_billed"] > 0
    assert summary["collected_revenue"] > 0
    assert summary["total_expenses"] > 0
    assert round(summary["collected_revenue"] - summary["total_expenses"], 2) == summary["net_balance"]
    assert len(summary["daily_series"]) == 30
    assert len(summary["revenue_by_department"]) >= 4
    print(f"  [OK] Seeded P&L verified: Collected Rs.{summary['collected_revenue']}, Expenses Rs.{summary['total_expenses']}, Net Rs.{summary['net_balance']}")

    # 2. Strict RBAC & Anti-IDOR
    assert client.get("/api/finance/summary").status_code == 401
    assert client.get("/api/finance/my-invoices").status_code == 401

    doc_h = _staff_headers("doctor1", "doctor123")
    rec_h = _staff_headers("reception", "reception123")
    assert client.get("/api/finance/summary", headers=doc_h).status_code == 403
    assert client.get("/api/finance/invoices", headers=doc_h).status_code == 403
    assert client.get("/api/finance/expenses", headers=doc_h).status_code == 403
    assert client.get("/api/finance/summary", headers=rec_h).status_code == 403
    assert client.get("/api/finance/expenses", headers=rec_h).status_code == 403
    assert client.get("/api/finance/desk-summary", headers=rec_h).status_code == 200

    p1_h = _patient_headers("9876543210")
    p2_h = _patient_headers("9823033333")
    p1_invs = client.get("/api/finance/my-invoices", headers=p1_h).json()
    assert len(p1_invs) >= 1
    p1_inv_id = p1_invs[0]["id"]
    assert client.get(f"/api/finance/invoices/{p1_inv_id}", headers=p2_h).status_code == 403
    assert client.get(f"/api/finance/invoices/{p1_inv_id}", headers=p1_h).status_code == 200
    print("  [OK] Strict RBAC (Admin vs Reception vs Doctor) & Patient anti-IDOR verified")

    # 3. Billing Create -> Partial Pay -> Final Collection + Waive Flow
    r_inv = client.post(
        "/api/finance/invoices",
        headers=rec_h,
        json={
            "patient_phone": "9876543210",
            "department_id": 1,
            "category": "diagnostics_lab",
            "items": [
                {"description": "OPD Consult", "qty": 1, "unit_price": 400.0},
                {"description": "CBC & Thyroid Panel", "qty": 1, "unit_price": 600.0},
            ],
            "discount_amount": 100.0,
            "paid_now": 300.0,
            "payment_method": "cash",
        },
    )
    assert r_inv.status_code == 201, f"Invoice creation failed: {r_inv.text}"
    created_inv = r_inv.json()
    assert created_inv["total_amount"] == 900.0
    assert created_inv["paid_amount"] == 300.0
    assert created_inv["balance_due"] == 600.0
    assert created_inv["payment_status"] == "partial"

    r_pay = client.patch(
        f"/api/finance/invoices/{created_inv['id']}/pay",
        headers=rec_h,
        json={"amount": 600.0, "payment_method": "upi", "notes": "Final UPI settlement"},
    )
    assert r_pay.status_code == 200
    paid_inv = r_pay.json()
    assert paid_inv["payment_status"] == "paid"
    assert paid_inv["balance_due"] == 0.0
    assert paid_inv["payment_method"] == "upi"

    # Waiver test
    r_inv_w = client.post(
        "/api/finance/invoices",
        headers=rec_h,
        json={
            "patient_phone": "9876543210",
            "category": "opd_consultation",
            "items": [{"description": "Follow-up Review", "qty": 1, "unit_price": 250.0}],
            "paid_now": 0.0,
            "payment_method": "pending",
        },
    )
    assert r_inv_w.status_code == 201
    r_waive = client.patch(
        f"/api/finance/invoices/{r_inv_w.json()['id']}/pay",
        headers=admin_h,
        json={"waive": True, "notes": "BPL / Charity concession"},
    )
    assert r_waive.status_code == 200
    assert r_waive.json()["payment_status"] == "waived"
    assert r_waive.json()["balance_due"] == 0.0
    print("  [OK] Itemized billing, partial collection, UPI settlement, and balance waiver verified")

    # 4. Hospital Expenses + CSV Export Sanitization
    r_exp = client.post(
        "/api/finance/expenses",
        headers=admin_h,
        json={
            "title": "=SUM(A1:A2) Diagnostic Calibration",
            "category": "equipment_maintenance",
            "vendor_name": "+BioMed Solutions",
            "amount": 1200.0,
            "payment_method": "bank_transfer",
            "status": "pending",
        },
    )
    assert r_exp.status_code == 201, f"Expense create failed: {r_exp.text}"
    exp_id = r_exp.json()["id"]

    r_exp_patch = client.patch(
        f"/api/finance/expenses/{exp_id}/status",
        headers=admin_h,
        json={"status": "paid"},
    )
    assert r_exp_patch.status_code == 200
    assert r_exp_patch.json()["status"] == "paid"

    r_sum2 = client.get("/api/finance/summary?range=30d", headers=admin_h).json()
    assert round(summary["collected_revenue"] + 900.0, 2) == r_sum2["collected_revenue"]
    assert round(summary["total_expenses"] + 1200.0, 2) == r_sum2["total_expenses"]

    r_csv = client.get("/api/finance/export-csv?range=30d", headers=admin_h)
    assert r_csv.status_code == 200
    assert "text/csv" in r_csv.headers.get("content-type", "")
    assert "'=SUM(A1:A2) Diagnostic Calibration" in r_csv.text
    assert "'+BioMed Solutions" in r_csv.text
    print("  [OK] Hospital expense ledger, P&L delta updates, & CSV formula sanitization verified")

    # 5. Admin Delete Cleanup
    for inv_del in (created_inv["id"], r_inv_w.json()["id"]):
        assert client.delete(f"/api/finance/invoices/{inv_del}", headers=admin_h).status_code == 200
    assert client.delete(f"/api/finance/expenses/{exp_id}", headers=admin_h).status_code == 200
    assert client.delete(f"/api/finance/expenses/{exp_id}", headers=admin_h).status_code == 404
    print("  [OK] Financial record delete & 404 verification passed")
    print("=" * 60)
    print("ALL REVENUE & EXPENSES TESTS PASSED SUCCESSFULLY!")
    print("=" * 60)


if __name__ == "__main__":
    run_finance_tests()
