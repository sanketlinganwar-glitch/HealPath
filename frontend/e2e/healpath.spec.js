import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const E2E_DB_PATH = process.env.E2E_DB_PATH;
const E2E_OTP_SECRET = process.env.E2E_OTP_SECRET;
const E2E_PYTHON_EXE = process.env.E2E_PYTHON_EXE;

function attachDiagnostics(page) {
  const consoleErrors = [];
  const pageErrors = [];
  const server500s = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });
  page.on('response', (res) => {
    if (res.status() >= 500) {
      server500s.push(`${res.status()} ${res.url()}`);
    }
  });

  return { consoleErrors, pageErrors, server500s };
}

function assertCleanDiagnostics(diag) {
  expect(diag.pageErrors).toEqual([]);
  expect(diag.server500s).toEqual([]);
  expect(diag.consoleErrors).toEqual([]);
}

function setKnownOtpInIsolatedDb(phone, otpCode = '123456') {
  const otpHash = crypto
    .createHmac('sha256', E2E_OTP_SECRET)
    .update(`${phone}:${otpCode}`)
    .digest('hex');

  const pyScript = `
import sqlite3, sys
conn = sqlite3.connect(sys.argv[1])
conn.execute("UPDATE patient_otps SET otp_hash = ?, attempts = 0, is_used = 0 WHERE phone = ?", (sys.argv[2], sys.argv[3]))
conn.commit()
conn.close()
`;
  execFileSync(E2E_PYTHON_EXE, ['-c', pyScript, E2E_DB_PATH, otpHash, phone]);
}

async function assertNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth, `Horizontal overflow: ${overflow.scrollWidth} > ${overflow.innerWidth}`).toBeLessThanOrEqual(overflow.innerWidth + 1);
}

