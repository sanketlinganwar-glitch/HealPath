"""Razorpay online consultation payment integration (#28).

Strictly fail-closed: refuses to fabricate orders or success responses when
RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not configured.
"""

from __future__ import annotations

import hashlib
import hmac
import os
from typing import Any, Dict

import httpx


def get_payment_config() -> Dict[str, Any]:
    """Return non-secret payment gateway readiness configuration."""
    key_id = (os.getenv("RAZORPAY_KEY_ID") or "").strip()
    key_secret = (os.getenv("RAZORPAY_KEY_SECRET") or "").strip()
    enabled = bool(key_id and key_secret)
    if not enabled:
        mode = "unconfigured"
    elif key_id.startswith("rzp_test_"):
        mode = "test"
    elif key_id.startswith("rzp_live_"):
        mode = "live"
    else:
        enabled = False
        mode = "invalid_key_prefix"
    return {
        "provider": "razorpay",
        "enabled": enabled,
        "mode": mode,
        "key_id": key_id if enabled else None,
        "currency": "INR",
    }


def create_razorpay_order(
    *,
    amount_rupees: float,
    receipt: str,
    notes: Dict[str, str],
) -> Dict[str, Any]:
    """Call Razorpay Orders REST API using server-side credentials and fee."""
    cfg = get_payment_config()
    if not cfg["enabled"]:
        raise RuntimeError("Razorpay payment gateway is not configured.")
    key_id = (os.getenv("RAZORPAY_KEY_ID") or "").strip()
    key_secret = (os.getenv("RAZORPAY_KEY_SECRET") or "").strip()
    amount_paise = int(round(float(amount_rupees) * 100))
    if amount_paise <= 0:
        raise ValueError("Consultation fee must be greater than zero.")

    with httpx.Client(timeout=10.0) as client:
        resp = client.post(
            "https://api.razorpay.com/v1/orders",
            auth=(key_id, key_secret),
            json={
                "amount": amount_paise,
                "currency": "INR",
                "receipt": receipt[:40],
                "notes": notes,
            },
        )
    if resp.status_code >= 400:
        raise RuntimeError(f"Razorpay order creation failed with HTTP {resp.status_code}.")
    data = resp.json()
    if not data.get("id"):
        raise RuntimeError("Razorpay order response missing order id.")
    return {
        "order_id": data["id"],
        "amount_paise": int(data.get("amount", amount_paise)),
        "currency": data.get("currency", "INR"),
        "key_id": key_id,
    }


def verify_razorpay_payment_signature(order_id: str, payment_id: str, signature: str) -> bool:
    """Constant-time HMAC-SHA256 verification of Razorpay checkout callback."""
    key_secret = (os.getenv("RAZORPAY_KEY_SECRET") or "").strip()
    if not key_secret or not order_id or not payment_id or not signature:
        return False
    expected = hmac.new(
        key_secret.encode("utf-8"),
        f"{order_id.strip()}|{payment_id.strip()}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, signature.strip())


def verify_razorpay_webhook_signature(raw_body: bytes, signature: str) -> bool:
    """Constant-time HMAC-SHA256 verification of Razorpay webhook raw payload."""
    webhook_secret = (os.getenv("RAZORPAY_WEBHOOK_SECRET") or "").strip()
    if not webhook_secret or not raw_body or not signature:
        return False
    expected = hmac.new(
        webhook_secret.encode("utf-8"),
        raw_body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, signature.strip())
