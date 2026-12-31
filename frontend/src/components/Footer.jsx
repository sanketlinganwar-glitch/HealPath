import React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ShieldAlert,
  Heart,
  PhoneCall,
  MapPin,
  Clock,
  Mail,
  Stethoscope,
  Calendar,
  HeartPulse,
  Monitor,
  CheckCircle2,
  Lock,
  Search,
  Users,
  BedDouble,
  FlaskConical,
  Pill,
  ShieldCheck,
  Ambulance
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const TEAM_MEMBERS = [
  'Sanjana Gudwar',
  'Anand Mohod',
  'Sanket Linganwar',
  'Seval Ade'
];

export function Footer() {
  const { t } = useLanguage();

  return (
    <footer className="bg-[#002633] text-slate-300 border-t border-[#004C63] mt-auto text-xs sm:text-sm">
      {/* Emergency & Support Ribbon */}
      <div className="bg-gradient-to-r from-[#003B4D] via-[#005A75] to-[#007C9E] border-b border-[#004C63] py-6 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center space-x-3 text-center md:text-left">
            <div className="w-12 h-12 rounded-2xl bg-[#FDB931]/20 text-[#FDB931] border border-[#FDB931]/40 flex items-center justify-center shrink-0">
              <PhoneCall className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider font-bold text-[#FDB931]">{t('footerEmergencyTitle')}</p>
              <h4 className="text-xl sm:text-2xl font-black text-white tracking-tight">+91 95526 25262</h4>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/book-appointment"
              className="px-5 py-2.5 rounded-xl bg-[#FDB931] hover:bg-[#F5A60A] text-[#0F2A33] font-extrabold text-xs sm:text-sm transition shadow-lg shadow-black/20 flex items-center space-x-2"
            >
              <Calendar className="w-4 h-4" />
              <span>{t('footerBookBtn')}</span>
            </Link>
            <Link
              to="/patient/dashboard"
              className="px-5 py-2.5 rounded-xl bg-[#002633]/80 hover:bg-[#002633] text-white border border-white/25 font-bold text-xs sm:text-sm transition flex items-center space-x-2"
            >
              <HeartPulse className="w-4 h-4 text-[#FDB931]" />
              <span>{t('footerWalletBtn')}</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Main 4-Column Footer */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-12 pb-10 border-b border-slate-800">
          {/* Col 1: Hospital Identity */}
          <div className="space-y-4">
            <div className="flex items-center space-x-2.5 text-white font-bold text-lg">
              <div className="w-9 h-9 rounded-xl bg-[#007C9E] flex items-center justify-center text-white shadow-md shadow-[#007C9E]/20">
                <Activity className="w-5 h-5 stroke-[2.5]" />
              </div>
              <div className="flex items-center space-x-2">
                <span className="font-black tracking-tight text-white">
                  Heal<span className="text-[#7AC3D9]">Path</span>
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#004C63] text-[#7AC3D9]">
                  Sanjeevan Hospital
                </span>
              </div>
            </div>
            <p className="text-slate-400 text-xs leading-relaxed">
              <strong>HealPath</strong> powers the official digital OPD, queue &amp; patient portal for <strong>Sanjeevan Multispecialty Hospital &amp; Research Institute</strong> — providing 24/7 emergency &amp; trauma care, specialist clinics, ICU/NICU, and diagnostic imaging in Yavatmal.
            </p>
            <div className="pt-2 text-xs space-y-1.5 text-slate-300">
              <p className="flex items-start space-x-2">
                <MapPin className="w-4 h-4 text-[#7AC3D9] shrink-0 mt-0.5" />
                <span>Mahadev Mandir Road, Ratanlal Plots, Yavatmal, Maharashtra 445001</span>
              </p>
              <p className="flex items-center space-x-2">
                <Clock className="w-4 h-4 text-[#7AC3D9] shrink-0" />
                <span>OPD Hours: Mon – Sat (9:00 AM – 6:00 PM)</span>
              </p>
            </div>
          </div>

          {/* Col 2: Patient Portals & Services */}
          <div>
            <h4 className="text-white font-bold text-xs uppercase tracking-wider mb-4 border-l-2 border-[#007C9E] pl-2">
              {t('footerCarePortals')}
            </h4>
            <ul className="space-y-2.5 text-xs text-slate-300">
              <li>
                <Link to="/doctors-info" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <Stethoscope className="w-3.5 h-3.5 text-[#7AC3D9]" />
                  <span>{t('heroFindDoctor')}</span>
                </Link>
              </li>
              <li>
                <Link to="/book-appointment" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <Calendar className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{t('heroBookOpd')}</span>
                </Link>
              </li>
              <li>
                <Link to="/patient/dashboard" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <HeartPulse className="w-3.5 h-3.5 text-[#7AC3D9]" />
                  <span>{t('cardRecordsTitle')}</span>
                </Link>
              </li>
              <li>
                <Link to="/patient" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <Activity className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{t('patientModule')}</span>
                </Link>
              </li>
              <li>
                <Link to="/patient/lookup" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <Search className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{t('footerTrackOpdLink')}</span>
                </Link>
              </li>
              <li>
                <Link to="/display" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <Monitor className="w-3.5 h-3.5 text-sky-400" />
                  <span>OPD Live Queue Display</span>
                </Link>
              </li>
              <li>
                <Link to="/floor-map" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Hospital Floor Map &amp; Rooms</span>
                </Link>
              </li>
              <li>
                <Link to="/beds" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <BedDouble className="w-3.5 h-3.5 text-teal-400" />
                  <span>IPD Beds &amp; ICU Availability</span>
                </Link>
              </li>
              <li>
                <Link to="/book-lab" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <FlaskConical className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Book Lab Tests &amp; Scans</span>
                </Link>
              </li>
              <li>
                <Link to="/pharmacy" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <Pill className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Live Pharmacy Queue</span>
                </Link>
              </li>
              <li>
                <Link to="/insurance" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
                  <span>Cashless &amp; TPA Pre-Auth</span>
                </Link>
              </li>
              <li>
                <Link to="/ambulance" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <Ambulance className="w-3.5 h-3.5 text-rose-400" />
                  <span>24/7 Ambulance Dispatch</span>
                </Link>
              </li>
              <li>
                <Link to="/voice" className="hover:text-[#7AC3D9] transition flex items-center space-x-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#FDB931]" />
                  <span>Multilingual Care Assistant (MR / HI / EN)</span>
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 3: Medical Specialities */}
          <div>
            <h4 className="text-white font-bold text-xs uppercase tracking-wider mb-4 border-l-2 border-[#007C9E] pl-2">
              {t('footerCentresTitle')}
            </h4>
            <ul className="space-y-2 text-xs text-slate-300">
              <li className="flex items-center space-x-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#7AC3D9]" />
                <span>General Medicine &amp; Critical Care ICU</span>
              </li>
              <li className="flex items-center space-x-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#7AC3D9]" />
                <span>Cardiology, ECG &amp; 2D Echo Lab</span>
              </li>
              <li className="flex items-center space-x-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#7AC3D9]" />
                <span>Orthopedics, Spine &amp; Joint Care</span>
              </li>
              <li className="flex items-center space-x-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#7AC3D9]" />
                <span>Pediatrics, NICU &amp; Gynecology</span>
              </li>
              <li className="flex items-center space-x-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#7AC3D9]" />
                <span>Ophthalmology &amp; ENT Microsurgery</span>
              </li>
              <li className="flex items-center space-x-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#7AC3D9]" />
                <span>Laparoscopic &amp; General Surgery</span>
              </li>
            </ul>
          </div>

          {/* Col 4: Governance, TPA & Medical Notice */}
          <div className="space-y-3">
            <h4 className="text-white font-bold text-xs uppercase tracking-wider mb-4 border-l-2 border-[#007C9E] pl-2">
              {t('footerPrivacyTitle')}
            </h4>
            <div className="bg-[#001B24] p-3.5 rounded-xl border border-[#004C63] space-y-1.5">
              <div className="flex items-center space-x-1.5 text-[#7AC3D9] font-semibold text-xs">
                <Lock className="w-4 h-4" />
                <span>Cashless Desk &amp; DPDP Act 2023</span>
              </div>
              <p className="text-[11px] text-slate-300/90 leading-relaxed">
                TPA insurance, MJPJAY &amp; PM-JAY billing support available at Ground Floor Reception. All patient records follow DPDP privacy protection.
              </p>
            </div>

            <div className="bg-amber-950/35 p-3.5 rounded-xl border border-amber-800/45 space-y-1.5">
              <div className="flex items-center space-x-1.5 text-[#FDB931] font-semibold text-xs">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{t('footerDisclaimerTitle')}</span>
              </div>
              <p className="text-[11px] text-amber-100/80 leading-relaxed">
                Online department guidance is for OPD navigation only and does not replace a doctor&apos;s examination. For medical emergencies, dial +91 95526 25262 or 112 immediately.
              </p>
            </div>
          </div>
        </div>

        {/* Team BuildBridge Credits */}
        <div className="py-4 border-b border-slate-800/90 flex flex-col md:flex-row items-center justify-between gap-3">
          <div className="flex items-center space-x-2 text-xs text-slate-300">
            <Users className="w-4 h-4 text-[#7AC3D9] shrink-0" />
            <span>{t('footerDevelopedBy')}</span>
            <span className="px-2.5 py-0.5 rounded-md bg-[#004C63] text-[#7AC3D9] font-extrabold tracking-wide border border-[#007C9E]/40">
              Team BuildBridge
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {TEAM_MEMBERS.map((member) => (
              <span
                key={member}
                className="px-2.5 py-1 rounded-lg bg-[#001B24] border border-[#004C63]/80 text-[11px] font-semibold text-slate-200"
              >
                {member}
              </span>
            ))}
          </div>
        </div>

        {/* Bottom copyright, public info links & helpline */}
        <div className="pt-5 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-400 gap-3">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1">
            <p>© 2026 HealPath &bull; Sanjeevan Multispecialty Hospital &amp; Research Institute, Yavatmal.</p>
            <Link to="/about" className="hover:text-[#7AC3D9] transition">{t('aboutLinkLabel')}</Link>
            <Link to="/services" className="hover:text-[#7AC3D9] transition">{t('servicesLinkLabel')}</Link>
            <Link to="/contact" className="hover:text-[#7AC3D9] transition">{t('contactLinkLabel')}</Link>
            <Link to="/privacy" className="hover:text-[#7AC3D9] transition">{t('privacyLinkLabel')}</Link>
            <Link to="/terms" className="hover:text-[#7AC3D9] transition">{t('termsLinkLabel')}</Link>
          </div>
          <div className="flex items-center space-x-2 text-slate-300">
            <span>24/7 Emergency Helpline:</span>
            <a href="tel:+919552625262" className="font-bold text-[#FDB931] hover:underline">
              +91 95526 25262
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
