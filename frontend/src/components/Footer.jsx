import React from 'react';
import { Link } from 'react-router-dom';
import {
  PhoneCall,
  MapPin,
  Clock,
  Calendar,
  HeartPulse,
  Lock,
  ShieldAlert,
  ArrowRight,
  Users,
  Ambulance,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const TEAM_MEMBERS = [
  'Sanjana Gudwar',
  'Anand Mohod',
  'Sanket Linganwar',
  'Seval Ade',
];

export function Footer() {
  const { t } = useLanguage();

  return (
    <footer className="bg-[#062330] text-slate-300 border-t border-white/10 mt-auto text-xs sm:text-sm">
      {/* Top Emergency & Appointment Strip (matches Tier 1 header tone cleanly) */}
      <div className="border-b border-white/10 bg-[#082B3B]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 text-center md:text-left">
            <div className="w-11 h-11 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-400/25 flex items-center justify-center shrink-0">
              <PhoneCall className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[10.5px] uppercase tracking-[0.14em] font-bold text-rose-300">
                {t('footerEmergencyTitle')}
              </p>
              <a
                href="tel:+919552625262"
                className="text-xl sm:text-2xl font-extrabold text-white tracking-tight hover:text-[#7AC3D9] transition tabular-nums"
              >
                +91 95526 25262
              </a>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <Link
              to="/ambulance"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white border border-white/15 font-semibold text-xs transition"
            >
              <Ambulance className="w-4 h-4 text-rose-300" />
              <span>{t('navRequestAmbulance') || 'Request Ambulance'}</span>
            </Link>
            <Link
              to="/book-appointment"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#007C9E] hover:bg-[#0092BA] text-white font-bold text-xs transition shadow-sm"
            >
              <Calendar className="w-4 h-4" />
              <span>{t('footerBookBtn')}</span>
            </Link>
            <Link
              to="/patient/dashboard"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-white text-[#062330] hover:bg-slate-100 font-bold text-xs transition"
            >
              <HeartPulse className="w-4 h-4 text-[#006B88]" />
              <span>{t('footerWalletBtn')}</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Main 4-Column Architectural Hospital Footer */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-14">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8 lg:gap-10 pb-10 border-b border-white/10">
          {/* Col 1: Accredited Brand Lockup */}
          <div className="lg:col-span-4 space-y-4">
            <Link to="/" className="inline-flex items-center gap-3 group">
              <span className="relative w-10 h-10 rounded-lg bg-white/[0.08] border border-white/15 text-white flex items-center justify-center shrink-0">
                <span className="absolute inset-x-0 bottom-0 h-[3px] rounded-b-lg bg-[#47B5CE]" aria-hidden="true" />
                <svg
                  viewBox="0 0 24 24"
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3z" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.62" fill="#FFFFFF" fillOpacity="0.14" />
                  <polyline points="5 12.5 8.5 12.5 10.5 8.5 13 15.5 15 11.5 19 11.5" stroke="#6CE0FA" strokeWidth="2.3" />
                </svg>
              </span>
              <div>
                <span className="block text-xl font-extrabold tracking-[-0.03em] text-white leading-none">
                  Heal<span className="text-[#6CE0FA]">Path</span>
                </span>
                <span className="block text-[9.5px] font-bold uppercase tracking-[0.14em] text-slate-400 mt-1">
                  Sanjeevan Multispecialty &bull; Yavatmal
                </span>
              </div>
            </Link>

            <p className="text-slate-300/85 text-xs leading-relaxed max-w-sm">
              Official digital OPD, live queue, and patient portal for{' '}
              <strong className="text-white">Sanjeevan Multispecialty Hospital &amp; Research Institute</strong> —
              24/7 emergency &amp; trauma care, ICU/NICU, specialist clinics, and diagnostics in Yavatmal.
            </p>

            <div className="pt-1 space-y-2 text-xs text-slate-300">
              <p className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-[#6CE0FA] shrink-0 mt-0.5" />
                <span>Mahadev Mandir Road, Ratanlal Plots, Yavatmal, Maharashtra 445001</span>
              </p>
              <p className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#6CE0FA] shrink-0" />
                <span>OPD Hours: Mon – Sat (9:00 AM – 6:00 PM) &bull; ER 24/7</span>
              </p>
            </div>
          </div>

          {/* Col 2: Patient Care & Wayfinding */}
          <div className="lg:col-span-3">
            <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#6CE0FA] mb-4">
              {t('footerCarePortals')}
            </h3>
            <ul className="space-y-2 text-xs">
              {[
                { to: '/doctors-info', label: t('heroFindDoctor') },
                { to: '/book-appointment', label: t('heroBookOpd') },
                { to: '/floor-map', label: t('navFloorMap') || 'Floor Map & Rooms' },
                { to: '/beds', label: t('navBedsIcu') || 'IPD Beds & ICU' },
                { to: '/book-lab', label: t('navLabBooking') || 'Lab Test Booking' },
                { to: '/pharmacy', label: t('navPharmacy') || 'Pharmacy Queue' },
                { to: '/insurance', label: t('navInsurance') || 'Insurance & TPA' },
                { to: '/ambulance', label: t('navAmbulance') || 'Ambulance Dispatch' },
                { to: '/patient/lookup', label: t('footerTrackOpdLink') },
                { to: '/queue-tv-nordic', label: t('navBoard') || 'Queue TV' },
              ].map((link) => (
                <li key={link.to}>
                  <Link
                    to={link.to}
                    className="group inline-flex items-center gap-1.5 text-slate-300 hover:text-white transition"
                  >
                    <ArrowRight className="w-3 h-3 text-slate-500 group-hover:text-[#6CE0FA] group-hover:translate-x-0.5 transition" />
                    <span>{link.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Col 3: Centres of Excellence */}
          <div className="lg:col-span-2">
            <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#6CE0FA] mb-4">
              {t('footerCentresTitle')}
            </h3>
            <ul className="space-y-2 text-xs text-slate-300">
              <li>General Medicine &amp; ICU</li>
              <li>Cardiology &amp; Echo Lab</li>
              <li>Orthopedics &amp; Spine</li>
              <li>Pediatrics &amp; NICU</li>
              <li>ENT Microsurgery</li>
              <li>Laparoscopic Surgery</li>
            </ul>
            <Link
              to="/services"
              className="inline-flex items-center gap-1 mt-4 text-xs font-semibold text-[#6CE0FA] hover:text-white transition"
            >
              <span>{t('navAllServices') || 'All Departments & Services'}</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          {/* Col 4: Governance, Privacy & Disclaimer */}
          <div className="lg:col-span-3 space-y-3">
            <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#6CE0FA] mb-4">
              {t('footerPrivacyTitle')}
            </h3>
            <div className="bg-white/[0.04] p-3.5 rounded-xl border border-white/10 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[#6CE0FA] font-semibold text-xs">
                <Lock className="w-3.5 h-3.5" />
                <span>Cashless Desk &amp; DPDP Act 2023</span>
              </div>
              <p className="text-[11px] text-slate-300/85 leading-relaxed">
                TPA, MJPJAY &amp; PM-JAY billing helpdesk on Ground Floor. Patient records follow DPDP privacy protection.
              </p>
            </div>

            <div className="bg-amber-500/10 p-3.5 rounded-xl border border-amber-400/20 space-y-1.5">
              <div className="flex items-center gap-1.5 text-amber-300 font-semibold text-xs">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>{t('footerDisclaimerTitle')}</span>
              </div>
              <p className="text-[11px] text-amber-100/80 leading-relaxed">
                Online guidance is for OPD navigation only and does not replace a doctor&apos;s examination. For emergencies dial +91 95526 25262 or 112 immediately.
              </p>
            </div>
          </div>
        </div>

        {/* Team BuildBridge Credits */}
        <div className="py-4 border-b border-white/10 flex flex-col md:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <Users className="w-4 h-4 text-[#6CE0FA] shrink-0" />
            <span>{t('footerDevelopedBy')}</span>
            <span className="px-2.5 py-0.5 rounded-md bg-white/[0.08] text-[#6CE0FA] font-bold border border-white/10">
              Team BuildBridge
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {TEAM_MEMBERS.map((member) => (
              <span
                key={member}
                className="px-2.5 py-1 rounded-md bg-white/[0.04] border border-white/10 text-[11px] font-medium text-slate-200"
              >
                {member}
              </span>
            ))}
          </div>
        </div>

        {/* Bottom Legal Strip */}
        <div className="pt-5 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-400 gap-3">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1">
            <p>&copy; 2026 HealPath &bull; Sanjeevan Multispecialty Hospital &amp; Research Institute, Yavatmal.</p>
            <Link to="/about" className="hover:text-white transition">{t('aboutLinkLabel')}</Link>
            <Link to="/services" className="hover:text-white transition">{t('servicesLinkLabel')}</Link>
            <Link to="/contact" className="hover:text-white transition">{t('contactLinkLabel')}</Link>
            <Link to="/privacy" className="hover:text-white transition">{t('privacyLinkLabel')}</Link>
            <Link to="/terms" className="hover:text-white transition">{t('termsLinkLabel')}</Link>
            <Link to="/nordic-home" className="hover:text-white transition">Nordic Home</Link>
          </div>
          <a href="tel:+919552625262" className="text-slate-300 hover:text-white font-semibold tabular-nums transition">
            ER: +91 95526 25262
          </a>
        </div>
      </div>
    </footer>
  );
}
