from datetime import datetime, date
from sqlalchemy import (
    Column, Integer, Numeric, String, Text, Boolean, DateTime, Date, ForeignKey, UniqueConstraint, Index, text
)
from sqlalchemy.orm import relationship
from backend.config import get_hospital_now, get_hospital_today
from backend.db import Base

class Department(Base):
    __tablename__ = "departments"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), unique=True, nullable=False)
    code = Column(String(5), unique=True, nullable=False)
    default_consult_min = Column(Integer, default=8, nullable=False)

    doctors = relationship("Doctor", back_populates="department")
    tokens = relationship("Token", back_populates="department")
    appointments = relationship("Appointment", back_populates="department")
    feedbacks = relationship("Feedback", back_populates="department")


class Doctor(Base):
    __tablename__ = "doctors"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=False)
    specialization = Column(String(100), nullable=False)
    room = Column(String(50), nullable=False)
    status = Column(String(20), default="available", nullable=False)  # "available" | "off"
    
    # Doctor Availability & Duty Roster
    shift_start = Column(String(10), default="09:00", nullable=False)
    shift_end = Column(String(10), default="17:00", nullable=False)
    break_start = Column(String(10), default="13:00", nullable=False)
    break_end = Column(String(10), default="14:00", nullable=False)
    duty_status = Column(String(20), default="available", nullable=False)  # "available" | "busy" | "on_break" | "off_duty"
    registration_number = Column(String(50), nullable=True, default="MMC-2015/08/4120")
    qualification = Column(String(100), nullable=True, default="MBBS, MD")
    image_url = Column(String(255), nullable=True, default=None)
    consultation_fee = Column(Numeric(12, 2, asdecimal=False), nullable=True, default=500.0)

    department = relationship("Department", back_populates="doctors")
    tokens = relationship("Token", back_populates="doctor")
    user = relationship("User", back_populates="doctor", uselist=False)
    appointments = relationship("Appointment", back_populates="doctor")
    prescriptions = relationship("Prescription", back_populates="doctor")
    feedbacks = relationship("Feedback", back_populates="doctor")


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(20), nullable=False)  # "admin" | "receptionist" | "doctor"
    name = Column(String(100), nullable=False)
    doctor_id = Column(Integer, ForeignKey("doctors.id"), nullable=True)
    session_version = Column(Integer, default=1, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)

    doctor = relationship("Doctor", back_populates="user")


