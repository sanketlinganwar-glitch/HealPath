"""Hospital financial ledger, billing computation, and Revenue & Expenses analytics engine."""

import csv
import io
import json
import secrets
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

_TWO_PLACES = Decimal("0.01")


def _to_money_decimal(value: Any) -> Decimal:
    """Convert numeric input to an exact 2-decimal-place Decimal using ROUND_HALF_UP."""
    try:
        return Decimal(str(value if value is not None else 0)).quantize(_TWO_PLACES, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError, TypeError):
        return Decimal("0.00")

from sqlalchemy.orm import Session

from backend.config import get_hospital_now, get_hospital_today
from backend.models import BillingInvoice, HospitalExpense

DEPARTMENT_DEFAULT_OPD_FEES: Dict[str, float] = {
    "G": 400.0,  # General Medicine
    "C": 700.0,  # Cardiology
    "O": 600.0,  # Orthopedics
    "P": 500.0,  # Pediatrics
    "E": 450.0,  # ENT
}

BILLING_CATEGORY_LABELS: Dict[str, str] = {
    "opd_consultation": "OPD Consultation",
    "diagnostics_lab": "Lab & Diagnostics",
    "pharmacy": "Pharmacy & Medicines",
    "procedure_ipd": "Procedures & OT/IPD",
    "emergency": "Emergency & Trauma",
}

EXPENSE_CATEGORY_LABELS: Dict[str, str] = {
    "staff_payroll": "Staff Payroll & Consultants",
    "medical_supplies": "Medical & Surgical Supplies",
    "pharmacy_restock": "Pharmacy Medicine Stock",
    "utilities_power": "Electricity, Water & Generator",
    "equipment_maintenance": "Equipment & Calibration",
    "housekeeping_facility": "Housekeeping & Facility",
    "ambulance_ops": "Ambulance & Oxygen Ops",
    "other": "Administrative & Other",
}


def sanitize_csv_cell(value: Any) -> str:
    """Neutralize spreadsheet formula injection characters before CSV output."""
    text = str(value if value is not None else "")
    stripped = text.lstrip(" \n\r\t")
    if (text and text[0] in ("=", "+", "-", "@", "\t", "\r")) or (stripped and stripped[0] in ("=", "+", "-", "@")):
        return "'" + text
    return text


def generate_invoice_number(now: Optional[datetime] = None) -> str:
    dt = now or get_hospital_now()
    return f"INV-{dt.year}-{dt.strftime('%m%d')}-{secrets.token_hex(3).upper()}"


def generate_expense_number(incurred: Optional[date] = None) -> str:
    d = incurred or get_hospital_today()
    return f"EXP-{d.year}-{d.strftime('%m%d')}-{secrets.token_hex(3).upper()}"


def compute_invoice_totals(
    items: List[Dict[str, Any]],
    discount_amount: float = 0.0,
    tax_amount: float = 0.0,
) -> Tuple[List[Dict[str, Any]], float, float, float, float]:
    """Compute canonical line totals with exact Decimal math and enforce non-negative payable bounds."""
    normalized_items: List[Dict[str, Any]] = []
    subtotal = Decimal("0.00")
    for item in items:
        qty = int(item.get("qty", 1))
        unit_price = _to_money_decimal(item.get("unit_price", 0.0))
        line_total = (unit_price * qty).quantize(_TWO_PLACES, rounding=ROUND_HALF_UP)
        subtotal += line_total
        normalized_items.append({
            "description": str(item.get("description", "")).strip(),
            "qty": qty,
            "unit_price": float(unit_price),
            "amount": float(line_total),
        })

    subtotal = subtotal.quantize(_TWO_PLACES, rounding=ROUND_HALF_UP)
    raw_discount = _to_money_decimal(discount_amount)
    clean_discount = min(max(raw_discount, Decimal("0.00")), subtotal)
    clean_tax = max(_to_money_decimal(tax_amount), Decimal("0.00"))
    total_amount = max(Decimal("0.00"), (subtotal - clean_discount + clean_tax).quantize(_TWO_PLACES, rounding=ROUND_HALF_UP))
    return normalized_items, float(subtotal), float(clean_discount), float(clean_tax), float(total_amount)


