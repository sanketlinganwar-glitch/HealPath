import json
from datetime import date, datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from backend.auth import get_current_actor, get_current_patient, log_security_audit, require_admin, require_staff
from backend.config import get_hospital_now, get_hospital_today
from backend.db import get_db
from backend.models import BillingInvoice, Department, HospitalExpense, Patient, Token, User
from backend.rate_limit import get_client_ip, rate_limit
from backend.schemas import (
    BillingInvoiceCreate,
    BillingInvoiceResponse,
    BillingPaymentCollectRequest,
    HospitalExpenseCreate,
    HospitalExpenseResponse,
    HospitalExpenseStatusUpdate,
)
from backend.services.finance_service import (
    DEPARTMENT_DEFAULT_OPD_FEES,
    build_finance_csv,
    compute_finance_analytics,
    compute_invoice_totals,
    generate_expense_number,
    generate_invoice_number,
    resolve_payment_state,
    serialize_expense,
    serialize_invoice,
)
from backend.services.otp_service import OTPError, normalize_phone, normalize_patient_phone_or_key

router = APIRouter(prefix="/api/finance", tags=["Revenue & Expenses"])


def _require_billing_staff(current_user: User = Depends(require_staff)) -> User:
    """Permit hospital admin or reception desk staff for patient billing operations."""
    if current_user.role not in ("admin", "receptionist"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: billing operations require admin or receptionist role.",
        )
    return current_user


def _find_billing_target(
    db: Session,
    payload: BillingInvoiceCreate,
) -> tuple[Patient, Optional[int]]:
    """Resolve Patient and optional Department ID from invoice payload safely."""
    dept_id = payload.department_id
    tok: Optional[Token] = None
    if payload.token_id is not None:
        tok = db.query(Token).filter(Token.id == payload.token_id).first()
        if not tok:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Token not found")
        if dept_id is None:
            dept_id = tok.department_id

    if payload.patient_id is not None:
        patient = db.query(Patient).filter(Patient.id == payload.patient_id).first()
        if not patient:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
        if tok and tok.patient_id != patient.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Token does not belong to specified patient.",
            )
        return patient, dept_id

    if tok is not None and tok.patient is not None:
        return tok.patient, dept_id

    if payload.patient_phone:
        try:
            clean_phone = normalize_patient_phone_or_key(payload.patient_phone)
        except OTPError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message)
        patient = db.query(Patient).filter(Patient.phone == clean_phone).first()
        if patient:
            return patient, dept_id
        clean_name = (payload.patient_name or "").strip() or f"Patient {clean_phone[-4:]}"
        patient = Patient(
            name=clean_name,
            phone=clean_phone,
            age=35,
            gender="other",
            created_at=get_hospital_now(),
        )
        db.add(patient)
        db.flush()
        return patient, dept_id

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Provide patient_id, token_id, or valid 10-digit patient_phone to issue an invoice.",
    )


