import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  FlaskConical,
  HeartPulse,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { LabReportAnalyzerPanel } from '../components/LabReportAnalyzerPanel';

/**
 * Dedicated interactive route for AI Medical Report Analyzer (/lab-analyzer).
 * Authenticated patients get full OCR file upload, Health Wallet persistence, and doctor flags.
 * Visitors / non-patient sessions still get interactive clinical sample presets with Hindi/Marathi explanations.
 */
export function LabAnalyzerPage() {
  const { isAuthenticated, user } = useAuth();
  const { t } = useLanguage();
  const isPatient = isAuthenticated && user?.role === 'patient';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#007C9E] hover:text-[#003B4D]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t('backHomeBtn')}</span>
          </Link>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
            <FlaskConical className="w-7 h-7 text-teal-600 shrink-0" />
            <span>{t('labAnalyzerTitle')}</span>
          </h1>
          <p className="text-sm text-slate-600">
            {t('labAnalyzerSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/book-lab"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#003B4D] hover:bg-[#002633] text-white text-xs sm:text-sm font-extrabold shadow-sm transition"
          >
            <FlaskConical className="w-4 h-4 text-[#FDB931]" />
            <span>Book Lab Tests</span>
          </Link>
          {isPatient ? (
            <Link
              to="/patient/dashboard?tab=reports"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#007C9E] hover:bg-[#00637E] text-white text-xs sm:text-sm font-extrabold shadow-sm transition"
            >
              <HeartPulse className="w-4 h-4" />
              <span>{t('openFullWalletBtn')}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          ) : (
            <Link
              to={`/login?${isAuthenticated ? 'switch=1&required=patient&' : ''}next=${encodeURIComponent('/patient/dashboard?tab=reports')}`}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-extrabold shadow-sm transition"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{isAuthenticated ? 'Switch to Patient Account for Photo/PDF OCR' : 'Sign In as Patient for Photo/PDF OCR'}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </div>

      {!isPatient && (
        <div className="rounded-2xl bg-gradient-to-r from-teal-50 via-cyan-50/70 to-white border border-teal-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Sparkles className="w-5 h-5 text-teal-600 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-slate-700">
              <p className="font-extrabold text-teal-950">
                Interactive Sample Analyzer Active &mdash; Click any panel below to test EN / हिंदी / मराठी analysis
              </p>
              <p className="text-slate-600 mt-0.5">
                {isAuthenticated
                  ? `Signed in as ${user?.name || user?.username} (${user?.role}). Patient sign-in is required to upload private photos/PDFs and save to a Health Wallet.`
                  : 'To upload your own camera photo or PDF lab report and flag out-of-range results directly for Sanjeevan doctors, sign in with Google or Hospital Mobile OTP.'}
              </p>
            </div>
          </div>
          <Link
            to={`/login?${isAuthenticated ? 'switch=1&required=patient&' : ''}next=${encodeURIComponent('/patient/dashboard?tab=reports')}`}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-teal-50 border border-teal-300 text-teal-800 text-xs font-extrabold whitespace-nowrap shrink-0 text-center"
          >
            Patient Google / OTP Login
          </Link>
        </div>
      )}

      <LabReportAnalyzerPanel guestMode={!isPatient} />
    </div>
  );
}
