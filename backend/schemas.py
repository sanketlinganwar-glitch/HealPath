from typing import Optional, List, Dict, Any, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator

# --- Patient Schemas ---
class PatientBase(BaseModel):
    name: str = Field(..., min_length=2, max_length=60)
    phone: str = Field(..., min_length=10, max_length=15)
    age: int = Field(..., ge=0, le=120)
    gender: Literal["male", "female", "other"]

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v: str) -> str:
        clean = "".join(filter(str.isdigit, v))
        if len(clean) < 10 or len(clean) > 15:
            raise ValueError("Phone number must contain between 10 and 15 digits")
        return clean[-10:] if len(clean) == 10 or len(clean) > 10 and clean.startswith("91") else clean

class PatientResponse(PatientBase):
    id: int
    uhid: Optional[str] = None
    uhid_checkin_url: Optional[str] = None
    abha_number: Optional[str] = None
    abha_address: Optional[str] = None
    blood_group: Optional[str] = None
    allergies: Optional[str] = None
    medical_history: Optional[str] = None
    whatsapp_consent: Optional[bool] = True

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v: str) -> str:
        if v and v.startswith("*") and len(v) >= 6:
            return v
        clean = "".join(filter(str.isdigit, v))
        if len(clean) < 10 or len(clean) > 15:
            raise ValueError("Phone number must contain between 10 and 15 digits")
        return clean[-10:] if len(clean) == 10 or (len(clean) > 10 and clean.startswith("91")) else clean

    class Config:
        from_attributes = True

# --- Token Schemas ---
class TokenCreate(PatientBase):
    model_config = ConfigDict(extra="forbid")

    department_id: int
    priority: Optional[Literal["normal", "senior", "emergency"]] = "normal"
    symptoms: Optional[str] = Field(None, max_length=300)
    source: Optional[Literal["online", "walk_in", "appointment"]] = "online"
    emergency_reason: Optional[str] = Field(None, max_length=300)
    idempotency_key: Optional[str] = Field(None, max_length=64)

class TokenResponse(BaseModel):
    id: int
    token_number: str
    department_id: int
    department_name: str
    doctor_id: Optional[int] = None
    doctor_name: Optional[str] = None
    patient: PatientResponse
    priority: str
    status: str
    source: str
    symptoms: Optional[str] = None
    position: Optional[int] = None
    people_ahead: Optional[int] = None
    est_wait_min: Optional[int] = None
    wait_time_range_min: Optional[List[int]] = None
    prediction_mode: Optional[str] = "BASELINE"
    confidence: Optional[str] = "MODERATE"
    created_at: str
    called_at: Optional[str] = None
    completed_at: Optional[str] = None
    room: Optional[str] = None
    secure_hash: Optional[str] = None
    emergency_reason: Optional[str] = None
    emergency_flagged_by: Optional[str] = None
    emergency_verified_by: Optional[str] = None

class TokenDetailResponse(TokenResponse):
    now_serving: Optional[str] = None
    department_waiting_count: Optional[int] = None
    qr_tracking_url: Optional[str] = None

class TokenPriorityUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    priority: Literal["normal", "senior", "emergency"]
    reason: Optional[str] = Field(None, max_length=300)

class TokenRescheduleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    delay_minutes: Literal[15, 30, 60]

# --- Emergency Priority Workflow Schemas ---
class EmergencyFlagRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(..., min_length=3, max_length=300)

class EmergencyVerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["verify_emergency", "downgrade_senior", "downgrade_normal"]
    clinical_notes: str = Field(..., min_length=3, max_length=300)

class EmergencyAuditLogResponse(BaseModel):
    id: int
    token_id: int
    action: str
    old_priority: str
    new_priority: str
    staff_username: str
    staff_role: str
    reason: str
    created_at: str

# --- Department Schemas ---
class DepartmentResponse(BaseModel):
    id: int
    name: str
    code: str
    waiting_count: int
    in_progress_count: int
    active_doctors: int
    avg_consult_min: int
    est_wait_min: int

# --- Doctor Schemas ---
class DoctorResponse(BaseModel):
    id: int
    name: str
    department_id: int
    department_name: str
    specialization: str
    room: str
    status: Literal["available", "busy", "off"]
    duty_status: Optional[str] = "available"
    shift_start: Optional[str] = "09:00"
    shift_end: Optional[str] = "17:00"
    break_start: Optional[str] = "13:00"
    break_end: Optional[str] = "14:00"
    registration_number: Optional[str] = None
    qualification: Optional[str] = None
    image_url: Optional[str] = None

class DoctorStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["available", "off"]

class DoctorRosterUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    duty_status: Literal["available", "busy", "on_break", "off_duty"]
    shift_start: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")
    shift_end: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")
    break_start: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")
    break_end: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")

class DoctorCurrentResponse(BaseModel):
    doctor: DoctorResponse
    current: Optional[TokenResponse] = None
    next_up: List[TokenResponse]
    waiting_count: int

# --- Queue & Display Schemas ---
class QueueCounts(BaseModel):
    waiting: int
    in_progress: int
    completed: int
    skipped: int
    emergency: Optional[int] = 0

class QueueResponse(BaseModel):
    department_id: int
    department_name: str
    in_progress: List[TokenResponse]
    waiting: List[TokenResponse]
    skipped: List[TokenResponse]
    counts: QueueCounts

class DisplayServing(BaseModel):
    token_number: str
    doctor_name: str
    room: str
    patient_name: Optional[str] = None

