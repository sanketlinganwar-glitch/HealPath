"""Architecture & Code Quality regression tests (S9 quarantine, shared Redis hardware buffer, Numeric money + Decimal math)."""

import os
import unittest
from sqlalchemy import Numeric, create_engine, inspect
from alembic import command
from alembic.config import Config

from backend.models import Appointment, BillingInvoice, Doctor, HospitalExpense
from backend.rate_limit import rate_limiter
from backend.services.finance_service import compute_invoice_totals, resolve_payment_state
from backend.services.hardware_gateway import HardwareGatewayService


class _FakeRedisKV:
    def __init__(self):
        self.store: dict[str, bytes] = {}
        self.ttls: dict[str, int] = {}

    def get(self, key: str):
        return self.store.get(key)

    def set(self, key: str, value: str, ex: int | None = None):
        self.store[key] = value.encode("utf-8") if isinstance(value, str) else value
        if ex is not None:
            self.ttls[key] = ex


class ArchitectureHardeningTests(unittest.TestCase):
    def tearDown(self):
        rate_limiter.configure_redis_client_for_test(None)

    def test_01_shared_redis_hardware_buffer_sync_ack_and_ttl(self):
        fake = _FakeRedisKV()
        rate_limiter.configure_redis_client_for_test(fake)
        gw_worker1 = HardwareGatewayService()
        gw_worker2 = HardwareGatewayService()

        evt = gw_worker1.dispatch_display_event("CALL_NEXT", "G-201", "201", department_id=1)
        self.assertEqual(gw_worker2.get_mqtt_status()["event_buffer"], "redis_shared")

        # Worker 2 polls event queued on Worker 1 strictly scoped to cabin 201
        polled = gw_worker2.poll_events(cabin_id="201")
        self.assertEqual(len(polled), 1)
        self.assertEqual(polled[0]["event_id"], evt["event_id"])
        self.assertEqual(gw_worker2.poll_events(cabin_id="202"), [])
        self.assertTrue(any(e["event_id"] == evt["event_id"] for e in gw_worker2.get_event_history()))
        self.assertGreaterEqual(fake.ttls.get("healpath:hw:pending:201", 0), 3600)
        self.assertGreaterEqual(fake.ttls.get("healpath:hw:history", 0), 86400)

        # Cross-device ACK rejected; valid owner ACK clears both workers
        self.assertFalse(gw_worker2.acknowledge_event(evt["event_id"], "DISP-CABIN-999"))
        self.assertTrue(gw_worker2.acknowledge_event(evt["event_id"], "DISP-CABIN-201"))
        self.assertEqual(gw_worker2.poll_events(cabin_id="201"), [])

    def test_02_hardware_buffer_falls_back_cleanly_when_redis_absent(self):
        rate_limiter.configure_redis_client_for_test(None)
        gw = HardwareGatewayService()
        self.assertEqual(gw.get_mqtt_status()["event_buffer"], "process_local_memory")
        evt = gw.dispatch_display_event("RECALL", "C-301", "301")
        self.assertEqual(len(gw.poll_events(cabin_id="301")), 1)
        self.assertTrue(gw.acknowledge_event(evt["event_id"], "DISP-CABIN-301"))

    def test_03_money_columns_are_numeric_12_2_and_decimal_math_exact(self):
        # ORM metadata check
        for model, cols in (
            (Doctor, ("consultation_fee",)),
            (Appointment, ("payment_amount",)),
            (BillingInvoice, ("subtotal", "discount_amount", "tax_amount", "total_amount", "paid_amount")),
            (HospitalExpense, ("amount",)),
        ):
            for col_name in cols:
                col_type = model.__table__.c[col_name].type
                self.assertIsInstance(col_type, Numeric, f"{model.__name__}.{col_name} must be Numeric")
                self.assertEqual((col_type.precision, col_type.scale), (12, 2))

        # Classic IEEE-754 float trap: 0.10 + 0.20 == 0.30 exactly
        items, subtotal, discount, tax, total = compute_invoice_totals(
            [{"description": "Item A", "qty": 1, "unit_price": 0.10}, {"description": "Item B", "qty": 1, "unit_price": 0.20}],
            discount_amount=0.05,
            tax_amount=0.05,
        )
        self.assertEqual(subtotal, 0.3)
        self.assertEqual(discount, 0.05)
        self.assertEqual(tax, 0.05)
        self.assertEqual(total, 0.3)
        self.assertEqual(len(items), 2)

        paid, state, method = resolve_payment_state(100.005, 100.01, "upi")
        self.assertEqual((paid, state, method), (100.01, "paid", "upi"))

    def test_04_alembic_0004_numeric_upgrade_and_downgrade(self):
        repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        eng = create_engine("sqlite:///:memory:")
        try:
            cfg = Config(os.path.join(repo_root, "backend", "alembic.ini"))
            with eng.connect() as conn:
                cfg.attributes["connection"] = conn
                command.upgrade(cfg, "head")
                insp = inspect(conn)
                inv_cols = {c["name"]: c["type"] for c in insp.get_columns("billing_invoices")}
                self.assertIn("NUMERIC", str(inv_cols["total_amount"]).upper())
                command.downgrade(cfg, "0003_slot_hold_and_payments")
                insp_down = inspect(conn)
                inv_down = {c["name"]: c["type"] for c in insp_down.get_columns("billing_invoices")}
                self.assertIn("FLOAT", str(inv_down["total_amount"]).upper())
        finally:
            eng.dispose()


if __name__ == "__main__":
    unittest.main()