def resolve_payment_state(total_amount: float, paid_amount: float, payment_method: str, waive: bool = False) -> Tuple[float, str, str]:
    """Normalize paid_amount, payment_status, and payment_method consistently with exact Decimal math."""
    total_dec = _to_money_decimal(total_amount)
    if waive:
        return 0.0, "waived", payment_method if payment_method != "pending" else "cash"
    clean_paid = min(max(_to_money_decimal(paid_amount), Decimal("0.00")), total_dec)
    if total_dec <= Decimal("0.00") or clean_paid >= total_dec:
        method = payment_method if payment_method != "pending" else "cash"
        return float(total_dec), "paid", method
    if clean_paid > Decimal("0.00"):
        method = payment_method if payment_method != "pending" else "cash"
        return float(clean_paid), "partial", method
    return 0.0, "pending", "pending"


def serialize_invoice(inv: BillingInvoice) -> Dict[str, Any]:
    """Serialize BillingInvoice ORM record into unified API response dict."""
    try:
        items = json.loads(inv.items_json) if inv.items_json else []
    except Exception:
        items = []

    balance_due = 0.0 if inv.payment_status == "waived" else round(max(0.0, (inv.total_amount or 0.0) - (inv.paid_amount or 0.0)), 2)
    return {
        "id": inv.id,
        "invoice_number": inv.invoice_number,
        "patient_id": inv.patient_id,
        "patient_name": inv.patient.name if inv.patient else f"Patient #{inv.patient_id}",
        "patient_phone": inv.patient.phone if inv.patient else None,
        "patient_uhid": inv.patient.uhid if inv.patient else None,
        "token_id": inv.token_id,
        "token_number": inv.token.token_number if inv.token else None,
        "department_id": inv.department_id,
        "department_name": inv.department.name if inv.department else None,
        "category": inv.category,
        "items": items,
        "subtotal": round(inv.subtotal or 0.0, 2),
        "discount_amount": round(inv.discount_amount or 0.0, 2),
        "tax_amount": round(inv.tax_amount or 0.0, 2),
        "total_amount": round(inv.total_amount or 0.0, 2),
        "paid_amount": round(inv.paid_amount or 0.0, 2),
        "balance_due": balance_due,
        "payment_method": inv.payment_method,
        "payment_status": inv.payment_status,
        "insurance_provider": inv.insurance_provider,
        "insurance_claim_id": inv.insurance_claim_id,
        "notes": inv.notes,
        "collected_by_username": inv.collected_by_username,
        "paid_at": inv.paid_at.isoformat() if inv.paid_at else None,
        "created_at": inv.created_at.isoformat() if inv.created_at else "",
    }


def serialize_expense(exp: HospitalExpense) -> Dict[str, Any]:
    """Serialize HospitalExpense ORM record into unified API response dict."""
    return {
        "id": exp.id,
        "expense_number": exp.expense_number,
        "title": exp.title,
        "category": exp.category,
        "department_id": exp.department_id,
        "department_name": exp.department.name if exp.department else "All / Shared Facility",
        "vendor_name": exp.vendor_name,
        "amount": round(exp.amount or 0.0, 2),
        "payment_method": exp.payment_method,
        "status": exp.status,
        "incurred_date": exp.incurred_date.isoformat() if exp.incurred_date else "",
        "notes": exp.notes,
        "recorded_by_username": exp.recorded_by_username,
        "created_at": exp.created_at.isoformat() if exp.created_at else "",
    }


def _resolve_date_bounds(time_range: str) -> Tuple[Optional[date], date, int]:
    """Return inclusive (start_date, end_date, chart_days) for finance queries."""
    today = get_hospital_today()
    if time_range == "today":
        return today, today, 1
    if time_range == "7d":
        return today - timedelta(days=6), today, 7
    if time_range == "30d":
        return today - timedelta(days=29), today, 30
    # "all" shows last 14 days in daily chart while summing all historical rows
    return None, today, 14


