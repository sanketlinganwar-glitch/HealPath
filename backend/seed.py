import logging
import os
import secrets
import json
import hashlib
from datetime import datetime, date, timedelta
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

logger = logging.getLogger("healpath.seed")

import backend.config as app_config
from backend.models import (
    Department, Doctor, User, Patient, Token, Appointment, OTSchedule, Message,
    EmergencyAuditLog, NotificationLog, Prescription, PrescriptionVerificationLog, Feedback, LabReport,
    BillingInvoice, HospitalExpense, HardwareDevice, CommandAlertState, HospitalWard, LabBooking, PharmacyToken, InsurancePreAuthRequest, Ambulance, AmbulanceDispatch
)
from backend.routers.beds import seed_default_wards
from backend.routers.labs import seed_default_lab_tests
from backend.routers.ambulance import seed_default_ambulances
from backend.auth import hash_password
from backend.routers.prescriptions import compute_prescription_signature_hash
from backend.services.finance_service import compute_invoice_totals, resolve_payment_state
from backend.services.report_analyzer import analyze_medical_report

DEPARTMENTS_DATA = [
    {"name": "General Medicine", "code": "G", "default_consult_min": 8},
    {"name": "Cardiology", "code": "C", "default_consult_min": 10},
    {"name": "Orthopedics", "code": "O", "default_consult_min": 9},
    {"name": "Pediatrics", "code": "P", "default_consult_min": 7},
    {"name": "ENT", "code": "E", "default_consult_min": 8},
]