class Patient(Base):
    __tablename__ = "patients"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    phone = Column(String(20), nullable=False, index=True)
    email = Column(String(120), nullable=True, index=True)
    age = Column(Integer, nullable=False)
    gender = Column(String(20), nullable=False)  # "male" | "female" | "other"
    uhid = Column(String(30), unique=True, index=True, nullable=True)  # e.g. "SH-445001-0042"
    abha_number = Column(String(20), nullable=True)  # Optional ABDM 14-digit XX-XXXX-XXXX-XXXX (self-declared)
    abha_address = Column(String(80), nullable=True)  # Optional PHR handle e.g. name@abdm or name@sbx
    blood_group = Column(String(10), nullable=True)
    allergies = Column(String(200), nullable=True)
    medical_history = Column(Text, nullable=True)
    whatsapp_consent = Column(Boolean, default=True, nullable=False)
    opted_out_at = Column(DateTime, nullable=True)
    session_version = Column(Integer, default=1, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    tokens = relationship("Token", back_populates="patient")
    appointments = relationship("Appointment", back_populates="patient")
    prescriptions = relationship("Prescription", back_populates="patient")
    feedbacks = relationship("Feedback", back_populates="patient")
    lab_reports = relationship("LabReport", back_populates="patient", order_by="LabReport.created_at.desc()")
    billing_invoices = relationship("BillingInvoice", back_populates="patient", order_by="BillingInvoice.created_at.desc()")
    family_members = relationship("FamilyMember", back_populates="owner_patient", order_by="FamilyMember.created_at.asc()")
    medicine_reminders = relationship("MedicineReminder", back_populates="patient", order_by="MedicineReminder.created_at.desc()")


class FamilyMember(Base):
    __tablename__ = "family_members"

    id = Column(Integer, primary_key=True, index=True)
    owner_patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    relation = Column(String(30), nullable=False)  # "spouse" | "child" | "parent" | "sibling" | "other"
    age = Column(Integer, nullable=False)
    gender = Column(String(20), nullable=False)  # "male" | "female" | "other"
    uhid = Column(String(30), unique=True, index=True, nullable=True)  # e.g. "SH-445001-F0001"
    blood_group = Column(String(10), nullable=True)
    allergies = Column(String(200), nullable=True)
    medical_history = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    owner_patient = relationship("Patient", back_populates="family_members")
    appointments = relationship("Appointment", back_populates="family_member")


class Token(Base):
    __tablename__ = "tokens"

    id = Column(Integer, primary_key=True, index=True)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=False)
    doctor_id = Column(Integer, ForeignKey("doctors.id"), nullable=True)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False)
    token_date = Column(Date, default=get_hospital_today, nullable=False)
    seq = Column(Integer, nullable=False)
    token_number = Column(String(20), nullable=False)  # e.g. "C-012"
    priority = Column(String(20), default="normal", nullable=False)  # "normal" | "senior" | "emergency"
    status = Column(String(20), default="waiting", nullable=False)  # "waiting" | "in_progress" | "completed" | "skipped"
    source = Column(String(20), default="online", nullable=False)  # "online" | "walk_in" | "appointment"
    symptoms = Column(String(300), nullable=True)
    sort_time = Column(DateTime, default=get_hospital_now, nullable=False)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)
    called_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    appointment_id = Column(Integer, ForeignKey("appointments.id"), nullable=True)
    near_notified = Column(Boolean, default=False, nullable=False)

    # Secure QR Token identifier
    secure_hash = Column(String(64), unique=True, index=True, nullable=True)

    # Controlled Emergency Priority Workflow
    emergency_reason = Column(String(300), nullable=True)
    emergency_flagged_by = Column(String(100), nullable=True)
    emergency_verified_by = Column(String(100), nullable=True)
    emergency_flagged_at = Column(DateTime, nullable=True)

    # Offline / network resilience idempotency key
    idempotency_key = Column(String(64), nullable=True, index=True)

    __table_args__ = (
        UniqueConstraint("department_id", "token_date", "seq", name="uq_dept_date_seq"),
        Index("ix_tokens_dept_status", "department_id", "status"),
        Index("ix_tokens_dept_date", "department_id", "token_date"),
    )

    department = relationship("Department", back_populates="tokens")
    doctor = relationship("Doctor", back_populates="tokens")
    patient = relationship("Patient", back_populates="tokens")
    appointment = relationship("Appointment", back_populates="tokens")
    messages = relationship("Message", back_populates="token", cascade="all, delete-orphan")
    prescriptions = relationship("Prescription", back_populates="token")
    feedback = relationship("Feedback", back_populates="token", uselist=False)
    emergency_audit_logs = relationship("EmergencyAuditLog", back_populates="token", cascade="all, delete-orphan")


class Appointment(Base):
    __tablename__ = "appointments"

    id = Column(Integer, primary_key=True, index=True)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=True)  # Nullable solely during short-lived TTL 'held' reservations
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=False)
    doctor_id = Column(Integer, ForeignKey("doctors.id"), nullable=True)
    slot_time = Column(DateTime, nullable=False)
    status = Column(String(20), default="booked", nullable=False)  # "booked" | "checked_in" | "cancelled" | "missed"
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    # Unique appointment code & tracking
    appointment_code = Column(String(30), unique=True, index=True, nullable=True)
    notes = Column(String(300), nullable=True)
    source = Column(String(20), default="online", nullable=False)
    payment_status = Column(String(20), default="free", nullable=False)
    cancellation_reason = Column(String(200), nullable=True)
    idempotency_key = Column(String(64), nullable=True, index=True)
    # #16 Slot Hold TTL reservation fields
    hold_expires_at = Column(DateTime, nullable=True, index=True)
    hold_token = Column(String(64), unique=True, index=True, nullable=True)
    # #28 Razorpay Online Payment Gateway fields
    razorpay_order_id = Column(String(80), nullable=True, index=True)
    razorpay_payment_id = Column(String(80), nullable=True, index=True)
    payment_amount = Column(Numeric(12, 2, asdecimal=False), nullable=True)
    paid_at = Column(DateTime, nullable=True)
    # Family / Dependent Profile link (NULL means appointment is for primary account holder / Self)
    family_member_id = Column(Integer, ForeignKey("family_members.id"), nullable=True, index=True)

    __table_args__ = (
        Index("ix_appointments_doctor_slot", "doctor_id", "slot_time"),
        Index(
            "uq_active_doctor_slot",
            "doctor_id",
            "slot_time",
            unique=True,
            sqlite_where=text("doctor_id IS NOT NULL AND status IN ('booked', 'checked_in')"),
            postgresql_where=text("doctor_id IS NOT NULL AND status IN ('booked', 'checked_in')"),
        ),
    )

    patient = relationship("Patient", back_populates="appointments")
    family_member = relationship("FamilyMember", back_populates="appointments")
    department = relationship("Department", back_populates="appointments")
    doctor = relationship("Doctor", back_populates="appointments")
    tokens = relationship("Token", back_populates="appointment")
    prescriptions = relationship("Prescription", back_populates="appointment")