@router.get("/summary")
def get_finance_summary(
    request: Request,
    range: str = Query("30d", pattern="^(today|7d|30d|all)$"),
    department_id: Optional[int] = Query(None),
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only P&L Financial Analytics summary: Gross Revenue, Collections, Pending Dues & Expenses."""
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="read_finance_summary",
        resource_type="finance",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return compute_finance_analytics(db, time_range=range, department_id=department_id)


@router.get("/desk-summary")
def get_billing_desk_summary(
    current_user: User = Depends(_require_billing_staff),
    db: Session = Depends(get_db),
):
    """Reception & Admin billing desk snapshot for today's collections without staff payroll exposure."""
    _ = current_user
    today_start = datetime.combine(get_hospital_today(), datetime.min.time())
    today_invoices = db.query(BillingInvoice).filter(BillingInvoice.created_at >= today_start).all()
    collected_today = round(sum(i.paid_amount or 0.0 for i in today_invoices), 2)
    pending_today = round(
        sum(
            max(0.0, (i.total_amount or 0.0) - (i.paid_amount or 0.0))
            for i in today_invoices
            if i.payment_status != "waived"
        ),
        2,
    )
    return {
        "collected_today": collected_today,
        "pending_today": pending_today,
        "invoice_count_today": len(today_invoices),
        "department_default_fees": DEPARTMENT_DEFAULT_OPD_FEES,
    }


@router.get("/invoices", response_model=List[BillingInvoiceResponse])
def list_billing_invoices(
    payment_status: Optional[str] = Query(None, pattern="^(paid|partial|pending|waived)$"),
    category: Optional[str] = Query(None),
    patient_id: Optional[int] = Query(None),
    search: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(_require_billing_staff),
    db: Session = Depends(get_db),
):
    """List patient billing invoices for Admin & Reception fee collection desk."""
    _ = current_user
    q = db.query(BillingInvoice)
    if payment_status:
        q = q.filter(BillingInvoice.payment_status == payment_status)
    if category:
        q = q.filter(BillingInvoice.category == category)
    if patient_id is not None:
        q = q.filter(BillingInvoice.patient_id == patient_id)

    if search and search.strip():
        escaped = search.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        q = (
            q.outerjoin(Patient, BillingInvoice.patient_id == Patient.id)
            .outerjoin(Token, BillingInvoice.token_id == Token.id)
            .filter(
                or_(
                    BillingInvoice.invoice_number.ilike(pattern, escape="\\"),
                    Patient.name.ilike(pattern, escape="\\"),
                    Patient.phone.ilike(pattern, escape="\\"),
                    Token.token_number.ilike(pattern, escape="\\"),
                )
            )
        )

    rows = q.order_by(BillingInvoice.created_at.desc(), BillingInvoice.id.desc()).limit(limit).all()
    return [serialize_invoice(r) for r in rows]


@router.post(
    "/invoices",
    response_model=BillingInvoiceResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="finance_write", max_requests=40, window_seconds=60))],
)
def create_billing_invoice(
    payload: BillingInvoiceCreate,
    request: Request,
    current_user: User = Depends(_require_billing_staff),
    db: Session = Depends(get_db),
):
    """Issue a new itemized billing invoice (OPD fee, Lab, Pharmacy, Procedure, or Emergency)."""
    patient, resolved_dept_id = _find_billing_target(db, payload)
    if resolved_dept_id is not None:
        dept = db.query(Department).filter(Department.id == resolved_dept_id).first()
        if not dept:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Department not found")

    items_raw = [item.model_dump() for item in payload.items]
    norm_items, subtotal, clean_disc, clean_tax, total_amount = compute_invoice_totals(
        items_raw,
        discount_amount=payload.discount_amount,
        tax_amount=payload.tax_amount,
    )
    paid_amount, pay_status, pay_method = resolve_payment_state(
        total_amount,
        payload.paid_now,
        payload.payment_method,
        waive=False,
    )

    now = get_hospital_now()
    inv = BillingInvoice(
        invoice_number=generate_invoice_number(now),
        patient_id=patient.id,
        token_id=payload.token_id,
        department_id=resolved_dept_id,
        category=payload.category,
        items_json=json.dumps(norm_items),
        subtotal=subtotal,
        discount_amount=clean_disc,
        tax_amount=clean_tax,
        total_amount=total_amount,
        paid_amount=paid_amount,
        payment_method=pay_method,
        payment_status=pay_status,
        insurance_provider=payload.insurance_provider.strip() if payload.insurance_provider else None,
        insurance_claim_id=payload.insurance_claim_id.strip() if payload.insurance_claim_id else None,
        notes=payload.notes.strip() if payload.notes else None,
        collected_by_username=current_user.username if paid_amount > 0 else None,
        paid_at=now if paid_amount > 0 else None,
        created_at=now,
    )
    db.add(inv)
    db.commit()
    db.refresh(inv)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="create_billing_invoice",
        resource_type="billing_invoice",
        resource_id=str(inv.id),
        outcome="success",
        detail=f"total={total_amount} paid={paid_amount} status={pay_status}",
        ip_address=get_client_ip(request),
    )
    return serialize_invoice(inv)


