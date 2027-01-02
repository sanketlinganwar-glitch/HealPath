"""Unit & API tests for ABDM/ABHA validation and HL7 FHIR R4 prescription export."""
from __future__ import annotations

import os
import tempfile
import unittest
from datetime import datetime

# Isolate import-time init_db() away from backend/queuecare.db before importing backend.main.
_IMPORT_TMPDIR = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ.setdefault("DATABASE_URL", f"sqlite:///{os.path.join(_IMPORT_TMPDIR.name, 'import_isolated.db').replace(os.sep, '/')}")

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.auth import create_access_token
from backend.db import Base, get_db, migrate_db
from backend.main import app
from backend.models import Department, Doctor, Patient, Prescription
from backend.services.abdm_fhir import (
    build_fhir_prescription_bundle,
    normalize_abha_address,
    normalize_abha_number,
)


class TestAbdmHelpers(unittest.TestCase):
    def test_normalize_abha_number_valid(self) -> None:
        self.assertEqual(normalize_abha_number("91123456789012"), "91-1234-5678-9012")
        self.assertEqual(normalize_abha_number("91-1234-5678-9012"), "91-1234-5678-9012")
        self.assertEqual(normalize_abha_number("91 1234 5678 9012"), "91-1234-5678-9012")
        self.assertIsNone(normalize_abha_number(""))
        self.assertIsNone(normalize_abha_number("   "))
        self.assertIsNone(normalize_abha_number(None))

    def test_normalize_abha_number_invalid(self) -> None:
        for bad in ("12345", "91-1234-5678-90123", "91-ABCD-5678-9012", "91.1234.5678.9012"):
            with self.assertRaises(ValueError):
                normalize_abha_number(bad)

    def test_normalize_abha_address_valid(self) -> None:
        self.assertEqual(normalize_abha_address("Sanket@ABDM"), "sanket@abdm")
        self.assertEqual(normalize_abha_address("sanket.yavatmal_01@sbx"), "sanket.yavatmal_01@sbx")
        self.assertIsNone(normalize_abha_address(""))
        self.assertIsNone(normalize_abha_address(None))

    def test_normalize_abha_address_invalid(self) -> None:
        for bad in ("sanket@gmail.com", "ab@abdm", "@sbx", "bad handle@abdm"):
            with self.assertRaises(ValueError):
                normalize_abha_address(bad)

    def test_build_fhir_prescription_bundle(self) -> None:
        rx = {
            "id": 7,
            "prescription_number": "RX-2027-0007",
            "patient": {
                "id": 1,
                "name": "Asha Patil",
                "phone": "9800000001",
                "gender": "female",
                "uhid": "SH-445001-0001",
                "blood_group": "O+",
                "abha_number": "91-1234-5678-9012",
                "abha_address": "asha.patil@sbx",
            },
            "doctor_name": "Dr. S. Mundhada",
            "doctor_qualification": "MBBS, MD, DM",
            "doctor_registration": "MMC 74218",
            "diagnosis": "Mild Hypertension",
            "medicines": [
                {"name": "Telmisartan 40mg", "dosage": "1 tab", "frequency": "OD", "duration": "30 days"},
                {"name": "Amlodipine 5mg", "dosage": "1 tab", "frequency": "HS", "duration": "15 days"},
            ],
            "clinical_notes": "Low sodium diet.",
            "follow_up_date": "2027-02-01",
            "created_at": "2027-01-02T10:30:00",
        }
        bundle = build_fhir_prescription_bundle(rx)
        self.assertEqual(bundle["resourceType"], "Bundle")
        self.assertEqual(bundle["type"], "document")
        rtypes = [e["resource"]["resourceType"] for e in bundle["entry"]]
        self.assertEqual(rtypes[0], "Composition")
        self.assertIn("Patient", rtypes)
        self.assertIn("Practitioner", rtypes)
        self.assertIn("Organization", rtypes)
        self.assertIn("Condition", rtypes)
        self.assertEqual(rtypes.count("MedicationRequest"), 2)

        patient_res = next(e["resource"] for e in bundle["entry"] if e["resource"]["resourceType"] == "Patient")
        id_values = {i["system"]: i["value"] for i in patient_res["identifier"]}
        self.assertEqual(id_values["https://healpath.sanjeevan.local/uhid"], "SH-445001-0001")
        self.assertEqual(id_values["https://healthid.ndhm.gov.in"], "91-1234-5678-9012")
        self.assertEqual(id_values["https://healthid.ndhm.gov.in/address"], "asha.patil@sbx")