class OTSchedule(Base):
    __tablename__ = "ot_schedule"

    id = Column(Integer, primary_key=True, index=True)
    theatre = Column(String(50), nullable=False)
    procedure = Column(String(150), nullable=False)
    surgeon = Column(String(100), nullable=False)
    start_time = Column(DateTime, nullable=False)
    end_time = Column(DateTime, nullable=False)
    status = Column(String(30), default="Scheduled", nullable=False)


class Message(Base):
    __tablename__ = "messages"

    id = Column(Integer, primary_key=True, index=True)
    token_id = Column(Integer, ForeignKey("tokens.id"), nullable=False, index=True)
    text = Column(Text, nullable=False)
    kind = Column(String(20), default="system", nullable=False)  # "system" | "staff"
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    token = relationship("Token", back_populates="messages")


class EmergencyAuditLog(Base):
    __tablename__ = "emergency_audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    token_id = Column(Integer, ForeignKey("tokens.id"), nullable=False, index=True)
    action = Column(String(50), nullable=False)  # "flagged" | "verified" | "cancelled" | "priority_changed"
    old_priority = Column(String(20), nullable=False)
    new_priority = Column(String(20), nullable=False)
    staff_username = Column(String(50), nullable=False)
    staff_role = Column(String(20), nullable=False)
    reason = Column(Text, nullable=False)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    token = relationship("Token", back_populates="emergency_audit_logs")


class NotificationLog(Base):
    __tablename__ = "notification_logs"

    id = Column(Integer, primary_key=True, index=True)
    recipient_phone = Column(String(20), nullable=False, index=True)
    recipient_name = Column(String(100), nullable=False)
    channel = Column(String(20), nullable=False)  # "whatsapp" | "sms"
    event_type = Column(String(50), nullable=False)  # "token_created", "turn_approaching", "appointment_booked", etc.
    message_body = Column(Text, nullable=False)
    status = Column(String(20), default="simulated", nullable=False)  # "simulated" | "sent" | "failed" | "pending"
    reference_type = Column(String(20), nullable=True)  # "token" | "appointment"
    reference_id = Column(Integer, nullable=True)
    error_detail = Column(Text, nullable=True)
    meta_message_id = Column(String(100), nullable=True, index=True)
    delivery_status = Column(String(30), default="sent", nullable=False)  # "simulated" | "sent" | "delivered" | "read" | "failed"
    delivered_at = Column(DateTime, nullable=True)
    read_at = Column(DateTime, nullable=True)
    is_opted_out = Column(Boolean, default=False, nullable=False)
    language = Column(String(10), default="en", nullable=False)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)


class HardwareDevice(Base):
    __tablename__ = "hardware_devices"

    id = Column(Integer, primary_key=True, index=True)
    device_id = Column(String(50), unique=True, index=True, nullable=False)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=True)
    cabin_id = Column(String(30), nullable=True)
    device_type = Column(String(50), default="led_7segment", nullable=False)
    status = Column(String(20), default="online", nullable=False)  # "online" | "offline"
    last_heartbeat = Column(DateTime, default=get_hospital_now, nullable=False)
    firmware_version = Column(String(20), default="v1.0.0", nullable=False)
    ip_address = Column(String(50), nullable=True)


