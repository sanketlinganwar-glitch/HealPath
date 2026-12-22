import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const API_BASE = 'http://127.0.0.1:8000';

function attachDiagnostics(page) {
  const pageErrors = [];
  const consoleErrors = [];
  const server500s = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 500) {
      server500s.push(`${res.status()} ${res.url()}`);
    }
  });
  return { pageErrors, consoleErrors, server500s };
}

function assertCleanDiagnostics(diag) {
  expect(diag.pageErrors, `Page errors: ${diag.pageErrors.join(' | ')}`).toEqual([]);
  expect(diag.consoleErrors, `Console errors: ${diag.consoleErrors.join(' | ')}`).toEqual([]);
  expect(diag.server500s, `HTTP 5xx errors: ${diag.server500s.join(' | ')}`).toEqual([]);
}

function setKnownDevOtp(phone, otpCode = '123456') {
  const dbPath = process.env.E2E_DB_PATH;
  const otpSecret = process.env.E2E_OTP_SECRET;
  const pyExe = process.env.E2E_PYTHON_EXE;
  if (!dbPath || !otpSecret || !pyExe) {
    throw new Error('E2E_DB_PATH, E2E_OTP_SECRET, and E2E_PYTHON_EXE must be set by run_e2e.mjs');
  }
  const pyCode = `
import hashlib, hmac, sqlite3, sys
db_path, secret, phone, code = sys.argv[1:5]
digest = hmac.new(secret.encode('utf-8'), f'{phone}:{code}'.encode('utf-8'), hashlib.sha256).hexdigest()
con = sqlite3.connect(db_path)
try:
    cur = con.cursor()
    cur.execute(
        "UPDATE patient_otps SET otp_hash = ?, attempts = 0, is_used = 0 WHERE id = (SELECT id FROM patient_otps WHERE phone = ? ORDER BY id DESC LIMIT 1)",
        (digest, phone),
    )
    assert cur.rowcount == 1, f'Expected 1 OTP row for {phone}, updated {cur.rowcount}'
    con.commit()
finally:
    con.close()
`;
  execFileSync(pyExe, ['-c', pyCode, dbPath, otpSecret, phone, otpCode], { stdio: 'inherit' });
}

async function loginPatientViaUiOtp(page, phone) {
  await page.goto('/#/login');
  await page.locator('#login-patient-phone').fill(phone);
  await page.getByRole('button', { name: /Send Verification OTP/i }).click();
  await expect(page.locator('#login-patient-otp')).toBeVisible({ timeout: 15000 });
  setKnownDevOtp(phone, '123456');
  await page.locator('#login-patient-otp').fill('123456');
  await page.getByRole('button', { name: /Verify OTP/i }).click();
  await expect(page).toHaveURL(/#\/patient\/dashboard/, { timeout: 15000 });
}

async function loginStaffViaApi(request, username, password) {
  const res = await request.post(`${API_BASE}/api/auth/login`, {
    data: { username, password },
  });
  expect(res.ok(), `Staff login failed for ${username}: ${res.status()}`).toBeTruthy();
  const data = await res.json();
  return data.access_token;
}

async function assertNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth > document.documentElement.clientWidth + 2;
  });
  expect(overflow).toBeFalsy();
}

