"""Doctor Analytics, Queue SLA Compliance & Daily Hospital Summary CSV/PDF Export."""
from __future__ import annotations

import csv
import io
from collections import defaultdict
from datetime import timedelta
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from backend.config import get_hospital_now, get_hospital_today
from backend.models import Department, Doctor, Token
from backend.services.ipd_documents_pdf import _HospitalDocPDF

_NO_SHOW_STATUSES = {"skipped", "no_show", "cancelled"}


def _csv_safe(value: Any) -> str:
    """Neutralize spreadsheet formula injection (CWE-1236) on string cells."""
    text = str(value if value is not None else "")
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def _window_bounds(time_range: str):
    today = get_hospital_today()
    if time_range == "7d":
        return today - timedelta(days=6), today
    if time_range == "30d":
        return today - timedelta(days=29), today
    return today, today


def build_sla_dashboard(
    db: Session,
    *,
    time_range: str = "today",
    target_sla_min: int = 15,
    doctor_id: Optional[int] = None,
) -> Dict[str, Any]:
    start_date, end_date = _window_bounds(time_range)
    q = db.query(Token).filter(Token.token_date >= start_date, Token.token_date <= end_date)
    if doctor_id is not None:
        q = q.filter(Token.doctor_id == doctor_id)
    tokens: List[Token] = q.all()

    depts_by_id = {d.id: d for d in db.query(Department).all()}
    docs_by_id = {doc.id: doc for doc in db.query(Doctor).all()}

    hourly_map: Dict[int, Dict[str, int]] = {
        h: {"arrivals": 0, "completed": 0, "no_show": 0} for h in range(9, 19)
    }
    dept_buckets: Dict[int, Dict[str, Any]] = defaultdict(
        lambda: {"tokens": 0, "completed": 0, "no_show": 0, "waits": [], "within_sla": 0, "wait_samples": 0}
    )
    doc_buckets: Dict[int, Dict[str, Any]] = defaultdict(
        lambda: {"tokens": 0, "completed": 0, "waits": [], "consults": []}
    )

    all_waits: List[float] = []
    all_consults: List[float] = []
    completed_count = 0
    waiting_count = 0
    in_progress_count = 0
    no_show_count = 0
    within_sla_total = 0

    for tok in tokens:
        st = str(tok.status or "").lower()
        created = tok.created_at
        if created:
            hr = min(max(created.hour, 9), 18)
            hourly_map[hr]["arrivals"] += 1
            if st == "completed":
                hourly_map[hr]["completed"] += 1
            elif st in _NO_SHOW_STATUSES:
                hourly_map[hr]["no_show"] += 1

        if st == "completed":
            completed_count += 1
        elif st == "waiting":
            waiting_count += 1
        elif st == "in_progress":
            in_progress_count += 1
        elif st in _NO_SHOW_STATUSES:
            no_show_count += 1

        dbkt = dept_buckets[tok.department_id]
        dbkt["tokens"] += 1
        if st == "completed":
            dbkt["completed"] += 1
        elif st in _NO_SHOW_STATUSES:
            dbkt["no_show"] += 1

        wait_min: Optional[float] = None
        if tok.created_at and tok.called_at:
            delta = (tok.called_at - tok.created_at).total_seconds() / 60.0
            if 0 <= delta <= 480:
                wait_min = delta
                all_waits.append(wait_min)
                dbkt["waits"].append(wait_min)
                dbkt["wait_samples"] += 1
                if wait_min <= target_sla_min:
                    within_sla_total += 1
                    dbkt["within_sla"] += 1

        consult_min: Optional[float] = None
        if tok.called_at and tok.completed_at:
            cdelta = (tok.completed_at - tok.called_at).total_seconds() / 60.0
            if 0 <= cdelta <= 240:
                consult_min = cdelta
                all_consults.append(consult_min)

        if tok.doctor_id:
            docb = doc_buckets[tok.doctor_id]
            docb["tokens"] += 1
            if st == "completed":
                docb["completed"] += 1
            if wait_min is not None:
                docb["waits"].append(wait_min)
            if consult_min is not None:
                docb["consults"].append(consult_min)

    total = len(tokens)
    avg_wait = round(sum(all_waits) / len(all_waits), 1) if all_waits else 0.0
    avg_consult = round(sum(all_consults) / len(all_consults), 1) if all_consults else 0.0
    no_show_rate = round((no_show_count / total) * 100.0, 1) if total > 0 else 0.0
    sla_compliance = round((within_sla_total / len(all_waits)) * 100.0, 1) if all_waits else 0.0

    hourly_load = [
        {
            "hour": h,
            "label": f"{h:02d}:00",
            "arrivals": hourly_map[h]["arrivals"],
            "completed": hourly_map[h]["completed"],
            "no_show": hourly_map[h]["no_show"],
        }
        for h in range(9, 19)
    ]
    peak_entry = max(hourly_load, key=lambda x: x["arrivals"], default=None)
    peak_label = peak_entry["label"] if peak_entry and peak_entry["arrivals"] > 0 else "—"

    top_departments = []
    for dept_id, bkt in dept_buckets.items():
        d_obj = depts_by_id.get(dept_id)
        d_avg = round(sum(bkt["waits"]) / len(bkt["waits"]), 1) if bkt["waits"] else 0.0
        d_comp = round((bkt["within_sla"] / bkt["wait_samples"]) * 100.0, 1) if bkt["wait_samples"] else 0.0
        if not bkt["waits"]:
            sla_status = "no_data"
        elif d_avg <= target_sla_min:
            sla_status = "within_sla"
        elif d_avg <= target_sla_min * 1.25:
            sla_status = "near_sla"
        else:
            sla_status = "breached"
        top_departments.append(
            {
                "department_id": dept_id,
                "department_name": d_obj.name if d_obj else f"Dept #{dept_id}",
                "tokens": bkt["tokens"],
                "completed": bkt["completed"],
                "no_show": bkt["no_show"],
                "avg_wait_min": d_avg,
                "sla_compliance_pct": d_comp,
                "sla_status": sla_status,
            }
        )
    top_departments.sort(key=lambda x: (-x["tokens"], x["department_name"]))

    doctor_performance = []
    for doc_id, bkt in doc_buckets.items():
        doc_obj = docs_by_id.get(doc_id)
        dept_obj = depts_by_id.get(doc_obj.department_id) if doc_obj else None
        doctor_performance.append(
            {
                "doctor_id": doc_id,
                "doctor_name": doc_obj.name if doc_obj else f"Doctor #{doc_id}",
                "department_name": dept_obj.name if dept_obj else "—",
                "tokens": bkt["tokens"],
                "completed": bkt["completed"],
                "avg_wait_min": round(sum(bkt["waits"]) / len(bkt["waits"]), 1) if bkt["waits"] else 0.0,
                "avg_consult_min": round(sum(bkt["consults"]) / len(bkt["consults"]), 1) if bkt["consults"] else 0.0,
            }
        )
    doctor_performance.sort(key=lambda x: (-x["completed"], -x["tokens"], x["doctor_name"]))

    return {
        "range": time_range,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "generated_at": get_hospital_now().isoformat(),
        "kpis": {
            "total_tokens": total,
            "completed": completed_count,
            "waiting": waiting_count,
            "in_progress": in_progress_count,
            "no_show_count": no_show_count,
            "no_show_rate_pct": no_show_rate,
            "avg_wait_min": avg_wait,
            "avg_consult_min": avg_consult,
            "target_sla_min": target_sla_min,
            "sla_compliance_pct": sla_compliance,
            "wait_sample_size": len(all_waits),
            "peak_hour_label": peak_label,
        },
        "hourly_load": hourly_load,
        "top_departments": top_departments,
        "doctor_performance": doctor_performance,
    }


