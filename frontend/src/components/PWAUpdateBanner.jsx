import React, { useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useLanguage } from '../context/LanguageContext';

/**
 * Displays a compact non-intrusive prompt whenever a fresh production build is installed
 * by the service worker, so users get new updates in 1 click instead of Ctrl+Shift+R.
 */
export function PWAUpdateBanner({ offsetForMobileBar = false }) {
  const { t } = useLanguage();
  const [dismissed, setDismissed] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      // Gently check for fresh deploys every 15 minutes on open tabs
      window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          registration.update().catch(() => {});
        }
      }, 15 * 60 * 1000);
    },
    onRegisterError() {
      // Ignore SW registration errors silently (e.g. private browsing)
    },
  });

  if (!needRefresh || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed left-4 z-[95] max-w-xs bg-[#062330] text-white border border-white/15 rounded-2xl shadow-2xl px-4 py-3 flex items-center gap-3 animate-slide-up ${
        offsetForMobileBar ? 'bottom-[78px] lg:bottom-4' : 'bottom-4'
      }`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold leading-snug">
          {t('pwaUpdateTitle') || 'New version available'}
        </p>
        <p className="text-[11px] text-slate-300 leading-tight mt-0.5">
          {t('pwaUpdateDesc') || 'Refresh to load the latest updates.'}
        </p>
      </div>
      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#007C9E] hover:bg-[#0092BA] text-white text-[11px] font-bold transition cursor-pointer"
      >
        <RefreshCw className="w-3 h-3" />
        <span>{t('pwaUpdateBtn') || 'Reload'}</span>
      </button>
      <button
        type="button"
        onClick={() => {
          setDismissed(true);
          setNeedRefresh(false);
        }}
        aria-label="Dismiss update notice"
        className="p-1 text-slate-400 hover:text-white transition"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