class Prescription(Base):
    __tablename__ = "prescriptions"

    id = Column(Integer, primary_key=True, index=True)
    prescription_number = Column(String(30), unique=True, index=True, nullable=True)  # e.g. "RX-2026-0004"
    verification_token = Column(String(64), unique=True, index=True, nullable=True)
    token_id = Column(Integer, ForeignKey("tokens.id"), nullable=True, index=True)
    appointment_id = Column(Integer, ForeignKey("appointments.id"), nullable=True, index=True)
    doctor_id = Column(Integer, ForeignKey("doctors.id"), nullable=False)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False)
    diagnosis = Column(Text, nullable=False)
    medicines = Column(Text, nullable=False)  # JSON-encoded array of {name, dosage, frequency, duration, instructions}
    clinical_notes = Column(Text, nullable=True)
    tests_recommended = Column(Text, nullable=True)
    follow_up_date = Column(Date, nullable=True)
    is_signed = Column(Boolean, default=True, nullable=False)
    signed_at = Column(DateTime, default=get_hospital_now, nullable=False)
    signature_hash = Column(String(64), nullable=True)
    status = Column(String(20), default="active", nullable=False)  # "active" | "dispensed" | "archived"
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    doctor = relationship("Doctor", back_populates="prescriptions")
    patient = relationship("Patient", back_populates="prescriptions")
    token = relationship("Token", back_populates="prescriptions")
    appointment = relationship("Appointment", back_populates="prescriptions")
    verification_logs = relationship("PrescriptionVerificationLog", back_populates="prescription", cascade="all, delete-orphan")


class PrescriptionVerificationLog(Base):
    __tablename__ = "prescription_verification_logs"

    id = Column(Integer, primary_key=True, index=True)
    prescription_id = Column(Integer, ForeignKey("prescriptions.id"), nullable=False, index=True)
    verification_token = Column(String(64), nullable=False)
    ip_address = Column(String(50), nullable=True)
    user_agent = Column(String(200), nullable=True)
    status = Column(String(20), default="valid", nullable=False)
    verified_at = Column(DateTime, default=get_hospital_now, nullable=False)

    prescription = relationship("Prescription", back_populates="verification_logs")


class Feedback(Base):
    __tablename__ = "patient_feedbacks"

    id = Column(Integer, primary_key=True, index=True)
    token_id = Column(Integer, ForeignKey("tokens.id"), unique=True, nullable=False, index=True)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=False)
    doctor_id = Column(Integer, ForeignKey("doctors.id"), nullable=True)
    rating = Column(Integer, nullable=False)  # 1 to 5
    wait_time_rating = Column(Integer, nullable=True)  # 1 to 5
    staff_rating = Column(Integer, nullable=True)  # 1 to 5
    comments = Column(Text, nullable=True)
    is_anonymous = Column(Boolean, default=False, nullable=False)
    is_moderated = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    patient = relationship("Patient", back_populates="feedbacks")
    department = relationship("Department", back_populates="feedbacks")
    doctor = relationship("Doctor", back_populates="feedbacks")
    token = relationship("Token", back_populates="feedback")


class PatientOTP(Base):
    __tablename__ = "patient_otps"

    id = Column(Integer, primary_key=True, index=True)
    phone = Column(String(20), nullable=False, index=True)
    email = Column(String(120), nullable=True, index=True)
    otp_hash = Column(String(128), nullable=False)
    purpose = Column(String(40), default="patient_login", nullable=False)
    expires_at = Column(DateTime, nullable=False)
    attempts = Column(Integer, default=0, nullable=False)
    max_attempts = Column(Integer, default=5, nullable=False)
    is_used = Column(Boolean, default=False, nullable=False)
    used_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)
    request_ip = Column(String(64), nullable=True)


class SecurityAuditLog(Base):
    __tablename__ = "security_audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    actor_type = Column(String(30), nullable=False)
    actor_id = Column(Integer, nullable=True)
    action = Column(String(80), nullable=False, index=True)
    resource_type = Column(String(50), nullable=False)
    resource_id = Column(String(64), nullable=True)
    outcome = Column(String(20), nullable=False)
    detail = Column(Text, nullable=True)
    ip_address = Column(String(64), nullable=True)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)


class RevokedToken(Base):
    __tablename__ = "revoked_tokens"

    id = Column(Integer, primary_key=True, index=True)
    jti = Column(String(64), unique=True, nullable=False, index=True)
    actor_type = Column(String(30), nullable=False)
    actor_id = Column(Integer, nullable=True)
    expires_at = Column(DateTime, nullable=True)
    revoked_at = Column(DateTime, default=get_hospital_now, nullable=False)
    reason = Column(String(80), default="logout", nullable=False)