test.describe('HealPath Phase 4 Missing Workflow E2E Coverage', () => {
  test('1. Patient Dashboard Edit Profile and SMS/WhatsApp reminder consent persist across reload', async ({ page }) => {
    const diag = attachDiagnostics(page);
    await loginPatientViaUiOtp(page, '9822001101');

    // Open Edit Profile modal & update blood group + allergies
    await page.getByRole('button', { name: /Edit Profile/i }).click();
    const editDialog = page.getByRole('dialog', { name: /Edit Patient Health Profile/i });
    await expect(editDialog).toBeVisible();
    await editDialog.locator('select').selectOption('AB+');
    await editDialog.locator('input[type="text"]').fill('Dust Allergy E2E');
    await editDialog.getByRole('button', { name: /Save Profile/i }).click();
    await expect(editDialog).toBeHidden({ timeout: 10000 });

    // Confirm updates render and persist across reload
    await expect(page.getByText('Blood Group: AB+')).toBeVisible();
    await expect(page.getByText('Allergies: Dust Allergy E2E')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Blood Group: AB+')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Allergies: Dust Allergy E2E')).toBeVisible();

    // Pause SMS/WhatsApp reminders and confirm whatsapp_consent persists cleanly on reload
    await page.getByRole('button', { name: /Pause SMS\/WhatsApp/i }).click();
    await expect(page.getByRole('button', { name: /Enable Reminders/i })).toBeVisible({ timeout: 10000 });
    await page.reload();
    await expect(page.getByRole('button', { name: /Enable Reminders/i })).toBeVisible({ timeout: 15000 });

    // Re-enable reminders and check mobile viewport cleanly
    await page.getByRole('button', { name: /Enable Reminders/i }).click();
    await expect(page.getByRole('button', { name: /Pause SMS\/WhatsApp/i })).toBeVisible({ timeout: 10000 });
    await page.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    assertCleanDiagnostics(diag);
  });

  test('2. Patient Track Page +15 Min reschedule & post-consultation star feedback workflow', async ({ page, request }) => {
    const diag = attachDiagnostics(page);
    const adminJwt = await loginStaffViaApi(request, 'admin', 'admin123');
    const phone = '9822001102';

    // Pick Cardiology (dept 2) or Orthopedics (dept 3) to isolate queue, create walk-in token
    const deptsRes = await request.get(`${API_BASE}/api/departments`);
    expect(deptsRes.ok()).toBeTruthy();
    const depts = await deptsRes.json();
    const targetDept = depts.find((d) => d.code === 'E') || depts[depts.length - 1];

    const docsRes = await request.get(`${API_BASE}/api/doctors`);
    const docs = await docsRes.json();
    const targetDoc = docs.find((d) => d.department_id === targetDept.id);
    expect(targetDoc, 'Target department must have an assigned doctor').toBeTruthy();

    // Authenticate patient OTP and create walk-in token via UI/API
    await loginPatientViaUiOtp(page, phone);
    const tokRes = await request.post(`${API_BASE}/api/tokens`, {
      data: {
        name: 'Phase4 Track Patient',
        phone,
        age: 34,
        gender: 'female',
        department_id: targetDept.id,
        symptoms: 'Phase4 track E2E consultation test',
      },
    });
    expect(tokRes.status()).toBe(201);
    const createdToken = await tokRes.json();

    // Visit tracking page via signed QR capability URL
    await page.goto(`/#/patient/track/${createdToken.id}?secure=${encodeURIComponent(createdToken.secure_hash)}`);
    await expect(page).toHaveURL(new RegExp(`#/patient/track/${createdToken.id}`), { timeout: 15000 });
    await expect(page.getByText(createdToken.token_number).first()).toBeVisible({ timeout: 15000 });

    // Reschedule +15 Min while waiting — verify no unexpected auth redirect & clean toast
    await page.getByRole('button', { name: /\+15 Min/i }).click();
    await expect(page).toHaveURL(new RegExp(`#/patient/track/${createdToken.id}`));
    await expect(page.getByText(/rescheduled by \+?15 minutes/i).first()).toBeVisible({ timeout: 10000 });

    // Move consultation cleanly to completed via authorized staff endpoints
    const prioRes = await request.patch(`${API_BASE}/api/tokens/${createdToken.id}/priority`, {
      headers: { Authorization: `Bearer ${adminJwt}` },
      data: { priority: 'emergency' },
    });
    expect(prioRes.ok(), await prioRes.text()).toBeTruthy();

    let reachedTarget = false;
    for (let attempt = 0; attempt < 6; attempt++) {
      const curRes = await request.get(`${API_BASE}/api/doctors/${targetDoc.id}/current`, {
        headers: { Authorization: `Bearer ${adminJwt}` },
      });
      const curData = await curRes.json();
      if (curData.current?.id === createdToken.id) {
        reachedTarget = true;
        break;
      }
      if (curData.current?.id) {
        const finRes = await request.post(`${API_BASE}/api/tokens/${curData.current.id}/complete`, {
          headers: { Authorization: `Bearer ${adminJwt}` },
        });
        expect(finRes.ok(), await finRes.text()).toBeTruthy();
      }
      const callRes = await request.post(`${API_BASE}/api/doctors/${targetDoc.id}/call-next`, {
        headers: { Authorization: `Bearer ${adminJwt}` },
      });
      expect(callRes.ok(), await callRes.text()).toBeTruthy();
      const called = await callRes.json();
      if (called.id === createdToken.id) {
        reachedTarget = true;
        break;
      }
    }
    expect(reachedTarget).toBeTruthy();

    const compRes = await request.post(`${API_BASE}/api/tokens/${createdToken.id}/complete`, {
      headers: { Authorization: `Bearer ${adminJwt}` },
    });
    expect(compRes.ok(), await compRes.text()).toBeTruthy();

    // Reload track page -> submit post-consultation 5-star feedback
    await page.reload();
    await expect(page.getByText(/Rate Your Consultation Experience/i)).toBeVisible({ timeout: 15000 });
    await page.getByPlaceholder(/Doctor attentiveness, staff behavior/i).fill('Very helpful care during E2E verification.');
    await page.getByRole('button', { name: /Submit Feedback/i }).click();
    await expect(page.getByText(/Thank you! Your feedback has been recorded successfully\./i)).toBeVisible({ timeout: 10000 });

    await page.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    assertCleanDiagnostics(diag);
  });

  test('3. Voice Assistant Page text chat turn on desktop & mobile without overflow', async ({ page }) => {
    const diag = attachDiagnostics(page);
    await page.goto('/#/voice');
    const chatInput = page.getByPlaceholder(/Or type your question in Marathi, Hindi, or English/i);
    await expect(chatInput).toBeVisible({ timeout: 15000 });

    await chatInput.fill('What are OPD timings for Cardiology?');
    await page.getByRole('button', { name: /^Send$/i }).click();
    await expect(page.getByText(/What are OPD timings for Cardiology\?/i)).toBeVisible();
    // Wait for loading indicator to disappear & reply card to appear
    await expect(page.getByText(/Checking live hospital records/i)).toBeHidden({ timeout: 15000 });
    await expect(page.getByText(/Cardiology|OPD|9:00|Sanjeevan/i).first()).toBeVisible({ timeout: 15000 });

    await page.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    assertCleanDiagnostics(diag);
  });

  test('4. Doctors Info Page Hindi status filters including On Break work accurately', async ({ page, request }) => {
    const diag = attachDiagnostics(page);
    const adminJwt = await loginStaffViaApi(request, 'admin', 'admin123');

    // Temporarily put Doctor #1 on_break to test statusKey filter under Hindi locale
    const rosterRes = await request.patch(`${API_BASE}/api/doctors/1/roster`, {
      headers: { Authorization: `Bearer ${adminJwt}` },
      data: { duty_status: 'on_break' },
    });
    expect(rosterRes.ok(), await rosterRes.text()).toBeTruthy();

    try {
      await page.goto('/#/doctors-info');
      await expect(page.getByText(/Dr\. Sunil/i).first()).toBeVisible({ timeout: 15000 });

      // Switch navbar language to Hindi and trigger 'ब्रेक पर' (On Break) status filter
      await page.getByRole('button', { name: 'हिंदी', exact: true }).click();
      await page.getByRole('button', { name: 'ब्रेक पर', exact: true }).click();
      await expect(page.getByText(/Dr\. Sunil/i).first()).toBeVisible();

      // Switch back to EN & All filters cleanly
      await page.getByRole('button', { name: 'EN', exact: true }).click();
      await page.getByRole('button', { name: 'All', exact: true }).click();

      await page.setViewportSize({ width: 390, height: 844 });
      await assertNoHorizontalOverflow(page);
      await page.setViewportSize({ width: 1440, height: 900 });
    } finally {
      await request.patch(`${API_BASE}/api/doctors/1/roster`, {
        headers: { Authorization: `Bearer ${adminJwt}` },
        data: { duty_status: 'available' },
      });
    }

    assertCleanDiagnostics(diag);
  });

  test('5. Admin Finance Panel invoice collection modal settles due invoice', async ({ page, request }) => {
    const diag = attachDiagnostics(page);
    const adminJwt = await loginStaffViaApi(request, 'admin', 'admin123');

    // Create a fresh pending invoice for settlement UI verification
    const invRes = await request.post(`${API_BASE}/api/finance/invoices`, {
      headers: { Authorization: `Bearer ${adminJwt}` },
      data: {
        patient_name: 'Phase4 Billing E2E',
        patient_phone: '9822001105',
        category: 'opd_consultation',
        items: [{ description: 'Specialist OPD Consultation', qty: 1, unit_price: 500 }],
        paid_now: 0,
        payment_method: 'pending',
      },
    });
    expect(invRes.status()).toBe(201);
    const invoice = await invRes.json();

    // Sign in via Staff Portal UI as admin
    await page.goto('/#/login');
    await page.getByRole('button', { name: /Staff Portal/i }).click();
    await page.locator('#login-staff-username').fill('admin');
    await page.locator('#login-staff-password').fill('admin123');
    await page.getByRole('button', { name: /Sign In as Staff/i }).click();
    await expect(page).toHaveURL(/#\/admin/, { timeout: 15000 });

    // Open Revenue & Expenses tab and collect due balance on the invoice row
    await page.getByRole('button', { name: 'Revenue & Expenses', exact: true }).click();
    const invRow = page.locator('tr', { hasText: invoice.invoice_number });
    await expect(invRow).toBeVisible({ timeout: 15000 });
    await invRow.getByRole('button', { name: /Collect/i }).click();

    const collectDialog = page.getByRole('dialog', { name: /Collect Due Balance/i });
    await expect(collectDialog).toBeVisible();
    await collectDialog.getByRole('button', { name: /Confirm Collection/i }).click();
    await expect(collectDialog).toBeHidden({ timeout: 10000 });

    await expect(invRow.getByText(/paid/i)).toBeVisible({ timeout: 10000 });
    assertCleanDiagnostics(diag);
  });

  test('6. Public info pages (#35) render desktop & mobile, and #16/#28 endpoints operate honestly', async ({ page, request }) => {
    const diag = attachDiagnostics(page);

    for (const route of ['/#/about', '/#/services', '/#/contact', '/#/privacy', '/#/terms']) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(route);
      await expect(page.locator('h1').first()).toBeVisible({ timeout: 15000 });
      if (route === '/#/services') {
        await expect(page.getByText(/General Medicine|Cardiology/i).first()).toBeVisible({ timeout: 15000 });
      }
      await assertNoHorizontalOverflow(page);

      await page.setViewportSize({ width: 390, height: 844 });
      await assertNoHorizontalOverflow(page);
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // #28 Payment gateway must fail closed when keys are unset in E2E env
    const payCfgRes = await request.get(`${API_BASE}/api/payments/config`);
    expect(payCfgRes.ok()).toBeTruthy();
    const payCfg = await payCfgRes.json();
    expect(payCfg.enabled).toBe(false);
    expect(payCfg.mode).toBe('unconfigured');

    // #16 Slot hold + release round-trip against live E2E backend
    const depts = await (await request.get(`${API_BASE}/api/departments`)).json();
    const docs = await (await request.get(`${API_BASE}/api/doctors`)).json();
    const doc = docs.find((d) => d.department_id === depts[0].id);
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const dateStr = tomorrow.toISOString().slice(0, 10);
    const slots = await (await request.get(`${API_BASE}/api/appointments/slots?doctor_id=${doc.id}&date_str=${dateStr}`)).json();
    const openSlot = slots.find((s) => s.is_available);
    expect(openSlot, 'Need at least one open slot tomorrow').toBeTruthy();

    const holdRes = await request.post(`${API_BASE}/api/appointments/slots/hold`, {
      data: { department_id: depts[0].id, doctor_id: doc.id, slot_time: openSlot.slot_datetime },
    });
    expect(holdRes.status()).toBe(201);
    const holdData = await holdRes.json();
    expect(holdData.hold_token).toBeTruthy();

    const relRes = await request.post(`${API_BASE}/api/appointments/slots/release-hold`, {
      data: { hold_token: holdData.hold_token },
    });
    expect(relRes.ok()).toBeTruthy();
    expect((await relRes.json()).released).toBe(true);

    assertCleanDiagnostics(diag);
  });

  test('7. Admin scheduler UI (#16), staff HI/MR chrome i18n (#33), and Email OTP input (#1)', async ({ page }) => {
    const diag = attachDiagnostics(page);

    // #1 Email OTP UI input flow (dev_mock mode; no external email dispatched)
    await page.goto('/#/login');
    await page.locator('#login-patient-phone').fill('9822001199');
    await page.locator('#login-patient-email').fill('synthetic.e2e@example.com');
    await page.getByRole('button', { name: /Send Verification OTP/i }).click();
    await expect(page.locator('#login-patient-otp')).toBeVisible({ timeout: 15000 });

    // Sign in as Admin -> Appointments tab -> #16 Scheduler maintenance cycle button
    await page.getByRole('button', { name: /Staff Portal/i }).click();
    await page.locator('#login-staff-username').fill('admin');
    await page.locator('#login-staff-password').fill('admin123');
    await page.getByRole('button', { name: /Sign In as Staff/i }).click();
    await expect(page).toHaveURL(/#\/admin/, { timeout: 15000 });

    await page.getByRole('button', { name: /^Appointments \(\d+\)$/i }).click();
    await expect(page.getByText('Slot Hold & Auto-Reminder Scheduler')).toBeVisible({ timeout: 15000 });
    const [runSchedRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/admin/scheduler/run') && res.request().method() === 'POST'),
      page.getByRole('button', { name: /Run Maintenance/i }).click(),
    ]);
    expect(runSchedRes.status()).toBe(200);

    // #33 Staff portal chrome translation (HI -> MR -> EN)
    await page.getByRole('button', { name: 'हिंदी', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'अस्पताल संचालन प्रशासन' })).toBeVisible();
    await page.getByRole('button', { name: 'मराठी', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'रुग्णालय संचालन प्रशासन' })).toBeVisible();
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hospital Operations Administration' })).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    assertCleanDiagnostics(diag);
  });
});
