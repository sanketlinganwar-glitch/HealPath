import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(FRONTEND_DIR, '..');
const PYTHON_EXE = process.platform === 'win32'
  ? path.join(REPO_ROOT, 'backend', 'venv', 'Scripts', 'python.exe')
  : (fs.existsSync(path.join(REPO_ROOT, 'backend', 'venv', 'bin', 'python'))
    ? path.join(REPO_ROOT, 'backend', 'venv', 'bin', 'python')
    : 'python3');
const VITE_BIN = path.join(FRONTEND_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
const PLAYWRIGHT_CLI = path.join(FRONTEND_DIR, 'node_modules', '@playwright', 'test', 'cli.js');

const E2E_OTP_SECRET = 'e2e_test_otp_hash_secret_32bytes_min';
const E2E_JWT_SECRET = 'e2e_test_jwt_secret_key_for_verification_only_32';

function killTree(child) {
  if (!child || child.pid == null) return;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /F /T /PID ${child.pid}`, { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // Already exited
  }
}

async function waitForUrl(url, timeoutMs = 60000, checkBody = null) {
  const start = Date.now();
  let lastStatus = 'no connection';
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      const text = await res.text();
      lastStatus = `HTTP ${res.status}: ${text.slice(0, 120)}`;
      if (res.ok && (!checkBody || checkBody(text))) {
        return;
      }
    } catch (err) {
      lastStatus = err?.cause?.code || err?.message || 'connect error';
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url} (last: ${lastStatus})`);
}

async function main() {
  if (!fs.existsSync(PYTHON_EXE)) {
    throw new Error(`Python venv not found at ${PYTHON_EXE}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'healpath_e2e_'));
  const dbPath = path.join(tmpDir, 'e2e_healpath.db');
  const backendLogs = [];
  const viteLogs = [];

  const sharedBackendEnv = {
    ...process.env,
    PYTHONUNBUFFERED: '1',
    PYTHONIOENCODING: 'utf-8',
    DATABASE_URL: `sqlite:///${dbPath.replace(/\\/g, '/')}`,
    ENV: 'development',
    JWT_SECRET: E2E_JWT_SECRET,
    OTP_HASH_SECRET: E2E_OTP_SECRET,
    QR_SECRET: 'e2e_test_qr_secret_key_for_verification_32bytes',
    CORS_ALLOWED_ORIGINS: 'http://127.0.0.1:5173,http://localhost:5173',
    TRUSTED_HOSTS: '127.0.0.1,localhost',
    TWILIO_ACCOUNT_SID: '',
    TWILIO_AUTH_TOKEN: '',
    TWILIO_FROM_NUMBER: '',
    FAST2SMS_API_KEY: '',
    BREVO_API_KEY: '',
    RESEND_API_KEY: '',
    OTP_FROM_EMAIL: '',
    GEMINI_API_KEY: '',
    WHATSAPP_ACCESS_TOKEN: '',
    WHATSAPP_APP_SECRET: '',
    REDIS_URL: '',
  };

  console.log(`[E2E HARNESS] Isolated SQLite DB: ${dbPath}`);
  const uvicorn = spawn(
    PYTHON_EXE,
    ['-u', '-m', 'uvicorn', 'backend.main:app', '--host', '127.0.0.1', '--port', '8000'],
    { cwd: REPO_ROOT, env: sharedBackendEnv, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  uvicorn.stdout.on('data', (d) => backendLogs.push(d.toString()));
  uvicorn.stderr.on('data', (d) => backendLogs.push(d.toString()));
  uvicorn.on('error', (err) => backendLogs.push(`[spawn error] ${err.message}\n`));
  uvicorn.on('exit', (code, sig) => backendLogs.push(`[uvicorn exited] code=${code} sig=${sig}\n`));

  const vite = spawn(
    process.execPath,
    [VITE_BIN, '--host', '127.0.0.1', '--port', '5173', '--strictPort'],
    { cwd: FRONTEND_DIR, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  vite.stdout.on('data', (d) => viteLogs.push(d.toString()));
  vite.stderr.on('data', (d) => viteLogs.push(d.toString()));
  vite.on('error', (err) => viteLogs.push(`[vite error] ${err.message}\n`));

  let exitCode = 1;
  try {
    await waitForUrl('http://127.0.0.1:8000/api/health', 120000, (t) => t.includes('"ok"'));
    await waitForUrl('http://127.0.0.1:5173/', 60000);
    console.log('[E2E HARNESS] Isolated backend (:8000) & Vite frontend (:5173) ready.');

    const pwArgs = [PLAYWRIGHT_CLI, 'test', ...process.argv.slice(2)];
    const pw = spawn(process.execPath, pwArgs, {
      cwd: FRONTEND_DIR,
      env: {
        ...process.env,
        E2E_DB_PATH: dbPath,
        E2E_OTP_SECRET,
        E2E_PYTHON_EXE: PYTHON_EXE,
      },
      stdio: 'inherit',
    });

    exitCode = await new Promise((resolve) => {
      pw.on('exit', (code) => resolve(code ?? 1));
    });
  } catch (err) {
    console.error('[E2E HARNESS ERROR]', err.message);
    console.error('--- Recent Backend Logs ---\n' + backendLogs.slice(-30).join(''));
    console.error('--- Recent Vite Logs ---\n' + viteLogs.slice(-20).join(''));
    exitCode = 1;
  } finally {
    killTree(vite);
    killTree(uvicorn);
    await new Promise((r) => setTimeout(r, 600));
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore Windows handle release race
    }
  }
  process.exit(exitCode);
}

main();