async function checkMobileRoute(page, hashRoute = null) {
  await page.setViewportSize({ width: 390, height: 844 });
  if (hashRoute) {
    await page.goto(hashRoute);
    await page.waitForLoadState('domcontentloaded');
  }
  await page.waitForTimeout(250);
  await assertNoHorizontalOverflow(page);
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function staffSignIn(page, username, password, expectedHashPath) {
  await page.goto('/#/login?tab=staff');
  await page.getByPlaceholder('Enter staff username').fill(username);
  await page.getByPlaceholder('••••••••').fill(password);
  await page.getByRole('button', { name: /Sign In as Staff/i }).click();
  await page.waitForURL((url) => url.hash.includes(expectedHashPath), { timeout: 20000 });
}

async function bookFutureAppointment(page, { name, phone, age, daysAhead = 1, slotIdx = 0 }) {
  if (page.url().includes('/book-appointment')) {
    await page.goto('/#/');
  }
  await page.goto('/#/book-appointment');
  await expect(page.getByText(/Step 1: Choose Medical Department/i)).toBeVisible();
  await page.locator('div.cursor-pointer').first().click();
  await page.getByRole('button', { name: /Continue to Time Slot/i }).click();

  const targetDate = new Date(Date.now() + daysAhead * 86400000).toISOString().split('T')[0];
  await page.locator('input[type="date"]').fill(targetDate);
  const slotButtons = page.locator('button:has-text("Available")');
  await expect(slotButtons.first()).toBeVisible();
  await slotButtons.nth(slotIdx).click();
  await page.getByRole('button', { name: /Continue to Patient Details/i }).click();

  await page.getByPlaceholder('e.g. Ramesh Rathod').fill(name);
  await page.getByPlaceholder('9876543210').fill(phone);
  await page.getByPlaceholder('e.g. 45').fill(String(age));
  await page.getByRole('button', { name: /Review Booking/i }).click();
  await page.getByRole('button', { name: /Confirm Appointment/i }).click();
  await expect(page.getByText(/Consultation & Check-In Protocol/i)).toBeVisible();
}

test.describe('HealPath Full-Stack Browser E2E Verification', () => {
  test('1. Public Routes, Display Board, Language Switching & All Public Mobile Viewports', async ({ page }) => {
    const diag = attachDiagnostics(page);

    // Desktop 1440x900 Landing & EN -> HI -> MR -> EN switch
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/');
    await expect(page.getByText(/Sanjeevan/i).first()).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.getByTitle('Hindi').click();
    await expect(page.locator('body')).not.toContainText('तपासणी');
    await expect(page.locator('nav')).toContainText('होम');

    await page.getByTitle('Marathi').click();
    await expect(page.locator('nav')).toContainText('मुख्य');

    await page.getByTitle('English').click();
    await expect(page.locator('nav')).toContainText('Home');

    await page.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(page);
    await expect(page.getByRole('button', { name: 'Toggle menu' })).toBeVisible();

    // Doctor Directory Desktop Modal + Escape + Mobile 390x844
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/doctors-info');
    await expect(page.getByText('Find a Specialist Doctor')).toBeVisible();
    await page.getByRole('button', { name: /View Profile & Schedule/i }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await checkMobileRoute(page);

    // Voice Assistant Single Header + Mobile 390x844
    await page.goto('/#/voice');
    expect(await page.locator('header').count()).toBeLessThanOrEqual(1);
    await checkMobileRoute(page);

    // Display Board Desktop + Audio Toggle + Mobile 390x844
    await page.goto('/#/display');
    await expect(page.getByText(/Now Serving/i).first()).toBeVisible();
    await expect(page.getByText(/Next In Line/i).first()).toBeVisible();
    const audioBtn = page.getByRole('button', { name: /Voice|Audio|Mute/i }).first();
    if ((await audioBtn.count()) > 0) {
      await audioBtn.click();
    }
    await assertNoHorizontalOverflow(page);
    await checkMobileRoute(page);

    // Login Page Mobile 390x844
    await page.goto('/#/login');
    await expect(page.getByPlaceholder('Enter 10-digit mobile number')).toBeVisible();
    await checkMobileRoute(page);

    assertCleanDiagnostics(diag);
  });

  test('2. Walk-In Token Security Gates, Capability Tracking, Redacted Lookup & Mobile Checks', async ({ page }) => {
    const diag = attachDiagnostics(page);

    await page.goto('/#/patient');
    expect(await page.locator('select option[value="emergency"]').count()).toBe(0);
    await checkMobileRoute(page);

    await page.getByPlaceholder('e.g. Ramesh Rathod').fill('Sita Kulkarni');
    await page.getByPlaceholder('9876543210').fill('9811223344');
    await page.getByPlaceholder('e.g. 45').fill('34');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /Generate OPD Token & QR Pass/i }).click();

    await page.waitForURL(/#\/patient\/track\/\d+\?secure=/);
    await expect(page.getByText(/G-\d+/).first()).toBeVisible();
    await expect(page.getByText('General Medicine').first()).toBeVisible();
    await expect(page.getByText(/Live Queue Sync Active/i)).toBeVisible();
    await checkMobileRoute(page);

    // Clean incognito session without capability token is gated by Pass Verification Required
    const cleanContext = await page.context().browser().newContext();
    const cleanPage = await cleanContext.newPage();
    await cleanPage.goto('http://127.0.0.1:5173/#/patient/track/1');
    await expect(cleanPage.getByText(/Pass Verification Required/i)).toBeVisible();
    await cleanContext.close();

    // Lookup Desktop & Mobile
    await page.goto('/#/patient/lookup');
    await page.getByPlaceholder(/10-digit phone number/i).fill('9811223344');
    await page.getByRole('button', { name: /Search/i }).click();
    await expect(page.getByText(/Active Tokens \(/i)).toBeVisible();
    await checkMobileRoute(page);

    assertCleanDiagnostics(diag);
  });

  test('3. Appointment Booking Wizard, QR Image Upload & Camera Fallback Check-In + Mobile', async ({ page }) => {
    const diag = attachDiagnostics(page);

    await page.goto('/#/book-appointment');
    await expect(page.getByText(/Step 1: Choose Medical Department/i)).toBeVisible();
    await checkMobileRoute(page);

    await bookFutureAppointment(page, {
      name: 'Asha Pawar',
      phone: '9822334455',
      age: 38,
      daysAhead: 1,
      slotIdx: 0,
    });

    // Extract rendered QR canvas image buffer from the generated QR pass
    const canvas = page.locator('canvas').first();
    await expect(canvas).toBeVisible();
    const qrDataUrl = await canvas.evaluate((el) => el.toDataURL('image/png'));
    const qrBuffer = Buffer.from(qrDataUrl.split(',')[1], 'base64');

    // Verify QR Check-In Camera fallback + real QR PNG Upload decoding end-to-end + Mobile
    await page.goto('/#/checkin');
    await expect(page.getByRole('button', { name: /Start Camera Scanner/i })).toBeVisible();
    await checkMobileRoute(page);

    await page.getByRole('button', { name: /Start Camera Scanner/i }).click();
    await expect(page.getByText(/Camera|Manual Entry/i).first()).toBeVisible();

    const [verifyRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/checkin/verify') && res.request().method() === 'POST'),
      page.locator('input[type="file"]').setInputFiles({
        name: 'asha-qr-pass.png',
        mimeType: 'image/png',
        buffer: qrBuffer,
      }),
    ]);
    expect(verifyRes.status()).toBe(200);
    await expect(page.getByText(/Checked In Successfully!/i)).toBeVisible();
    await expect(page.getByText(/Asha Pawar/i)).toBeVisible();

    // Seed two booked appointments for Ramesh Pawar (9876543210) for Spec 4 Reschedule & Cancel UI
    await bookFutureAppointment(page, {
      name: 'Ramesh Pawar',
      phone: '9876543210',
      age: 58,
      daysAhead: 1,
      slotIdx: 1,
    });
    await bookFutureAppointment(page, {
      name: 'Ramesh Pawar',
      phone: '9876543210',
      age: 58,
      daysAhead: 2,
      slotIdx: 0,
    });

    assertCleanDiagnostics(diag);
  });

  test('4. Patient Portal (OTP Sign-In, Rx PDF, Appt Reschedule & Cancel, Lab File Upload & Mobile)', async ({ page }) => {
    const diag = attachDiagnostics(page);

    await page.goto('/#/login');
    await page.getByPlaceholder('Enter 10-digit mobile number').fill('9876543210');
    await page.getByRole('button', { name: /Send Verification OTP/i }).click();
    await expect(page.getByPlaceholder('Enter 6-digit OTP')).toBeVisible();

    setKnownOtpInIsolatedDb('9876543210', '123456');
    await page.getByPlaceholder('Enter 6-digit OTP').fill('123456');
    await page.getByRole('button', { name: /Verify OTP & Access Health Wallet/i }).click();

    await page.waitForURL(/#\/patient\/dashboard/);
    await expect(page.getByText(/Digital Health ID & Reminder Consent/i)).toBeVisible();

    // Prescriptions Tab & PDF Download
    await page.getByRole('button', { name: /Prescriptions \(/i }).click();
    await expect(page.url()).toContain('tab=prescriptions');
    const [pdfResponse] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/prescriptions/') && res.url().includes('/pdf')),
      page.getByRole('button', { name: /Download.*PDF|PDF/i }).first().click(),
    ]);
    expect(pdfResponse.status()).toBe(200);
    expect(pdfResponse.headers()['content-type']).toContain('application/pdf');

    // Timeline Tab
    await page.getByRole('button', { name: /Medical Timeline \(/i }).click();
    await expect(page.getByText('Finding: undefined')).toHaveCount(0);

    // Appointments Tab -> Reschedule & Cancel
    await page.getByRole('button', { name: /Appointments \(/i }).click();
    await expect(page.getByRole('button', { name: /^Reschedule$/i }).first()).toBeVisible();

    // Reschedule first booked appointment
    await page.getByRole('button', { name: /^Reschedule$/i }).first().click();
    const reschedDialog = page.getByRole('dialog', { name: /Reschedule Appointment/i });
    await expect(reschedDialog).toBeVisible();
    const futureDate = new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0];
    await reschedDialog.locator('input[type="date"]').fill(futureDate);
    const slotBtn = reschedDialog.locator('div.grid button').first();
    await expect(slotBtn).toBeVisible();
    await slotBtn.click();
    const [reschedRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/reschedule') && res.request().method() === 'POST'),
      reschedDialog.getByRole('button', { name: /Confirm Reschedule/i }).click(),
    ]);
    expect(reschedRes.status()).toBe(200);
    await expect(reschedDialog).toBeHidden();

    // Cancel second booked appointment
    page.once('dialog', (d) => d.accept());
    const [cancelRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/cancel') && res.request().method() === 'POST'),
      page.getByRole('button', { name: /^Cancel$/i }).last().click(),
    ]);
    expect(cancelRes.status()).toBe(200);

    // Patient Portal Lab Report Real File Upload (Overview -> Open Lab Analyzer -> tab=reports)
    await page.getByRole('button', { name: /Overview/i }).first().click();
    await page.getByRole('button', { name: /Open Lab Analyzer/i }).click();
    await page.getByPlaceholder(/Morning CBC/i).fill('Playwright Uploaded CBC Panel');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'e2e_cbc_report.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Complete Blood Count\nHemoglobin: 9.1 g/dL\nTotal WBC Count: 13800 /uL\nFasting Blood Sugar: 192 mg/dL\n'),
    });
    const [analyzeRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/lab-reports/analyze') && res.request().method() === 'POST'),
      page.getByRole('button', { name: /Analyze Report with AI/i }).click(),
    ]);
    expect(analyzeRes.status()).toBe(201);
    await expect(page.getByText(/Playwright Uploaded CBC Panel/i).first()).toBeVisible();

    // Mobile checks on Patient Dashboard & dedicated /lab-analyzer
    await checkMobileRoute(page);
    await page.goto('/#/lab-analyzer');
    await expect(page.getByText(/Lab Reports History|Analyzed Lab Reports History|Sample/i).first()).toBeVisible();
    await checkMobileRoute(page);

    assertCleanDiagnostics(diag);
  });

  test('5. Reception Portal (Desk Check-In, Emergency Escalate, Skip, Requeue & Mobile Billing)', async ({ page }) => {
    const diag = attachDiagnostics(page);

    await staffSignIn(page, 'reception', 'reception123', '/reception');
    await expect(page.getByText('Reception Queue Control')).toBeVisible();

    // Regression: opening Walk-in Token modal must not crash and must hide direct Emergency option for receptionists
    await page.getByRole('button', { name: /Walk-in Token/i }).click();
    const walkinDialog = page.getByRole('dialog', { name: /Walk-in Patient Token Registration/i });
    await expect(walkinDialog).toBeVisible();
    await expect(walkinDialog.locator('select option[value="emergency"]')).toHaveCount(0);
    await walkinDialog.getByRole('button', { name: /^Cancel$/i }).click();
    await expect(walkinDialog).toBeHidden();

    // Pre-booked Appointment Search + Actual Desk Check-In button click
    await page.getByLabel('Search booked appointments').fill('Govind');
    await page.getByRole('button', { name: /Find Appointment/i }).click();
    const checkInBtn = page.getByRole('button', { name: /^Check In$/i }).first();
    await expect(checkInBtn).toBeVisible();
    const [deskCheckInRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/appointments/') && res.url().includes('/check-in')),
      checkInBtn.click(),
    ]);
    expect(deskCheckInRes.status()).toBe(200);
    await expect(page.getByText('checked_in').first()).toBeVisible();

    // Emergency Triage Submission on a non-emergency waiting row
    const nonEmergencySelect = page.locator('table tbody tr select').filter({ hasNotText: /^🚨 Emergency$/ }).last();
    const selectCount = await page.locator('table tbody tr select').count();
    let escalated = false;
    for (let i = 0; i < selectCount; i++) {
      const sel = page.locator('table tbody tr select').nth(i);
      if ((await sel.inputValue()) !== 'emergency') {
        await sel.selectOption('emergency');
        const escDialog = page.getByRole('dialog', { name: /Escalate Emergency Priority/i });
        await expect(escDialog).toBeVisible();
        await escDialog.locator('textarea').fill('E2E emergency dyspnea & acute tachycardia');
        const [flagRes] = await Promise.all([
          page.waitForResponse((res) => res.url().includes('/emergency-flag') && res.request().method() === 'POST'),
          escDialog.getByRole('button', { name: /Escalate Turn/i }).click(),
        ]);
        expect(flagRes.status()).toBe(200);
        await expect(escDialog).toBeHidden();
        escalated = true;
        break;
      }
    }
    expect(escalated).toBe(true);

    // Reception Skip + Requeue workflow
    page.once('dialog', (d) => d.accept());
    const [skipRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/skip') && res.request().method() === 'POST'),
      page.locator('table tbody tr button:has-text("Skip")').last().click(),
    ]);
    expect(skipRes.status()).toBe(200);

    const requeueBtn = page.locator('table tbody tr button:has-text("Requeue")').first();
    await expect(requeueBtn).toBeVisible();
    const [requeueRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/requeue') && res.request().method() === 'POST'),
      requeueBtn.click(),
    ]);
    expect(requeueRes.status()).toBe(200);

    // Mobile 390x844 Parity & Billing Invoice Modal Save
    await page.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(page);
    const mobileBillBtn = page.getByRole('button', { name: '₹ Bill' }).first();
    await expect(mobileBillBtn).toBeVisible();
    await mobileBillBtn.click();
    const billingModal = page.getByRole('dialog', { name: /Create Patient Billing Invoice/i });
    await expect(billingModal).toBeVisible();
    const [invRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/finance/invoices') && res.request().method() === 'POST'),
      billingModal.getByRole('button', { name: /Save Invoice/i }).click(),
    ]);
    expect(invRes.status()).toBe(201);
    await expect(billingModal).toBeHidden();

    assertCleanDiagnostics(diag);
  });

  test('6. Doctor Console (Emergency Verify, Lab Review, Rx Create/PDF, Complete Consult, Verify-Rx & Mobile)', async ({ page }) => {
    const diag = attachDiagnostics(page);

    await staffSignIn(page, 'doctor1', 'doctor123', '/doctor');
    await expect(page.getByText('Flagged Lab Alerts')).toBeVisible();

    // Verify Emergency Priority flagged in Spec 5
    const verifyEmergBtn = page.getByRole('button', { name: /Verify Emergency Priority/i }).first();
    await expect(verifyEmergBtn).toBeVisible();
    await verifyEmergBtn.click();
    const triageDialog = page.getByRole('dialog', { name: /Clinical Emergency Triage/i });
    await expect(triageDialog).toBeVisible();
    await triageDialog.locator('textarea').fill('Confirmed emergency respiratory presentation');
    const [verifyRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/emergency-verify') && res.request().method() === 'POST'),
      triageDialog.getByRole('button', { name: /Confirm Emergency Priority/i }).click(),
    ]);
    expect(verifyRes.status()).toBe(200);
    await expect(triageDialog).toBeHidden();

    // Ensure active patient present (seeded Rohan Gupta is active) & Sign-off Flagged Lab Report
    await expect(page.getByText('Current Patient in Consultation')).toBeVisible();
    const reviewInput = page.getByPlaceholder(/Add clinical review note/i).first();
    await expect(reviewInput).toBeVisible();
    await reviewInput.fill('Low hemoglobin & high sugar noted; repeat CBC + HbA1c panel');
    const [labRevRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/lab-reports/') && res.url().includes('/review')),
      page.getByRole('button', { name: /Save Clinical Review/i }).first().click(),
    ]);
    expect(labRevRes.status()).toBe(200);
    await expect(page.getByText(/Reviewed by Dr\. Sunil M\. Agrawal/i).first()).toBeVisible();

    // Issue Digital Rx & Capture verification_token
    await page.getByRole('button', { name: /Write Prescription|View \/ Edit Rx/i }).click();
    await expect(page.getByRole('dialog', { name: /Digital Prescription Pad/i })).toBeVisible();
    await page.getByPlaceholder(/Acute Viral Bronchitis/i).fill('Acute Febrile Illness');
    await page.getByPlaceholder(/CBC, HbA1c/i).fill('CBC, Widal');
    const [rxSaveRes] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/prescriptions') && res.request().method() === 'POST'),
      page.getByRole('button', { name: /Save & Sign Prescription/i }).click(),
    ]);
    expect(rxSaveRes.status()).toBe(201);
    const savedRxJson = await rxSaveRes.json();
    const rxVerifyToken = savedRxJson.verification_token;
    expect(rxVerifyToken).toBeTruthy();
    await expect(page.getByRole('dialog', { name: /Digital Prescription Pad/i })).toBeHidden();

    // Download Official Rx PDF
    await page.getByRole('button', { name: /View \/ Edit Rx/i }).click();
    const [rxPdfRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/prescriptions/') && res.url().includes('/pdf')),
      page.getByRole('button', { name: /Download PDF Rx/i }).click(),
    ]);
    expect(rxPdfRes.status()).toBe(200);
    await page.keyboard.press('Escape');

    // Doctor Mobile 390x844 Overflow Check
    await checkMobileRoute(page);

    // Complete Consultation -> Consultation Room Available -> Call Next Patient
    page.once('dialog', (d) => d.accept());
    const [completeRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/complete') && res.request().method() === 'POST'),
      page.getByRole('button', { name: /Complete Consultation/i }).click(),
    ]);
    expect(completeRes.status()).toBe(200);
    await expect(page.getByText('Consultation Room Available')).toBeVisible();

    const callNextBtn = page.getByRole('button', { name: /Call Next Patient/i });
    await expect(callNextBtn).toBeEnabled();
    const [callNextRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/call-next') && res.request().method() === 'POST'),
      callNextBtn.click(),
    ]);
    expect(callNextRes.status()).toBe(200);
    await expect(page.getByText('Current Patient in Consultation')).toBeVisible();

    // Public Prescription QR Verification Portal (/verify-rx/:token) Desktop + Mobile 390x844
    await page.goto(`/#/verify-rx/${encodeURIComponent(rxVerifyToken)}`);
    await expect(page.getByText(/Authentic Prescription|Verified/i).first()).toBeVisible();
    await expect(page.getByText(/Cryptographic Signature Digest/i)).toBeVisible();
    await expect(page.getByRole('main').getByText(/Dr\. Sunil M\. Agrawal/i)).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await checkMobileRoute(page);

    assertCleanDiagnostics(diag);
  });

  test('7. Admin Command Center (Custom Alert/Ack/Resolve, Expense Save/Delete & CSV, Hardware, Demo & Mobile)', async ({ page }) => {
    const diag = attachDiagnostics(page);

    await staffSignIn(page, 'admin', 'admin123', '/admin');
    await expect(page.getByText('Unified Command Center Critical Alerts')).toBeVisible();
    await expect(page.getByText(/Patient Feedback & Experience Ratings/i)).toBeVisible();

    // Raise Custom Alert -> Ack -> Toggle Showing Ack -> Resolve
    await page.getByRole('button', { name: /Raise Alert/i }).click();
    const raiseDialog = page.getByRole('dialog', { name: /Broadcast Critical Hospital Alert/i });
    await expect(raiseDialog).toBeVisible();
    const customTitle = 'E2E Oxygen Manifold Check';
    await raiseDialog.getByPlaceholder(/Low ICU Oxygen/i).fill(customTitle);
    await raiseDialog.getByPlaceholder(/Describe immediate action/i).fill('Inspect backup manifold gauge and log pressure');
    const [customAlertRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/alerts/custom') && res.request().method() === 'POST'),
      raiseDialog.getByRole('button', { name: /Broadcast Alert/i }).click(),
    ]);
    expect(customAlertRes.status()).toBe(201);
    await expect(raiseDialog).toBeHidden();

    // Find custom alert card (expand Show All if needed)
    const showAllBtn = page.getByRole('button', { name: /Show All \d+ Alerts/i });
    if ((await showAllBtn.count()) > 0 && !(await page.getByText(customTitle).isVisible())) {
      await showAllBtn.click();
    }
    const alertCard = page.locator('div.rounded-2xl').filter({ hasText: customTitle }).filter({ has: page.getByRole('button', { name: /^Resolve$/i }) }).last();
    await expect(alertCard).toBeVisible();

    const [ackRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/alerts/acknowledge') && res.request().method() === 'POST'),
      alertCard.getByRole('button', { name: /^Ack$/i }).click(),
    ]);
    expect(ackRes.status()).toBe(200);

    // Toggle Unack Only -> hides acked alert -> toggle back to Showing Ack -> Resolve it
    await page.getByRole('button', { name: /Showing Ack/i }).click();
    await expect(page.getByText(customTitle)).toHaveCount(0);
    await page.getByRole('button', { name: /^Unack Only$/i }).click();
    const showAllBtn2 = page.getByRole('button', { name: /Show All \d+ Alerts/i });
    if ((await showAllBtn2.count()) > 0 && !(await page.getByText(customTitle).isVisible())) {
      await showAllBtn2.click();
    }
    const ackedCard = page.locator('div.rounded-2xl').filter({ hasText: customTitle }).filter({ has: page.getByRole('button', { name: /^Resolve$/i }) }).last();
    await expect(ackedCard).toBeVisible();
    const [resolveRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/alerts/resolve') && res.request().method() === 'POST'),
      ackedCard.getByRole('button', { name: /^Resolve$/i }).click(),
    ]);
    expect(resolveRes.status()).toBe(200);
    await expect(page.getByText(customTitle)).toHaveCount(0);

    // Bottleneck Heatmap -> 24h Columns + Dept Selector
    await page.getByRole('button', { name: /Bottleneck Heatmap/i }).click();
    await expect(page.getByLabel('Filter heatmap by department')).toBeVisible();
    await expect(page.locator('th', { hasText: '00:00' })).toBeVisible();
    await expect(page.locator('th', { hasText: '23:00' })).toBeVisible();

    // Hardware Gateway Admin Tab (confirms admin-only device list loads)
    await page.getByRole('button', { name: 'Cabin LED Displays', exact: true }).click();
    await expect(page.getByText(/Physical Calling Hardware Gateway/i)).toBeVisible();

    // Finance Tab -> CSV Export + Expense Save & Delete
    await page.getByRole('button', { name: 'Revenue & Expenses', exact: true }).click();
    await expect(page.getByText(/Hospital Revenue, Billing & Operating Expenses/i)).toBeVisible();

    const [csvDownload, csvRes] = await Promise.all([
      page.waitForEvent('download'),
      page.waitForResponse((res) => res.url().includes('/api/finance/export-csv')),
      page.getByRole('button', { name: /CSV Ledger/i }).click(),
    ]);
    expect(csvRes.status()).toBe(200);
    expect(csvDownload.suggestedFilename()).toContain('.csv');

    await page.getByRole('button', { name: /Record Expense/i }).click();
    const expenseDialog = page.getByRole('dialog', { name: /Record Hospital Operating Expense/i });
    await expect(expenseDialog).toBeVisible();
    const expTitle = 'E2E Pulse Oximeter Calibration';
    await expenseDialog.getByPlaceholder(/Monthly Biomedical Calibration/i).fill(expTitle);
    await expenseDialog.locator('input[type="number"]').fill('750');
    const [expSaveRes] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/finance/expenses') && res.request().method() === 'POST'),
      expenseDialog.getByRole('button', { name: /Save Expense/i }).click(),
    ]);
    expect(expSaveRes.status()).toBe(201);
    await expect(expenseDialog).toBeHidden();

    const expRow = page.locator('table tbody tr').filter({ hasText: expTitle }).first();
    await expect(expRow).toBeVisible();
    page.once('dialog', (d) => d.accept());
    const [expDelRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/finance/expenses/') && res.request().method() === 'DELETE'),
      expRow.getByTitle('Delete expense').click(),
    ]);
    expect(expDelRes.status()).toBe(200);
    await expect(page.locator('table tbody tr').filter({ hasText: expTitle })).toHaveCount(0);

    // Staff & Doctors -> Revoke Sessions button visible + Admin Mobile Overflow
    await page.getByRole('button', { name: /Staff & Doctors/i }).click();
    await expect(page.getByText(/Staff User Accounts & Session Controls/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Revoke Sessions' }).first()).toBeVisible();
    await checkMobileRoute(page);

    // Isolated Non-Prod Demo Controls (/demo) -> Mobile Overflow + Simulate + Reset
    await page.goto('/#/demo');
    await expect(page.getByText(/Live Prototype Simulation & Data Reset/i)).toBeVisible();
    await checkMobileRoute(page);

    const [simRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/demo/simulate') && res.request().method() === 'POST'),
      page.getByRole('button', { name: /Add 5 Random Patients/i }).click(),
    ]);
    expect(simRes.status()).toBe(200);
    await expect(page.getByText(/Traffic added: Injected 5/i)).toBeVisible();

    page.once('dialog', (d) => d.accept());
    const [resetRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/demo/reset') && res.request().method() === 'POST'),
      page.getByRole('button', { name: /Wipe & Re-Seed Database/i }).click(),
    ]);
    expect(resetRes.status()).toBe(200);
    await expect(page.getByText(/Success: Clean database re-seeded/i)).toBeVisible();

    assertCleanDiagnostics(diag);
  });
});
