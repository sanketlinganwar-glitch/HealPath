import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, FileText, ArrowLeft } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export function LegalInfoPage({ mode = 'privacy' }) {
  const { t } = useLanguage();
  const isPrivacy = mode === 'privacy';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-6">
      <div className="space-y-2">
        <span className="inline-flex items-center space-x-1.5 text-xs font-extrabold uppercase tracking-wider text-teal-700 bg-teal-50 border border-teal-200 px-3 py-1 rounded-full">
          {isPrivacy ? <ShieldCheck className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
          <span>{t('publicInfoBadge')}</span>
        </span>
        <h1 className="text-3xl font-black text-slate-900 tracking-tight">
          {isPrivacy ? t('privacyPageTitle') : t('termsPageTitle')}
        </h1>
      </div>

      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-4 text-xs sm:text-sm text-slate-700 leading-relaxed">
        {isPrivacy ? (
          <>
            <p>{t('privacyBody1')}</p>
            <p>{t('privacyBody2')}</p>
            <p>{t('privacyBody3')}</p>
          </>
        ) : (
          <>
            <p>{t('termsBody1')}</p>
            <p>{t('termsBody2')}</p>
            <p>{t('termsBody3')}</p>
          </>
        )}
      </div>

      <Link
        to="/"
        className="inline-flex items-center space-x-1.5 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{t('backHomeBtn')}</span>
      </Link>
    </div>
  );
}