@router.patch(
    "/invoices/{invoice_id}/pay",
    response_model=BillingInvoiceResponse,
    dependencies=[Depends(rate_limit(scope="finance_pay", max_requests=30, window_seconds=60))],
)
def collect_invoice_payment(
    invoice_id: int,
    payload: BillingPaymentCollectRequest,
    request: Request,
    current_user: User = Depends(_require_billing_staff),
    db: Session = Depends(get_db),
):
    """Collect full/partial fee against an invoice or waive balance as charity/staff concession."""
    inv = db.query(BillingInvoice).filter(BillingInvoice.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found")

    if inv.payment_status == "waived" and payload.waive:
        return serialize_invoice(inv)

    expected_status = inv.payment_status
    expected_paid = float(inv.paid_amount or 0.0)
    now = get_hospital_now()

    if payload.waive:
        update_values = {
            "payment_status": "waived",
            "collected_by_username": current_user.username,
        }
        if payload.notes:
            update_values["notes"] = payload.notes.strip()
        updated_rows = (
            db.query(BillingInvoice)
            .filter(
                BillingInvoice.id == inv.id,
                BillingInvoice.payment_status == expected_status,
                BillingInvoice.paid_amount == expected_paid,
            )
            .update(update_values, synchronize_session=False)
        )
        if updated_rows != 1:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Invoice state changed concurrently. Refresh and retry.",
            )
    else:
        if inv.payment_status == "waived":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot collect payment on a waived invoice.")
        remaining_due = round(max(0.0, (inv.total_amount or 0.0) - expected_paid), 2)
        if remaining_due <= 0.0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invoice is already fully paid.")
        if payload.amount <= 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Payment amount must be greater than zero.")
        if float(payload.amount) > round(remaining_due + 0.01, 2):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Payment amount exceeds remaining balance due ({remaining_due:.2f}).",
            )
        new_paid = expected_paid + float(payload.amount)
        paid_amt, pay_status, pay_method = resolve_payment_state(
            inv.total_amount,
            new_paid,
            payload.payment_method,
            waive=False,
        )
        update_values = {
            "paid_amount": paid_amt,
            "payment_status": pay_status,
            "payment_method": pay_method,
            "collected_by_username": current_user.username,
            "paid_at": now,
        }
        if payload.insurance_provider:
            update_values["insurance_provider"] = payload.insurance_provider.strip()
        if payload.insurance_claim_id:
            update_values["insurance_claim_id"] = payload.insurance_claim_id.strip()
        if payload.notes:
            update_values["notes"] = payload.notes.strip()

        updated_rows = (
            db.query(BillingInvoice)
            .filter(
                BillingInvoice.id == inv.id,
                BillingInvoice.payment_status == expected_status,
                BillingInvoice.paid_amount == expected_paid,
            )
            .update(update_values, synchronize_session=False)
        )
        if updated_rows != 1:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Invoice state changed concurrently. Refresh and retry.",
            )

    db.commit()
    db.refresh(inv)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="collect_invoice_payment",
        resource_type="billing_invoice",
        resource_id=str(inv.id),
        outcome="success",
        detail=f"status={inv.payment_status} paid={inv.paid_amount}/{inv.total_amount}",
        ip_address=get_client_ip(request),
    )
    return serialize_invoice(inv)