def render_sla_csv(data: Dict[str, Any]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    k = data["kpis"]
    writer.writerow(["HealPath Daily Hospital Queue SLA Summary"])
    writer.writerow(["Window", f"{data['start_date']} to {data['end_date']}", "Range", data["range"]])
    writer.writerow(["Target SLA (min)", k["target_sla_min"], "Peak Hour", k["peak_hour_label"]])
    writer.writerow([])
    writer.writerow(["KPI", "Value"])
    writer.writerow(["Total OPD Tokens", k["total_tokens"]])
    writer.writerow(["Completed", k["completed"]])
    writer.writerow(["No-Show / Skipped", k["no_show_count"]])
    writer.writerow(["No-Show Rate (%)", k["no_show_rate_pct"]])
    writer.writerow(["Average Wait (min)", k["avg_wait_min"]])
    writer.writerow(["Average Consult (min)", k["avg_consult_min"]])
    writer.writerow(["SLA Compliance (%)", k["sla_compliance_pct"]])
    writer.writerow([])

    writer.writerow(["Department", "Tokens", "Completed", "No-Show", "Avg Wait (min)", "SLA Compliance (%)", "SLA Status"])
    for d in data["top_departments"]:
        writer.writerow([
            _csv_safe(d["department_name"]),
            d["tokens"],
            d["completed"],
            d["no_show"],
            d["avg_wait_min"],
            d["sla_compliance_pct"],
            d["sla_status"],
        ])
    writer.writerow([])

    writer.writerow(["Doctor", "Department", "Tokens", "Completed", "Avg Wait (min)", "Avg Consult (min)"])
    for doc in data["doctor_performance"]:
        writer.writerow([
            _csv_safe(doc["doctor_name"]),
            _csv_safe(doc["department_name"]),
            doc["tokens"],
            doc["completed"],
            doc["avg_wait_min"],
            doc["avg_consult_min"],
        ])
    return buf.getvalue()


def render_sla_pdf(data: Dict[str, Any]) -> bytes:
    k = data["kpis"]
    pdf = _HospitalDocPDF("Queue SLA Summary", f"{data['end_date']}")
    pdf.add_page()

    pdf.font("B", 13)
    pdf.set_text_color(6, 35, 48)
    pdf.cell(182, 7, pdf.txt(f"Daily Hospital OPD & Queue SLA Report ({data['start_date']} to {data['end_date']})"), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(1)

    pdf.section_heading("Executive Queue KPIs")
    pdf.set_fill_color(248, 250, 252)
    pdf.set_draw_color(203, 213, 225)
    kpi_rows = [
        ("Total OPD Tokens", str(k["total_tokens"]), "Completed", str(k["completed"])),
        ("Avg Wait vs SLA", f"{k['avg_wait_min']}m / {k['target_sla_min']}m", "SLA Compliance", f"{k['sla_compliance_pct']}%"),
        ("No-Show / Skipped", f"{k['no_show_count']} ({k['no_show_rate_pct']}%)", "Peak OPD Hour", str(k["peak_hour_label"])),
    ]
    for l1, v1, l2, v2 in kpi_rows:
        pdf.set_x(14)
        pdf.font("B", 8.5)
        pdf.cell(44, 6.5, l1, border=1, fill=True)
        pdf.font("", 9)
        pdf.cell(47, 6.5, pdf.txt(v1), border=1)
        pdf.font("B", 8.5)
        pdf.cell(44, 6.5, l2, border=1, fill=True)
        pdf.font("", 9)
        pdf.cell(47, 6.5, pdf.txt(v2), border=1, new_x="LMARGIN", new_y="NEXT")

    pdf.section_heading("Department Performance vs Target SLA")
    pdf.set_x(14)
    pdf.set_fill_color(241, 245, 249)
    pdf.font("B", 8)
    pdf.cell(62, 6, "  Department", border=1, fill=True)
    pdf.cell(22, 6, "Tokens", border=1, fill=True, align="C")
    pdf.cell(24, 6, "No-Show", border=1, fill=True, align="C")
    pdf.cell(26, 6, "Avg Wait", border=1, fill=True, align="C")
    pdf.cell(24, 6, "SLA %", border=1, fill=True, align="C")
    pdf.cell(24, 6, "Status", border=1, fill=True, align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.font("", 8)
    if data["top_departments"]:
        for d in data["top_departments"]:
            pdf.set_x(14)
            pdf.cell(62, 5.8, pdf.txt(f"  {d['department_name']}")[:34], border=1)
            pdf.cell(22, 5.8, str(d["tokens"]), border=1, align="C")
            pdf.cell(24, 5.8, str(d["no_show"]), border=1, align="C")
            pdf.cell(26, 5.8, f"{d['avg_wait_min']}m", border=1, align="C")
            pdf.cell(24, 5.8, f"{d['sla_compliance_pct']}%", border=1, align="C")
            pdf.cell(24, 5.8, d["sla_status"].upper().replace("_", " "), border=1, align="C", new_x="LMARGIN", new_y="NEXT")
    else:
        pdf.set_x(14)
        pdf.cell(182, 6, "  No OPD token records found in this time window.", border=1, new_x="LMARGIN", new_y="NEXT")

    pdf.section_heading("Doctor Workload & Consultation Velocity")
    pdf.set_x(14)
    pdf.set_fill_color(241, 245, 249)
    pdf.font("B", 8)
    pdf.cell(58, 6, "  Doctor", border=1, fill=True)
    pdf.cell(46, 6, "Department", border=1, fill=True)
    pdf.cell(24, 6, "Done / Tot", border=1, fill=True, align="C")
    pdf.cell(27, 6, "Avg Wait", border=1, fill=True, align="C")
    pdf.cell(27, 6, "Avg Consult", border=1, fill=True, align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.font("", 8)
    if data["doctor_performance"]:
        for doc in data["doctor_performance"][:15]:
            pdf.set_x(14)
            pdf.cell(58, 5.8, pdf.txt(f"  {doc['doctor_name']}")[:32], border=1)
            pdf.cell(46, 5.8, pdf.txt(doc["department_name"])[:24], border=1)
            pdf.cell(24, 5.8, f"{doc['completed']} / {doc['tokens']}", border=1, align="C")
            pdf.cell(27, 5.8, f"{doc['avg_wait_min']}m", border=1, align="C")
            pdf.cell(27, 5.8, f"{doc['avg_consult_min']}m", border=1, align="C", new_x="LMARGIN", new_y="NEXT")
    else:
        pdf.set_x(14)
        pdf.cell(182, 6, "  No doctor consultation records found in this time window.", border=1, new_x="LMARGIN", new_y="NEXT")

    return bytes(pdf.output())
