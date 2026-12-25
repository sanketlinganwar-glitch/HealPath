"""
Isolated master test runner for HealPath backend.
Overrides DATABASE_URL to a fresh temporary SQLite database BEFORE importing any backend module
so the workspace database (backend/queuecare.db) is never modified during tests.
Runs all unittest suites and standalone end-to-end verification scripts.
"""

import os
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)


def main() -> int:
    tmp_dir = tempfile.TemporaryDirectory(prefix="healpath_isolated_test_")
    isolated_db_path = os.path.join(tmp_dir.name, "test_healpath.db")

    # Configure isolated DB & mock-safe SMS/Email/WhatsApp env BEFORE importing backend modules
    os.environ["DATABASE_URL"] = f"sqlite:///{isolated_db_path}"
    for key in (
        "TWILIO_ACCOUNT_SID",
        "TWILIO_AUTH_TOKEN",
        "TWILIO_FROM_NUMBER",
        "FAST2SMS_API_KEY",
        "BREVO_API_KEY",
        "RESEND_API_KEY",
        "OTP_FROM_EMAIL",
        "WHATSAPP_ACCESS_TOKEN",
        "WHATSAPP_CLOUD_TOKEN",
        "WHATSAPP_TOKEN",
        "WHATSAPP_PHONE_NUMBER_ID",
        "WHATSAPP_PHONE_ID",
        "WHATSAPP_BUSINESS_ACCOUNT_ID",
        "WHATSAPP_APP_SECRET",
        "WHATSAPP_WEBHOOK_VERIFY_TOKEN",
        "GEMINI_API_KEY",
        "REDIS_URL",
    ):
        os.environ[key] = ""

    print(f"[ISOLATED TEST RUNNER] Using temporary database: {isolated_db_path}")

    # Initialize schema & baseline seed data via app startup
    from fastapi.testclient import TestClient
    from backend.main import app
    from backend.db import engine

    with TestClient(app):
        pass

    # 1. Discover & run all unittest suites
    print("\n" + "=" * 72)
    print("PHASE 1: Running unittest test suites")
    print("=" * 72)
    loader = unittest.TestLoader()
    suite = loader.discover(start_dir=os.path.join(ROOT_DIR, "backend"), pattern="test_*.py")
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    if not result.wasSuccessful():
        engine.dispose()
        tmp_dir.cleanup()
        return 1

    # 2. Run all standalone verification scripts cleanly inside the same isolated DB
    print("\n" + "=" * 72)
    print("PHASE 2: Running standalone verification scripts")
    print("=" * 72)
    from backend.test_critical_alerts import run_critical_alerts_tests
    from backend.test_finance import run_finance_tests
    from backend.test_qr_checkin import run_qr_checkin_tests
    from backend.test_report_analyzer import run_report_analyzer_tests
    from backend.smoke_test import run_smoke_tests

    standalone = [
        ("test_critical_alerts.py", run_critical_alerts_tests),
        ("test_finance.py", run_finance_tests),
        ("test_qr_checkin.py", run_qr_checkin_tests),
        ("test_report_analyzer.py", run_report_analyzer_tests),
        ("smoke_test.py", run_smoke_tests),
    ]
    for name, fn in standalone:
        print(f"\n--- Running standalone suite: {name} ---")
        fn()

    engine.dispose()
    try:
        tmp_dir.cleanup()
    except PermissionError:
        pass

    print("\n" + "=" * 72)
    print(f"ALL BACKEND SUITES PASSED ({result.testsRun} unittest cases + {len(standalone)} script suites)")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
