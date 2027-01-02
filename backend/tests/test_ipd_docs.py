"""API & PDF tests for Digital Consent Forms and IPD Discharge Summaries."""
from __future__ import annotations

import os
import tempfile
import unittest

_IMPORT_TMPDIR = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ.setdefault(
    "DATABASE_URL",
    f"sqlite:///{os.path.join(_IMPORT_TMPDIR.name, 'ipd_import.db').replace(os.sep, '/')}",
)

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.auth import create_access_token
from backend.db import Base, get_db, migrate_db
from backend.main import app
from backend.models import Department, Doctor, Patient, User


class TestIpdDocs(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        db_path = os.path.join(self.tmpdir.name, "test_ipd.db")
        self.engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
        Base.metadata.create_all(bind=self.engine)
        migrate_db(self.engine)
        self.Session = sessionmaker(bind=self.engine, autoflush=False, autocommit=False)

        db = self.Session()
        try:
            dept = Department(name="General Medicine", code="G", default_consult_min=10)
            db.add(dept)
            db.flush()
            doc = Doctor(
                name="Dr. R. Deshmukh",
                department_id=dept.id,
                specialization="Internal Medicine",
                room="Room 101",
                qualification="MBBS, MD",
                registration_number="MMC 68112",
            )
            db.add(doc)
            db.flush()
            staff = User(
                username="dr_deshmukh",
                password_hash="not-used-in-jwt-test",
                role="doctor",
                name="Dr. R. Deshmukh",
                doctor_id=doc.id,
            )
            p1 = Patient(name="Asha Patil", phone="9876543210", age=42, gender="female", uhid="SH-445001-0001")
            p2 = Patient(name="Other Patient", phone="9876543211", age=30, gender="male", uhid="SH-445001-0002")
            db.add_all([staff, p1, p2])
            db.commit()
            self.doc_id, self.staff_id, self.p1_id, self.p2_id = doc.id, staff.id, p1.id, p2.id
        finally:
            db.close()

        def _override_db():
            s = self.Session()
            try:
                yield s
            finally:
                s.close()

        app.dependency_overrides[get_db] = _override_db
        self.client = TestClient(app)

        self.p1_hdr = {
            "Authorization": f"Bearer {create_access_token({'sub': f'patient:{self.p1_id}', 'role': 'patient', 'token_type': 'patient', 'patient_id': self.p1_id, 'phone': '9876543210', 'sv': 1})}"
        }
        self.p2_hdr = {
            "Authorization": f"Bearer {create_access_token({'sub': f'patient:{self.p2_id}', 'role': 'patient', 'token_type': 'patient', 'patient_id': self.p2_id, 'phone': '9876543211', 'sv': 1})}"
        }
        self.doc_hdr = {
            "Authorization": f"Bearer {create_access_token({'sub': 'dr_deshmukh', 'token_type': 'staff', 'user_id': self.staff_id, 'role': 'doctor', 'sv': 1})}"
        }

    def tearDown(self) -> None:
        app.dependency_overrides.clear()
        self.engine.dispose()
        self.tmpdir.cleanup()

    def test_consent_lifecycle_and_discharge_rbac(self) -> None:
        # 1) Templates publicly listed
        tpls = self.client.get("/api/ipd-docs/consent-templates")
        self.assertEqual(tpls.status_code, 200)
        ot_tpl = next(t for t in tpls.json() if t["consent_type"] == "ot_procedure")
        all_keys = [i["key"] for i in ot_tpl["items"]]

        # 2) Missing checklist item -> 422
        bad = self.client.post(
            "/api/ipd-docs/consents",
            headers=self.p1_hdr,
            json={
                "consent_type": "ot_procedure",
                "accepted_keys": all_keys[:-1],
                "signer_name": "Asha Patil",
                "signature_text": "Asha Patil",
            },
        )
        self.assertEqual(bad.status_code, 422)

        # 3) Complete consent -> 201 + PDF 200 + other patient 403
        ok = self.client.post(
            "/api/ipd-docs/consents",
            headers=self.p1_hdr,
            json={
                "consent_type": "ot_procedure",
                "procedure_or_ward": "OT-2 Laparoscopic Cholecystectomy",
                "accepted_keys": all_keys,
                "signer_name": "Asha Patil",
                "signer_relation": "self",
                "witness_name": "Ramesh Patil",
                "signature_text": "Asha Patil",
            },
        )
        self.assertEqual(ok.status_code, 201, ok.text)
        cid = ok.json()["id"]
        self.assertEqual(len(ok.json()["content_sha256"]), 64)

        self.assertEqual(
            self.client.get(f"/api/ipd-docs/consents/{cid}/pdf", headers=self.p2_hdr).status_code,
            403,
        )
        cpdf = self.client.get(f"/api/ipd-docs/consents/{cid}/pdf", headers=self.p1_hdr)
        self.assertEqual(cpdf.status_code, 200)
        self.assertEqual(cpdf.headers.get("content-type"), "application/pdf")
        self.assertTrue(cpdf.content.startswith(b"%PDF-"))

        # 4) Patient CANNOT create a discharge summary -> 403
        ds_payload = {
            "patient_id": self.p1_id,
            "doctor_id": self.doc_id,
            "ward_name": "General Ward A",
            "admission_date": "2026-12-28",
            "discharge_date": "2027-01-02",
            "discharge_status": "improved",
            "admission_diagnosis": "Acute Gastroenteritis with Dehydration",
            "final_diagnosis": "Resolved Acute Gastroenteritis",
            "hospital_course": "Managed with IV Ringer Lactate, antiemetics, and oral rehydration.",
            "discharge_medicines": [
                {"name": "Pantoprazole 40mg", "dosage": "1-0-0", "duration": "7 days", "instructions": "Before breakfast"},
                {"name": "ORS Sachet", "dosage": "1L/day", "duration": "3 days", "instructions": "Small frequent sips"},
            ],
            "warning_signs": "High fever above 102F, persistent vomiting, blood in stool, or dizziness.",
            "follow_up_date": "2027-01-09",
            "follow_up_instructions": "Review in General Medicine OPD Room 101.",
        }
        self.assertEqual(
            self.client.post("/api/ipd-docs/discharge-summaries", headers=self.p1_hdr, json=ds_payload).status_code,
            403,
        )

        # 5) Invalid dates -> 422
        bad_dates = {**ds_payload, "discharge_date": "2026-12-20"}
        self.assertEqual(
            self.client.post("/api/ipd-docs/discharge-summaries", headers=self.doc_hdr, json=bad_dates).status_code,
            422,
        )

        # 6) Clinician creates summary -> 201 + patient reads + downloads PDF + other patient 403
        created = self.client.post("/api/ipd-docs/discharge-summaries", headers=self.doc_hdr, json=ds_payload)
        self.assertEqual(created.status_code, 201, created.text)
        sid = created.json()["id"]

        my_list = self.client.get("/api/ipd-docs/discharge-summaries/my", headers=self.p1_hdr)
        self.assertEqual(my_list.status_code, 200)
        self.assertEqual(len(my_list.json()), 1)

        self.assertEqual(
            self.client.get(f"/api/ipd-docs/discharge-summaries/{sid}/pdf", headers=self.p2_hdr).status_code,
            403,
        )
        spdf = self.client.get(f"/api/ipd-docs/discharge-summaries/{sid}/pdf", headers=self.p1_hdr)
        self.assertEqual(spdf.status_code, 200)
        self.assertEqual(spdf.headers.get("content-type"), "application/pdf")
        self.assertTrue(spdf.content.startswith(b"%PDF-"))


if __name__ == "__main__":
    unittest.main()