class DisplayDepartment(BaseModel):
    department_id: int
    department_name: str
    now_serving: List[DisplayServing]
    next_up: List[str]
    waiting_count: int
    completed_count: int = 0
    active_doctors_count: int = 0
    est_wait_min: int
    wait_time_range_min: Optional[List[int]] = None
    prediction_mode: Optional[str] = "BASELINE"

class DisplayResponse(BaseModel):
    departments: List[DisplayDepartment]
    daily_stats: Optional[Dict[str, Any]] = None

# --- Stage 6: Predictive Queue Waiting Time AI Schemas ---
class QueuePredictionResponse(BaseModel):
    token_id: int
    token_number: str
    department_id: int
    department_name: str
    doctor_id: Optional[int] = None
    doctor_name: Optional[str] = None
    status: str
    position: Optional[int] = None
    people_ahead: int
    estimated_wait_min: int
    wait_time_range_min: List[int]
    prediction_mode: Literal["BASELINE", "ML"] = "BASELINE"
    confidence: Literal["HIGH", "MODERATE", "LOW"] = "MODERATE"
    active_doctors_count: int
    emergency_patients_ahead: int
    is_approximate: bool = True
    explanation: str
    last_updated: str

class DoctorQueuePredictionResponse(BaseModel):
    doctor_id: int
    doctor_name: str
    department_id: int
    department_name: str
    duty_status: str
    current_token_number: Optional[str] = None
    current_consultation_elapsed_min: Optional[int] = None
    waiting_count: int
    avg_consult_duration_min: float
    estimated_clearance_time_min: int
    clearance_time_range_min: List[int]
    prediction_mode: Literal["BASELINE", "ML"] = "BASELINE"
    confidence: Literal["HIGH", "MODERATE", "LOW"] = "MODERATE"
    last_updated: str

class DepartmentQueuePredictionResponse(BaseModel):
    department_id: int
    department_name: str
    active_doctors_count: int
    total_waiting_count: int
    emergency_count: int
    avg_consult_duration_min: float
    est_wait_per_new_patient_min: int
    wait_time_range_min: List[int]
    prediction_mode: Literal["BASELINE", "ML"] = "BASELINE"
    confidence: Literal["HIGH", "MODERATE", "LOW"] = "MODERATE"
    rush_hour_factor: float
    last_updated: str

# --- Stats Schemas ---
class DepartmentStat(BaseModel):
    department_id: int
    department_name: str
    waiting: int
    completed: int
    avg_wait_min: int

class HourlyStat(BaseModel):
    hour: int
    count: int

class StatsResponse(BaseModel):
    date: str
    total_tokens: int
    waiting: int
    in_progress: int
    completed: int
    skipped: int
    avg_wait_min: int
    avg_consult_min: int
    longest_wait_min: int
    emergency_count: Optional[int] = 0
    by_department: List[DepartmentStat]
    hourly: List[HourlyStat]

# --- Auth Schemas ---
class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=128)

class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: Optional[int] = None
    role: str
    name: str
    doctor_id: Optional[int] = None


class LogoutRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    all_sessions: bool = False


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)

# --- Message Schemas ---
class MessageCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token_id: int
    text: str = Field(..., min_length=1, max_length=1000)

class MessageResponse(BaseModel):
    id: int
    token_id: int
    text: str
    kind: Literal["system", "staff"]
    created_at: str

# --- AI & Chat Schemas ---
class AISuggestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    symptoms: str = Field(..., min_length=2, max_length=600)

class AISuggestResponse(BaseModel):
    department_id: int
    department_name: str
    reason: str
    disclaimer: str
    fallback: bool

class SuggestedAction(BaseModel):
    label: str
    action: str

class AITriageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    main_symptom: str = Field(..., min_length=2, max_length=500, description="Primary patient symptom or chief complaint")
    duration: Optional[str] = Field(None, max_length=80, description="Symptom duration e.g. '2 days', '1 week'")
    severity: Optional[Literal["mild", "moderate", "severe"]] = "moderate"
    age_group: Optional[Literal["infant", "child", "adult", "senior"]] = "adult"
    associated_symptoms: Optional[List[str]] = Field(default_factory=list, max_length=12)
    preexisting_conditions: Optional[List[str]] = Field(default_factory=list, max_length=12)
    language: Optional[Literal["en", "hi", "mr"]] = "en"

class AITriageResponse(BaseModel):
    symptom_summary: str
    recommended_department_id: int
    recommended_department_name: str
    urgency_category: Literal["ROUTINE", "MODERATE", "URGENT", "EMERGENCY"]
    reason: str
    suggested_next_step: str
    follow_up_questions: List[str] = Field(default_factory=list)
    emergency_warning_indicators: List[str] = Field(default_factory=list)
    disclaimer: str
    is_offline_fallback: bool = False

class ConversationResetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    conversation_id: str = Field(..., min_length=4, max_length=120)

class ConversationResetResponse(BaseModel):
    success: bool
    message: str
    conversation_id: str

class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str = Field(..., min_length=1, max_length=1000)
    language: Optional[Literal["en", "hi", "mr"]] = "en"
    token_id: Optional[int] = None
    secure_hash: Optional[str] = Field(None, max_length=128)
    conversation_id: Optional[str] = Field(None, max_length=120)
    voice_mode: Optional[bool] = False

class ChatResponse(BaseModel):
    reply: str
    intent: str = "general"
    suggested_actions: List[SuggestedAction]
    conversation_id: Optional[str] = None
    urgency: Optional[Literal["ROUTINE", "MODERATE", "URGENT", "EMERGENCY"]] = "ROUTINE"
    is_offline_fallback: Optional[bool] = False
    structured_data: Optional[Dict[str, Any]] = None
    spoken_text: Optional[str] = None