class LabReport(Base):
    __tablename__ = "lab_reports"

    id = Column(Integer, primary_key=True, index=True)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False, index=True)
    token_id = Column(Integer, ForeignKey("tokens.id"), nullable=True, index=True)
    report_title = Column(String(150), nullable=False)
    report_type = Column(String(40), default="general", nullable=False)
    file_name = Column(String(160), nullable=True)
    file_mime = Column(String(60), nullable=True)
    extracted_text = Column(Text, nullable=True)
    extracted_parameters = Column(Text, nullable=False, default="[]")  # JSON array of LabParameterOut
    abnormal_count = Column(Integer, default=0, nullable=False)
    flagged_for_doctor = Column(Boolean, default=False, nullable=False)
    overall_urgency = Column(String(20), default="normal", nullable=False)  # "normal" | "attention" | "priority"
    summary_en = Column(Text, nullable=True)
    summary_hi = Column(Text, nullable=True)
    summary_mr = Column(Text, nullable=True)
    extraction_engine = Column(String(40), default="clinical_rule_parser", nullable=False)
    reviewed_by_doctor_id = Column(Integer, ForeignKey("doctors.id"), nullable=True)
    reviewed_by_doctor_name = Column(String(100), nullable=True)
    doctor_notes = Column(Text, nullable=True)
    reviewed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    patient = relationship("Patient", back_populates="lab_reports")
    token = relationship("Token")
    reviewed_doctor = relationship("Doctor")


class BillingInvoice(Base):
    __tablename__ = "billing_invoices"

    id = Column(Integer, primary_key=True, index=True)
    invoice_number = Column(String(40), unique=True, index=True, nullable=False)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False, index=True)
    token_id = Column(Integer, ForeignKey("tokens.id"), nullable=True, index=True)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=True, index=True)
    category = Column(String(40), default="opd_consultation", nullable=False)  # "opd_consultation" | "diagnostics_lab" | "pharmacy" | "procedure_ipd" | "emergency"
    items_json = Column(Text, nullable=False, default="[]")
    subtotal = Column(Numeric(12, 2, asdecimal=False), default=0.0, nullable=False)
    discount_amount = Column(Numeric(12, 2, asdecimal=False), default=0.0, nullable=False)
    tax_amount = Column(Numeric(12, 2, asdecimal=False), default=0.0, nullable=False)
    total_amount = Column(Numeric(12, 2, asdecimal=False), default=0.0, nullable=False)
    paid_amount = Column(Numeric(12, 2, asdecimal=False), default=0.0, nullable=False)
    payment_method = Column(String(30), default="pending", nullable=False)  # "cash" | "upi" | "card" | "insurance" | "pending"
    payment_status = Column(String(20), default="pending", nullable=False, index=True)  # "paid" | "partial" | "pending" | "waived"
    insurance_provider = Column(String(120), nullable=True)
    insurance_claim_id = Column(String(80), nullable=True)
    notes = Column(String(300), nullable=True)
    collected_by_username = Column(String(60), nullable=True)
    paid_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False, index=True)

    patient = relationship("Patient", back_populates="billing_invoices")
    token = relationship("Token")
    department = relationship("Department")


class HospitalExpense(Base):
    __tablename__ = "hospital_expenses"

    id = Column(Integer, primary_key=True, index=True)
    expense_number = Column(String(40), unique=True, index=True, nullable=False)
    title = Column(String(160), nullable=False)
    category = Column(String(40), default="medical_supplies", nullable=False, index=True)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=True, index=True)
    vendor_name = Column(String(120), nullable=True)
    amount = Column(Numeric(12, 2, asdecimal=False), nullable=False)
    payment_method = Column(String(30), default="bank_transfer", nullable=False)  # "bank_transfer" | "upi" | "cash" | "cheque"
    status = Column(String(20), default="paid", nullable=False, index=True)  # "paid" | "approved" | "pending"
    incurred_date = Column(Date, default=get_hospital_today, nullable=False, index=True)
    notes = Column(String(300), nullable=True)
    recorded_by_username = Column(String(60), nullable=True)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    department = relationship("Department")


