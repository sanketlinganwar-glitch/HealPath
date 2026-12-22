import React from 'react';
import { Link } from 'react-router-dom';
import { Building2, HeartPulse, ShieldCheck, Clock, MapPin, PhoneCall, Users, Calendar } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export function AboutHospitalPage() {
  const { t } = useLanguage();

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-10">
      <div className="bg-gradient-to-r from-[#003B4D] via-[#005A75] to-[#007C9E] text-white rounded-3xl p-8 sm:p-12 shadow-lg space-y-4">
        <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-xs font-bold uppercase tracking-wider">
          <Building2 className="w-3.5 h-3.5 text-[#FDB931]" />
          <span>{t('publicInfoBadge')}</span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-black tracking-tight">{t('aboutPageTitle')}</h1>
        <p className="text-sm sm:text-base text-slate-100 max-w-3xl leading-relaxed">
          {t('aboutPageLead')}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-2.5">
          <HeartPulse className="w-7 h-7 text-teal-600" />
          <h2 className="text-base font-extrabold text-slate-900">{t('aboutMissionTitle')}</h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{t('aboutMissionBody')}</p>
        </div>
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-2.5">
          <ShieldCheck className="w-7 h-7 text-emerald-600" />
          <h2 className="text-base font-extrabold text-slate-900">{t('aboutPrivacyTitle')}</h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{t('aboutPrivacyBody')}</p>
        </div>
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-2.5">
          <Users className="w-7 h-7 text-sky-600" />
          <h2 className="text-base font-extrabold text-slate-900">{t('aboutDigitalTitle')}</h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{t('aboutDigitalBody')}</p>
        </div>
      </div>

      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-6 text-xs sm:text-sm">
        <div className="flex items-start space-x-3">
          <MapPin className="w-5 h-5 text-teal-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-slate-900">{t('contactAddressLabel')}</p>
            <p className="text-slate-600 mt-1">Mahadev Mandir Road, Ratanlal Plots, Yavatmal, Maharashtra 445001</p>
          </div>
        </div>
        <div className="flex items-start space-x-3">
          <Clock className="w-5 h-5 text-teal-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-slate-900">{t('contactHoursLabel')}</p>
            <p className="text-slate-600 mt-1">{t('contactOpdHoursValue')}</p>
          </div>
        </div>
        <div className="flex items-start space-x-3">
          <PhoneCall className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-slate-900">{t('footerEmergencyTitle')}</p>
            <a href="tel:+919552625262" className="text-base font-black text-rose-700 hover:underline">+91 95526 25262</a>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Link to="/services" className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs sm:text-sm font-bold transition">
          {t('servicesLinkLabel')}
        </Link>
        <Link to="/book-appointment" className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center space-x-2">
          <Calendar className="w-4 h-4" />
          <span>{t('bookAppointment')}</span>
        </Link>
        <Link to="/contact" className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs sm:text-sm font-bold transition">
          {t('contactLinkLabel')}
        </Link>
      </div>
    </div>
  );
}