# --- Demo Schemas ---
class DemoSimulateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    count: Optional[int] = Field(5, ge=1, le=50)

# --- Appointments Schemas ---
class AppointmentSlot(BaseModel):
    time: str  # "09:30"
    slot_datetime: str  # ISO string
    is_available: bool
    unavailable_reason: Optional[Literal["booked", "held", "past", "off_duty"]] = None
    doctor_id: int
    doctor_name: str

class AppointmentBookRequest(PatientBase):
    model_config = ConfigDict(extra="forbid")

    department_id: int
    doctor_id: int
    slot_time: str  # ISO datetime string e.g. "2026-10-30T10:30:00"
    notes: Optional[str] = Field(None, max_length=300)
    source: Optional[Literal["online", "walk_in", "appointment", "voice"]] = "online"
    idempotency_key: Optional[str] = Field(None, max_length=64)
    hold_token: Optional[str] = Field(None, max_length=64)
    family_member_id: Optional[int] = Field(None, ge=1)


class SlotHoldRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    department_id: int
    doctor_id: int
    slot_time: str


class SlotHoldReleaseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    hold_token: str = Field(..., min_length=16, max_length=64)


class PaymentCreateOrderRequest(PatientBase):
    model_config = ConfigDict(extra="forbid")

    department_id: int
    doctor_id: int
    slot_time: str
    notes: Optional[str] = Field(None, max_length=300)
    hold_token: Optional[str] = Field(None, max_length=64)


class PaymentVerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    appointment_code: str = Field(..., min_length=4, max_length=30)
    hold_token: str = Field(..., min_length=16, max_length=64)
    razorpay_order_id: str = Field(..., min_length=4, max_length=80)
    razorpay_payment_id: str = Field(..., min_length=4, max_length=80)
    razorpay_signature: str = Field(..., min_length=16, max_length=128)


class AppointmentResponse(BaseModel):
    id: int
    appointment_code: str
    patient: PatientResponse
    department_id: int
    department_name: str
    doctor_id: Optional[int] = None
    doctor_name: Optional[str] = None
    room: Optional[str] = None
    slot_time: str
    status: str
    notes: Optional[str] = None
    source: str
    payment_status: Optional[str] = "free"
    payment_amount: Optional[float] = None
    razorpay_order_id: Optional[str] = None
    razorpay_payment_id: Optional[str] = None
    created_at: str
    qr_tracking_url: Optional[str] = None
    family_member_id: Optional[int] = None
    family_member_name: Optional[str] = None
    family_member_relation: Optional[str] = None

class AppointmentRescheduleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    new_slot_time: str
    reason: Optional[str] = Field(None, max_length=200)

class AppointmentCancelRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(..., min_length=2, max_length=200)

class OTScheduleResponse(BaseModel):
    id: int
    theatre: str
    procedure: str
    surgeon: str
    start_time: str
    end_time: str
    status: str

# --- Prescription Schemas ---
class MedicineItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=100)
    dosage: str = Field(..., min_length=1, max_length=50)  # e.g. "500mg"
    frequency: str = Field(..., min_length=1, max_length=50)  # e.g. "1-0-1" or "Twice daily"
    duration: str = Field(..., min_length=1, max_length=50)  # e.g. "5 days"
    instructions: Optional[str] = Field("After food", max_length=200)

class PrescriptionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token_id: Optional[int] = None
    appointment_id: Optional[int] = None
    patient_id: int
    doctor_id: int
    diagnosis: str = Field(..., min_length=2, max_length=2000)
    medicines: List[MedicineItem]
    clinical_notes: Optional[str] = Field(None, max_length=3000)
    tests_recommended: Optional[str] = Field(None, max_length=1000)
    follow_up_date: Optional[str] = Field(None, max_length=30)

class PrescriptionResponse(BaseModel):
    id: int
    prescription_number: Optional[str] = None
    verification_token: Optional[str] = None
    token_id: Optional[int] = None
    appointment_id: Optional[int] = None
    patient: PatientResponse
    doctor_name: str
    doctor_specialization: str
    doctor_qualification: Optional[str] = None
    doctor_registration: Optional[str] = None
    doctor_room: str
    department_name: Optional[str] = None
    diagnosis: str
    medicines: List[MedicineItem]
    clinical_notes: Optional[str] = None
    tests_recommended: Optional[str] = None
    follow_up_date: Optional[str] = None
    is_signed: Optional[bool] = True
    signed_at: Optional[str] = None
    signature_hash: Optional[str] = None
    created_at: str
    status: str

# --- Feedback Schemas ---
class FeedbackCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token_id: int
    rating: int = Field(..., ge=1, le=5)
    wait_time_rating: Optional[int] = Field(None, ge=1, le=5)
    staff_rating: Optional[int] = Field(None, ge=1, le=5)
    comments: Optional[str] = Field(None, max_length=500)
    is_anonymous: Optional[bool] = False
    secure_hash: Optional[str] = Field(None, max_length=128)

class FeedbackResponse(BaseModel):
    id: int
    token_id: Optional[int] = None
    patient_name: str
    department_name: str
    doctor_name: Optional[str] = None
    rating: int
    wait_time_rating: Optional[int] = None
    staff_rating: Optional[int] = None
    comments: Optional[str] = None
    is_anonymous: bool
    created_at: str

class FeedbackSummaryResponse(BaseModel):
    average_rating: float
    total_reviews: int
    rating_breakdown: Dict[str, int]
    department_ratings: List[Dict[str, Any]]
    recent_feedback: List[FeedbackResponse]