def compute_finance_analytics(
    db: Session,
    *,
    time_range: str = "30d",
    department_id: Optional[int] = None,
) -> Dict[str, Any]:
    """Aggregate Revenue, Fee Collections, Expenses, Net Surplus, and daily trends."""
    start_d, end_d, chart_days = _resolve_date_bounds(time_range)

    inv_q = db.query(BillingInvoice)
    exp_q = db.query(HospitalExpense)

    if department_id is not None:
        inv_q = inv_q.filter(BillingInvoice.department_id == department_id)
        exp_q = exp_q.filter(HospitalExpense.department_id == department_id)

    if start_d is not None:
        start_dt = datetime.combine(start_d, datetime.min.time())
        end_dt = datetime.combine(end_d, datetime.max.time())
        inv_q = inv_q.filter(BillingInvoice.created_at >= start_dt, BillingInvoice.created_at <= end_dt)
        exp_q = exp_q.filter(HospitalExpense.incurred_date >= start_d, HospitalExpense.incurred_date <= end_d)

    invoices = inv_q.all()
    expenses = exp_q.all()

    gross_billed = 0.0
    collected_revenue = 0.0
    pending_receivables = 0.0
    waived_amount = 0.0
    paid_count = 0
    pending_count = 0

    rev_by_cat: Dict[str, float] = {}
    rev_by_method: Dict[str, float] = {}
    rev_by_dept: Dict[str, Dict[str, Any]] = {}

    chart_start = end_d - timedelta(days=chart_days - 1)
    daily_buckets: Dict[str, Dict[str, Any]] = {}
    for offset in range(chart_days):
        cur_d = chart_start + timedelta(days=offset)
        iso = cur_d.isoformat()
        daily_buckets[iso] = {
            "date": iso,
            "label": cur_d.strftime("%d %b"),
            "billed": 0.0,
            "collected": 0.0,
            "expenses": 0.0,
            "net": 0.0,
        }

    for inv in invoices:
        total = round(inv.total_amount or 0.0, 2)
        paid = round(inv.paid_amount or 0.0, 2)
        gross_billed += total
        collected_revenue += paid

        if inv.payment_status == "waived":
            # Only waive uncollected portion so partially paid + waived invoices never inflate collection rate > 100%
            waived_amount += round(max(0.0, total - paid), 2)
        else:
            due = round(max(0.0, total - paid), 2)
            pending_receivables += due
            if due > 0:
                pending_count += 1

        if inv.payment_status == "paid":
            paid_count += 1

        cat_label = BILLING_CATEGORY_LABELS.get(inv.category, inv.category)
        rev_by_cat[cat_label] = round(rev_by_cat.get(cat_label, 0.0) + paid, 2)

        if paid > 0:
            method_key = (inv.payment_method or "cash").upper()
            rev_by_method[method_key] = round(rev_by_method.get(method_key, 0.0) + paid, 2)

        dept_name = inv.department.name if inv.department else "General / Unassigned"
        if dept_name not in rev_by_dept:
            rev_by_dept[dept_name] = {"department_name": dept_name, "billed": 0.0, "collected": 0.0, "count": 0}
        rev_by_dept[dept_name]["billed"] = round(rev_by_dept[dept_name]["billed"] + total, 2)
        rev_by_dept[dept_name]["collected"] = round(rev_by_dept[dept_name]["collected"] + paid, 2)
        rev_by_dept[dept_name]["count"] += 1

        inv_date_iso = inv.created_at.date().isoformat() if inv.created_at else end_d.isoformat()
        if inv_date_iso in daily_buckets:
            daily_buckets[inv_date_iso]["billed"] = round(daily_buckets[inv_date_iso]["billed"] + total, 2)
            daily_buckets[inv_date_iso]["collected"] = round(daily_buckets[inv_date_iso]["collected"] + paid, 2)

    total_expenses = 0.0
    pending_expenses = 0.0
    exp_by_cat: Dict[str, float] = {}
    for exp in expenses:
        amt = round(exp.amount or 0.0, 2)
        if exp.status == "pending":
            pending_expenses += amt
            continue
        total_expenses += amt
        cat_label = EXPENSE_CATEGORY_LABELS.get(exp.category, exp.category)
        exp_by_cat[cat_label] = round(exp_by_cat.get(cat_label, 0.0) + amt, 2)

        exp_date_iso = exp.incurred_date.isoformat() if exp.incurred_date else end_d.isoformat()
        if exp_date_iso in daily_buckets:
            daily_buckets[exp_date_iso]["expenses"] = round(daily_buckets[exp_date_iso]["expenses"] + amt, 2)

    for bucket in daily_buckets.values():
        bucket["net"] = round(bucket["collected"] - bucket["expenses"], 2)

    gross_billed = round(gross_billed, 2)
    collected_revenue = round(collected_revenue, 2)
    pending_receivables = round(pending_receivables, 2)
    waived_amount = round(waived_amount, 2)
    total_expenses = round(total_expenses, 2)
    pending_expenses = round(pending_expenses, 2)
    net_balance = round(collected_revenue - total_expenses, 2)

    billable_base = max(0.0, gross_billed - waived_amount)
    collection_rate_pct = min(100.0, round((collected_revenue / billable_base) * 100.0, 1)) if billable_base > 0 else 100.0

    return {
        "time_range": time_range,
        "gross_billed": gross_billed,
        "collected_revenue": collected_revenue,
        "pending_receivables": pending_receivables,
        "waived_amount": waived_amount,
        "total_expenses": total_expenses,
        "pending_expenses": pending_expenses,
        "net_balance": net_balance,
        "collection_rate_pct": collection_rate_pct,
        "invoice_count": len(invoices),
        "paid_invoice_count": paid_count,
        "pending_invoice_count": pending_count,
        "expense_count": len(expenses),
        "department_default_fees": DEPARTMENT_DEFAULT_OPD_FEES,
        "revenue_by_category": [
            {"label": k, "amount": v}
            for k, v in sorted(rev_by_cat.items(), key=lambda x: x[1], reverse=True)
        ],
        "revenue_by_payment_method": [
            {"method": k, "amount": v}
            for k, v in sorted(rev_by_method.items(), key=lambda x: x[1], reverse=True)
        ],
        "revenue_by_department": sorted(rev_by_dept.values(), key=lambda x: x["collected"], reverse=True),
        "expenses_by_category": [
            {"label": k, "amount": v}
            for k, v in sorted(exp_by_cat.items(), key=lambda x: x[1], reverse=True)
        ],
        "daily_series": list(daily_buckets.values()),
    }