@router.get("/my-invoices", response_model=List[BillingInvoiceResponse])
def get_my_billing_invoices(
    patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Patient Health Wallet endpoint returning strictly the authenticated patient's bills."""
    rows = (
        db.query(BillingInvoice)
        .filter(BillingInvoice.patient_id == patient.id)
        .order_by(BillingInvoice.created_at.desc(), BillingInvoice.id.desc())
        .all()
    )
    return [serialize_invoice(r) for r in rows]


@router.get("/invoices/{invoice_id}", response_model=BillingInvoiceResponse)
def get_invoice_by_id(
    invoice_id: int,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Fetch a single invoice with strict patient ownership and staff RBAC checks."""
    inv = db.query(BillingInvoice).filter(BillingInvoice.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found")

    if actor["type"] == "patient":
        if inv.patient_id != actor["patient"].id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden")
    elif actor["role"] not in ("admin", "receptionist"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden")

    return serialize_invoice(inv)


@router.delete("/invoices/{invoice_id}")
def delete_invoice(
    invoice_id: int,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only invoice removal for voided billing entries."""
    _ = current_user
    inv = db.query(BillingInvoice).filter(BillingInvoice.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found")
    db.delete(inv)
    db.commit()
    return {"success": True, "deleted_id": invoice_id}


# --- Hospital Expenses Management (Admin Only) ---

@router.get("/expenses", response_model=List[HospitalExpenseResponse])
def list_hospital_expenses(
    category: Optional[str] = Query(None),
    expense_status: Optional[str] = Query(None, alias="status", pattern="^(paid|approved|pending)$"),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only list of hospital operating expenses."""
    _ = current_user
    q = db.query(HospitalExpense)
    if category:
        q = q.filter(HospitalExpense.category == category)
    if expense_status:
        q = q.filter(HospitalExpense.status == expense_status)
    rows = q.order_by(HospitalExpense.incurred_date.desc(), HospitalExpense.id.desc()).limit(limit).all()
    return [serialize_expense(r) for r in rows]


@router.post(
    "/expenses",
    response_model=HospitalExpenseResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="finance_expense_write", max_requests=30, window_seconds=60))],
)
def record_hospital_expense(
    payload: HospitalExpenseCreate,
    request: Request,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only endpoint to record hospital operating expenditures."""
    if payload.department_id is not None:
        dept = db.query(Department).filter(Department.id == payload.department_id).first()
        if not dept:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Department not found")

    incurred_d = get_hospital_today()
    if payload.incurred_date:
        try:
            incurred_d = date.fromisoformat(payload.incurred_date)
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid incurred_date format; expected YYYY-MM-DD.")

    exp = HospitalExpense(
        expense_number=generate_expense_number(incurred_d),
        title=payload.title.strip(),
        category=payload.category,
        department_id=payload.department_id,
        vendor_name=payload.vendor_name.strip() if payload.vendor_name else None,
        amount=round(float(payload.amount), 2),
        payment_method=payload.payment_method,
        status=payload.status,
        incurred_date=incurred_d,
        notes=payload.notes.strip() if payload.notes else None,
        recorded_by_username=current_user.username,
        created_at=get_hospital_now(),
    )
    db.add(exp)
    db.commit()
    db.refresh(exp)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="record_hospital_expense",
        resource_type="hospital_expense",
        resource_id=str(exp.id),
        outcome="success",
        detail=f"category={exp.category} amount={exp.amount}",
        ip_address=get_client_ip(request),
    )
    return serialize_expense(exp)


@router.patch("/expenses/{expense_id}/status", response_model=HospitalExpenseResponse)
def update_expense_status(
    expense_id: int,
    payload: HospitalExpenseStatusUpdate,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only workflow update to approve or mark an expense settled."""
    _ = current_user
    exp = db.query(HospitalExpense).filter(HospitalExpense.id == expense_id).first()
    if not exp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Expense record not found")
    exp.status = payload.status
    db.commit()
    db.refresh(exp)
    return serialize_expense(exp)


@router.delete("/expenses/{expense_id}")
def delete_hospital_expense(
    expense_id: int,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only deletion for mistaken expense records."""
    _ = current_user
    exp = db.query(HospitalExpense).filter(HospitalExpense.id == expense_id).first()
    if not exp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Expense record not found")
    db.delete(exp)
    db.commit()
    return {"success": True, "deleted_id": expense_id}


@router.get(
    "/export-csv",
    dependencies=[Depends(rate_limit(scope="finance_export", max_requests=15, window_seconds=60))],
)
def export_finance_csv(
    range: str = Query("30d", pattern="^(today|7d|30d|all)$"),
    department_id: Optional[int] = Query(None),
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only CSV export of hospital billing revenues and operating expenses."""
    _ = current_user
    csv_data = build_finance_csv(db, time_range=range, department_id=department_id)
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={
            "Content-Disposition": f"attachment; filename=healpath_finance_{range}_{get_hospital_today().isoformat()}.csv"
        },
    )
