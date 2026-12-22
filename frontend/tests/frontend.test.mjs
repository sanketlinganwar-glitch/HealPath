import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { translations } from '../src/utils/i18n.js';
import { sanitizeNextRoute, resolveAssetUrl, buildAppHashUrl } from '../src/utils/assets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, '..');

test('i18n dictionaries stay synchronized across en, hi, and mr with non-empty values', () => {
  assert.ok(translations.en && translations.hi && translations.mr, 'All three locales must exist');
  const enKeys = Object.keys(translations.en);
  const hiKeys = new Set(Object.keys(translations.hi));
  const mrKeys = new Set(Object.keys(translations.mr));

  for (const key of enKeys) {
    assert.ok(hiKeys.has(key), `Missing Hindi translation key: ${key}`);
    assert.ok(mrKeys.has(key), `Missing Marathi translation key: ${key}`);
    assert.ok(String(translations.en[key]).trim().length > 0, `Empty EN translation for ${key}`);
    assert.ok(String(translations.hi[key]).trim().length > 0, `Empty HI translation for ${key}`);
    assert.ok(String(translations.mr[key]).trim().length > 0, `Empty MR translation for ${key}`);
  }
  assert.ok(enKeys.length >= 250, `Expected comprehensive i18n dictionary, got ${enKeys.length} keys`);
});

test('Hindi dictionary contains no leaked Marathi word तपासणी', () => {
  for (const [key, val] of Object.entries(translations.hi)) {
    assert.equal(
      String(val).includes('तपासणी'),
      false,
      `Found Marathi word तपासणी in Hindi key "${key}": ${val}`
    );
  }
});

test('Frontend source uses valid Tailwind v3 classes and has accessible viewport meta', () => {
  const indexHtml = fs.readFileSync(path.join(FRONTEND_ROOT, 'index.html'), 'utf8');
  assert.equal(
    /user-scalable\s*=\s*no/i.test(indexHtml),
    false,
    'index.html must not block pinch-to-zoom (user-scalable=no)'
  );

  const cssText = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/index.css'), 'utf8');
  for (const requiredClass of ['.scrollbar-none', '.animate-scale-up', '.animate-slide-up', '.animate-fade-in']) {
    assert.ok(cssText.includes(requiredClass), `src/index.css must define ${requiredClass}`);
  }

  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    let out = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out = out.concat(walk(full));
      else if (/\.(js|jsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };

  const invalidV4 = /\b(shadow-xs|shadow-2xs|backdrop-blur-xs|outline-hidden|animate-scaleUp|w-18|h-18|rounded-[a-z]*-xs)\b/;
  for (const file of walk(path.join(FRONTEND_ROOT, 'src'))) {
    const content = fs.readFileSync(file, 'utf8');
    const match = content.match(invalidV4);
    assert.equal(match, null, `Disallowed Tailwind v4 / invalid class "${match?.[0]}" found in ${file}`);
  }
});

test('Hero poster public asset has no dead duplicate copies', () => {
  assert.equal(
    fs.existsSync(path.join(FRONTEND_ROOT, 'public/images/hospital-hero-poster.jpg')),
    true,
    'Canonical /images/hospital-hero-poster.jpg must exist'
  );
  assert.equal(
    fs.existsSync(path.join(FRONTEND_ROOT, 'public/hospital-hero-poster.jpg')),
    false,
    'Duplicate root public/hospital-hero-poster.jpg should be removed'
  );
  assert.equal(
    fs.existsSync(path.join(FRONTEND_ROOT, 'public/videos/hospital-hero-poster.jpg')),
    false,
    'Duplicate public/videos/hospital-hero-poster.jpg should be removed'
  );
});

test('sanitizeNextRoute blocks open-redirect backslash, protocol-relative, and external URL payloads', () => {
  assert.equal(sanitizeNextRoute('/admin'), '/admin');
  assert.equal(sanitizeNextRoute('/patient/dashboard?tab=wallet'), '/patient/dashboard?tab=wallet');
  assert.equal(sanitizeNextRoute('/\\evil.com'), '');
  assert.equal(sanitizeNextRoute('//evil.com'), '');
  assert.equal(sanitizeNextRoute('https://evil.com'), '');
  assert.equal(sanitizeNextRoute('/\t//evil.com'), '');
  assert.equal(sanitizeNextRoute('http://localhost/admin'), '');
  assert.equal(sanitizeNextRoute(null), '');
});

test('PWA assets, optimized poster size, and DoctorsInfoPage locale-independent filter exist', () => {
  const pwa192 = path.join(FRONTEND_ROOT, 'public/pwa-192x192.png');
  const pwa512 = path.join(FRONTEND_ROOT, 'public/pwa-512x512.png');
  assert.equal(fs.existsSync(pwa192), true, 'pwa-192x192.png must exist');
  assert.equal(fs.existsSync(pwa512), true, 'pwa-512x512.png must exist');

  const posterBytes = fs.statSync(path.join(FRONTEND_ROOT, 'public/images/hospital-hero-poster.jpg')).size;
  assert.ok(posterBytes < 250 * 1024, `Hero poster should be optimized (<250 KB), got ${posterBytes} bytes`);

  const viteCfg = fs.readFileSync(path.join(FRONTEND_ROOT, 'vite.config.js'), 'utf8');
  assert.ok(viteCfg.includes('navigateFallbackDenylist'), 'PWA config must define navigateFallbackDenylist');

  const doctorsPage = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/pages/DoctorsInfoPage.jsx'), 'utf8');
  assert.ok(doctorsPage.includes("statusKey: 'on_break'"), 'DoctorsInfoPage must expose locale-independent statusKey');
});

test('resolveAssetUrl and buildAppHashUrl handle external, data, and subpath URLs cleanly', () => {
  assert.equal(resolveAssetUrl(''), '');
  assert.equal(resolveAssetUrl('https://cdn.example.com/a.png'), 'https://cdn.example.com/a.png');
  assert.equal(resolveAssetUrl('data:image/png;base64,abc'), 'data:image/png;base64,abc');
  assert.equal(resolveAssetUrl('/images/logo.png'), '/images/logo.png');

  const prevWindow = globalThis.window;
  try {
    globalThis.window = { location: { origin: 'https://example.github.io', pathname: '/HealPath/index.html' } };
    assert.equal(buildAppHashUrl('/checkin?code=APT-1'), 'https://example.github.io/HealPath/#/checkin?code=APT-1');
    assert.equal(buildAppHashUrl('#/display'), 'https://example.github.io/HealPath/#/display');
  } finally {
    globalThis.window = prevWindow;
  }
});

test('Frontend src contains no unsafe DOM sinks (dangerouslySetInnerHTML, innerHTML, eval)', () => {
  const walk = (dir) => {
    let out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out = out.concat(walk(full));
      else if (/\.(js|jsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  const unsafe = /dangerouslySetInnerHTML|\beval\s*\(|new\s+Function\s*\(/;
  const innerHtmlAssign = /\.innerHTML\s*=\s*([^\n;]+)/g;
  for (const file of walk(path.join(FRONTEND_ROOT, 'src'))) {
    const content = fs.readFileSync(file, 'utf8');
    const hit = content.match(unsafe);
    assert.equal(hit, null, `Unsafe DOM/eval pattern "${hit?.[0]}" found in ${file}`);
    for (const m of content.matchAll(innerHtmlAssign)) {
      const rhs = m[1].trim();
      assert.ok(rhs === "''" || rhs === '""', `Non-empty innerHTML assignment "${rhs}" found in ${file}`);
    }
  }
});