def build_finance_csv(db: Session, *, time_range: str = "30d", department_id: Optional[int] = None) -> str:
    """Render Revenue & Expenses financial ledger CSV with spreadsheet-formula neutralization."""
    summary = compute_finance_analytics(db, time_range=time_range, department_id=department_id)
    start_d, end_d, _ = _resolve_date_bounds(time_range)

    inv_q = db.query(BillingInvoice)
    exp_q = db.query(HospitalExpense)
    if department_id is not None:
        inv_q = inv_q.filter(BillingInvoice.department_id == department_id)
        exp_q = exp_q.filter(HospitalExpense.department_id == department_id)
    if start_d is not None:
        inv_q = inv_q.filter(
            BillingInvoice.created_at >= datetime.combine(start_d, datetime.min.time()),
            BillingInvoice.created_at <= datetime.combine(end_d, datetime.max.time()),
        )
        exp_q = exp_q.filter(HospitalExpense.incurred_date >= start_d, HospitalExpense.incurred_date <= end_d)

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["HEALPATH HOSPITAL - REVENUE & EXPENSES FINANCIAL REPORT"])
    writer.writerow(["Time Range", sanitize_csv_cell(time_range), "Generated Date", get_hospital_today().isoformat()])
    writer.writerow([])
    writer.writerow(["KPI", "INR Amount"])
    writer.writerow(["Gross Billed", summary["gross_billed"]])
    writer.writerow(["Collected Revenue", summary["collected_revenue"]])
    writer.writerow(["Pending Receivables", summary["pending_receivables"]])
    writer.writerow(["Total Hospital Expenses", summary["total_expenses"]])
    writer.writerow(["Net Surplus / Deficit", summary["net_balance"]])
    writer.writerow([])

    writer.writerow(["PATIENT BILLING INVOICES"])
    writer.writerow(["Invoice No", "Patient", "Department", "Category", "Total (INR)", "Paid (INR)", "Status", "Method", "Created"])
    for inv in inv_q.order_by(BillingInvoice.created_at.desc()).all():
        writer.writerow([
            sanitize_csv_cell(inv.invoice_number),
            sanitize_csv_cell(inv.patient.name if inv.patient else inv.patient_id),
            sanitize_csv_cell(inv.department.name if inv.department else "General"),
            sanitize_csv_cell(inv.category),
            round(inv.total_amount or 0.0, 2),
            round(inv.paid_amount or 0.0, 2),
            sanitize_csv_cell(inv.payment_status),
            sanitize_csv_cell(inv.payment_method),
            inv.created_at.strftime("%Y-%m-%d %H:%M") if inv.created_at else "",
        ])

    writer.writerow([])
    writer.writerow(["HOSPITAL EXPENSES"])
    writer.writerow(["Expense No", "Title", "Category", "Vendor", "Amount (INR)", "Method", "Status", "Date"])
    for exp in exp_q.order_by(HospitalExpense.incurred_date.desc()).all():
        writer.writerow([
            sanitize_csv_cell(exp.expense_number),
            sanitize_csv_cell(exp.title),
            sanitize_csv_cell(exp.category),
            sanitize_csv_cell(exp.vendor_name or "-"),
            round(exp.amount or 0.0, 2),
            sanitize_csv_cell(exp.payment_method),
            sanitize_csv_cell(exp.status),
            exp.incurred_date.isoformat() if exp.incurred_date else "",
        ])

    return buf.getvalue()