class CommandAlertState(Base):
    __tablename__ = "command_alert_states"

    id = Column(Integer, primary_key=True, index=True)
    alert_key = Column(String(120), unique=True, index=True, nullable=False)
    state = Column(String(20), default="open", nullable=False, index=True)  # "open" | "acknowledged" | "resolved"
    is_custom = Column(Boolean, default=False, nullable=False, index=True)
    severity = Column(String(20), default="warning", nullable=False)  # "critical" | "high" | "warning"
    category = Column(String(40), default="emergency", nullable=False)
    title = Column(String(180), nullable=True)
    description = Column(String(350), nullable=True)
    note = Column(String(300), nullable=True)
    acted_by_username = Column(String(60), nullable=True)
    acted_by_role = Column(String(20), nullable=True)
    acted_at = Column(DateTime, default=get_hospital_now, nullable=False)


class MedicineReminder(Base):
    __tablename__ = "medicine_reminders"

    id = Column(Integer, primary_key=True, index=True)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False, index=True)
    prescription_id = Column(Integer, ForeignKey("prescriptions.id"), nullable=True, index=True)
    medicine_name = Column(String(120), nullable=False)
    dosage = Column(String(60), nullable=True)
    frequency_label = Column(String(60), nullable=True)
    times_of_day = Column(Text, nullable=False, default='["morning"]')
    custom_times = Column(Text, nullable=True)
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=True)
    instructions = Column(String(240), nullable=True)
    channel = Column(String(20), default="in_app", nullable=False)  # "in_app" | "whatsapp"
    is_active = Column(Boolean, default=True, nullable=False, index=True)
    last_taken_at = Column(DateTime, nullable=True)
    taken_log_json = Column(Text, nullable=False, default="{}")
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    patient = relationship("Patient", back_populates="medicine_reminders")
    prescription = relationship("Prescription")


class OPDBroadcast(Base):
    __tablename__ = "opd_broadcasts"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(120), nullable=False)
    message = Column(String(320), nullable=False)
    severity = Column(String(20), default="warning", nullable=False, index=True)  # "info" | "warning" | "urgent"
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=True, index=True)
    doctor_id = Column(Integer, ForeignKey("doctors.id"), nullable=True, index=True)
    delay_minutes = Column(Integer, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False, index=True)
    expires_at = Column(DateTime, nullable=True, index=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_by_username = Column(String(60), nullable=False)
    created_by_role = Column(String(20), nullable=False)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    department = relationship("Department")
    doctor = relationship("Doctor")


class RxTemplate(Base):
    __tablename__ = "rx_templates"

    id = Column(Integer, primary_key=True, index=True)
    doctor_id = Column(Integer, ForeignKey("doctors.id"), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    diagnosis = Column(String(200), nullable=False)
    medicines_json = Column(Text, nullable=False, default="[]")
    tests_recommended = Column(String(300), nullable=True)
    clinical_notes = Column(Text, nullable=True)
    follow_up_days = Column(Integer, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False, index=True)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    doctor = relationship("Doctor")


class HospitalWard(Base):
    __tablename__ = "hospital_wards"
    __table_args__ = (
        UniqueConstraint("ward_code", name="uq_hospital_wards_ward_code"),
    )

    id = Column(Integer, primary_key=True, index=True)
    ward_code = Column(String(24), nullable=False)
    ward_name = Column(String(100), nullable=False)
    ward_type = Column(String(24), nullable=False, index=True)
    floor_level = Column(Integer, nullable=False, index=True)
    wing = Column(String(60), nullable=False)
    total_beds = Column(Integer, nullable=False, default=0)
    occupied_beds = Column(Integer, nullable=False, default=0)
    reserved_beds = Column(Integer, nullable=False, default=0)
    maintenance_beds = Column(Integer, nullable=False, default=0)
    ventilators_total = Column(Integer, nullable=False, default=0)
    ventilators_available = Column(Integer, nullable=False, default=0)
    oxygen_beds_total = Column(Integer, nullable=False, default=0)
    oxygen_beds_available = Column(Integer, nullable=False, default=0)
    note = Column(String(200), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False, index=True)
    updated_by_username = Column(String(60), nullable=False, default="system_init")
    updated_by_role = Column(String(20), nullable=False, default="system")
    updated_at = Column(DateTime, default=get_hospital_now, nullable=False)


class LabTestCatalog(Base):
    __tablename__ = "lab_test_catalog"
    __table_args__ = (
        UniqueConstraint("test_code", name="uq_lab_test_catalog_test_code"),
    )

    id = Column(Integer, primary_key=True, index=True)
    test_code = Column(String(24), nullable=False)
    name = Column(String(120), nullable=False)
    category = Column(String(24), nullable=False, index=True)  # "pathology" | "radiology" | "cardiac"
    fee = Column(Numeric(12, 2), nullable=False)
    fasting_required = Column(Boolean, default=False, nullable=False)
    turnaround_label = Column(String(60), nullable=False)
    sample_type = Column(String(60), nullable=False)
    location_label = Column(String(80), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False, index=True)


class LabBooking(Base):
    __tablename__ = "lab_bookings"
    __table_args__ = (
        UniqueConstraint("booking_code", name="uq_lab_bookings_booking_code"),
    )

    id = Column(Integer, primary_key=True, index=True)
    booking_code = Column(String(24), nullable=False)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False, index=True)
    family_member_id = Column(Integer, ForeignKey("family_members.id"), nullable=True, index=True)
    collection_type = Column(String(20), nullable=False, default="walk_in")  # "walk_in" | "home_sample"
    preferred_date = Column(Date, nullable=False, index=True)
    slot_window = Column(String(20), nullable=False)
    items_json = Column(Text, nullable=False, default="[]")
    total_amount = Column(Numeric(12, 2), nullable=False, default=0)
    fasting_required = Column(Boolean, default=False, nullable=False)
    status = Column(String(24), nullable=False, default="booked", index=True)
    contact_address = Column(String(240), nullable=True)
    notes = Column(String(240), nullable=True)
    sample_collected_at = Column(DateTime, nullable=True)
    report_ready_at = Column(DateTime, nullable=True)
    updated_by_role = Column(String(20), nullable=False, default="patient")
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)
    updated_at = Column(DateTime, default=get_hospital_now, nullable=False)

    patient = relationship("Patient")
    family_member = relationship("FamilyMember")


