import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

// Silence benign React SSR useLayoutEffect warnings emitted by React Router MemoryRouter in Node
const origConsoleError = console.error;
console.error = (...args) => {
  if (typeof args[0] === 'string' && args[0].includes('useLayoutEffect does nothing on the server')) return;
  origConsoleError(...args);
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, '..');

async function buildAndLoadComponentHarness() {
  const outFile = path.join(__dirname, `.tmp_dom_harness_${process.pid}.mjs`);
  try {
    await esbuild.build({
      stdin: {
        contents: `
          import React from 'react';
          import { renderToStaticMarkup } from 'react-dom/server';
          import { MemoryRouter } from 'react-router-dom';
          import { LanguageProvider } from './src/context/LanguageContext.jsx';
          import { ToastContainer } from './src/components/Toast.jsx';
          import { VoiceWaveform } from './src/components/VoiceWaveform.jsx';
          import { AboutHospitalPage } from './src/pages/AboutHospitalPage.jsx';
          import { ContactPage } from './src/pages/ContactPage.jsx';
          import { LegalInfoPage } from './src/pages/LegalInfoPage.jsx';
          import { translations } from './src/utils/i18n.js';

          export function renderWithLang(element, lang = 'en') {
            globalThis.localStorage.setItem('healpath_lang', lang);
            return renderToStaticMarkup(
              React.createElement(
                MemoryRouter,
                null,
                React.createElement(LanguageProvider, null, element)
              )
            );
          }

          export {
            React,
            renderToStaticMarkup,
            ToastContainer,
            VoiceWaveform,
            AboutHospitalPage,
            ContactPage,
            LegalInfoPage,
            translations,
          };
        `,
        resolveDir: FRONTEND_ROOT,
        loader: 'jsx',
      },
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: outFile,
      external: ['react', 'react-dom', 'react-dom/server', 'react-router-dom', 'lucide-react'],
    });
    return await import(pathToFileURL(outFile).href);
  } finally {
    fs.rmSync(outFile, { force: true });
  }
}

// Minimal browser globals for SSR rendering of LanguageProvider
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.document = { documentElement: { lang: 'en' } };

const h = await buildAndLoadComponentHarness();

test('React DOM: ToastContainer renders accessible polite live status region', () => {
  const html = h.renderWithLang(h.React.createElement(h.ToastContainer), 'en');
  assert.ok(html.includes('role="status"'), 'ToastContainer must expose role="status"');
  assert.ok(html.includes('aria-live="polite"'), 'ToastContainer must expose aria-live="polite"');
  assert.ok(html.includes('aria-atomic="false"'), 'ToastContainer must expose aria-atomic="false"');
});

test('React DOM: VoiceWaveform renders expected bar count and visual state classes', () => {
  const cases = [
    ['idle', 'bg-slate-300'],
    ['listening', 'bg-cyan-500'],
    ['speaking', 'bg-emerald-500'],
    ['processing', 'bg-amber-500'],
  ];
  for (const [state, expectedClass] of cases) {
    const html = h.renderWithLang(h.React.createElement(h.VoiceWaveform, { state, barCount: 12 }), 'en');
    assert.ok(html.includes('aria-hidden="true"'), 'VoiceWaveform must be decorative (aria-hidden)');
    assert.equal((html.match(/<span\b/g) || []).length, 12, `Expected 12 bars for state=${state}`);
    assert.ok(html.includes(expectedClass), `Expected ${expectedClass} for state=${state}`);
  }
});

const unescapeHtml = (s) =>
  s.replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#x27;', "'");

test('React DOM: AboutHospitalPage & ContactPage render localized EN/HI/MR headings and tel link', () => {
  for (const lang of ['en', 'hi', 'mr']) {
    const aboutHtml = unescapeHtml(h.renderWithLang(h.React.createElement(h.AboutHospitalPage), lang));
    assert.ok(aboutHtml.includes(h.translations[lang].aboutPageTitle), `About title missing for ${lang}`);
    assert.ok(aboutHtml.includes('href="tel:+919552625262"'), `Emergency tel link missing on About (${lang})`);

    const contactHtml = unescapeHtml(h.renderWithLang(h.React.createElement(h.ContactPage), lang));
    assert.ok(contactHtml.includes(h.translations[lang].contactPageTitle), `Contact title missing for ${lang}`);
    assert.ok(contactHtml.includes('href="tel:+919552625262"'), `Emergency tel link missing on Contact (${lang})`);
  }
});

test('React DOM: LegalInfoPage renders distinct localized privacy vs terms views', () => {
  for (const lang of ['en', 'hi', 'mr']) {
    const privacyHtml = unescapeHtml(h.renderWithLang(h.React.createElement(h.LegalInfoPage, { mode: 'privacy' }), lang));
    assert.ok(privacyHtml.includes(h.translations[lang].privacyPageTitle), `Privacy title missing for ${lang}`);
    assert.ok(privacyHtml.includes(h.translations[lang].privacyBody1.slice(0, 20)), `Privacy body missing for ${lang}`);

    const termsHtml = unescapeHtml(h.renderWithLang(h.React.createElement(h.LegalInfoPage, { mode: 'terms' }), lang));
    assert.ok(termsHtml.includes(h.translations[lang].termsPageTitle), `Terms title missing for ${lang}`);
    assert.ok(termsHtml.includes(h.translations[lang].termsBody1.slice(0, 20)), `Terms body missing for ${lang}`);
  }
});
