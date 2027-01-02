"""ABDM / ABHA Sandbox Readiness & HL7 FHIR R4 Prescription Bundle Builder.

Important honesty / compliance note:
- ABHA numbers and addresses stored by HealPath are *optional, self-declared*
  patient identifiers validated strictly for ABDM format compliance.
- HealPath does NOT claim live NHA/ABDM gateway verification unless formally
  integrated and certified with NHA sandbox/production APIs.
- Generated FHIR R4 Bundles follow the NRCeS India ABDM PrescriptionRecord
  document structure (`Composition`, `Patient`, `Practitioner`, `Organization`,
  `Condition`, `MedicationRequest`) for interoperability demos and future
  sandbox integration.
"""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

_ABHA_ADDRESS_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,60}@(abdm|sbx)$")
_HOSPITAL_NAME = "Sanjeevan Multispecialty Hospital & Research Institute"
_HOSPITAL_CITY = "Yavatmal"
_HOSPITAL_STATE = "Maharashtra"
_HOSPITAL_POSTAL = "445001"
_HOSPITAL_PHONE = "+91-95526-25262"


def normalize_abha_number(raw: Optional[str]) -> Optional[str]:
    """Validate and format a 14-digit ABHA Number as ``XX-XXXX-XXXX-XXXX``.

    Returns ``None`` when blank/omitted so the field stays cleanly optional.
    Raises ``ValueError`` for non-empty malformed input.
    """
    if raw is None:
        return None
    stripped = str(raw).strip()
    if not stripped:
        return None
    # Allow only digits, spaces, and hyphens before checking exact 14 digits.
    if not re.fullmatch(r"[\d\s-]+", stripped):
        raise ValueError("ABHA Number must contain 14 digits (format: XX-XXXX-XXXX-XXXX).")
    digits = re.sub(r"\D", "", stripped)
    if len(digits) != 14:
        raise ValueError("ABHA Number must contain exactly 14 digits (format: XX-XXXX-XXXX-XXXX).")
    return f"{digits[0:2]}-{digits[2:6]}-{digits[6:10]}-{digits[10:14]}"


def normalize_abha_address(raw: Optional[str]) -> Optional[str]:
    """Validate and lowercase an ABHA Address (PHR handle ending in @abdm or @sbx).

    Returns ``None`` when blank/omitted. Raises ``ValueError`` if malformed.
    """
    if raw is None:
        return None
    cleaned = str(raw).strip().lower()
    if not cleaned:
        return None
    if not _ABHA_ADDRESS_RE.fullmatch(cleaned):
        raise ValueError(
            "ABHA Address must be a valid handle ending in @abdm or @sbx (e.g. name@sbx)."
        )
    return cleaned


def _iso_utc_or_raw(value: Optional[str]) -> str:
    if value and isinstance(value, str):
        text = value.strip()
        if text:
            if text.endswith("Z") or "+" in text[10:]:
                return text
            return f"{text}+05:30"
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _safe_gender(value: Optional[str]) -> str:
    g = str(value or "").strip().lower()
    if g in ("male", "female", "other"):
        return g
    return "unknown"


def _urn(kind: str, suffix: Any) -> str:
    return f"urn:healpath:{kind}:{suffix}"


