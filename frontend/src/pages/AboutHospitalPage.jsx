import React from 'react';
import { Link } from 'react-router-dom';
import { Building2, HeartPulse, ShieldCheck, Clock, MapPin, PhoneCall, Users, Calendar, ArrowRight } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export function AboutHospitalPage() {
  const { t } = useLanguage();

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      {/* Institutional Hospital Hero Banner */}
      <div className="bg-[#062330] text-white rounded-3xl p-8 sm:p-11 border border-white/10 shadow-[0_20px_50px_-24px_rgba(6,35,48,0.45)] relative overflow-hidden">
        <div className="absolute inset-y-0 right-0 w-1/2 bg-[radial-gradient(circle_at_right,rgba(0,124,158,0.28),transparent_70%)] pointer-events-none" />
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-gradient-to-r from-[#006B88] via-[#47B5CE] to-transparent" aria-hidden="true" />
        <div className="relative z-10 space-y-3.5 max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.08] border border-white/15 text-[11px] font-bold uppercase tracking-[0.14em] text-[#6CE0FA]">
            <Building2 className="w-3.5 h-3.5" />
            <span>{t('publicInfoBadge')}</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-[-0.025em] leading-tight">
            {t('aboutPageTitle')}
          </h1>
          <p className="text-sm sm:text-[15px] text-slate-300 leading-relaxed">
            {t('aboutPageLead')}
          </p>
        </div>
      </div>

      {/* Core Pillars */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-sm space-y-3">
          <div className="w-10 h-10 rounded-xl bg-[#EBF6F9] text-[#006B88] border border-[#CCE6EE] flex items-center justify-center">
            <HeartPulse className="w-5 h-5" />
          </div>
          <h2 className="text-base font-bold text-[#062330]">{t('aboutMissionTitle')}</h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{t('aboutMissionBody')}</p>
        </div>
        <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-sm space-y-3">
          <div className="w-10 h-10 rounded-xl bg-[#ECF8F3] text-[#117A54] border border-[#C9EBD9] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h2 className="text-base font-bold text-[#062330]">{t('aboutPrivacyTitle')}</h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{t('aboutPrivacyBody')}</p>
        </div>
        <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-sm space-y-3">
          <div className="w-10 h-10 rounded-xl bg-[#EDF5FC] text-[#135F9E] border border-[#CBE0F4] flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <h2 className="text-base font-bold text-[#062330]">{t('aboutDigitalTitle')}</h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{t('aboutDigitalBody')}</p>
        </div>
      </div>

      {/* Campus Details */}
      <div className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200/90 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-6 text-xs sm:text-sm">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#EBF6F9] text-[#006B88] flex items-center justify-center shrink-0">
            <MapPin className="w-4 h-4" />
          </div>
          <div>
            <p className="font-bold text-[#062330]">{t('contactAddressLabel')}</p>
            <p className="text-slate-600 mt-1">Mahadev Mandir Road, Ratanlal Plots, Yavatmal, Maharashtra 445001</p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#EBF6F9] text-[#006B88] flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <p className="font-bold text-[#062330]">{t('contactHoursLabel')}</p>
            <p className="text-slate-600 mt-1">{t('contactOpdHoursValue')}</p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#FDF0F0] text-[#B83232] flex items-center justify-center shrink-0">
            <PhoneCall className="w-4 h-4" />
          </div>
          <div>
            <p className="font-bold text-[#062330]">{t('footerEmergencyTitle')}</p>
            <a href="tel:+919552625262" className="text-base font-extrabold text-[#B83232] hover:underline tabular-nums">
              +91 95526 25262
            </a>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-3">
        <Link
          to="/book-appointment"
          className="px-5 py-2.5 bg-[#006B88] hover:bg-[#005268] text-white rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center gap-2 shadow-sm"
        >
          <Calendar className="w-4 h-4" />
          <span>{t('bookAppointment')}</span>
        </Link>
        <Link
          to="/services"
          className="px-5 py-2.5 bg-[#062330] hover:bg-[#0B3D52] text-white rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center gap-1.5"
        >
          <span>{t('servicesLinkLabel')}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
        <Link
          to="/contact"
          className="px-5 py-2.5 bg-white hover:bg-slate-50 text-[#062330] border border-slate-200 rounded-xl text-xs sm:text-sm font-bold transition"
        >
          {t('contactLinkLabel')}
        </Link>
      </div>
    </div>
  );
}