class PharmacyToken(Base):
    __tablename__ = "pharmacy_tokens"
    __table_args__ = (
        UniqueConstraint("token_date", "seq", name="uq_pharmacy_tokens_date_seq"),
    )

    id = Column(Integer, primary_key=True, index=True)
    token_date = Column(Date, nullable=False, index=True)
    seq = Column(Integer, nullable=False)
    token_number = Column(String(20), nullable=False)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False, index=True)
    prescription_id = Column(Integer, ForeignKey("prescriptions.id"), nullable=True, index=True)
    counter_number = Column(String(20), nullable=False, default="Counter 1")
    items_count = Column(Integer, nullable=False, default=0)
    priority = Column(String(16), nullable=False, default="normal")
    status = Column(String(20), nullable=False, default="waiting", index=True)
    notes = Column(String(200), nullable=True)
    ready_at = Column(DateTime, nullable=True)
    dispensed_at = Column(DateTime, nullable=True)
    updated_by_role = Column(String(20), nullable=False, default="patient")
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)
    updated_at = Column(DateTime, default=get_hospital_now, nullable=False)

    patient = relationship("Patient")
    prescription = relationship("Prescription")


class InsurancePreAuthRequest(Base):
    __tablename__ = "insurance_preauth_requests"
    __table_args__ = (
        UniqueConstraint("request_code", name="uq_insurance_preauth_request_code"),
    )

    id = Column(Integer, primary_key=True, index=True)
    request_code = Column(String(24), nullable=False)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False, index=True)
    family_member_id = Column(Integer, ForeignKey("family_members.id"), nullable=True, index=True)
    scheme_type = Column(String(24), nullable=False)  # "pmjay" | "mjpjay" | "private_tpa" | "corporate"
    insurer_name = Column(String(100), nullable=False)
    policy_number = Column(String(64), nullable=False)
    tpa_member_id = Column(String(64), nullable=True)
    planned_procedure = Column(String(160), nullable=False)
    estimated_amount = Column(Numeric(12, 2), nullable=False)
    approved_amount = Column(Numeric(12, 2), nullable=True)
    preferred_admission_date = Column(Date, nullable=False, index=True)
    status = Column(String(24), nullable=False, default="submitted", index=True)
    desk_remarks = Column(String(300), nullable=True)
    updated_by_role = Column(String(20), nullable=False, default="patient")
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)
    updated_at = Column(DateTime, default=get_hospital_now, nullable=False)

    patient = relationship("Patient")
    family_member = relationship("FamilyMember")


