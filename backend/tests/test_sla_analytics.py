"""Tests for Queue SLA Dashboard math, CSV formula neutralization, PDF export, and RBAC."""
from __future__ import annotations

import os
import tempfile
import unittest
from datetime import datetime, timedelta

_IMPORT_TMPDIR = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ.setdefault(
    "DATABASE_URL",
    f"sqlite:///{os.path.join(_IMPORT_TMPDIR.name, 'sla_import.db').replace(os.sep, '/')}",
)

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.auth import create_access_token
from backend.config import get_hospital_today
from backend.db import Base, get_db, migrate_db
from backend.main import app
from backend.models import Department, Doctor, Patient, Token, User
from backend.services.sla_analytics import _csv_safe


class TestSlaAnalytics(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        db_path = os.path.join(self.tmpdir.name, "test_sla.db")
        self.engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
        Base.metadata.create_all(bind=self.engine)
        migrate_db(self.engine)
        self.Session = sessionmaker(bind=self.engine, autoflush=False, autocommit=False)

        db = self.Session()
        try:
            today = get_hospital_today()
            dept = Department(name="Cardiology", code="C", default_consult_min=10)
            db.add(dept)
            db.flush()
            doc = Doctor(name="=EvilFormula", department_id=dept.id, specialization="Cardiology", room="Room 201")
            pat = Patient(name="Test Patient", phone="9876543210", age=40, gender="female")
            admin = User(username="admin_sla", password_hash="x", role="admin", name="Admin")
            doctor_user = User(username="doc_sla", password_hash="x", role="doctor", name="Doc", doctor_id=None)
            db.add_all([doc, pat, admin, doctor_user])
            db.flush()
            doctor_user.doctor_id = doc.id

            base_dt = datetime(today.year, today.month, today.day, 10, 0, 0)
            tokens = [
                # Wait 10m (within 15m SLA), consult 8m
                Token(department_id=dept.id, doctor_id=doc.id, patient_id=pat.id, token_date=today, seq=1, token_number="C-001", status="completed", created_at=base_dt, called_at=base_dt + timedelta(minutes=10), completed_at=base_dt + timedelta(minutes=18)),
                # Wait 25m (breached 15m SLA), consult 12m
                Token(department_id=dept.id, doctor_id=doc.id, patient_id=pat.id, token_date=today, seq=2, token_number="C-002", status="completed", created_at=base_dt + timedelta(hours=1), called_at=base_dt + timedelta(hours=1, minutes=25), completed_at=base_dt + timedelta(hours=1, minutes=37)),
                # Skipped / No-show
                Token(department_id=dept.id, doctor_id=doc.id, patient_id=pat.id, token_date=today, seq=3, token_number="C-003", status="skipped", created_at=base_dt + timedelta(hours=1)),
                # Still waiting
                Token(department_id=dept.id, doctor_id=doc.id, patient_id=pat.id, token_date=today, seq=4, token_number="C-004", status="waiting", created_at=base_dt + timedelta(hours=2)),
            ]
            db.add_all(tokens)
            db.commit()
        finally:
            db.close()

        def _override():
            s = self.Session()
            try:
                yield s
            finally:
                s.close()

        app.dependency_overrides[get_db] = _override
        self.client = TestClient(app)
        self.admin_hdr = {"Authorization": f"Bearer {create_access_token({'sub': 'admin_sla', 'token_type': 'staff', 'role': 'admin', 'sv': 1})}"}
        self.doc_hdr = {"Authorization": f"Bearer {create_access_token({'sub': 'doc_sla', 'token_type': 'staff', 'role': 'doctor', 'sv': 1})}"}

    def tearDown(self) -> None:
        app.dependency_overrides.clear()
        self.engine.dispose()
        self.tmpdir.cleanup()

    def test_csv_formula_guard(self) -> None:
        self.assertEqual(_csv_safe("=SUM(A1:A2)"), "'=SUM(A1:A2)")
        self.assertEqual(_csv_safe("Cardiology"), "Cardiology")

    def test_sla_dashboard_metrics_and_exports_rbac(self) -> None:
        # Unauth -> 401
        self.assertEqual(self.client.get("/api/analytics/sla-dashboard").status_code, 401)
        # Doctor blocked from admin CSV/PDF export -> 403
        self.assertEqual(self.client.get("/api/analytics/sla-export/csv", headers=self.doc_hdr).status_code, 403)
        self.assertEqual(self.client.get("/api/analytics/sla-export/pdf", headers=self.doc_hdr).status_code, 403)

        # Admin gets accurate KPIs
        res = self.client.get("/api/analytics/sla-dashboard?range=today&target_sla_min=15", headers=self.admin_hdr)
        self.assertEqual(res.status_code, 200, res.text)
        k = res.json()["kpis"]
        self.assertEqual(k["total_tokens"], 4)
        self.assertEqual(k["completed"], 2)
        self.assertEqual(k["no_show_count"], 1)
        self.assertEqual(k["no_show_rate_pct"], 25.0)
        self.assertEqual(k["avg_wait_min"], 17.5)
        self.assertEqual(k["sla_compliance_pct"], 50.0)
        self.assertEqual(k["peak_hour_label"], "11:00")

        # CSV neutralizes formula injection
        csv_res = self.client.get("/api/analytics/sla-export/csv?range=today&target_sla_min=15", headers=self.admin_hdr)
        self.assertEqual(csv_res.status_code, 200)
        self.assertIn("'=EvilFormula", csv_res.text)

        # PDF returns valid A4 PDF bytes
        pdf_res = self.client.get("/api/analytics/sla-export/pdf?range=today&target_sla_min=15", headers=self.admin_hdr)
        self.assertEqual(pdf_res.status_code, 200)
        self.assertEqual(pdf_res.headers.get("content-type"), "application/pdf")
        self.assertTrue(pdf_res.content.startswith(b"%PDF-"))


if __name__ == "__main__":
    unittest.main()