DOCTORS_DATA = [
    # Featured Multispecialty Senior Consultants (Sanjeevan Multispecialty Hospital & Research Institute, Yavatmal)
    {"name": "Dr. Sunil M. Agrawal", "dept_code": "G", "specialization": "Chief Surgeon & Laparoscopy Specialist", "room": "Room 1 (Consultant Suite)", "status": "available", "duty_status": "available", "shift_start": "10:00", "shift_end": "14:00", "registration_number": "MMC 74218", "qualification": "M.B.B.S., M.S. (Gen Surgery)", "image_url": "/images/doctors/dr_sunil_agrawal.jpg"},
    {"name": "Dr. Vijay S. Kawalkar", "dept_code": "G", "specialization": "Senior Consultant Laparoscopic Surgeon", "room": "Room 2 (Surgical OPD)", "status": "available", "duty_status": "available", "shift_start": "11:00", "shift_end": "14:00", "registration_number": "MMC 65192", "qualification": "M.S. (Gen Surgery), FIAGES, FMAS", "image_url": "/images/doctors/dr_vijay_kawalkar.jpg"},
    {"name": "Dr. H. S. Bora", "dept_code": "G", "specialization": "Senior Consultant Physician & Critical Care", "room": "Room 3 (Medicine Wing)", "status": "available", "duty_status": "available", "shift_start": "10:30", "shift_end": "14:30", "registration_number": "MMC 58910", "qualification": "M.B.B.S., M.D. (Medicine)", "image_url": "/images/doctors/dr_hs_bora.jpg"},
    {"name": "Dr. Piyush Kalantri", "dept_code": "C", "specialization": "Interventional Cardiologist", "room": "Room 201 (Heart Wing)", "status": "available", "duty_status": "available", "shift_start": "10:00", "shift_end": "17:00", "registration_number": "MMC 71042", "qualification": "M.D. (Medicine), D.M. (Cardiology)", "image_url": "/images/doctors/dr_piyush_kalantri.jpg"},
    {"name": "Dr. Tushar Chhattani", "dept_code": "O", "specialization": "Joint Replacement & Orthopedic Surgeon", "room": "Room 301 (Ortho Wing)", "status": "available", "duty_status": "available", "shift_start": "09:30", "shift_end": "17:00", "registration_number": "MMC 64320", "qualification": "M.S. (Ortho), FIJR, FIAIS", "image_url": "/images/doctors/dr_tushar_chhattani.jpg"},
    {"name": "Dr. Sheetal S. Agrawal", "dept_code": "P", "specialization": "Obstetrics, Gynecology & Maternal Care", "room": "Room 5 (Women Clinic)", "status": "available", "duty_status": "available", "shift_start": "10:00", "shift_end": "15:00", "registration_number": "MMC 79331", "qualification": "M.B.B.S., M.D. (Obst & Gyn)", "image_url": "/images/doctors/dr_sheetal_agrawal.jpg"},

    # General Medicine, Surgery, Chest, GI, Nephrology & Urology
    {"name": "Dr. Vinay Pande", "dept_code": "G", "specialization": "Chest Physician & Pulmonary Care", "room": "Room 4 (Chest Clinic)", "status": "available", "duty_status": "available", "shift_start": "10:00", "shift_end": "14:00", "registration_number": "MMC 81290", "qualification": "M.B.B.S., TDD, PGDCE", "image_url": "/images/doctors/dr_vinay_pande.jpg"},
    {"name": "Dr. Amol Deshpande", "dept_code": "G", "specialization": "Laparoscopic & General Surgeon", "room": "Room 102 (Surgical Wing)", "status": "available", "duty_status": "available", "shift_start": "09:30", "shift_end": "16:00", "registration_number": "MMC 70215", "qualification": "M.S., D.N.B., F.M.A.S.", "image_url": "/images/doctors/dr_amol_deshpande.jpg"},
    {"name": "Dr. Rajendra Kadukar", "dept_code": "G", "specialization": "General & Minimally Invasive Surgeon", "room": "Room 103 (Surgical Wing)", "status": "off", "duty_status": "off_duty", "shift_start": "14:00", "shift_end": "20:00", "registration_number": "MMC 69410", "qualification": "M.B.B.S., M.S., F.M.A.S.", "image_url": "/images/doctors/dr_rajendra_kadukar.jpg"},
    {"name": "Dr. Durgesh Mahajan", "dept_code": "G", "specialization": "Consultant Physician & Diabetology", "room": "Room 104 (Medicine Wing)", "status": "available", "duty_status": "available", "shift_start": "09:00", "shift_end": "16:00", "registration_number": "MMC 73812", "qualification": "M.B.B.S., M.D. (Medicine)", "image_url": "/images/doctors/dr_durgesh_mahajan.jpg"},
    {"name": "Dr. Hitesh Dudhe", "dept_code": "G", "specialization": "Medical Gastroenterology & Endoscopy", "room": "Room 105 (GI Clinic)", "status": "available", "duty_status": "available", "shift_start": "11:00", "shift_end": "18:00", "registration_number": "MMC 84120", "qualification": "M.D., DrNB (Medical Gastroenterology)", "image_url": "/images/doctors/dr_hitesh_dudhe.jpg"},
    {"name": "Dr. Navin Chhattani", "dept_code": "G", "specialization": "Consultant Nephrologist & Kidney Care", "room": "Room 106 (Dialysis Wing)", "status": "off", "duty_status": "off_duty", "shift_start": "12:00", "shift_end": "18:00", "registration_number": "MMC 81904", "qualification": "D.N.B. (Med), D.N.B. (Nephrology)", "image_url": "/images/doctors/dr_navin_chhattani.jpg"},
    {"name": "Dr. Pramod Jethwani", "dept_code": "G", "specialization": "Consultant Urologist & Endo-Urology", "room": "Room 107 (Urology Clinic)", "status": "available", "duty_status": "available", "shift_start": "10:00", "shift_end": "17:00", "registration_number": "MMC 82715", "qualification": "D.N.B. (Gen Surg), DrNB (Urology)", "image_url": "/images/doctors/dr_pramod_jethwani.jpg"},

    # Cardiology & Critical Care Anesthesia
    {"name": "Dr. S. Mundhada", "dept_code": "C", "specialization": "Cardiac & Critical Care Anesthesiology", "room": "ICU / Cath Wing", "status": "available", "duty_status": "available", "shift_start": "09:00", "shift_end": "16:00", "registration_number": "MMC 61480", "qualification": "M.B.B.S., M.D. (Anesthesiology)", "image_url": "/images/doctors/dr_s_mundhada.jpg"},
    {"name": "Dr. Pradip Bhojne", "dept_code": "C", "specialization": "Intensive Care & Anesthesiology", "room": "ICU Wing", "status": "off", "duty_status": "off_duty", "shift_start": "13:00", "shift_end": "21:00", "registration_number": "MMC 75310", "qualification": "M.B.B.S., M.D. (Anesthesia)", "image_url": "/images/doctors/dr_pradip_bhojne.jpg"},
    {"name": "Dr. Gauri Bule", "dept_code": "C", "specialization": "Critical Care & Perioperative Anesthesia", "room": "OT Complex", "status": "available", "duty_status": "available", "shift_start": "08:30", "shift_end": "15:30", "registration_number": "MMC 77820", "qualification": "M.B.B.S., M.D. (Anesthesia)", "image_url": "/images/doctors/dr_gauri_bule.jpg"},

    # Orthopedics, Radiology & Diagnostic Lab Faculty
    {"name": "Dr. Chetan Singhania", "dept_code": "O", "specialization": "Orthopedic & Arthroscopy Surgeon", "room": "Room 302 (Ortho Wing)", "status": "off", "duty_status": "off_duty", "shift_start": "11:00", "shift_end": "19:00", "registration_number": "MMC 76540", "qualification": "M.S. (Orthopedics), FIJR, FIAS", "image_url": "/images/doctors/dr_chetan_singhania.jpg"},
    {"name": "Dr. Lalit Paldiwal", "dept_code": "O", "specialization": "MD Radiology & Sonography", "room": "Room 6 (Imaging Suite)", "status": "available", "duty_status": "available", "shift_start": "09:30", "shift_end": "13:30", "registration_number": "MMC 68904", "qualification": "M.B.B.S., M.D. (Radiodiagnosis)", "image_url": "/images/doctors/dr_lalit_paldiwal.jpg"},
    {"name": "Dr. Vijaya Kawalkar", "dept_code": "O", "specialization": "Clinical Pathology & Hematology", "room": "Central Pathology Lab", "status": "available", "duty_status": "available", "shift_start": "09:00", "shift_end": "17:00", "registration_number": "MMC 66210", "qualification": "M.B.B.S., M.D. (Pathology)", "image_url": "/images/doctors/dr_vijaya_kawalkar.jpg"},
    {"name": "Dr. Virendra Bubna", "dept_code": "O", "specialization": "Clinical Biochemistry & Lab Diagnostics", "room": "Diagnostics Wing", "status": "off", "duty_status": "off_duty", "shift_start": "10:00", "shift_end": "17:00", "registration_number": "MMC 63890", "qualification": "M.B.B.S., M.D. (Biochemistry)", "image_url": "/images/doctors/dr_virendra_bubna.jpg"},
    {"name": "Dr. Trupti Saraswat", "dept_code": "O", "specialization": "Clinical Pathology & Bacteriology", "room": "Central Pathology Lab", "status": "available", "duty_status": "available", "shift_start": "09:30", "shift_end": "16:30", "registration_number": "MMC 72115", "qualification": "M.B.B.S., D.P.B. (Pathology)", "image_url": "/images/doctors/dr_trupti_saraswat.jpg"},

    # Pediatrics & Women's Care
    {"name": "Dr. Anil Loya", "dept_code": "P", "specialization": "Senior Pediatrician & Child Care", "room": "Room 401 (Pediatric Wing)", "status": "available", "duty_status": "available", "shift_start": "09:00", "shift_end": "16:00", "registration_number": "MMC 64890", "qualification": "M.B.B.S., D.C.H. (Pediatrics)", "image_url": "/images/doctors/dr_anil_loya.jpg"},
    {"name": "Dr. Rekha Mundhada", "dept_code": "P", "specialization": "Obstetrics, Gynecology & Maternal Care", "room": "Room 402 (Women Clinic)", "status": "off", "duty_status": "off_duty", "shift_start": "12:00", "shift_end": "19:00", "registration_number": "MMC 67530", "qualification": "M.B.B.S., M.D. (Obst & Gyn)", "image_url": "/images/doctors/dr_rekha_mundhada.jpg"},

    # ENT, Ophthalmology & Dental Surgery
    {"name": "Dr. Ashish Potphode", "dept_code": "E", "specialization": "Consultant Ophthalmic Surgeon", "room": "Room 501 (Eye & ENT Wing)", "status": "available", "duty_status": "available", "shift_start": "10:00", "shift_end": "17:00", "registration_number": "MMC 74910", "qualification": "M.B.B.S., M.S. (Ophthalmology)", "image_url": "/images/doctors/dr_ashish_potphode.jpg"},
    {"name": "Dr. Kalyani Gandhi (Patil)", "dept_code": "E", "specialization": "Prosthodontist & Dental Implantologist", "room": "Room 502 (Dental Suite)", "status": "available", "duty_status": "available", "shift_start": "10:00", "shift_end": "18:00", "registration_number": "MDS 8812", "qualification": "B.D.S., M.D.S. (Prosthodontics)", "image_url": "/images/doctors/dr_kalyani_gandhi.jpg"},
    {"name": "Dr. Ankush M. Sune", "dept_code": "E", "specialization": "Dental & Maxillofacial Specialist", "room": "Room 503 (Dental Suite)", "status": "off", "duty_status": "off_duty", "shift_start": "13:00", "shift_end": "20:00", "registration_number": "MDS 9045", "qualification": "B.D.S., M.D.S.", "image_url": "/images/doctors/dr_ankush_sune.jpg"},
]

