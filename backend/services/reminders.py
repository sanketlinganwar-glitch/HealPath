"""Pure helpers for medicine reminder scheduling, frequency parsing, and dose tracking."""

from __future__ import annotations

import json
import re
from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

VALID_SLOTS: Tuple[str, ...] = ("morning", "afternoon", "evening", "night")

DEFAULT_SLOT_TIMES: Dict[str, str] = {
    "morning": "08:00",
    "afternoon": "13:00",
    "evening": "18:00",
    "night": "21:00",
}

_TIME_HHMM_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")
_HYPHEN_PATTERN_RE = re.compile(r"^\s*([0-9]+(?:\.[0-9]+)?|½)\s*(?:-\s*([0-9]+(?:\.[0-9]+)?|½)\s*){2,3}$")


def _is_nonzero_dose(token: str) -> bool:
    t = token.strip()
    if t == "½":
        return True
    try:
        return float(t) > 0
    except ValueError:
        return False


def parse_frequency_to_slots(frequency: Optional[str]) -> Tuple[List[str], bool, bool]:
    """Parse common clinical frequency notations into reminder slots.

    Returns ``(slots, is_sos, needs_review)``:
    - ``is_sos=True`` for PRN / SOS / as-needed medicines (no automatic fixed schedule is invented).
    - ``needs_review=True`` when the text did not match a known pattern, so the UI asks the patient
      to confirm the exact timing against their printed prescription.
    """
    raw = (frequency or "").strip().lower()
    if not raw:
        return (["morning"], False, True)

    if re.search(r"\b(sos|prn|as\s+needed|when\s+needed|when\s+required|if\s+needed|stat)\b", raw):
        return ([], True, False)

    # Indian prescription shorthand like 1-0-1, 1-1-1, 0-0-1, 1-1-1-1, 0.5-0-0.5
    compact = re.sub(r"\s+", "", raw)
    if _HYPHEN_PATTERN_RE.match(compact):
        parts = compact.split("-")
        if len(parts) == 3:
            slot_order = ("morning", "afternoon", "night")
        else:
            slot_order = ("morning", "afternoon", "evening", "night")
        slots = [slot_order[i] for i, part in enumerate(parts) if _is_nonzero_dose(part)]
        return (slots, False, False) if slots else ([], True, False)

    if re.search(r"\b(qid|qds|four\s+times|4\s*times|every\s*6\s*h)\b", raw):
        return (["morning", "afternoon", "evening", "night"], False, False)
    if re.search(r"\b(tds|tid|thrice|three\s+times|3\s*times|every\s*8\s*h)\b", raw):
        return (["morning", "afternoon", "night"], False, False)
    if re.search(r"\b(bd|bid|twice|two\s+times|2\s*times|every\s*12\s*h|morning\s*(?:and|&)\s*night)\b", raw):
        return (["morning", "night"], False, False)
    if re.search(r"\b(hs|qhs|bed\s*time|at\s+night|night\s*only|nightly)\b", raw):
        return (["night"], False, False)
    if re.search(r"\b(afternoon|noon)\b", raw) and "morning" not in raw and "night" not in raw:
        return (["afternoon"], False, False)
    if re.search(r"\b(evening)\b", raw) and "morning" not in raw and "night" not in raw:
        return (["evening"], False, False)
    if re.search(r"\b(od|qd|once\s+daily|once\s+a\s+day|1\s*time|daily|every\s*day|morning\s*only)\b", raw):
        return (["morning"], False, False)

    # Do not guess multi-dose schedules for unrecognized prose.
    return (["morning"], False, True)


def parse_duration_days(duration: Optional[str]) -> Optional[int]:
    """Parse duration text like '5 days', '2 weeks', or '1 month' into a bounded day count (1..365)."""
    raw = (duration or "").strip().lower()
    if not raw:
        return None
    if re.search(r"\b(continue|ongoing|lifelong|long\s*term)\b", raw):
        return None

    m = re.search(r"(\d+)\s*(day|days|d|week|weeks|wk|wks|month|months|mo|mos)\b", raw)
    if not m:
        return None
    qty = int(m.group(1))
    unit = m.group(2)
    if qty <= 0:
        return None
    if unit in ("week", "weeks", "wk", "wks"):
        days = qty * 7
    elif unit in ("month", "months", "mo", "mos"):
        days = qty * 30
    else:
        days = qty
    return max(1, min(365, days))


def normalize_slots(slots: Optional[List[str]]) -> List[str]:
    """Deduplicate and order valid reminder slots."""
    seen = set()
    ordered: List[str] = []
    for candidate in VALID_SLOTS:
        if slots and candidate in slots and candidate not in seen:
            seen.add(candidate)
            ordered.append(candidate)
    return ordered


def normalize_custom_times(custom_times: Optional[Dict[str, str]], active_slots: List[str]) -> Dict[str, str]:
    """Build a sanitized HH:MM slot-time mapping covering active_slots."""
    out: Dict[str, str] = {}
    src = custom_times if isinstance(custom_times, dict) else {}
    for slot in active_slots:
        val = str(src.get(slot, "")).strip()
        if _TIME_HHMM_RE.match(val):
            out[slot] = val
        else:
            out[slot] = DEFAULT_SLOT_TIMES[slot]
    return out


def parse_json_list(raw: Optional[str]) -> List[str]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return []


def parse_json_dict(raw: Optional[str]) -> Dict:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def prune_taken_log(log: Dict[str, List[str]], ref_date: date, keep_days: int = 60) -> Dict[str, List[str]]:
    """Keep only recent date keys in taken_log_json so row size stays bounded."""
    cutoff = (ref_date - timedelta(days=keep_days)).isoformat()
    cleaned: Dict[str, List[str]] = {}
    for key, vals in log.items():
        if isinstance(key, str) and key >= cutoff and isinstance(vals, list):
            valid_vals = normalize_slots([str(v) for v in vals])
            if valid_vals:
                cleaned[key] = valid_vals
    return cleaned


def is_reminder_due_on_date(
    *,
    is_active: bool,
    start_date: date,
    end_date: Optional[date],
    target_date: date,
) -> bool:
    if not is_active:
        return False
    if target_date < start_date:
        return False
    if end_date is not None and target_date > end_date:
        return False
    return True