class Ambulance(Base):
    __tablename__ = "ambulances"
    __table_args__ = (
        UniqueConstraint("vehicle_code", name="uq_ambulances_vehicle_code"),
    )

    id = Column(Integer, primary_key=True, index=True)
    vehicle_code = Column(String(20), nullable=False)
    registration_number = Column(String(30), nullable=False)
    vehicle_type = Column(String(16), nullable=False, index=True)  # "bls" | "als" | "icu"
    status = Column(String(20), nullable=False, default="available", index=True)  # "available" | "on_duty" | "maintenance"
    equipment_summary = Column(String(160), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False, index=True)
    updated_at = Column(DateTime, default=get_hospital_now, nullable=False)


class AmbulanceDispatch(Base):
    __tablename__ = "ambulance_dispatches"
    __table_args__ = (
        UniqueConstraint("dispatch_code", name="uq_ambulance_dispatches_dispatch_code"),
    )

    id = Column(Integer, primary_key=True, index=True)
    dispatch_code = Column(String(24), nullable=False)
    tracking_token = Column(String(64), nullable=False)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=True, index=True)
    assigned_ambulance_id = Column(Integer, ForeignKey("ambulances.id"), nullable=True, index=True)
    caller_name = Column(String(100), nullable=False)
    caller_phone = Column(String(20), nullable=False)
    pickup_address = Column(String(240), nullable=False)
    landmark = Column(String(120), nullable=True)
    emergency_type = Column(String(24), nullable=False)
    severity = Column(String(16), nullable=False, default="urgent")
    ambulance_type_requested = Column(String(16), nullable=False, default="bls")
    status = Column(String(24), nullable=False, default="requested", index=True)
    eta_minutes = Column(Integer, nullable=True)
    desk_notes = Column(String(240), nullable=True)
    dispatched_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    updated_by_role = Column(String(20), nullable=False, default="public")
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)
    updated_at = Column(DateTime, default=get_hospital_now, nullable=False)

    assigned_ambulance = relationship("Ambulance")
    patient = relationship("Patient")


class PatientConsent(Base):
    __tablename__ = "patient_consents"
    __table_args__ = (
        UniqueConstraint("consent_code", name="uq_patient_consents_consent_code"),
    )

    id = Column(Integer, primary_key=True, index=True)
    consent_code = Column(String(24), nullable=False)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False, index=True)
    consent_type = Column(String(32), nullable=False, index=True)  # admission | ot_procedure | anesthesia | blood_transfusion | dpdp_data
    procedure_or_ward = Column(String(160), nullable=True)
    acknowledged_items = Column(Text, nullable=False)  # JSON array of { key, label }
    signer_name = Column(String(100), nullable=False)
    signer_relation = Column(String(24), nullable=False, default="self")
    witness_name = Column(String(100), nullable=True)
    signature_text = Column(String(120), nullable=False)
    content_sha256 = Column(String(64), nullable=False)
    signed_ip = Column(String(64), nullable=True)
    signed_at = Column(DateTime, default=get_hospital_now, nullable=False)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    patient = relationship("Patient")


class DischargeSummary(Base):
    __tablename__ = "discharge_summaries"
    __table_args__ = (
        UniqueConstraint("summary_code", name="uq_discharge_summaries_summary_code"),
    )

    id = Column(Integer, primary_key=True, index=True)
    summary_code = Column(String(24), nullable=False)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False, index=True)
    doctor_id = Column(Integer, ForeignKey("doctors.id"), nullable=True, index=True)
    ward_name = Column(String(80), nullable=True)
    admission_date = Column(Date, nullable=False)
    discharge_date = Column(Date, nullable=False)
    discharge_status = Column(String(24), nullable=False, default="improved")  # recovered | improved | stable | referred | dama
    admission_diagnosis = Column(String(240), nullable=False)
    final_diagnosis = Column(String(240), nullable=False)
    hospital_course = Column(Text, nullable=False)
    procedures_performed = Column(Text, nullable=True)
    discharge_medicines = Column(Text, nullable=False)  # JSON list of medicine dicts
    investigations_summary = Column(Text, nullable=True)
    diet_and_activity = Column(Text, nullable=True)
    warning_signs = Column(Text, nullable=True)
    follow_up_date = Column(Date, nullable=True)
    follow_up_instructions = Column(Text, nullable=True)
    issued_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    signature_hash = Column(String(64), nullable=False)
    created_at = Column(DateTime, default=get_hospital_now, nullable=False)

    patient = relationship("Patient")
    doctor = relationship("Doctor")