def _resolve_seed_user_auth(env_var: str, role_label: str, dev_default: str) -> tuple[str, bool]:
    """Return (password_hash, is_active) while refusing predictable demo passwords in production."""
    configured = (os.getenv(env_var) or "").strip()
    if app_config.is_production():
        if len(configured) >= 12:
            return hash_password(configured), True
        logger.critical(
            "[SECURITY] %s missing or <12 chars in ENV=production; seeded %s account locked (is_active=False).",
            env_var,
            role_label,
        )
        return hash_password(secrets.token_urlsafe(32)), False
    return hash_password(configured or dev_default), True


def seed_database(db: Session, force_reset: bool = False):
    """Idempotent initial database seed guarded against multi-worker concurrent races."""
    try:
        _seed_database_impl(db, force_reset=force_reset)
    except IntegrityError:
        db.rollback()
        if force_reset:
            raise
        logger.info("Database already seeded by concurrent worker; skipping duplicate seed.")


def _seed_database_impl(db: Session, force_reset: bool = False):
    """Seed initial data if empty or on force_reset (explicitly blocked in production)."""
    if force_reset:
        if app_config.is_production():
            raise RuntimeError("Destructive database reset via seed_database(force_reset=True) is blocked in production.")
        db.query(EmergencyAuditLog).delete()
        db.query(NotificationLog).delete()
        db.query(CommandAlertState).delete()
        db.query(HardwareDevice).delete()
        db.query(HospitalWard).delete()
        db.query(AmbulanceDispatch).delete()
        db.query(Ambulance).delete()
        db.query(InsurancePreAuthRequest).delete()
        db.query(LabBooking).delete()
        db.query(PharmacyToken).delete()
        db.query(BillingInvoice).delete()
        db.query(HospitalExpense).delete()
        db.query(LabReport).delete()
        db.query(PrescriptionVerificationLog).delete()
        db.query(Prescription).delete()
        db.query(Feedback).delete()
        db.query(Message).delete()
        db.query(Token).delete()
        db.query(Appointment).delete()
        db.query(OTSchedule).delete()
        db.query(Patient).delete()
        db.query(User).delete()
        db.query(Doctor).delete()
        db.query(Department).delete()
        db.commit()

    dept_count = db.query(Department).count()
    if dept_count > 0 and not force_reset:
        seed_default_wards(db)
        seed_default_lab_tests(db)
        seed_default_ambulances(db)
        return

    # 1. Departments
    dept_objs = {}
    for d in DEPARTMENTS_DATA:
        dept = Department(name=d["name"], code=d["code"], default_consult_min=d["default_consult_min"])
        db.add(dept)
        db.flush()
        dept_objs[d["code"]] = dept

    # 2. Doctors
    doc_objs = []
    for d in DOCTORS_DATA:
        doctor = Doctor(
            name=d["name"],
            department_id=dept_objs[d["dept_code"]].id,
            specialization=d["specialization"],
            room=d["room"],
            status=d["status"],
            duty_status=d.get("duty_status", "available"),
            shift_start=d.get("shift_start", "09:00"),
            shift_end=d.get("shift_end", "17:00"),
            break_start="13:00",
            break_end="14:00",
            registration_number=d.get("registration_number", "MMC 74218"),
            qualification=d.get("qualification", "MBBS, MD"),
            image_url=d.get("image_url")
        )
        db.add(doctor)
        db.flush()
        doc_objs.append(doctor)

    # 3. Users (admin, receptionist, doctors)
    admin_pwd_hash, admin_active = _resolve_seed_user_auth("SEED_ADMIN_PASSWORD", "admin", "admin123")
    reception_pwd_hash, reception_active = _resolve_seed_user_auth("SEED_RECEPTION_PASSWORD", "receptionist", "reception123")
    doc_pwd_hash, doc_active = _resolve_seed_user_auth("SEED_DOCTOR_PASSWORD", "doctor", "doctor123")

    admin_user = User(
        username="admin",
        password_hash=admin_pwd_hash,
        role="admin",
        name="Hospital Administrator",
        doctor_id=None,
        is_active=admin_active,
    )
    reception_user = User(
        username="reception",
        password_hash=reception_pwd_hash,
        role="receptionist",
        name="Sneha Patil (Reception)",
        doctor_id=None,
        is_active=reception_active,
    )
    db.add(admin_user)
    db.add(reception_user)

    for idx, doc in enumerate(doc_objs, start=1):
        doc_user = User(
            username=f"doctor{idx}",
            password_hash=doc_pwd_hash,
            role="doctor",
            name=doc.name,
            doctor_id=doc.id,
            is_active=doc_active,
        )
        db.add(doc_user)
    db.flush()

    # 4. Patients & Sample Tokens
    today = app_config.get_hospital_today()
    now = app_config.get_hospital_now()

    sample_patients_tokens = [
        # Completed tokens (General Medicine)
        {
            "name": "Aarav Deshmukh", "phone": "9823011111", "age": 45, "gender": "male",
            "dept_code": "G", "priority": "normal", "status": "completed", "symptoms": "Mild viral fever",
            "created_offset": -120, "called_offset": -105, "completed_offset": -95, "doctor_idx": 0
        },
        {
            "name": "Sunita Shinde", "phone": "9823022222", "age": 62, "gender": "female",
            "dept_code": "G", "priority": "senior", "status": "completed", "symptoms": "High blood pressure checkup",
            "created_offset": -100, "called_offset": -85, "completed_offset": -75, "doctor_idx": 0
        },
        # In progress (General Medicine)
        {
            "name": "Rohan Gupta", "phone": "9823033333", "age": 34, "gender": "male",
            "dept_code": "G", "priority": "normal", "status": "in_progress", "symptoms": "Chronic cough and fatigue",
            "created_offset": -50, "called_offset": -10, "completed_offset": None, "doctor_idx": 0
        },
        # Waiting (General Medicine)
        {
            "name": "Manish Kale", "phone": "9823044444", "age": 29, "gender": "male",
            "dept_code": "G", "priority": "emergency", "symptoms": "Severe acute abdominal cramps",
            "status": "waiting", "created_offset": -25, "called_offset": None, "completed_offset": None,
            "emergency_reason": "Acute excruciating abdominal pain and tachycardia",
            "emergency_flagged_by": "reception",
            "emergency_verified_by": "Dr. H. S. Bora"
        },
        {
            "name": "Lata Joshi", "phone": "9823055555", "age": 68, "gender": "female",
            "dept_code": "G", "priority": "senior", "symptoms": "Joint swelling and fever",
            "status": "waiting", "created_offset": -40, "called_offset": None, "completed_offset": None
        },
        {
            "name": "Vijay Rathi", "phone": "9823066666", "age": 42, "gender": "male",
            "dept_code": "G", "priority": "normal", "symptoms": "Headache and acidity",
            "status": "waiting", "created_offset": -30, "called_offset": None, "completed_offset": None
        },
        # Skipped (General Medicine)
        {
            "name": "Deepak More", "phone": "9823077777", "age": 51, "gender": "male",
            "dept_code": "G", "priority": "normal", "status": "skipped", "symptoms": "Routine wellness check",
            "created_offset": -90, "called_offset": None, "completed_offset": None
        },
        # Cardiology
        {
            "name": "Ramesh Pawar", "phone": "9876543210", "age": 58, "gender": "male",
            "dept_code": "C", "priority": "senior", "status": "completed", "symptoms": "Chest tightness on stairs",
            "created_offset": -110, "called_offset": -95, "completed_offset": -82, "doctor_idx": 3
        },
        {
            "name": "Ananya Sen", "phone": "9876543211", "age": 49, "gender": "female",
            "dept_code": "C", "priority": "normal", "status": "in_progress", "symptoms": "Palpitations and dizziness",
            "created_offset": -60, "called_offset": -15, "completed_offset": None, "doctor_idx": 3
        },
        {
            "name": "Dilip Kadam", "phone": "9876543212", "age": 67, "gender": "male",
            "dept_code": "C", "priority": "senior", "status": "waiting", "symptoms": "Shortness of breath",
            "created_offset": -35, "called_offset": None, "completed_offset": None
        },
        {
            "name": "Prateek Shah", "phone": "9876543213", "age": 38, "gender": "male",
            "dept_code": "C", "priority": "normal", "status": "waiting", "symptoms": "Post-exercise chest discomfort",
            "created_offset": -20, "called_offset": None, "completed_offset": None
        },
        # Orthopedics
        {
            "name": "Balkrishna Gite", "phone": "9811122233", "age": 60, "gender": "male",
            "dept_code": "O", "priority": "senior", "status": "in_progress", "symptoms": "Severe knee arthritis",
            "created_offset": -45, "called_offset": -8, "completed_offset": None, "doctor_idx": 4
        },
        {
            "name": "Kiran Salunkhe", "phone": "9811122234", "age": 28, "gender": "female",
            "dept_code": "O", "priority": "normal", "status": "waiting", "symptoms": "Ankle twist during jogging",
            "created_offset": -15, "called_offset": None, "completed_offset": None
        },
        # Pediatrics
        {
            "name": "Master Vihaan Shinde", "phone": "9822233344", "age": 6, "gender": "male",
            "dept_code": "P", "priority": "normal", "status": "waiting", "symptoms": "High fever and throat redness",
            "created_offset": -20, "called_offset": None, "completed_offset": None
        },
        # ENT
        {
            "name": "Shubhangi Tawade", "phone": "9833344455", "age": 31, "gender": "female",
            "dept_code": "E", "priority": "normal", "status": "waiting", "symptoms": "Ear ache and hearing block",
            "created_offset": -18, "called_offset": None, "completed_offset": None
        },
    ]

    dept_seq_counters = {code: 0 for code in dept_objs.keys()}
    rx_counter = 0
    patient_by_phone = {}
    token_by_phone = {}

    for item in sample_patients_tokens:
        patient = Patient(
            name=item["name"],
            phone=item["phone"],
            age=item["age"],
            gender=item["gender"],
            uhid=f"SH-445001-{item['phone'][-4:]}",
            blood_group="B+",
            allergies="None reported",
            created_at=now + timedelta(minutes=item["created_offset"])
        )
        db.add(patient)
        db.flush()
        patient_by_phone[item["phone"]] = patient

        dept = dept_objs[item["dept_code"]]
        dept_seq_counters[item["dept_code"]] += 1
        seq = dept_seq_counters[item["dept_code"]]
        token_num = f"{dept.code}-{seq:03d}"

        created_dt = now + timedelta(minutes=item["created_offset"])
        called_dt = now + timedelta(minutes=item["called_offset"]) if item["called_offset"] is not None else None
        completed_dt = now + timedelta(minutes=item["completed_offset"]) if item["completed_offset"] is not None else None
        doc_id = doc_objs[item["doctor_idx"]].id if "doctor_idx" in item else None

        token = Token(
            department_id=dept.id,
            doctor_id=doc_id,
            patient_id=patient.id,
            token_date=today,
            seq=seq,
            token_number=token_num,
            priority=item["priority"],
            status=item["status"],
            source="online" if seq % 2 == 1 else "walk_in",
            symptoms=item["symptoms"],
            sort_time=created_dt,
            created_at=created_dt,
            called_at=called_dt,
            completed_at=completed_dt,
            near_notified=False,
            secure_hash=secrets.token_hex(16),
            emergency_reason=item.get("emergency_reason"),
            emergency_flagged_by=item.get("emergency_flagged_by"),
            emergency_verified_by=item.get("emergency_verified_by"),
            emergency_flagged_at=created_dt if item.get("emergency_reason") else None
        )
        db.add(token)
        db.flush()
        token_by_phone[item["phone"]] = token

        if item.get("emergency_reason"):
            db.add(EmergencyAuditLog(
                token_id=token.id,
                action="verified",
                old_priority="normal",
                new_priority="emergency",
                staff_username="reception",
                staff_role="receptionist",
                reason=item["emergency_reason"],
                created_at=created_dt
            ))

        # Add initial system messages
        if item["status"] == "in_progress" and doc_id:
            assigned_doc = next(d for d in doc_objs if d.id == doc_id)
            db.add(Message(
                token_id=token.id,
                text=f"Please go to {assigned_doc.room}",
                kind="system",
                created_at=called_dt or now
            ))
        elif item["status"] == "completed":
            db.add(Message(
                token_id=token.id,
                text="Consultation completed. Take care!",
                kind="system",
                created_at=completed_dt or now
            ))
            # Seed sample prescription for completed consultation
            if doc_id:
                assigned_rx_doc = next(d for d in doc_objs if d.id == doc_id)
                doc_reg = assigned_rx_doc.registration_number or "MMC 74218"
                sample_meds = [
                    {"name": "Paracetamol", "dosage": "650mg", "frequency": "1-0-1", "duration": "3 days", "instructions": "After meals"},
                    {"name": "Cetirizine", "dosage": "10mg", "frequency": "0-0-1", "duration": "5 days", "instructions": "Before sleep"}
                ]
                rx_counter += 1
                rx_num = f"RX-2026-{rx_counter:04d}"
                v_tok = secrets.token_hex(16)
                signed_dt = (completed_dt or now).replace(microsecond=0)
                diag_str = "Viral Upper Respiratory Infection"
                notes_str = "Patient advised adequate rest and hydration. Monitor temperature."
                tests_str = "CBC if fever persists beyond 3 days"
                follow_up_dt = today + timedelta(days=5)
                sig_h = compute_prescription_signature_hash(
                    rx_number=rx_num,
                    doctor_name=assigned_rx_doc.name,
                    doc_reg=doc_reg,
                    patient_id=patient.id,
                    signed_at=signed_dt,
                    verification_token=v_tok,
                    doctor_id=doc_id,
                    diagnosis=diag_str,
                    medicines=sample_meds,
                    clinical_notes=notes_str,
                    tests_recommended=tests_str,
                    follow_up_date=follow_up_dt,
                )
                db.add(Prescription(
                    prescription_number=rx_num,
                    verification_token=v_tok,
                    token_id=token.id,
                    appointment_id=None,
                    doctor_id=doc_id,
                    patient_id=patient.id,
                    diagnosis=diag_str,
                    medicines=json.dumps(sample_meds),
                    clinical_notes=notes_str,
                    tests_recommended=tests_str,
                    follow_up_date=follow_up_dt,
                    is_signed=True,
                    signed_at=signed_dt,
                    signature_hash=sig_h,
                    created_at=signed_dt,
                    status="active"
                ))
                # Seed sample feedback
                db.add(Feedback(
                    token_id=token.id,
                    patient_id=patient.id,
                    department_id=dept.id,
                    doctor_id=doc_id,
                    rating=5,
                    wait_time_rating=4,
                    staff_rating=5,
                    comments="Doctor was very thorough and attentive. Excellent queue management!",
                    is_anonymous=False,
                    is_moderated=True,
                    created_at=completed_dt or now
                ))

    # 5. OT Schedule
    ot_items = [
        {"theatre": "OT-1 (Major)", "procedure": "Total Knee Replacement", "surgeon": "Dr. Tushar Chhattani", "start_h": 9, "end_h": 11, "status": "Completed"},
        {"theatre": "Cath Lab", "procedure": "Coronary Angioplasty", "surgeon": "Dr. Piyush Kalantri", "start_h": 11, "end_h": 13, "status": "In Progress"},
        {"theatre": "OT-2 (Minor)", "procedure": "Laparoscopic Procedure", "surgeon": "Dr. Sunil M. Agrawal", "start_h": 14, "end_h": 15, "status": "Scheduled"},
        {"theatre": "OT-3", "procedure": "Pediatric Care & Minor OT", "surgeon": "Dr. Anil Loya", "start_h": 16, "end_h": 17, "status": "Scheduled"},
    ]
    for ot in ot_items:
        st = datetime(today.year, today.month, today.day, ot["start_h"], 0, 0)
        et = datetime(today.year, today.month, today.day, ot["end_h"], 0, 0)
        db.add(OTSchedule(
            theatre=ot["theatre"],
            procedure=ot["procedure"],
            surgeon=ot["surgeon"],
            start_time=st,
            end_time=et,
            status=ot["status"]
        ))

    # 6. Appointments with unique codes
    appt_patients = [
        {"name": "Govind Narang", "phone": "9899011111", "age": 52, "gender": "male", "dept": "C", "hour": 11, "status": "booked", "doc_idx": 3},
        {"name": "Pooja Hegde", "phone": "9899022222", "age": 27, "gender": "female", "dept": "G", "hour": 12, "status": "checked_in", "doc_idx": 0},
        {"name": "Siddharth Roy", "phone": "9899033333", "age": 36, "gender": "male", "dept": "O", "hour": 14, "status": "booked", "doc_idx": 4},
        {"name": "Nandini Sen", "phone": "9899044444", "age": 64, "gender": "female", "dept": "E", "hour": 15, "status": "booked", "doc_idx": 23},
    ]
    for ap in appt_patients:
        p = Patient(name=ap["name"], phone=ap["phone"], age=ap["age"], gender=ap["gender"], created_at=now)
        db.add(p)
        db.flush()
        slot = datetime(today.year, today.month, today.day, ap["hour"], 30, 0)
        if ap["status"] == "booked" and slot <= now + timedelta(minutes=30):
            # Keep seeded upcoming demo bookings future-dated so the #16 missed-appointment scheduler preserves them
            slot = slot + timedelta(days=1)
        assigned_doc_id = doc_objs[ap["doc_idx"]].id if "doc_idx" in ap else None
        db.add(Appointment(
            patient_id=p.id,
            department_id=dept_objs[ap["dept"]].id,
            doctor_id=assigned_doc_id,
            slot_time=slot,
            status=ap["status"],
            appointment_code=f"APT-{dept_objs[ap['dept']].code}-{secrets.token_hex(3).upper()}",
            notes="Regular outpatient consultation",
            source="online",
            payment_status="free",
            created_at=now
        ))

    # 7. Sample Notification Logs
    db.add(NotificationLog(
        recipient_phone="9876543210",
        recipient_name="Ramesh Pawar",
        channel="whatsapp",
        event_type="token_created",
        message_body="Hello Ramesh, your token C-001 has been registered for Cardiology at HealPath.",
        status="simulated",
        reference_type="token",
        reference_id=1,
        created_at=now - timedelta(minutes=100)
    ))

    # 8. Sample Analyzed Lab Reports (CBC & Sugar for active Doctor Console + Health Wallet preview)
    sample_lab_seeds = [
        {
            "phone": "9823033333",  # Rohan Gupta (in_progress with doctor1)
            "title": "CBC & Blood Sugar (Fasting) Panel",
            "file_name": "rohan_cbc_sugar_report.txt",
            "raw_text": (
                "SANJEEVAN DIAGNOSTICS LAB REPORT\n"
                "Hemoglobin: 9.8 g/dL\n"
                "Total WBC Count: 13200 /uL\n"
                "Platelet Count: 135000 /uL\n"
                "Fasting Blood Sugar: 168 mg/dL\n"
                "HbA1c: 7.4 %\n"
            ),
            "created_offset": -35,
            "reviewed_doc": None,
            "doctor_notes": None,
        },
        {
            "phone": "9876543210",  # Ramesh Pawar (completed Cardiology + Patient Health Wallet sample)
            "title": "Cardiac Lipid & Blood Sugar Report",
            "file_name": "ramesh_lipid_sugar_report.txt",
            "raw_text": (
                "SANJEEVAN DIAGNOSTICS LAB REPORT\n"
                "Total Cholesterol: 238 mg/dL\n"
                "LDL Cholesterol: 148 mg/dL\n"
                "HDL Cholesterol: 36 mg/dL\n"
                "Triglycerides: 195 mg/dL\n"
                "Fasting Blood Sugar: 142 mg/dL\n"
                "HbA1c: 6.9 %\n"
            ),
            "created_offset": -90,
            "reviewed_doc": doc_objs[3],
            "doctor_notes": "Mild dyslipidemia and elevated HbA1c noted. Advised low-oil diet, daily morning walk, and repeat lipid check in 8 weeks.",
        },
    ]

    for seed_rep in sample_lab_seeds:
        pat = patient_by_phone.get(seed_rep["phone"])
        tok = token_by_phone.get(seed_rep["phone"])
        if not pat:
            continue
        parsed = analyze_medical_report(
            report_text=seed_rep["raw_text"],
            report_title=seed_rep["title"],
            use_ai=False,
        )
        rep_created = now + timedelta(minutes=seed_rep["created_offset"])
        rev_doc = seed_rep["reviewed_doc"]
        db.add(LabReport(
            patient_id=pat.id,
            token_id=tok.id if tok else None,
            report_title=parsed["report_title"],
            report_type=parsed["report_type"],
            file_name=seed_rep["file_name"],
            file_mime="text/plain",
            extracted_text=parsed["extracted_text"],
            extracted_parameters=json.dumps(parsed["parameters"], ensure_ascii=False),
            abnormal_count=parsed["abnormal_count"],
            flagged_for_doctor=parsed["flagged_for_doctor"],
            overall_urgency=parsed["overall_urgency"],
            summary_en=parsed["summary_en"],
            summary_hi=parsed["summary_hi"],
            summary_mr=parsed["summary_mr"],
            extraction_engine=parsed["extraction_engine"],
            reviewed_by_doctor_id=rev_doc.id if rev_doc else None,
            reviewed_by_doctor_name=rev_doc.name if rev_doc else None,
            doctor_notes=seed_rep["doctor_notes"],
            reviewed_at=(rep_created + timedelta(minutes=15)) if rev_doc else None,
            created_at=rep_created,
        ))

    # 9. Sample Revenue (Billing Invoices) & Hospital Expenses across last 6 days + today
    sample_invoices = [
        {
            "inv_no": "INV-2026-0001", "phone": "9876543210", "dept": "C",
            "category": "opd_consultation", "days_ago": 0, "discount": 0.0,
            "items": [
                {"description": "Cardiology Specialist OPD Consultation", "qty": 1, "unit_price": 700.0},
                {"description": "12-Lead Digital ECG Screening", "qty": 1, "unit_price": 450.0},
            ],
            "paid": 1150.0, "method": "upi", "notes": "Settled at Cardiology desk via PhonePe UPI",
        },
        {
            "inv_no": "INV-2026-0002", "phone": "9823033333", "dept": "G",
            "category": "diagnostics_lab", "days_ago": 0, "discount": 50.0,
            "items": [
                {"description": "General Medicine Consultation Fee", "qty": 1, "unit_price": 400.0},
                {"description": "CBC & Fasting Sugar Lab Panel", "qty": 1, "unit_price": 550.0},
            ],
            "paid": 500.0, "method": "cash", "notes": "OPD + Lab partial deposit; balance at discharge",
        },
        {
            "inv_no": "INV-2026-0003", "phone": "9823044444", "dept": "G",
            "category": "emergency", "days_ago": 0, "discount": 0.0,
            "items": [
                {"description": "Emergency Casualty Triage & IV Stabilization", "qty": 1, "unit_price": 1800.0},
                {"description": "Emergency Analgesics & Consumables", "qty": 1, "unit_price": 650.0},
            ],
            "paid": 0.0, "method": "pending", "notes": "Insurance / Attendant settlement pending",
        },
        {
            "inv_no": "INV-2026-0004", "phone": "9811122233", "dept": "O",
            "category": "procedure_ipd", "days_ago": 1, "discount": 200.0,
            "items": [
                {"description": "Orthopedic Knee Splint & Intra-Articular Care", "qty": 1, "unit_price": 2400.0},
                {"description": "Digital Bilateral Knee X-Ray", "qty": 1, "unit_price": 900.0},
            ],
            "paid": 3100.0, "method": "insurance",
            "insurance_provider": "Star Health Allied Insurance", "insurance_claim_id": "CLM-SH-88412",
            "notes": "Cashless pre-auth approved",
        },
        {
            "inv_no": "INV-2026-0005", "phone": "9876543211", "dept": "C",
            "category": "diagnostics_lab", "days_ago": 2, "discount": 0.0,
            "items": [
                {"description": "2D Echocardiography & Doppler", "qty": 1, "unit_price": 2200.0},
                {"description": "Lipid Profile", "qty": 1, "unit_price": 600.0},
            ],
            "paid": 2800.0, "method": "card", "notes": "HDFC Debit Card terminal #2",
        },
        {
            "inv_no": "INV-2026-0006", "phone": "9822233344", "dept": "P",
            "category": "pharmacy", "days_ago": 4, "discount": 0.0,
            "items": [
                {"description": "Pediatric OPD Consultation", "qty": 1, "unit_price": 500.0},
                {"description": "Nebulization & Pediatric Syrups", "qty": 1, "unit_price": 420.0},
            ],
            "paid": 920.0, "method": "upi", "notes": "Paid at Pediatric counter",
        },
        {
            "inv_no": "INV-2026-0007", "phone": "9833344455", "dept": "E",
            "category": "opd_consultation", "days_ago": 5, "discount": 0.0,
            "items": [
                {"description": "ENT Consultation + Oto-Endoscopy", "qty": 1, "unit_price": 1150.0},
            ],
            "paid": 1150.0, "method": "cash", "notes": "Cash receipt issued",
        },
    ]

    for s_inv in sample_invoices:
        pat = patient_by_phone.get(s_inv["phone"])
        tok = token_by_phone.get(s_inv["phone"])
        if not pat:
            continue
        dept_obj = dept_objs[s_inv["dept"]]
        norm_items, subtotal, disc, tax, total = compute_invoice_totals(
            s_inv["items"], discount_amount=s_inv["discount"], tax_amount=0.0
        )
        paid_amt, pay_st, pay_m = resolve_payment_state(total, s_inv["paid"], s_inv["method"])
        created_dt = now - timedelta(days=s_inv["days_ago"], hours=2)
        db.add(BillingInvoice(
            invoice_number=s_inv["inv_no"],
            patient_id=pat.id,
            token_id=tok.id if tok else None,
            department_id=dept_obj.id,
            category=s_inv["category"],
            items_json=json.dumps(norm_items),
            subtotal=subtotal,
            discount_amount=disc,
            tax_amount=tax,
            total_amount=total,
            paid_amount=paid_amt,
            payment_method=pay_m,
            payment_status=pay_st,
            insurance_provider=s_inv.get("insurance_provider"),
            insurance_claim_id=s_inv.get("insurance_claim_id"),
            notes=s_inv["notes"],
            collected_by_username="reception" if paid_amt > 0 else None,
            paid_at=created_dt if paid_amt > 0 else None,
            created_at=created_dt,
        ))

    sample_expenses = [
        {
            "exp_no": "EXP-2026-0001", "title": "On-Duty Nursing & Technician Shift Payout",
            "category": "staff_payroll", "dept": "G", "vendor": "Sanjeevan Staff Payroll",
            "amount": 2400.0, "method": "bank_transfer", "status": "paid", "days_ago": 0,
            "notes": "Daily casualty & OPD support staffing allocation",
        },
        {
            "exp_no": "EXP-2026-0002", "title": "CBC Analyzer Reagent & EDTA Vial Batch",
            "category": "medical_supplies", "dept": "G", "vendor": "Vidarbha MedTech Distributors",
            "amount": 1350.0, "method": "upi", "status": "paid", "days_ago": 1,
            "notes": "Pathology lab weekly consumables",
        },
        {
            "exp_no": "EXP-2026-0003", "title": "Pharmacy Antibiotics & Antipyretics Restock",
            "category": "pharmacy_restock", "dept": "P", "vendor": "Nagpur Pharma Depot",
            "amount": 1850.0, "method": "bank_transfer", "status": "paid", "days_ago": 2,
            "notes": "Batch refill for pediatric & general pharmacy",
        },
        {
            "exp_no": "EXP-2026-0004", "title": "Cath Lab & OT DG Backup Diesel Refill",
            "category": "utilities_power", "dept": "C", "vendor": "Yavatmal Fuel & Energy",
            "amount": 950.0, "method": "cash", "status": "paid", "days_ago": 3,
            "notes": "24/7 uninterrupted ICU power reserve",
        },
        {
            "exp_no": "EXP-2026-0005", "title": "Medical Oxygen Cylinder Refill & Ambulance Fuel",
            "category": "ambulance_ops", "dept": None, "vendor": "Mahalaxmi Industrial Gases",
            "amount": 800.0, "method": "upi", "status": "approved", "days_ago": 4,
            "notes": "Pending final transporter sign-off",
        },
    ]

    for s_exp in sample_expenses:
        dept_obj = dept_objs[s_exp["dept"]] if s_exp["dept"] else None
        inc_date = today - timedelta(days=s_exp["days_ago"])
        db.add(HospitalExpense(
            expense_number=s_exp["exp_no"],
            title=s_exp["title"],
            category=s_exp["category"],
            department_id=dept_obj.id if dept_obj else None,
            vendor_name=s_exp["vendor"],
            amount=s_exp["amount"],
            payment_method=s_exp["method"],
            status=s_exp["status"],
            incurred_date=inc_date,
            notes=s_exp["notes"],
            recorded_by_username="admin",
            created_at=now - timedelta(days=s_exp["days_ago"]),
        ))

    # 10. Cabin LED Hardware Units (101-104 Online, 105 Stale Heartbeat for Command Center Monitor)
    hw_seeds = [
        {"device_id": "DISP-CABIN-101", "cabin_id": "101", "dept": "G", "offset_sec": -15, "status": "online", "ip": "192.168.1.101"},
        {"device_id": "DISP-CABIN-102", "cabin_id": "102", "dept": "P", "offset_sec": -20, "status": "online", "ip": "192.168.1.102"},
        {"device_id": "DISP-CABIN-103", "cabin_id": "103", "dept": "O", "offset_sec": -18, "status": "online", "ip": "192.168.1.103"},
        {"device_id": "DISP-CABIN-104", "cabin_id": "104", "dept": "E", "offset_sec": -10, "status": "online", "ip": "192.168.1.104"},
        {"device_id": "DISP-CABIN-105", "cabin_id": "105", "dept": "C", "offset_sec": -320, "status": "offline", "ip": "192.168.1.105"},
    ]
    for hw in hw_seeds:
        db.add(HardwareDevice(
            device_id=hw["device_id"],
            cabin_id=hw["cabin_id"],
            department_id=dept_objs[hw["dept"]].id,
            device_type="led_7segment",
            status=hw["status"],
            last_heartbeat=now + timedelta(seconds=hw["offset_sec"]),
            firmware_version="v1.1.0",
            ip_address=hw["ip"],
        ))

    db.commit()
    seed_default_wards(db)
    seed_default_lab_tests(db)
    seed_default_ambulances(db)