def build_fhir_prescription_bundle(rx_dict: Dict[str, Any]) -> Dict[str, Any]:
    """Build an HL7 FHIR R4 ``Bundle`` (``type: document``) for a HealPath prescription.

    Aligns with NRCeS India ABDM PrescriptionRecord concepts without making
    unverified claims of live NHA gateway certification.
    """
    rx_id = rx_dict.get("id") or 0
    rx_number = rx_dict.get("prescription_number") or f"RX-{rx_id}"
    issued_at = _iso_utc_or_raw(rx_dict.get("signed_at") or rx_dict.get("created_at"))
    patient_raw = rx_dict.get("patient") or {}
    uhid = patient_raw.get("uhid") or f"SH-445001-{int(patient_raw.get('id') or 0):04d}"
    abha_number = patient_raw.get("abha_number") or None
    abha_address = patient_raw.get("abha_address") or None

    patient_urn = f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, _urn('patient', uhid))}"
    practitioner_key = rx_dict.get("doctor_registration") or rx_dict.get("doctor_name") or "doctor"
    practitioner_urn = f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, _urn('practitioner', practitioner_key))}"
    org_urn = f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, 'urn:healpath:org:sanjeevan-yavatmal')}"
    composition_urn = f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, _urn('rx-composition', rx_number))}"
    condition_urn = f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, _urn('rx-condition', rx_number))}"

    patient_identifiers: List[Dict[str, Any]] = [
        {
            "type": {
                "coding": [
                    {
                        "system": "http://terminology.hl7.org/CodeSystem/v2-0203",
                        "code": "MR",
                        "display": "Medical record number",
                    }
                ]
            },
            "system": "https://healpath.sanjeevan.local/uhid",
            "value": uhid,
        }
    ]
    if abha_number:
        patient_identifiers.append(
            {
                "type": {
                    "coding": [
                        {
                            "system": "https://nrces.in/ndhm/fhir/r4/CodeSystem/ndhm-identifier-type-code",
                            "code": "ABHA",
                            "display": "Ayushman Bharat Health Account (ABHA) Number",
                        }
                    ]
                },
                "system": "https://healthid.ndhm.gov.in",
                "value": abha_number,
                "extension": [
                    {
                        "url": "https://healpath.sanjeevan.local/fhir/StructureDefinition/verification-status",
                        "valueString": "self-declared-sandbox",
                    }
                ],
            }
        )
    if abha_address:
        patient_identifiers.append(
            {
                "type": {
                    "text": "ABHA Address (PHR Handle — Self-declared)"
                },
                "system": "https://healthid.ndhm.gov.in/address",
                "value": abha_address,
            }
        )

    patient_resource: Dict[str, Any] = {
        "resourceType": "Patient",
        "id": patient_urn.removeprefix("urn:uuid:"),
        "meta": {
            "profile": ["https://nrces.in/ndhm/fhir/r4/StructureDefinition/Patient"]
        },
        "identifier": patient_identifiers,
        "name": [{"text": patient_raw.get("name") or "Patient"}],
        "gender": _safe_gender(patient_raw.get("gender")),
    }
    if patient_raw.get("phone") and not str(patient_raw.get("phone")).startswith("00"):
        patient_resource["telecom"] = [
            {"system": "phone", "value": f"+91-{str(patient_raw['phone'])[-10:]}"}
        ]
    if patient_raw.get("blood_group"):
        patient_resource["extension"] = [
            {
                "url": "https://healpath.sanjeevan.local/fhir/StructureDefinition/blood-group",
                "valueString": str(patient_raw["blood_group"]),
            }
        ]

    practitioner_identifiers: List[Dict[str, Any]] = []
    if rx_dict.get("doctor_registration"):
        practitioner_identifiers.append(
            {
                "system": "https://www.maharashtramedicalcouncil.in",
                "value": str(rx_dict["doctor_registration"]),
            }
        )
    practitioner_resource: Dict[str, Any] = {
        "resourceType": "Practitioner",
        "id": practitioner_urn.removeprefix("urn:uuid:"),
        "meta": {
            "profile": ["https://nrces.in/ndhm/fhir/r4/StructureDefinition/Practitioner"]
        },
        "name": [{"text": rx_dict.get("doctor_name") or "Attending Physician"}],
    }
    if practitioner_identifiers:
        practitioner_resource["identifier"] = practitioner_identifiers
    if rx_dict.get("doctor_qualification"):
        practitioner_resource["qualification"] = [
            {"code": {"text": str(rx_dict["doctor_qualification"])}}
        ]

    organization_resource: Dict[str, Any] = {
        "resourceType": "Organization",
        "id": org_urn.removeprefix("urn:uuid:"),
        "meta": {
            "profile": ["https://nrces.in/ndhm/fhir/r4/StructureDefinition/Organization"]
        },
        "name": _HOSPITAL_NAME,
        "telecom": [{"system": "phone", "value": _HOSPITAL_PHONE}],
        "address": [
            {
                "line": ["Mahadev Mandir Road, Ratanlal Plots"],
                "city": _HOSPITAL_CITY,
                "state": _HOSPITAL_STATE,
                "postalCode": _HOSPITAL_POSTAL,
                "country": "IN",
            }
        ],
    }

    diagnosis_text = (rx_dict.get("diagnosis") or "").strip()
    entries: List[Dict[str, Any]] = []
    section_entries: List[Dict[str, str]] = []

    condition_resource: Optional[Dict[str, Any]] = None
    if diagnosis_text:
        condition_resource = {
            "resourceType": "Condition",
            "id": condition_urn.removeprefix("urn:uuid:"),
            "meta": {
                "profile": ["https://nrces.in/ndhm/fhir/r4/StructureDefinition/Condition"]
            },
            "subject": {"reference": patient_urn},
            "code": {"text": diagnosis_text},
            "recordedDate": issued_at,
        }

    med_entries: List[Dict[str, Any]] = []
    for idx, med in enumerate(rx_dict.get("medicines") or [], start=1):
        med_urn = f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, _urn('rx-med', f'{rx_number}-{idx}'))}"
        med_name = str(med.get("name") or f"Medicine {idx}").strip()
        dosage_text_parts = [
            str(med.get("dosage")).strip() if med.get("dosage") else "",
            str(med.get("frequency")).strip() if med.get("frequency") else "",
            str(med.get("duration")).strip() if med.get("duration") else "",
            str(med.get("instructions")).strip() if med.get("instructions") else "",
        ]
        dosage_text = " | ".join(p for p in dosage_text_parts if p) or "As directed by physician"

        med_resource: Dict[str, Any] = {
            "resourceType": "MedicationRequest",
            "id": med_urn.removeprefix("urn:uuid:"),
            "meta": {
                "profile": ["https://nrces.in/ndhm/fhir/r4/StructureDefinition/MedicationRequest"]
            },
            "status": "active",
            "intent": "order",
            "medicationCodeableConcept": {"text": med_name},
            "subject": {"reference": patient_urn},
            "authoredOn": issued_at,
            "requester": {"reference": practitioner_urn},
            "dosageInstruction": [{"text": dosage_text}],
        }
        if condition_resource:
            med_resource["reasonReference"] = [{"reference": condition_urn}]
        med_entries.append({"fullUrl": med_urn, "resource": med_resource})
        section_entries.append({"reference": med_urn})

    if rx_dict.get("clinical_notes") or rx_dict.get("tests_recommended") or rx_dict.get("follow_up_date"):
        notes: List[Dict[str, str]] = []
        if rx_dict.get("clinical_notes"):
            notes.append({"text": f"Clinical Notes: {rx_dict['clinical_notes']}"})
        if rx_dict.get("tests_recommended"):
            notes.append({"text": f"Tests Recommended: {rx_dict['tests_recommended']}"})
        if rx_dict.get("follow_up_date"):
            notes.append({"text": f"Follow-Up Date: {rx_dict['follow_up_date']}"})
        if med_entries:
            med_entries[0]["resource"]["note"] = notes

    composition_sections: List[Dict[str, Any]] = [
        {
            "title": "Prescription Medicines",
            "code": {
                "coding": [
                    {
                        "system": "http://loinc.org",
                        "code": "57833-6",
                        "display": "Prescription for medication",
                    }
                ]
            },
            "entry": section_entries,
        }
    ]
    if condition_resource:
        composition_sections.insert(
            0,
            {
                "title": "Diagnosis",
                "entry": [{"reference": condition_urn}],
            },
        )

    composition_resource: Dict[str, Any] = {
        "resourceType": "Composition",
        "id": composition_urn.removeprefix("urn:uuid:"),
        "meta": {
            "profile": ["https://nrces.in/ndhm/fhir/r4/StructureDefinition/PrescriptionRecord"]
        },
        "status": "final",
        "type": {
            "coding": [
                {
                    "system": "http://loinc.org",
                    "code": "57833-6",
                    "display": "Prescription for medication",
                }
            ],
            "text": "Prescription Record",
        },
        "subject": {"reference": patient_urn},
        "date": issued_at,
        "author": [{"reference": practitioner_urn}],
        "title": f"Prescription Record — {rx_number}",
        "custodian": {"reference": org_urn},
        "section": composition_sections,
    }

    entries.append({"fullUrl": composition_urn, "resource": composition_resource})
    entries.append({"fullUrl": patient_urn, "resource": patient_resource})
    entries.append({"fullUrl": practitioner_urn, "resource": practitioner_resource})
    entries.append({"fullUrl": org_urn, "resource": organization_resource})
    if condition_resource:
        entries.append({"fullUrl": condition_urn, "resource": condition_resource})
    entries.extend(med_entries)

    return {
        "resourceType": "Bundle",
        "id": f"healpath-rx-{rx_number}",
        "meta": {
            "versionId": "1",
            "lastUpdated": issued_at,
            "profile": ["https://nrces.in/ndhm/fhir/r4/StructureDefinition/DocumentBundle"],
        },
        "identifier": {
            "system": "https://healpath.sanjeevan.local/prescriptions",
            "value": rx_number,
        },
        "type": "document",
        "timestamp": issued_at,
        "entry": entries,
        "_healpathMeta": {
            "standard": "HL7 FHIR R4 (NRCeS India ABDM PrescriptionRecord aligned)",
            "sandboxStatus": "ready-self-declared",
            "disclaimer": (
                "Exported for ABDM/NRCeS sandbox interoperability. HealPath has not "
                "transmitted this document to live NHA gateways and ABHA fields are self-declared."
            ),
            "signatureHashPresent": bool(rx_dict.get("signature_hash")),
        },
    }
