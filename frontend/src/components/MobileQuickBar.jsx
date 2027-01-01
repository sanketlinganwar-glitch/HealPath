import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { PhoneCall, Calendar, Search } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

/**
 * Sticky thumb-friendly bottom quick-action bar for mobile/tablet public pages.
 * Pairs with `offsetForMobileBar` on the floating AI Orb, ToastContainer, and
 * PWAUpdateBanner so none of the floating layers overlap on narrow screens.
 */
export function MobileQuickBar() {
  const { t } = useLanguage();
  const location = useLocation();
  const isBookActive = location.pathname === '/book-appointment';
  const isTrackActive =
    location.pathname === '/patient/lookup' || location.pathname.startsWith('/patient/track');

  return (
    <nav
      aria-label="Mobile quick actions"
      className="fixed bottom-0 inset-x-0 z-30 lg:hidden bg-white/[0.97] backdrop-blur-xl border-t border-slate-200/90 shadow-[0_-10px_28px_-14px_rgba(6,35,48,0.22)]"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="grid grid-cols-3 items-center gap-2 px-2.5 py-2 max-w-lg mx-auto">
        {/* 1. Call ER (Urgent Tap-to-Call) */}
        <a
          href="tel:+919552625262"
          className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl bg-rose-50/90 hover:bg-rose-100 border border-rose-200/80 text-rose-700 transition active:scale-95 min-h-[48px]"
        >
          <span className="inline-flex items-center gap-1">
            <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-rose-600" />
            </span>
            <PhoneCall className="w-4 h-4 shrink-0" />
          </span>
          <span className="text-[11px] font-bold leading-none whitespace-nowrap">
            {t('mobileQuickCallEr') || 'Call ER'}
          </span>
        </a>

        {/* 2. Book OPD (Primary Elevated Action) */}
        <Link
          to="/book-appointment"
          className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl border transition active:scale-95 min-h-[48px] shadow-sm ${
            isBookActive
              ? 'bg-[#062330] border-[#062330] text-white'
              : 'bg-[#006B88] hover:bg-[#005268] border-[#006B88] text-white'
          }`}
        >
          <Calendar className="w-4 h-4 shrink-0" />
          <span className="text-[11px] font-bold leading-none whitespace-nowrap">
            {t('mobileQuickBookOpd') || 'Book OPD'}
          </span>
        </Link>

        {/* 3. Track Token */}
        <Link
          to="/patient/lookup"
          className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl border transition active:scale-95 min-h-[48px] ${
            isTrackActive
              ? 'bg-[#EBF6F9] border-[#006B88]/40 text-[#005B75]'
              : 'bg-slate-50 hover:bg-slate-100 border-slate-200/90 text-[#062330]'
          }`}
        >
          <Search className="w-4 h-4 shrink-0 text-[#006B88]" />
          <span className="text-[11px] font-bold leading-none whitespace-nowrap">
            {t('mobileQuickTrack') || 'Track Token'}
          </span>
        </Link>
      </div>
    </nav>
  );
}