# --- Notification Schemas ---
class NotificationLogResponse(BaseModel):
    id: int
    recipient_phone: str
    recipient_name: str
    channel: str
    event_type: str
    message_body: str
    status: str
    reference_type: Optional[str] = None
    reference_id: Optional[int] = None
    error_detail: Optional[str] = None
    created_at: str

# --- Advanced Analytics Schemas ---
class DoctorAnalyticsStat(BaseModel):
    doctor_id: int
    doctor_name: str
    department_name: str
    consultations_completed: int
    avg_consult_duration_min: int
    status: str

class AdminAnalyticsResponse(BaseModel):
    time_range: str
    start_date: str
    end_date: str
    total_registered_patients: int
    total_tokens_generated: int
    waiting_patients: int
    in_consultation_patients: int
    completed_consultations: int
    cancelled_or_skipped_tokens: int
    emergency_cases_count: int
    avg_wait_time_min: int
    avg_consult_time_min: int
    appointments_booked: int
    appointments_cancelled: int
    notifications_sent_count: int
    notifications_simulated_count: int
    department_stats: List[DepartmentStat]
    doctor_stats: List[DoctorAnalyticsStat]
    hourly_trends: List[HourlyStat]

# --- Health Wallet & Patient Schemas ---
class PatientOTPRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phone: str = Field(..., min_length=10, max_length=15)
    email: Optional[str] = Field(default=None, max_length=120)


class GoogleAuthRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    credential: str = Field(..., min_length=20, max_length=8192)
    phone: Optional[str] = Field(default=None, min_length=10, max_length=15)


class PatientOTPVerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phone: str = Field(..., min_length=10, max_length=15)
    otp: str = Field(..., min_length=6, max_length=6, pattern=r"^\d{6}$")
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)


class PatientLoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phone: str = Field(..., min_length=10, max_length=15)
    otp: Optional[str] = Field(default=None, min_length=6, max_length=6, pattern=r"^\d{6}$")
    pin: Optional[str] = Field(default=None, max_length=10)

class PatientLoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str = "patient"
    patient_id: int
    name: str
    phone: str
    uhid: str
    uhid_checkin_url: Optional[str] = None

class PatientProfileUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    blood_group: Optional[Literal["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]] = None
    allergies: Optional[str] = Field(default=None, max_length=200)
    abha_number: Optional[str] = Field(default=None, max_length=32)
    abha_address: Optional[str] = Field(default=None, max_length=80)

    @field_validator("abha_number")
    @classmethod
    def validate_abha_number(cls, v: Optional[str]) -> Optional[str]:
        from backend.services.abdm_fhir import normalize_abha_number
        return normalize_abha_number(v)

    @field_validator("abha_address")
    @classmethod
    def validate_abha_address(cls, v: Optional[str]) -> Optional[str]:
        from backend.services.abdm_fhir import normalize_abha_address
        return normalize_abha_address(v)


class FamilyMemberCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=2, max_length=60)
    relation: Literal["spouse", "child", "parent", "sibling", "other"]
    age: int = Field(..., ge=0, le=120)
    gender: Literal["male", "female", "other"]
    blood_group: Optional[Literal["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]] = None
    allergies: Optional[str] = Field(default=None, max_length=200)
    medical_history: Optional[str] = Field(default=None, max_length=500)


class FamilyMemberUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(default=None, min_length=2, max_length=60)
    relation: Optional[Literal["spouse", "child", "parent", "sibling", "other"]] = None
    age: Optional[int] = Field(default=None, ge=0, le=120)
    gender: Optional[Literal["male", "female", "other"]] = None
    blood_group: Optional[Literal["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]] = None
    allergies: Optional[str] = Field(default=None, max_length=200)
    medical_history: Optional[str] = Field(default=None, max_length=500)


class FamilyMemberResponse(BaseModel):
    id: int
    owner_patient_id: int
    name: str
    relation: str
    age: int
    gender: str
    uhid: Optional[str] = None
    blood_group: Optional[str] = None
    allergies: Optional[str] = None
    medical_history: Optional[str] = None
    is_active: bool = True
    created_at: str

class PrescriptionVerificationResponse(BaseModel):
    valid: bool
    status: str
    prescription_number: str
    hospital_name: str
    hospital_address: str
    doctor_name: str
    doctor_qualification: Optional[str] = None
    doctor_registration: Optional[str] = None
    department_name: Optional[str] = None
    issued_date: str
    is_signed: bool
    signed_at: Optional[str] = None
    signature_hash: Optional[str] = None
    integrity_status: str

class PatientWalletResponse(BaseModel):
    patient: PatientResponse
    active_token: Optional[TokenResponse] = None
    total_visits: int
    prescriptions: List[PrescriptionResponse]
    appointments: List[AppointmentResponse]
    tokens_history: List[TokenResponse]
    medical_history_summary: List[Dict[str, Any]]


# --- AI Medical Report Analyzer Schemas ---
class LabParameterOut(BaseModel):
    code: str
    name: str
    value: float
    display_value: str
    unit: str
    reference_range: str
    status: Literal["normal", "low", "high", "critical"]
    is_abnormal: bool
    explanation_en: str
    explanation_hi: str
    explanation_mr: str


class LabReportResponse(BaseModel):
    id: int
    patient_id: int
    patient_name: Optional[str] = None
    token_id: Optional[int] = None
    report_title: str
    report_type: str
    file_name: Optional[str] = None
    file_mime: Optional[str] = None
    extracted_text: Optional[str] = None
    parameters: List[LabParameterOut] = Field(default_factory=list)
    abnormal_count: int = 0
    flagged_for_doctor: bool = False
    overall_urgency: Literal["normal", "attention", "priority"] = "normal"
    summary_en: str
    summary_hi: str
    summary_mr: str
    extraction_engine: str
    disclaimer: str
    reviewed_by_doctor_id: Optional[int] = None
    reviewed_by_doctor_name: Optional[str] = None
    doctor_notes: Optional[str] = None
    reviewed_at: Optional[str] = None
    created_at: str


class LabReportReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    doctor_notes: str = Field(..., min_length=2, max_length=1000)


class LabReportTextAnalyzeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    report_text: str = Field(..., min_length=5, max_length=15000)
    report_title: Optional[str] = Field(default=None, max_length=150)
    language: Optional[Literal["en", "hi", "mr"]] = "en"
    patient_id: Optional[int] = None
    token_id: Optional[int] = None


# --- Revenue & Expenses (Billing, Fee Collection & Hospital Expenditure) Schemas ---
BILLING_CATEGORY_LITERAL = Literal[
    "opd_consultation",
    "diagnostics_lab",
    "pharmacy",
    "procedure_ipd",
    "emergency",
]
PAYMENT_METHOD_LITERAL = Literal["cash", "upi", "card", "insurance", "pending"]
PAYMENT_STATUS_LITERAL = Literal["paid", "partial", "pending", "waived"]

EXPENSE_CATEGORY_LITERAL = Literal[
    "staff_payroll",
    "medical_supplies",
    "pharmacy_restock",
    "utilities_power",
    "equipment_maintenance",
    "housekeeping_facility",
    "ambulance_ops",
    "other",
]
EXPENSE_PAYMENT_LITERAL = Literal["bank_transfer", "upi", "cash", "cheque"]
EXPENSE_STATUS_LITERAL = Literal["paid", "approved", "pending"]


class BillingLineItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    description: str = Field(..., min_length=2, max_length=120)
    qty: int = Field(default=1, ge=1, le=100)
    unit_price: float = Field(..., ge=0.0, le=500000.0)


class BillingInvoiceCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_id: Optional[int] = None
    patient_name: Optional[str] = Field(default=None, max_length=100)
    patient_phone: Optional[str] = Field(default=None, max_length=20)
    token_id: Optional[int] = None
    department_id: Optional[int] = None
    category: BILLING_CATEGORY_LITERAL = "opd_consultation"
    items: List[BillingLineItem] = Field(..., min_length=1, max_length=25)
    discount_amount: float = Field(default=0.0, ge=0.0, le=500000.0)
    tax_amount: float = Field(default=0.0, ge=0.0, le=100000.0)
    paid_now: float = Field(default=0.0, ge=0.0, le=500000.0)
    payment_method: PAYMENT_METHOD_LITERAL = "pending"
    insurance_provider: Optional[str] = Field(default=None, max_length=120)
    insurance_claim_id: Optional[str] = Field(default=None, max_length=80)
    notes: Optional[str] = Field(default=None, max_length=300)


class BillingPaymentCollectRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    amount: float = Field(default=0.0, ge=0.0, le=500000.0)
    payment_method: Literal["cash", "upi", "card", "insurance"] = "upi"
    waive: bool = False
    insurance_provider: Optional[str] = Field(default=None, max_length=120)
    insurance_claim_id: Optional[str] = Field(default=None, max_length=80)
    notes: Optional[str] = Field(default=None, max_length=300)


class BillingInvoiceResponse(BaseModel):
    id: int
    invoice_number: str
    patient_id: int
    patient_name: str
    patient_phone: Optional[str] = None
    patient_uhid: Optional[str] = None
    token_id: Optional[int] = None
    token_number: Optional[str] = None
    department_id: Optional[int] = None
    department_name: Optional[str] = None
    category: str
    items: List[dict] = Field(default_factory=list)
    subtotal: float
    discount_amount: float
    tax_amount: float
    total_amount: float
    paid_amount: float
    balance_due: float
    payment_method: str
    payment_status: str
    insurance_provider: Optional[str] = None
    insurance_claim_id: Optional[str] = None
    notes: Optional[str] = None
    collected_by_username: Optional[str] = None
    paid_at: Optional[str] = None
    created_at: str


class HospitalExpenseCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=2, max_length=160)
    category: EXPENSE_CATEGORY_LITERAL = "medical_supplies"
    department_id: Optional[int] = None
    vendor_name: Optional[str] = Field(default=None, max_length=120)
    amount: float = Field(..., gt=0.0, le=5000000.0)
    payment_method: EXPENSE_PAYMENT_LITERAL = "bank_transfer"
    status: EXPENSE_STATUS_LITERAL = "paid"
    incurred_date: Optional[str] = Field(default=None, description="YYYY-MM-DD")
    notes: Optional[str] = Field(default=None, max_length=300)


class HospitalExpenseStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: EXPENSE_STATUS_LITERAL


class HospitalExpenseResponse(BaseModel):
    id: int
    expense_number: str
    title: str
    category: str
    department_id: Optional[int] = None
    department_name: Optional[str] = None
    vendor_name: Optional[str] = None
    amount: float
    payment_method: str
    status: str
    incurred_date: str
    notes: Optional[str] = None
    recorded_by_username: Optional[str] = None
    created_at: str


# --- Unified Command Center Critical Alerts Schemas ---
ALERT_SEVERITY_LITERAL = Literal["critical", "high", "warning"]
ALERT_CATEGORY_LITERAL = Literal[
    "emergency",
    "queue",
    "hardware",
    "clinical_lab",
    "communications",
    "finance",
    "facility_stock",
]


class AlertActionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    alert_key: str = Field(..., min_length=2, max_length=120)
    note: Optional[str] = Field(default=None, max_length=300)


class CustomAlertCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=3, max_length=180)
    description: str = Field(..., min_length=3, max_length=350)
    severity: ALERT_SEVERITY_LITERAL = "high"
    category: ALERT_CATEGORY_LITERAL = "facility_stock"


# --- Medicine Reminders & Follow-Up Alert Schemas ---
REMINDER_SLOT_LITERAL = Literal["morning", "afternoon", "evening", "night"]
REMINDER_CHANNEL_LITERAL = Literal["in_app", "whatsapp"]


class MedicineReminderCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    medicine_name: str = Field(..., min_length=2, max_length=120)
    dosage: Optional[str] = Field(default=None, max_length=60)
    frequency_label: Optional[str] = Field(default=None, max_length=60)
    times_of_day: List[REMINDER_SLOT_LITERAL] = Field(..., min_length=1, max_length=4)
    custom_times: Optional[Dict[REMINDER_SLOT_LITERAL, str]] = None
    start_date: Optional[str] = Field(default=None, description="YYYY-MM-DD")
    end_date: Optional[str] = Field(default=None, description="YYYY-MM-DD")
    instructions: Optional[str] = Field(default=None, max_length=240)
    channel: REMINDER_CHANNEL_LITERAL = "in_app"
    prescription_id: Optional[int] = Field(default=None, ge=1)


class MedicineReminderUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    medicine_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    dosage: Optional[str] = Field(default=None, max_length=60)
    frequency_label: Optional[str] = Field(default=None, max_length=60)
    times_of_day: Optional[List[REMINDER_SLOT_LITERAL]] = Field(default=None, min_length=1, max_length=4)
    custom_times: Optional[Dict[REMINDER_SLOT_LITERAL, str]] = None
    start_date: Optional[str] = Field(default=None, description="YYYY-MM-DD")
    end_date: Optional[str] = Field(default=None, description="YYYY-MM-DD")
    instructions: Optional[str] = Field(default=None, max_length=240)
    channel: Optional[REMINDER_CHANNEL_LITERAL] = None
    is_active: Optional[bool] = None


class MedicineReminderTakenRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slot: REMINDER_SLOT_LITERAL
    date: Optional[str] = Field(default=None, description="YYYY-MM-DD")
    taken: bool = True


class MedicineReminderResponse(BaseModel):
    id: int
    patient_id: int
    prescription_id: Optional[int] = None
    prescription_number: Optional[str] = None
    medicine_name: str
    dosage: Optional[str] = None
    frequency_label: Optional[str] = None
    times_of_day: List[str] = Field(default_factory=list)
    custom_times: Dict[str, str] = Field(default_factory=dict)
    start_date: str
    end_date: Optional[str] = None
    instructions: Optional[str] = None
    channel: str
    is_active: bool
    is_due_today: bool = False
    taken_today_slots: List[str] = Field(default_factory=list)
    last_taken_at: Optional[str] = None
    created_at: str


class FollowUpAlertResponse(BaseModel):
    prescription_id: int
    prescription_number: str
    doctor_name: str
    department_name: str
    diagnosis: str
    follow_up_date: str
    days_remaining: int
    urgency: Literal["today", "soon", "upcoming"]


class PatientRemindersBundleResponse(BaseModel):
    today_date: str
    reminders: List[MedicineReminderResponse]
    follow_ups: List[FollowUpAlertResponse]
    stats: Dict[str, int]


class FromPrescriptionRemindersResponse(BaseModel):
    created: int
    skipped_duplicates: int
    skipped_sos: int
    needs_review_count: int
    sos_medicines: List[str] = Field(default_factory=list)
    reminders: List[MedicineReminderResponse] = Field(default_factory=list)


# --- Live Doctor Delay & OPD Status Broadcast Schemas ---
BROADCAST_SEVERITY_LITERAL = Literal["info", "warning", "urgent"]


class OPDBroadcastCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=3, max_length=120)
    message: str = Field(..., min_length=5, max_length=320)
    severity: BROADCAST_SEVERITY_LITERAL = "warning"
    department_id: Optional[int] = Field(default=None, ge=1)
    doctor_id: Optional[int] = Field(default=None, ge=1)
    delay_minutes: Optional[int] = Field(default=None, ge=5, le=240)
    duration_minutes: int = Field(default=120, ge=15, le=720)


class OPDBroadcastResponse(BaseModel):
    id: int
    title: str
    message: str
    severity: str
    department_id: Optional[int] = None
    department_name: Optional[str] = None
    doctor_id: Optional[int] = None
    doctor_name: Optional[str] = None
    delay_minutes: Optional[int] = None
    is_active: bool
    expires_at: Optional[str] = None
    created_by_username: str
    created_by_role: str
    created_at: str


# --- Doctor Rx Templates & Quick Macros Schemas ---
class RxTemplateCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    doctor_id: Optional[int] = Field(default=None, ge=1)
    name: str = Field(..., min_length=2, max_length=100)
    diagnosis: str = Field(..., min_length=2, max_length=200)
    medicines: List[MedicineItem] = Field(default_factory=list, max_length=20)
    tests_recommended: Optional[str] = Field(default=None, max_length=300)
    clinical_notes: Optional[str] = Field(default=None, max_length=2000)
    follow_up_days: Optional[int] = Field(default=None, ge=1, le=90)


class RxTemplateResponse(BaseModel):
    id: int
    doctor_id: int
    name: str
    diagnosis: str
    medicines: List[MedicineItem] = Field(default_factory=list)
    tests_recommended: Optional[str] = None
    clinical_notes: Optional[str] = None
    follow_up_days: Optional[int] = None
    is_active: bool = True
    created_at: str


# --- IPD Bed & ICU Availability Tracker Schemas ---
WARD_TYPE_LITERAL = Literal["emergency", "icu", "ccu", "nicu", "general", "semi_private", "private"]
WARD_BED_ACTION_LITERAL = Literal[
    "admit",
    "discharge",
    "reserve",
    "release_reserved",
    "occupy_reserved",
    "mark_maintenance",
    "clear_maintenance",
]


class HospitalWardUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    total_beds: Optional[int] = Field(default=None, ge=0, le=200)
    occupied_beds: Optional[int] = Field(default=None, ge=0, le=200)
    reserved_beds: Optional[int] = Field(default=None, ge=0, le=200)
    maintenance_beds: Optional[int] = Field(default=None, ge=0, le=200)
    ventilators_total: Optional[int] = Field(default=None, ge=0, le=100)
    ventilators_available: Optional[int] = Field(default=None, ge=0, le=100)
    oxygen_beds_total: Optional[int] = Field(default=None, ge=0, le=200)
    oxygen_beds_available: Optional[int] = Field(default=None, ge=0, le=200)
    note: Optional[str] = Field(default=None, max_length=200)
    is_active: Optional[bool] = None


class HospitalWardActionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: WARD_BED_ACTION_LITERAL
    note: Optional[str] = Field(default=None, max_length=200)


class HospitalWardResponse(BaseModel):
    id: int
    ward_code: str
    ward_name: str
    ward_type: str
    floor_level: int
    wing: str
    total_beds: int
    available_beds: int
    occupied_beds: int
    reserved_beds: int
    maintenance_beds: int
    ventilators_total: int
    ventilators_available: int
    oxygen_beds_total: int
    oxygen_beds_available: int
    note: Optional[str] = None
    is_active: bool = True
    updated_by_role: str
    is_baseline: bool = True
    updated_at: str


class HospitalBedsSummaryTotals(BaseModel):
    total_beds: int
    available_beds: int
    occupied_beds: int
    reserved_beds: int
    maintenance_beds: int
    icu_total: int
    icu_available: int
    emergency_total: int
    emergency_available: int
    ventilators_total: int
    ventilators_available: int
    oxygen_beds_total: int
    oxygen_beds_available: int
    active_wards: int


class HospitalBedsSummaryResponse(BaseModel):
    summary: HospitalBedsSummaryTotals
    wards: List[HospitalWardResponse]
    last_updated: Optional[str] = None
    has_desk_update: bool = False


# --- Lab Test Booking Schemas ---
LAB_CATEGORY_LITERAL = Literal["pathology", "radiology", "cardiac"]
LAB_COLLECTION_LITERAL = Literal["walk_in", "home_sample"]
LAB_SLOT_LITERAL = Literal["07:00-09:00", "09:00-11:00", "11:00-13:00", "14:00-16:00", "16:00-18:00"]
LAB_STATUS_LITERAL = Literal["booked", "sample_collected", "processing", "report_ready", "cancelled"]


class LabTestCatalogResponse(BaseModel):
    id: int
    test_code: str
    name: str
    category: str
    fee: float
    fasting_required: bool
    turnaround_label: str
    sample_type: str
    location_label: str
    is_active: bool = True


class LabBookingItemOut(BaseModel):
    test_code: str
    name: str
    category: str
    fee: float
    fasting_required: bool


class LabBookingCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    test_codes: List[str] = Field(..., min_length=1, max_length=12)
    family_member_id: Optional[int] = Field(default=None, ge=1)
    collection_type: LAB_COLLECTION_LITERAL = "walk_in"
    preferred_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    slot_window: LAB_SLOT_LITERAL = "09:00-11:00"
    contact_address: Optional[str] = Field(default=None, max_length=240)
    notes: Optional[str] = Field(default=None, max_length=240)


class LabBookingStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: LAB_STATUS_LITERAL
    notes: Optional[str] = Field(default=None, max_length=240)


class LabBookingResponse(BaseModel):
    id: int
    booking_code: str
    patient_id: int
    patient_name: Optional[str] = None
    patient_phone: Optional[str] = None
    family_member_id: Optional[int] = None
    family_member_name: Optional[str] = None
    family_member_relation: Optional[str] = None
    collection_type: str
    preferred_date: str
    slot_window: str
    items: List[LabBookingItemOut] = Field(default_factory=list)
    total_amount: float
    fasting_required: bool
    status: str
    contact_address: Optional[str] = None
    notes: Optional[str] = None
    sample_collected_at: Optional[str] = None
    report_ready_at: Optional[str] = None
    updated_by_role: str
    created_at: str
    updated_at: str


# --- Pharmacy Queue Schemas ---
PHARMACY_PRIORITY_LITERAL = Literal["normal", "senior", "urgent"]
PHARMACY_STATUS_LITERAL = Literal["waiting", "preparing", "ready", "dispensed", "cancelled"]
PHARMACY_COUNTER_LITERAL = Literal["Counter 1", "Counter 2", "Fast Track"]


class PharmacyTokenCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    prescription_id: Optional[int] = Field(default=None, ge=1)
    priority: PHARMACY_PRIORITY_LITERAL = "normal"
    notes: Optional[str] = Field(default=None, max_length=200)


class PharmacyTokenStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: PHARMACY_STATUS_LITERAL
    counter_number: Optional[PHARMACY_COUNTER_LITERAL] = None
    notes: Optional[str] = Field(default=None, max_length=200)


class PharmacyPublicTokenOut(BaseModel):
    token_number: str
    counter_number: str
    priority: str
    status: str
    items_count: int


class PharmacyDisplayResponse(BaseModel):
    token_date: str
    ready_now: List[PharmacyPublicTokenOut]
    preparing: List[PharmacyPublicTokenOut]
    waiting: List[PharmacyPublicTokenOut]
    waiting_count: int
    preparing_count: int
    ready_count: int
    dispensed_today_count: int
    avg_wait_min: Optional[int] = None


class PharmacyTokenResponse(BaseModel):
    id: int
    token_date: str
    token_number: str
    patient_id: int
    patient_name: Optional[str] = None
    prescription_id: Optional[int] = None
    prescription_number: Optional[str] = None
    counter_number: str
    items_count: int
    priority: str
    status: str
    notes: Optional[str] = None
    ready_at: Optional[str] = None
    dispensed_at: Optional[str] = None
    updated_by_role: str
    created_at: str
    updated_at: str


# --- Insurance / TPA Pre-Authorization Schemas ---
INSURANCE_SCHEME_LITERAL = Literal["pmjay", "mjpjay", "private_tpa", "corporate"]
INSURANCE_STATUS_LITERAL = Literal["submitted", "under_review", "query_raised", "approved", "rejected", "cancelled"]


class InsurancePreAuthCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    family_member_id: Optional[int] = Field(default=None, ge=1)
    scheme_type: INSURANCE_SCHEME_LITERAL
    insurer_name: str = Field(..., min_length=2, max_length=100)
    policy_number: str = Field(..., min_length=4, max_length=64)
    tpa_member_id: Optional[str] = Field(default=None, max_length=64)
    planned_procedure: str = Field(..., min_length=3, max_length=160)
    estimated_amount: float = Field(..., gt=0, le=5000000)
    preferred_admission_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")


class InsurancePreAuthReview(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: INSURANCE_STATUS_LITERAL
    approved_amount: Optional[float] = Field(default=None, ge=0, le=5000000)
    desk_remarks: Optional[str] = Field(default=None, max_length=300)


class InsurancePreAuthResponse(BaseModel):
    id: int
    request_code: str
    patient_id: int
    patient_name: Optional[str] = None
    family_member_id: Optional[int] = None
    family_member_name: Optional[str] = None
    family_member_relation: Optional[str] = None
    scheme_type: str
    insurer_name: str
    policy_number_masked: str
    policy_number: Optional[str] = None
    tpa_member_id: Optional[str] = None
    planned_procedure: str
    estimated_amount: float
    approved_amount: Optional[float] = None
    preferred_admission_date: str
    status: str
    desk_remarks: Optional[str] = None
    updated_by_role: str
    created_at: str
    updated_at: str


# --- Smart Ambulance Dispatch Schemas ---
AMBULANCE_TYPE_LITERAL = Literal["bls", "als", "icu"]
AMBULANCE_UNIT_STATUS_LITERAL = Literal["available", "on_duty", "maintenance"]
AMBULANCE_EMERGENCY_LITERAL = Literal["cardiac", "trauma", "stroke", "maternity", "respiratory", "transfer", "other"]
AMBULANCE_SEVERITY_LITERAL = Literal["critical", "urgent", "planned"]
AMBULANCE_DISPATCH_STATUS_LITERAL = Literal[
    "requested",
    "dispatched",
    "arrived_pickup",
    "en_route_hospital",
    "completed",
    "cancelled",
]


class AmbulanceFleetResponse(BaseModel):
    id: int
    vehicle_code: str
    registration_number: str
    vehicle_type: str
    status: str
    equipment_summary: str
    is_active: bool = True
    updated_at: str


class AmbulanceFleetStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: AMBULANCE_UNIT_STATUS_LITERAL


class AmbulanceDispatchCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    caller_name: str = Field(..., min_length=2, max_length=100)
    caller_phone: str = Field(..., min_length=10, max_length=16)
    pickup_address: str = Field(..., min_length=8, max_length=240)
    landmark: Optional[str] = Field(default=None, max_length=120)
    emergency_type: AMBULANCE_EMERGENCY_LITERAL = "other"
    severity: AMBULANCE_SEVERITY_LITERAL = "urgent"
    ambulance_type_requested: AMBULANCE_TYPE_LITERAL = "bls"
    desk_notes: Optional[str] = Field(default=None, max_length=240)


class AmbulanceDispatchUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: AMBULANCE_DISPATCH_STATUS_LITERAL
    assigned_ambulance_id: Optional[int] = Field(default=None, ge=1)
    eta_minutes: Optional[int] = Field(default=None, ge=1, le=180)
    desk_notes: Optional[str] = Field(default=None, max_length=240)


class AmbulanceTrackResponse(BaseModel):
    dispatch_code: str
    status: str
    emergency_type: str
    severity: str
    ambulance_type_requested: str
    assigned_vehicle_code: Optional[str] = None
    assigned_vehicle_type: Optional[str] = None
    eta_minutes: Optional[int] = None
    desk_notes: Optional[str] = None
    created_at: str
    updated_at: str


class AmbulanceDispatchCreatedResponse(AmbulanceTrackResponse):
    tracking_token: str


class AmbulanceDispatchStaffResponse(AmbulanceTrackResponse):
    id: int
    caller_name: str
    caller_phone: str
    pickup_address: str
    landmark: Optional[str] = None
    assigned_ambulance_id: Optional[int] = None
    updated_by_role: str
