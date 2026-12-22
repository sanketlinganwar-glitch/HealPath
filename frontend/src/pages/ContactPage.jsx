import React from 'react';
import { Link } from 'react-router-dom';
import { PhoneCall, MapPin, Clock, Calendar, Mic, Search } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export function ContactPage() {
  const { t } = useLanguage();

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8">
      <div className="space-y-2">
        <span className="inline-flex items-center space-x-1.5 text-xs font-extrabold uppercase tracking-wider text-teal-700 bg-teal-50 border border-teal-200 px-3 py-1 rounded-full">
          <PhoneCall className="w-3.5 h-3.5" />
          <span>{t('publicInfoBadge')}</span>
        </span>
        <h1 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">{t('contactPageTitle')}</h1>
        <p className="text-sm text-slate-600 max-w-2xl">{t('contactPageLead')}</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-2">
          <PhoneCall className="w-6 h-6 text-rose-600" />
          <h2 className="text-sm font-extrabold text-slate-900">{t('footerEmergencyTitle')}</h2>
          <a href="tel:+919552625262" className="block text-lg font-black text-rose-700 hover:underline">+91 95526 25262</a>
          <p className="text-xs text-slate-500">24/7 Casualty &bull; National Emergency: 112 / 108</p>
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-2">
          <MapPin className="w-6 h-6 text-teal-600" />
          <h2 className="text-sm font-extrabold text-slate-900">{t('contactAddressLabel')}</h2>
          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
            Sanjeevan Multispecialty Hospital &amp; Research Institute, Mahadev Mandir Road, Ratanlal Plots, Yavatmal, Maharashtra 445001
          </p>
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-2">
          <Clock className="w-6 h-6 text-sky-600" />
          <h2 className="text-sm font-extrabold text-slate-900">{t('contactHoursLabel')}</h2>
          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">{t('contactOpdHoursValue')}</p>
          <p className="text-xs text-slate-500">Emergency &amp; ICU: 24 Hours</p>
        </div>
      </div>

      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm flex flex-wrap gap-3">
        <Link to="/book-appointment" className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center space-x-2">
          <Calendar className="w-4 h-4" />
          <span>{t('bookAppointment')}</span>
        </Link>
        <Link to="/patient/lookup" className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center space-x-2">
          <Search className="w-4 h-4" />
          <span>{t('trackToken')}</span>
        </Link>
        <Link to="/voice" className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center space-x-2">
          <Mic className="w-4 h-4 text-[#FDB931]" />
          <span>{t('voiceAssistantLink')}</span>
        </Link>
      </div>
    </div>
  );
}
