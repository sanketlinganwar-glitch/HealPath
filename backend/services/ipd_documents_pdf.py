"""PDF generators for Digital Informed Consent Certificates and IPD Discharge Summaries.

Uses the existing `fpdf2` dependency and `#062330` / `#006B88` Sanjeevan Hospital letterhead.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional
from fpdf import FPDF

from backend.services.prescription_pdf import _find_unicode_ttf, _latin1_safe


class _HospitalDocPDF(FPDF):
    def __init__(self, doc_title: str, doc_code: str):
        super().__init__(orientation="P", unit="mm", format="A4")
        self.doc_title = doc_title
        self.doc_code = doc_code
        self._unicode_family: Optional[str] = None
        ttf_path = _find_unicode_ttf()
        if ttf_path:
            try:
                self.add_font("HealUnicode", "", ttf_path)
                self.add_font("HealUnicode", "B", ttf_path)
                self.add_font("HealUnicode", "I", ttf_path)
                self._unicode_family = "HealUnicode"
            except Exception:
                self._unicode_family = None
        self.set_auto_page_break(auto=True, margin=18)

    def font(self, style: str = "", size: float = 9.0, mono: bool = False) -> None:
        if mono or not self._unicode_family:
            self.set_font("Courier" if mono else "Helvetica", style, size)
        else:
            self.set_font(self._unicode_family, style, size)

    def txt(self, value: Any) -> str:
        raw = str(value if value is not None else "")
        return raw if self._unicode_family else _latin1_safe(raw)

    def header(self) -> None:
        # #062330 Deep Hospital Navy top band + #006B88 teal stripe
        self.set_fill_color(6, 35, 48)
        self.rect(0, 0, 210, 26, "F")
        self.set_fill_color(0, 107, 136)
        self.rect(0, 26, 210, 1.5, "F")

        self.set_xy(14, 6)
        self.font("B", 13)
        self.set_text_color(255, 255, 255)
        self.cell(125, 6, "SANJEEVAN MULTISPECIALTY HOSPITAL", new_x="LMARGIN", new_y="NEXT")

        self.set_x(14)
        self.font("", 7.5)
        self.set_text_color(178, 224, 236)
        self.cell(125, 4.5, "& Research Institute  |  Mahadev Mandir Road, Ratanlal Plots, Yavatmal 445001", new_x="LMARGIN", new_y="NEXT")
        self.set_x(14)
        self.cell(125, 4.5, "24/7 Emergency & Trauma: +91 95526 25262 / 112  |  HealPath Digital Health Records", new_x="LMARGIN", new_y="NEXT")

        self.set_xy(140, 7)
        self.font("B", 8)
        self.set_text_color(108, 224, 250)
        self.cell(56, 4.5, self.txt(self.doc_title.upper()), align="R", new_x="LMARGIN", new_y="NEXT")
        self.set_x(140)
        self.font("B", 10, mono=True)
        self.set_text_color(255, 255, 255)
        self.cell(56, 6, self.txt(self.doc_code), align="R")

        self.set_y(33)

    def footer(self) -> None:
        self.set_y(-13)
        self.set_draw_color(203, 213, 225)
        self.line(14, self.get_y(), 196, self.get_y())
        self.set_y(-11)
        self.font("", 7)
        self.set_text_color(100, 116, 139)
        self.cell(145, 5, "Sanjeevan Multispecialty Hospital, Yavatmal  |  HealPath Electronic Medical Record", align="L")
        self.cell(37, 5, f"Page {self.page_no()}", align="R")

    def section_heading(self, title: str, fill_rgb=(235, 246, 249), text_rgb=(6, 35, 48)) -> None:
        self.ln(2)
        self.set_x(14)
        self.set_fill_color(*fill_rgb)
        self.set_text_color(*text_rgb)
        self.font("B", 8.5)
        self.cell(182, 6.5, f"  {self.txt(title.upper())}", fill=True, new_x="LMARGIN", new_y="NEXT")
        self.ln(1.5)


def _draw_patient_strip(pdf: _HospitalDocPDF, patient: Dict[str, Any], extra_pairs: List[tuple[str, str]]) -> None:
    pdf.set_fill_color(248, 250, 252)
    pdf.set_draw_color(203, 213, 225)
    y0 = pdf.get_y()
    pdf.rect(14, y0, 182, 20, "DF")

    pdf.set_xy(18, y0 + 2.5)
    pdf.font("B", 8)
    pdf.set_text_color(100, 116, 139)
    pdf.cell(62, 4, "PATIENT NAME / UHID")
    pdf.cell(40, 4, "AGE / SEX / BLOOD")
    pdf.cell(70, 4, "ABHA ID (SELF-DECLARED)")

    pdf.set_xy(18, y0 + 6.5)
    pdf.font("B", 9.5)
    pdf.set_text_color(6, 35, 48)
    pdf.cell(62, 5, pdf.txt(f"{patient.get('name', 'Patient')} ({patient.get('uhid', '—')})"))
    pdf.font("", 9)
    bg = patient.get("blood_group") or "—"
    pdf.cell(40, 5, pdf.txt(f"{patient.get('age', '—')} Y / {str(patient.get('gender', '—')).upper()} / {bg}"))
    abha = patient.get("abha_number") or patient.get("abha_address") or "Not linked"
    pdf.font("", 8.5, mono=bool(patient.get("abha_number")))
    pdf.cell(70, 5, pdf.txt(abha))

    if extra_pairs:
        pdf.set_xy(18, y0 + 13)
        pdf.font("", 8)
        pdf.set_text_color(51, 65, 85)
        line = "   |   ".join(f"{k}: {v}" for k, v in extra_pairs if v)
        pdf.cell(174, 4.5, pdf.txt(line))

    pdf.set_y(y0 + 24)


def generate_consent_pdf(consent: Dict[str, Any], patient: Dict[str, Any]) -> bytes:
    code = consent.get("consent_code") or f"CNS-{consent.get('id', 0)}"
    title_label = consent.get("consent_label") or str(consent.get("consent_type", "Informed Consent")).replace("_", " ").title()
    pdf = _HospitalDocPDF("Digital Consent", code)
    pdf.add_page()

    pdf.font("B", 13)
    pdf.set_text_color(6, 35, 48)
    pdf.cell(182, 7, pdf.txt(title_label), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(1)

    _draw_patient_strip(
        pdf,
        patient,
        [
            ("Procedure / Ward", str(consent.get("procedure_or_ward") or "General Inpatient / OPD")),
            ("Signed At", str(consent.get("signed_at") or "—")[:19].replace("T", " ")),
        ],
    )

    pdf.section_heading("Acknowledged Informed Consent Checklist")
    for idx, item in enumerate(consent.get("acknowledged_items") or [], start=1):
        label = item.get("label") if isinstance(item, dict) else str(item)
        pdf.set_x(16)
        pdf.font("B", 8.5)
        pdf.set_text_color(17, 122, 84)
        pdf.cell(8, 5.5, "[YES]")
        pdf.set_text_color(30, 41, 59)
        pdf.font("", 8.8)
        pdf.multi_cell(170, 5.2, pdf.txt(f"{idx}. {label}"), new_x="LMARGIN", new_y="NEXT")
        pdf.ln(0.8)

    pdf.section_heading("Electronic Acknowledgement & Signer Details")
    pdf.set_fill_color(248, 250, 252)
    pdf.set_draw_color(203, 213, 225)
    y0 = pdf.get_y()
    pdf.rect(14, y0, 182, 26, "DF")
    pdf.set_xy(18, y0 + 3)
    pdf.font("", 9)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(90, 5, pdf.txt(f"Signer Name: {consent.get('signer_name', '—')}"))
    pdf.cell(84, 5, pdf.txt(f"Relation to Patient: {str(consent.get('signer_relation', 'self')).replace('_', ' ').title()}"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_x(18)
    pdf.cell(90, 5, pdf.txt(f"Witness: {consent.get('witness_name') or 'Not specified'}"))
    pdf.cell(84, 5, pdf.txt(f"Timestamp: {str(consent.get('signed_at') or '—')[:19].replace('T', ' ')}"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_x(18)
    pdf.font("B", 9.5)
    pdf.set_text_color(6, 35, 48)
    pdf.cell(174, 6, pdf.txt(f"Typed Electronic Signature: {consent.get('signature_text', '—')}"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_x(18)
    pdf.font("", 7, mono=True)
    pdf.set_text_color(71, 85, 105)
    pdf.cell(174, 4.5, pdf.txt(f"Integrity SHA-256: {consent.get('content_sha256', '')}"))

    pdf.set_y(y0 + 32)
    pdf.set_fill_color(255, 251, 235)
    pdf.set_draw_color(252, 211, 77)
    pdf.font("", 7.8)
    pdf.set_text_color(120, 53, 15)
    pdf.multi_cell(
        182,
        4.6,
        pdf.txt(
            "Notice: This is a HealPath electronic patient acknowledgement record protected by a SHA-256 integrity "
            "digest. It is not an Aadhaar eSign certificate and does not replace physical legal documentation where "
            "mandated by hospital policy or applicable Indian law."
        ),
        border=1,
        fill=True,
    )
    return bytes(pdf.output())


def generate_discharge_summary_pdf(
    summary: Dict[str, Any],
    patient: Dict[str, Any],
    doctor: Optional[Dict[str, Any]] = None,
) -> bytes:
    code = summary.get("summary_code") or f"DS-{summary.get('id', 0)}"
    pdf = _HospitalDocPDF("IPD Discharge Summary", code)
    pdf.add_page()

    doctor_name = (doctor or {}).get("name") or summary.get("doctor_name") or "Attending Consultant"
    doctor_reg = (doctor or {}).get("registration_number") or summary.get("doctor_registration") or "—"
    status_label = str(summary.get("discharge_status") or "improved").upper()

    _draw_patient_strip(
        pdf,
        patient,
        [
            ("Admitted", str(summary.get("admission_date") or "—")),
            ("Discharged", str(summary.get("discharge_date") or "—")),
            ("Ward", str(summary.get("ward_name") or "IPD")),
            ("Condition", status_label),
        ],
    )

    pdf.section_heading("Diagnosis & Clinical Summary")
    pdf.set_x(16)
    pdf.font("B", 8.5)
    pdf.set_text_color(6, 35, 48)
    pdf.cell(42, 5, "Admission Diagnosis:")
    pdf.font("", 8.8)
    pdf.set_text_color(30, 41, 59)
    pdf.multi_cell(136, 5, pdf.txt(summary.get("admission_diagnosis") or "—"), new_x="LMARGIN", new_y="NEXT")

    pdf.set_x(16)
    pdf.font("B", 8.5)
    pdf.set_text_color(6, 35, 48)
    pdf.cell(42, 5, "Final Diagnosis:")
    pdf.font("B", 8.8)
    pdf.set_text_color(0, 91, 117)
    pdf.multi_cell(136, 5, pdf.txt(summary.get("final_diagnosis") or "—"), new_x="LMARGIN", new_y="NEXT")

    if summary.get("procedures_performed"):
        pdf.set_x(16)
        pdf.font("B", 8.5)
        pdf.set_text_color(6, 35, 48)
        pdf.cell(42, 5, "Procedures Performed:")
        pdf.font("", 8.8)
        pdf.set_text_color(30, 41, 59)
        pdf.multi_cell(136, 5, pdf.txt(summary.get("procedures_performed")), new_x="LMARGIN", new_y="NEXT")

    pdf.ln(1.5)
    pdf.section_heading("Hospital Course")
    pdf.set_x(16)
    pdf.font("", 8.8)
    pdf.set_text_color(30, 41, 59)
    pdf.multi_cell(178, 5, pdf.txt(summary.get("hospital_course") or "—"))

    if summary.get("investigations_summary"):
        pdf.section_heading("Key Investigations")
        pdf.set_x(16)
        pdf.font("", 8.6)
        pdf.set_text_color(30, 41, 59)
        pdf.multi_cell(178, 4.8, pdf.txt(summary.get("investigations_summary")))

    pdf.section_heading("Discharge Medications")
    meds = summary.get("discharge_medicines") or []
    if meds:
        pdf.set_x(14)
        pdf.set_fill_color(241, 245, 249)
        pdf.set_draw_color(203, 213, 225)
        pdf.font("B", 8)
        pdf.set_text_color(15, 23, 42)
        pdf.cell(62, 6, "  Medicine", border=1, fill=True)
        pdf.cell(32, 6, " Dosage", border=1, fill=True)
        pdf.cell(30, 6, " Duration", border=1, fill=True)
        pdf.cell(58, 6, " Instructions", border=1, fill=True, new_x="LMARGIN", new_y="NEXT")
        pdf.font("", 8)
        for m in meds:
            pdf.set_x(14)
            pdf.cell(62, 6, pdf.txt(f"  {m.get('name', '—')}")[:38], border=1)
            pdf.cell(32, 6, pdf.txt(f" {m.get('dosage') or m.get('frequency') or '—'}")[:18], border=1)
            pdf.cell(30, 6, pdf.txt(f" {m.get('duration') or '—'}")[:16], border=1)
            pdf.cell(58, 6, pdf.txt(f" {m.get('instructions') or 'As directed'}")[:36], border=1, new_x="LMARGIN", new_y="NEXT")
    else:
        pdf.set_x(16)
        pdf.font("", 8.5)
        pdf.cell(178, 5, "No discharge medications listed.")

    if summary.get("diet_and_activity"):
        pdf.section_heading("Diet & Activity Advice")
        pdf.set_x(16)
        pdf.font("", 8.6)
        pdf.set_text_color(30, 41, 59)
        pdf.multi_cell(178, 4.8, pdf.txt(summary.get("diet_and_activity")))

    if summary.get("warning_signs"):
        pdf.ln(2)
        pdf.set_fill_color(254, 242, 242)
        pdf.set_draw_color(252, 165, 165)
        pdf.set_text_color(153, 27, 27)
        pdf.font("B", 8.5)
        pdf.set_x(14)
        pdf.cell(182, 5.8, "  WHEN TO SEEK IMMEDIATE EMERGENCY CARE (RED FLAGS)", border="LTR", fill=True, new_x="LMARGIN", new_y="NEXT")
        pdf.font("", 8.5)
        pdf.set_x(14)
        pdf.multi_cell(182, 4.8, pdf.txt(f"  {summary.get('warning_signs')}"), border="LBR", fill=True)

    pdf.section_heading("Follow-Up & Clinician Verification")
    pdf.set_x(16)
    pdf.font("", 8.8)
    pdf.set_text_color(30, 41, 59)
    fu_line = f"Follow-Up Date: {summary.get('follow_up_date') or 'As advised by doctor'}"
    pdf.cell(178, 5, pdf.txt(fu_line), new_x="LMARGIN", new_y="NEXT")
    if summary.get("follow_up_instructions"):
        pdf.set_x(16)
        pdf.multi_cell(178, 4.8, pdf.txt(summary.get("follow_up_instructions")))

    pdf.ln(4)
    pdf.set_x(16)
    pdf.font("B", 9)
    pdf.set_text_color(6, 35, 48)
    pdf.cell(110, 5, pdf.txt(f"Attending Consultant: {doctor_name}  (Reg: {doctor_reg})"))
    pdf.font("", 7, mono=True)
    pdf.set_text_color(71, 85, 105)
    pdf.cell(68, 5, pdf.txt(f"SHA-256: {str(summary.get('signature_hash') or '')[:24]}..."), align="R")

    return bytes(pdf.output())