class TestAbdmEndpoints(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        db_path = os.path.join(self.tmpdir.name, "test_abdm.db")
        self.engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
        Base.metadata.create_all(bind=self.engine)
        migrate_db(self.engine)
        self.Session = sessionmaker(bind=self.engine, autoflush=False, autocommit=False)

        db = self.Session()
        try:
            dept = Department(name="Cardiology", code="C", default_consult_min=15)
            db.add(dept)
            db.flush()
            doc = Doctor(
                name="Dr. S. Mundhada",
                department_id=dept.id,
                specialization="Cardiology",
                room="Room 201",
                qualification="MBBS, MD, DM",
                registration_number="MMC 74218",
            )
            p1 = Patient(name="Asha Patil", phone="9876543210", age=42, gender="female", uhid="SH-445001-0001")
            p2 = Patient(name="Other Patient", phone="9876543211", age=30, gender="male", uhid="SH-445001-0002")
            db.add_all([doc, p1, p2])
            db.flush()
            rx = Prescription(
                prescription_number="RX-TEST-0001",
                patient_id=p1.id,
                doctor_id=doc.id,
                diagnosis="Essential Hypertension",
                medicines='[{"name":"Telmisartan 40mg","dosage":"1-0-0","duration":"30 days"}]',
                created_at=datetime(2027, 1, 2, 10, 0, 0),
            )
            db.add(rx)
            db.commit()
            self.p1_id, self.p2_id, self.rx_id = p1.id, p2.id, rx.id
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

        self.p1_headers = {
            "Authorization": f"Bearer {create_access_token({'sub': f'patient:{self.p1_id}', 'role': 'patient', 'token_type': 'patient', 'patient_id': self.p1_id, 'phone': '9876543210', 'sv': 1})}"
        }
        self.p2_headers = {
            "Authorization": f"Bearer {create_access_token({'sub': f'patient:{self.p2_id}', 'role': 'patient', 'token_type': 'patient', 'patient_id': self.p2_id, 'phone': '9876543211', 'sv': 1})}"
        }

    def tearDown(self) -> None:
        app.dependency_overrides.clear()
        self.engine.dispose()
        self.tmpdir.cleanup()

    def test_profile_abha_validation_and_fhir_authz(self) -> None:
        # Invalid ABHA rejected with 422
        r_bad = self.client.put(
            "/api/patient/profile",
            headers=self.p1_headers,
            json={"abha_number": "1234", "abha_address": "foo@gmail.com"},
        )
        self.assertEqual(r_bad.status_code, 422)

        # Valid optional ABHA persists & normalizes
        r_ok = self.client.put(
            "/api/patient/profile",
            headers=self.p1_headers,
            json={"abha_number": "91123456789012", "abha_address": "Asha.Patil@SBX"},
        )
        self.assertEqual(r_ok.status_code, 200, r_ok.text)
        body = r_ok.json()
        self.assertEqual(body["abha_number"], "91-1234-5678-9012")
        self.assertEqual(body["abha_address"], "asha.patil@sbx")

        # Unauthenticated FHIR export -> 401
        r_unauth = self.client.get(f"/api/prescriptions/{self.rx_id}/fhir")
        self.assertEqual(r_unauth.status_code, 401)

        # Other patient -> 403
        r_forbid = self.client.get(f"/api/prescriptions/{self.rx_id}/fhir", headers=self.p2_headers)
        self.assertEqual(r_forbid.status_code, 403)

        # Owning patient -> 200 application/fhir+json with ABHA identifiers
        r_fhir = self.client.get(f"/api/prescriptions/{self.rx_id}/fhir", headers=self.p1_headers)
        self.assertEqual(r_fhir.status_code, 200, r_fhir.text)
        self.assertIn("application/fhir+json", r_fhir.headers.get("content-type", ""))
        bundle = r_fhir.json()
        self.assertEqual(bundle["resourceType"], "Bundle")
        patient_res = next(e["resource"] for e in bundle["entry"] if e["resource"]["resourceType"] == "Patient")
        self.assertIn("91-1234-5678-9012", [i["value"] for i in patient_res["identifier"]])
        self.assertIn("asha.patil@sbx", [i["value"] for i in patient_res["identifier"]])

        # Clearing ABHA with empty strings sets None cleanly
        r_clear = self.client.put(
            "/api/patient/profile",
            headers=self.p1_headers,
            json={"abha_number": "", "abha_address": ""},
        )
        self.assertEqual(r_clear.status_code, 200)
        self.assertIsNone(r_clear.json()["abha_number"])
        self.assertIsNone(r_clear.json()["abha_address"])


if __name__ == "__main__":
    unittest.main()
