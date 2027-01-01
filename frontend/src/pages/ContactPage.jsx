import React from 'react';
import { Link } from 'react-router-dom';
import { PhoneCall, MapPin, Clock, Calendar, Mic, Search, ArrowRight, Ambulance } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export function ContactPage() {
  const { t } = useLanguage();

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      {/* Institutional Contact Hero Banner */}
      <div className="bg-[#062330] text-white rounded-3xl p-8 sm:p-11 border border-white/10 shadow-[0_20px_50px_-24px_rgba(6,35,48,0.45)] relative overflow-hidden">
        <div className="absolute inset-y-0 right-0 w-1/2 bg-[radial-gradient(circle_at_right,rgba(0,124,158,0.28),transparent_70%)] pointer-events-none" />
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-gradient-to-r from-[#006B88] via-[#47B5CE] to-transparent" aria-hidden="true" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#6CE0FA] bg-white/[0.08] border border-white/15 px-3 py-1 rounded-full">
              <PhoneCall className="w-3.5 h-3.5" />
              <span>{t('publicInfoBadge')}</span>
            </span>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-[-0.025em] leading-tight">
              {t('contactPageTitle')}
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">{t('contactPageLead')}</p>
          </div>

          <a
            href="tel:+919552625262"
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs sm:text-sm transition shrink-0 self-start md:self-auto shadow-sm tabular-nums"
          >
            <PhoneCall className="w-4 h-4" />
            <span>+91 95526 25262</span>
          </a>
        </div>
      </div>

      {/* Key Details */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-sm space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#FDF0F0] text-[#B83232] border border-[#F2CECE] flex items-center justify-center">
            <PhoneCall className="w-5 h-5" />
          </div>
          <h2 className="text-sm font-bold text-[#062330]">{t('footerEmergencyTitle')}</h2>
          <a href="tel:+919552625262" className="block text-xl font-extrabold text-[#B83232] hover:underline tabular-nums">
            +91 95526 25262
          </a>
          <p className="text-xs text-slate-500">24/7 Casualty &bull; National Emergency: 112 / 108</p>
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-sm space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#EBF6F9] text-[#006B88] border border-[#CCE6EE] flex items-center justify-center">
            <MapPin className="w-5 h-5" />
          </div>
          <h2 className="text-sm font-bold text-[#062330]">{t('contactAddressLabel')}</h2>
          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
            Sanjeevan Multispecialty Hospital &amp; Research Institute, Mahadev Mandir Road, Ratanlal Plots, Yavatmal, Maharashtra 445001
          </p>
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-sm space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#EDF5FC] text-[#135F9E] border border-[#CBE0F4] flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
          <h2 className="text-sm font-bold text-[#062330]">{t('contactHoursLabel')}</h2>
          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">{t('contactOpdHoursValue')}</p>
          <p className="text-xs text-slate-500">Emergency &amp; ICU: 24 Hours</p>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-sm flex flex-wrap items-center gap-3">
        <Link
          to="/book-appointment"
          className="px-5 py-2.5 bg-[#006B88] hover:bg-[#005268] text-white rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center gap-2 shadow-sm"
        >
          <Calendar className="w-4 h-4" />
          <span>{t('bookAppointment')}</span>
        </Link>
        <Link
          to="/ambulance"
          className="px-5 py-2.5 bg-[#062330] hover:bg-[#0B3D52] text-white rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center gap-2"
        >
          <Ambulance className="w-4 h-4 text-[#6CE0FA]" />
          <span>{t('navAmbulance') || 'Ambulance Dispatch'}</span>
        </Link>
        <Link
          to="/patient/lookup"
          className="px-5 py-2.5 bg-white hover:bg-slate-50 text-[#062330] border border-slate-200 rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center gap-2"
        >
          <Search className="w-4 h-4 text-[#006B88]" />
          <span>{t('trackToken')}</span>
        </Link>
        <Link
          to="/voice"
          className="px-5 py-2.5 bg-[#EBF6F9] hover:bg-[#DCF0F5] text-[#005B75] border border-[#CCE6EE] rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center gap-2"
        >
          <Mic className="w-4 h-4" />
          <span>{t('voiceAssistantLink')}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </div>
  );
}
