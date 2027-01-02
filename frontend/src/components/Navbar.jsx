import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  LogOut,
  UserCheck,
  WifiOff,
  HeartPulse,
  PhoneCall,
  MapPin,
  Menu,
  X,
  QrCode,
  KeyRound,
  Search,
  ChevronDown,
  BedDouble,
  FlaskConical,
  Pill,
  ShieldCheck,
  Ambulance,
  Stethoscope,
  Calendar,
  Mic,
  Monitor,
  FileSearch,
  LayoutTemplate,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { ChangePasswordModal } from './ChangePasswordModal';

const SERVICE_PATHS = [
  '/services',
  '/beds',
  '/book-lab',
  '/pharmacy',
  '/insurance',
  '/ambulance',
  '/checkin',
  '/patient/lookup',
  '/lab-analyzer',
];

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Navbar({ onMobileMenuChange }) {
  const { user, logout, isAuthenticated } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [servicesOpen, setServicesOpen] = useState(false);
  const [fontScale, setFontScale] = useState(() => {
    try {
      return localStorage.getItem('healpath_font_scale') || 'md';
    } catch {
      return 'md';
    }
  });
  const [scrolled, setScrolled] = useState(false);
  const [showChangePwdModal, setShowChangePwdModal] = useState(false);
  const servicesMenuRef = useRef(null);
  const isStaff = isAuthenticated && ['admin', 'receptionist', 'doctor'].includes(user?.role);

  useEffect(() => {
    const scaleMap = { sm: '93.75%', md: '100%', lg: '110%' };
    document.documentElement.style.fontSize = scaleMap[fontScale] || '100%';
    try {
      localStorage.setItem('healpath_font_scale', fontScale);
    } catch {
      // Ignore storage failures
    }
  }, [fontScale]);

  useEffect(() => {
    onMobileMenuChange?.(mobileMenuOpen);
    return () => onMobileMenuChange?.(false);
  }, [mobileMenuOpen, onMobileMenuChange]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!isStaff) {
      setShowChangePwdModal(false);
      return;
    }
    const handleOpenChangePwd = () => setShowChangePwdModal(true);
    window.addEventListener('healpath-open-change-password', handleOpenChangePwd);
    return () => window.removeEventListener('healpath-open-change-password', handleOpenChangePwd);
  }, [isStaff]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Close menus on route change
  useEffect(() => {
    setMobileMenuOpen(false);
    setServicesOpen(false);
  }, [location.pathname, location.search]);

  // Close Services dropdown on outside click or Escape key
  useEffect(() => {
    if (!servicesOpen) return undefined;
    const handleClickOutside = (e) => {
      if (servicesMenuRef.current && !servicesMenuRef.current.contains(e.target)) {
        setServicesOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setServicesOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [servicesOpen]);

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const isActive = (path) =>
    location.pathname === path ||
    (path === '/patient/lookup' && location.pathname.startsWith('/patient/track'));

  const isServicesActive =
    SERVICE_PATHS.includes(location.pathname) || location.pathname.startsWith('/patient/track');

  // Column 1: Care Access & Wayfinding
  const wayfindingLinks = [
    {
      path: '/floor-map',
      label: t('navFloorMap') || 'Floor Map & Rooms',
      desc: t('navFloorMapDesc') || '6-floor cabins, ICU & lab directions',
      icon: MapPin,
      tone: 'text-[#006B88] bg-[#EBF6F9]',
    },
    {
      path: '/checkin',
      label: t('navCheckIn') || 'QR Check-In',
      desc: t('navCheckInDesc') || 'Scan QR pass to join live queue',
      icon: QrCode,
      tone: 'text-[#0B5A70] bg-[#EEF4F7]',
    },
    {
      path: '/patient/lookup',
      label: t('navTrackOpd') || 'Track OPD',
      desc: t('navTrackOpdDesc') || 'Check live OPD token & wait time',
      icon: Search,
      tone: 'text-[#006B88] bg-[#EBF6F9]',
    },
    {
      path: '/contact',
      label: t('navContact') || 'Contact & Location',
      desc: t('navContactDesc') || 'Hospital address, OPD hours & helpdesk',
      icon: PhoneCall,
      tone: 'text-[#1E4E68] bg-[#EDF3F7]',
    },
  ];

  // Column 2: Diagnostics, Wards & Support
  const clinicalLinks = [
    {
      path: '/beds',
      label: t('navBedsIcu') || 'IPD Beds & ICU',
      desc: t('navBedsIcuDesc') || 'Live ward, ventilator & O₂ counts',
      icon: BedDouble,
      tone: 'text-[#117A54] bg-[#ECF8F3]',
    },
    {
      path: '/book-lab',
      label: t('navLabBooking') || 'Lab Test Booking',
      desc: t('navLabBookingDesc') || 'Pathology, ECG, X-Ray & scans',
      icon: FlaskConical,
      tone: 'text-[#135F9E] bg-[#EDF5FC]',
    },
    {
      path: '/pharmacy',
      label: t('navPharmacy') || 'Pharmacy Queue',
      desc: t('navPharmacyDesc') || 'Live Rx pickup token board',
      icon: Pill,
      tone: 'text-[#9F6110] bg-[#FDF6E9]',
    },
    {
      path: '/insurance',
      label: t('navInsurance') || 'Insurance & TPA',
      desc: t('navInsuranceDesc') || 'MJPJAY, PM-JAY & cashless desk',
      icon: ShieldCheck,
      tone: 'text-[#3F4B9A] bg-[#F2F3FB]',
    },
  ];

  const mobileServiceTiles = [
    ...wayfindingLinks.filter((l) => l.path !== '/contact'),
    ...clinicalLinks,
    {
      path: '/ambulance',
      label: t('navAmbulance') || 'Ambulance Dispatch',
      desc: t('navAmbulanceDesc') || '24/7 BLS, ALS & ICU-on-Wheels',
      icon: Ambulance,
      tone: 'text-[#B83232] bg-[#FDF0F0]',
    },
  ];

  return (
    <>
    <header
      className={`sticky top-0 z-50 transition-all duration-300 ${
        scrolled
          ? 'bg-white/[0.97] backdrop-blur-xl shadow-[0_10px_30px_-16px_rgba(6,35,48,0.20)] border-b border-slate-200'
          : 'bg-white border-b border-slate-200/85'
      }`}
    >
      {/* Offline Alert Strip */}
      {!isOnline && (
        <div className="bg-amber-400 text-[#1E2B2E] px-4 py-1 text-xs font-semibold flex items-center justify-center space-x-2">
          <WifiOff className="w-3.5 h-3.5" />
          <span>Offline Mode Active — changes are cached and will sync automatically.</span>
        </div>
      )}

      {/* TIER 1: Institutional Audience & Urgent Access Bar (Mayo / Johns Hopkins pattern) */}
      <div className="bg-[#062330] text-slate-300 h-9 px-4 sm:px-6 lg:px-8 border-b border-white/10">
        <div className="max-w-7xl mx-auto h-full flex items-center justify-between gap-3 text-[11px]">
          {/* Left: Audience Segregation */}
          <div className="hidden md:flex items-center gap-5 h-full">
            <Link
              to="/"
              className="h-full inline-flex items-center border-b-2 border-[#47B5CE] text-white font-semibold whitespace-nowrap transition"
            >
              {t('navPatientsVisitors') || 'Patients & Visitors'}
            </Link>
            <Link
              to="/login?tab=staff"
              className="h-full inline-flex items-center border-b-2 border-transparent text-slate-300 hover:text-white font-medium whitespace-nowrap transition"
            >
              {t('navStaffLogin') || 'Staff'}
            </Link>
            <Link
              to="/queue-tv-nordic"
              className="h-full inline-flex items-center gap-1.5 border-b-2 border-transparent text-slate-300 hover:text-white font-medium whitespace-nowrap transition"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
              <span>{t('navBoard') || 'Queue TV'}</span>
            </Link>
            <span className="hidden xl:inline-block w-px h-3 bg-white/15" aria-hidden="true" />
            <span className="hidden xl:inline-flex items-center gap-1 text-slate-300/80 whitespace-nowrap">
              <MapPin className="w-3 h-3 text-[#7AC3D9] shrink-0" />
              <span>Ratanlal Plots, Yavatmal</span>
            </span>
          </div>

          {/* Mobile left emergency quick-call */}
          <a
            href="tel:+919552625262"
            className="md:hidden inline-flex items-center gap-1.5 text-white font-semibold whitespace-nowrap tabular-nums"
          >
            <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-rose-500" />
            </span>
            <span>+91 95526 25262</span>
          </a>

          {/* Right: 24/7 Emergency Hotline + Ambulance + Language */}
          <div className="flex items-center gap-3.5 shrink-0">
            <a
              href="tel:+919552625262"
              className="hidden md:inline-flex items-center gap-1.5 text-white hover:text-[#7AC3D9] transition whitespace-nowrap"
            >
              <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-rose-500" />
              </span>
              <span className="text-slate-300 font-medium">24/7 ER</span>
              <span className="font-bold tracking-wide text-white tabular-nums">+91 95526 25262</span>
            </a>

            <span className="hidden lg:inline-block w-px h-3 bg-white/15" aria-hidden="true" />
            <Link
              to="/ambulance"
              className="hidden lg:inline-flex items-center gap-1.5 text-slate-200 hover:text-white font-medium whitespace-nowrap transition"
            >
              <Ambulance className="w-3.5 h-3.5 text-[#7AC3D9] shrink-0" />
              <span>{t('navAmbulance') || 'Ambulance Dispatch'}</span>
            </Link>

            <span className="hidden lg:inline-block w-px h-3 bg-white/15" aria-hidden="true" />
            <div
              className="hidden lg:inline-flex items-center gap-0.5 bg-white/[0.08] rounded-md p-0.5 border border-white/10"
              role="group"
              aria-label="Text size accessibility"
            >
              {[
                { key: 'sm', label: 'A-', title: 'Smaller text' },
                { key: 'md', label: 'A', title: 'Default text size' },
                { key: 'lg', label: 'A+', title: 'Larger text for easier reading' },
              ].map((sz) => (
                <button
                  key={sz.key}
                  type="button"
                  onClick={() => setFontScale(sz.key)}
                  title={sz.title}
                  aria-pressed={fontScale === sz.key}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition cursor-pointer ${
                    fontScale === sz.key
                      ? 'bg-white text-[#062330]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {sz.label}
                </button>
              ))}
            </div>

            <span className="hidden md:inline-block w-px h-3 bg-white/15" aria-hidden="true" />
            <div
              className="inline-flex items-center gap-0.5 bg-white/[0.08] rounded-md p-0.5 border border-white/10"
              role="group"
              aria-label="Language switcher"
            >
              {[
                { code: 'en', label: 'EN', title: 'English' },
                { code: 'hi', label: 'हिंदी', title: 'Hindi' },
                { code: 'mr', label: 'मराठी', title: 'Marathi' },
              ].map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => setLang(item.code)}
                  title={item.title}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold transition cursor-pointer ${
                    lang === item.code
                      ? 'bg-white text-[#062330]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* TIER 2: Editorial Hospital Brand, Clean Underline Nav & Dual-Intent CTAs */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative" ref={servicesMenuRef}>
        <div
          className={`flex items-center justify-between gap-4 transition-all duration-300 ${
            scrolled ? 'h-[66px]' : 'h-[76px]'
          }`}
        >
          {/* Left: Timeless Institutional Hospital Brand Lockup */}
          <Link to="/" className="flex items-center gap-3 group shrink-0 focus:outline-none">
            {/* Accredited Medical Cross / Pulse Emblem */}
            <span className="relative w-10 h-10 rounded-lg bg-[#062330] text-white flex items-center justify-center shrink-0 shadow-sm ring-1 ring-inset ring-white/10 group-hover:bg-[#0B3D52] transition-colors">
              <span className="absolute inset-x-0 bottom-0 h-[3px] rounded-b-lg bg-[#007C9E]" aria-hidden="true" />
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

            <div className="flex items-center gap-3">
              <div className="leading-none">
                <span className="block text-[20px] xl:text-[22px] font-extrabold tracking-[-0.03em] text-[#062330] whitespace-nowrap">
                  Heal<span className="text-[#006B88]">Path</span>
                </span>
                <span className="block xl:hidden text-[9px] font-bold uppercase tracking-[0.13em] text-slate-500 mt-1 whitespace-nowrap">
                  Sanjeevan Hospital
                </span>
              </div>

              <span className="hidden xl:block w-px h-7 bg-slate-200" aria-hidden="true" />
              <div className="hidden xl:block leading-tight">
                <span className="block text-[11px] font-bold text-[#062330] tracking-tight whitespace-nowrap">
                  Sanjeevan Multispecialty
                </span>
                <span className="block text-[9.5px] font-semibold uppercase tracking-[0.12em] text-slate-500 whitespace-nowrap">
                  Hospital &amp; Research &bull; Yavatmal
                </span>
              </div>
            </div>
          </Link>

          {/* Center: Clean 5-Item Editorial Underline Navigation */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center h-full gap-1 xl:gap-2"
          >
            <Link
              to="/"
              className={`relative h-full inline-flex items-center px-3 text-[13.5px] whitespace-nowrap transition-colors ${
                isActive('/')
                  ? 'text-[#006B88] font-bold'
                  : 'text-[#193247] font-semibold hover:text-[#006B88]'
              }`}
            >
              <span>{t('navHome') || 'Home'}</span>
              {isActive('/') && (
                <span className="absolute inset-x-3 bottom-0 h-[2.5px] rounded-t-full bg-[#006B88]" aria-hidden="true" />
              )}
            </Link>

            <Link
              to="/doctors-info"
              className={`relative h-full inline-flex items-center px-3 text-[13.5px] whitespace-nowrap transition-colors ${
                isActive('/doctors-info')
                  ? 'text-[#006B88] font-bold'
                  : 'text-[#193247] font-semibold hover:text-[#006B88]'
              }`}
            >
              <span>{t('navDoctors') || 'Doctors'}</span>
              {isActive('/doctors-info') && (
                <span className="absolute inset-x-3 bottom-0 h-[2.5px] rounded-t-full bg-[#006B88]" aria-hidden="true" />
              )}
            </Link>

            <button
              type="button"
              onClick={() => {
                setServicesOpen((prev) => !prev);
              }}
              aria-expanded={servicesOpen}
              aria-controls="desktop-services-menu"
              className={`relative h-full inline-flex items-center gap-1 px-3 text-[13.5px] whitespace-nowrap transition-colors cursor-pointer ${
                isServicesActive || servicesOpen
                  ? 'text-[#006B88] font-bold'
                  : 'text-[#193247] font-semibold hover:text-[#006B88]'
              }`}
            >
              <span>{t('navServices') || 'Services'}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  servicesOpen ? 'rotate-180 text-[#006B88]' : 'text-slate-400'
                }`}
              />
              {(isServicesActive || servicesOpen) && (
                <span className="absolute inset-x-3 bottom-0 h-[2.5px] rounded-t-full bg-[#006B88]" aria-hidden="true" />
              )}
            </button>

            <Link
              to="/floor-map"
              className={`relative h-full inline-flex items-center px-3 text-[13.5px] whitespace-nowrap transition-colors ${
                isActive('/floor-map')
                  ? 'text-[#006B88] font-bold'
                  : 'text-[#193247] font-semibold hover:text-[#006B88]'
              }`}
            >
              <span>{t('navFloorMap') ? (lang === 'en' ? 'Floor Map' : t('navFloorMap')) : 'Floor Map'}</span>
              {isActive('/floor-map') && (
                <span className="absolute inset-x-3 bottom-0 h-[2.5px] rounded-t-full bg-[#006B88]" aria-hidden="true" />
              )}
            </Link>

            <Link
              to="/voice"
              className={`relative h-full inline-flex items-center px-3 text-[13.5px] whitespace-nowrap transition-colors ${
                isActive('/voice')
                  ? 'text-[#006B88] font-bold'
                  : 'text-[#193247] font-semibold hover:text-[#006B88]'
              }`}
            >
              <span>{t('navVoice') || 'AI Voice'}</span>
              {isActive('/voice') && (
                <span className="absolute inset-x-3 bottom-0 h-[2.5px] rounded-t-full bg-[#006B88]" aria-hidden="true" />
              )}
            </Link>
          </nav>

          {/* Right: Dual-Intent Hospital Conversion Cluster (Quick Find + Patient Portal + Book Appointment) */}
          <div className="hidden lg:flex items-center gap-2 shrink-0">
            {/* Global Smart Search Trigger (Ctrl/Cmd + K) */}
            <button
              type="button"
              onClick={() => {
                setServicesOpen(false);
                window.dispatchEvent(new CustomEvent('healpath-open-search'));
              }}
              aria-label={t('navQuickFind') || 'Quick Find'}
              title={`${t('navQuickFind') || 'Quick Find'} (Ctrl+K)`}
              className="w-9 h-9 rounded-full inline-flex items-center justify-center border bg-slate-50 text-slate-600 border-slate-200 hover:bg-[#EBF6F9] hover:text-[#006B88] hover:border-[#B8DCE8] transition cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>

            {isAuthenticated ? (
              <div className="flex items-center gap-2">
                {user?.role === 'patient' ? (
                  <Link
                    to="/patient/dashboard"
                    className={`whitespace-nowrap inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-bold border transition ${
                      isActive('/patient/dashboard')
                        ? 'bg-[#062330] text-white border-[#062330]'
                        : 'bg-white hover:bg-[#F4F9FB] text-[#062330] border-slate-200'
                    }`}
                  >
                    <HeartPulse className="w-3.5 h-3.5 text-[#006B88]" />
                    <span className="hidden xl:inline">{t('navRecords') || 'My Records'}</span>
                  </Link>
                ) : (
                  <Link
                    to={user?.role === 'doctor' ? '/doctor' : user?.role === 'admin' ? '/admin' : '/reception'}
                    className="whitespace-nowrap inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-bold bg-[#062330] text-white hover:bg-[#0B3D52] transition"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span className="capitalize">{user?.role}</span>
                  </Link>
                )}

                <div className="inline-flex items-center gap-1.5 pl-1 pr-1 py-1 rounded-lg bg-slate-50 border border-slate-200/90">
                  <span
                    className="w-7 h-7 rounded-md bg-[#062330] text-white text-[10px] font-bold flex items-center justify-center shrink-0"
                    title={user?.name || 'User'}
                  >
                    {getInitials(user?.name)}
                  </span>
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => setShowChangePwdModal(true)}
                      className="p-1.5 rounded-md text-slate-500 hover:text-[#006B88] hover:bg-white transition cursor-pointer"
                      title="Change Password"
                      aria-label="Change Password"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                    title="Logout"
                    aria-label="Logout"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <Link
                to="/login"
                className="whitespace-nowrap inline-flex items-center px-3.5 h-9 rounded-lg text-[12.5px] font-semibold text-[#062330] bg-white hover:bg-slate-50 border border-slate-300/90 transition"
              >
                {t('navPatientPortal') || 'Patient Portal'}
              </Link>
            )}

            {/* Primary Hospital Action CTA — Persistent across every screen */}
            <Link
              to="/book-appointment"
              className="group whitespace-nowrap inline-flex items-center gap-1.5 px-4 h-9 rounded-lg text-[12.5px] font-bold text-white bg-[#006B88] hover:bg-[#005268] shadow-[0_2px_8px_-2px_rgba(0,107,136,0.45)] transition-all"
            >
              <Calendar className="w-3.5 h-3.5 shrink-0 opacity-90" />
              <span>{t('navBook') || 'Book OPD'}</span>
            </Link>
          </div>

          {/* Mobile Right Cluster: Quick Book + Hamburger */}
          <div className="flex items-center gap-2 lg:hidden shrink-0">
            <Link
              to="/book-appointment"
              className="inline-flex items-center gap-1 px-3 h-9 rounded-lg bg-[#006B88] hover:bg-[#005268] text-white text-xs font-bold shadow-sm transition whitespace-nowrap"
            >
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span>{t('navBook') || 'Book OPD'}</span>
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="w-10 h-10 rounded-lg bg-slate-50 border border-slate-200 text-[#062330] hover:bg-slate-100 transition inline-flex items-center justify-center touch-target"
              aria-label="Toggle menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* FULL-WIDTH ARCHITECTURAL 3-COLUMN HOSPITAL MEGA-MENU */}
        {servicesOpen && (
          <div
            id="desktop-services-menu"
            className="hidden lg:block absolute inset-x-4 xl:inset-x-8 top-full mt-0 bg-white rounded-b-2xl border border-t-0 border-slate-200 shadow-[0_28px_60px_-20px_rgba(6,35,48,0.24)] overflow-hidden z-50 animate-fadeIn"
          >
            <div className="grid grid-cols-12">
              {/* Column 1: Care Access & Wayfinding */}
              <div className="col-span-4 p-5 border-r border-slate-100">
                <p className="px-2.5 pb-2.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#006B88]">
                  {t('navWayfindingGroup') || 'Care Access & Wayfinding'}
                </p>
                <div className="space-y-1">
                  {wayfindingLinks.map((svc) => {
                    const Icon = svc.icon;
                    const active = isActive(svc.path);
                    return (
                      <Link
                        key={svc.path}
                        to={svc.path}
                        onClick={() => setServicesOpen(false)}
                        className={`group flex items-start gap-3 p-2.5 rounded-xl transition ${
                          active ? 'bg-[#EBF6F9]/80' : 'hover:bg-slate-50'
                        }`}
                      >
                        <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${svc.tone}`}>
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-[#062330] group-hover:text-[#006B88] leading-snug">
                            {svc.label}
                          </p>
                          <p className="text-[11px] text-slate-500 leading-snug mt-0.5">{svc.desc}</p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>

              {/* Column 2: Diagnostics, Wards & Support */}
              <div className="col-span-4 p-5 border-r border-slate-100">
                <p className="px-2.5 pb-2.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#006B88]">
                  {t('navClinicalGroup') || 'Diagnostics, Wards & Support'}
                </p>
                <div className="space-y-1">
                  {clinicalLinks.map((svc) => {
                    const Icon = svc.icon;
                    const active = isActive(svc.path);
                    return (
                      <Link
                        key={svc.path}
                        to={svc.path}
                        onClick={() => setServicesOpen(false)}
                        className={`group flex items-start gap-3 p-2.5 rounded-xl transition ${
                          active ? 'bg-[#EBF6F9]/80' : 'hover:bg-slate-50'
                        }`}
                      >
                        <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${svc.tone}`}>
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-[#062330] group-hover:text-[#006B88] leading-snug">
                            {svc.label}
                          </p>
                          <p className="text-[11px] text-slate-500 leading-snug mt-0.5">{svc.desc}</p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>

              {/* Column 3: Featured 24/7 Emergency & Ambulance Spotlight Card */}
              <div className="col-span-4 p-5 bg-[#F6FAFB] flex flex-col justify-between gap-3">
                <div className="rounded-xl bg-[#062330] text-white p-4 space-y-3">
                  <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold uppercase tracking-wider border border-rose-500/30">
                    <Ambulance className="w-3 h-3" />
                    <span>24/7 Casualty</span>
                  </div>
                  <div>
                    <p className="text-[15px] font-extrabold leading-snug">
                      {t('navEmergencyCardTitle') || '24/7 Emergency & Ambulance'}
                    </p>
                    <p className="text-[11.5px] text-slate-300 leading-relaxed mt-1">
                      {t('navEmergencyCardDesc') || 'Rapid trauma response with BLS, ALS & ICU-on-Wheels across Yavatmal.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Link
                      to="/ambulance"
                      onClick={() => setServicesOpen(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#007C9E] hover:bg-[#0092BA] text-white text-xs font-bold transition"
                    >
                      <span>{t('navRequestAmbulance') || 'Request Ambulance'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <a
                      href="tel:+919552625262"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-semibold tabular-nums transition"
                    >
                      <PhoneCall className="w-3 h-3 text-rose-400" />
                      <span>+91 95526 25262</span>
                    </a>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Link
                    to="/triage"
                    onClick={() => setServicesOpen(false)}
                    className="group flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#ECF8F3] border border-[#CBE8DB] hover:border-[#117A54]/50 transition"
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-[#062330] group-hover:text-[#117A54]">
                      <Stethoscope className="w-4 h-4 text-[#117A54]" />
                      <span>Symptom Triage (EN/HI/MR)</span>
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#117A54] transition" />
                  </Link>
                  <Link
                    to="/lab-analyzer"
                    onClick={() => setServicesOpen(false)}
                    className="group flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-[#006B88]/40 transition"
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-[#062330] group-hover:text-[#006B88]">
                      <FileSearch className="w-4 h-4 text-[#006B88]" />
                      <span>{t('navLabAnalyzer') || 'AI Lab Report Analyzer'}</span>
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#006B88] transition" />
                  </Link>
                  <Link
                    to="/services"
                    onClick={() => setServicesOpen(false)}
                    className="group flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-[#006B88]/40 transition"
                  >
                    <span className="text-xs font-bold text-[#062330] group-hover:text-[#006B88]">
                      {t('navAllServices') || 'All Departments & Services'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#006B88] transition" />
                  </Link>
                  <Link
                    to="/nordic-home"
                    onClick={() => setServicesOpen(false)}
                    className="group flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#F4F6F1] border border-[#D3DDD4] hover:border-[#1E5641]/50 transition"
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-[#182620] group-hover:text-[#1E5641]">
                      <LayoutTemplate className="w-4 h-4 text-[#1E5641]" />
                      <span>Nordic Home Preview</span>
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#1E5641] transition" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-slate-200 bg-white px-4 pt-3 pb-6 space-y-4 shadow-2xl max-h-[calc(100dvh-112px)] overflow-y-auto animate-fadeIn">
          <div className="space-y-1">
            <p className="px-2 text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-400">
              {t('navPatientsVisitors') || 'Patients & Visitors'}
            </p>
            <nav className="flex flex-col space-y-0.5" aria-label="Primary mobile navigation">
              {[
                { path: '/', label: t('home') || 'Home', icon: Activity },
                { path: '/doctors-info', label: t('findDoctor') || 'Find My Doctor', icon: Stethoscope },
                { path: '/book-appointment', label: t('bookAppointment') || 'Book Appointment', icon: Calendar },
                { path: '/patient', label: t('patientModule') || 'OPD Token Registration', icon: Activity },
                { path: '/voice', label: t('voiceAssistantTitle') || 'Voice Assistant', icon: Mic },
                { path: '/queue-tv-nordic', label: t('displayBoard') || 'Queue Board', icon: Monitor },
                { path: '/nordic-home', label: 'Nordic Home Preview', icon: LayoutTemplate },
              ].map((item) => {
                const Icon = item.icon;
                const active = isActive(item.path);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`px-3 py-2.5 rounded-lg text-sm flex items-center gap-3 transition ${
                      active
                        ? 'bg-[#EBF6F9] text-[#006B88] font-bold'
                        : 'text-[#062330] font-medium hover:bg-slate-50'
                    }`}
                  >
                    <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-[#006B88]' : 'text-slate-400'}`} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="space-y-2 pt-3 border-t border-slate-100">
            <div className="px-1 flex items-center justify-between">
              <p className="px-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-400">
                {t('navHospitalServicesGroup') || 'Hospital Services'}
              </p>
              <Link
                to="/services"
                onClick={() => setMobileMenuOpen(false)}
                className="text-[11px] font-bold text-[#006B88] hover:underline"
              >
                {t('navAllServices') || 'All Services'}
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {mobileServiceTiles.map((svc) => {
                const Icon = svc.icon;
                const active = isActive(svc.path);
                return (
                  <Link
                    key={svc.path}
                    to={svc.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`px-2 py-2.5 rounded-lg text-[11.5px] font-semibold border flex items-center gap-2 transition ${
                      active
                        ? 'bg-[#EBF6F9] text-[#005B75] border-[#CCE6EE]'
                        : 'bg-slate-50/75 text-[#062330] border-slate-200/80 hover:bg-slate-100'
                    }`}
                  >
                    <span className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${svc.tone}`}>
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <span className="leading-tight">{svc.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col space-y-2">
            {isAuthenticated ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/90">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-md bg-[#062330] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    {getInitials(user?.name)}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#062330] truncate">{user?.name}</p>
                    <p className="text-[10px] text-[#006B88] font-semibold uppercase">{user?.role}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {user?.role === 'patient' && (
                    <Link
                      to="/patient/dashboard"
                      onClick={() => setMobileMenuOpen(false)}
                      className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-bold text-[#005B75] bg-[#EBF6F9] border border-[#CCE6EE] transition"
                    >
                      <HeartPulse className="w-3.5 h-3.5" />
                      <span>{t('navRecords') || 'My Records'}</span>
                    </Link>
                  )}
                  {isStaff && (
                    <Link
                      to={user?.role === 'doctor' ? '/doctor' : user?.role === 'admin' ? '/admin' : '/reception'}
                      onClick={() => setMobileMenuOpen(false)}
                      className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-[#062330] transition"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Portal</span>
                    </Link>
                  )}
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setShowChangePwdModal(true);
                      }}
                      className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-bold text-[#005B75] bg-[#EBF6F9] border border-[#CCE6EE] transition"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Password</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 transition"
                  >
                    Logout
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-full py-3 rounded-lg text-xs font-bold text-center text-white bg-[#062330] shadow-sm touch-target"
                >
                  {t('navPatientPortal') || 'Patient Portal'}
                </Link>
                <Link
                  to="/login?tab=staff"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-full py-3 rounded-lg text-xs font-bold text-center text-[#062330] bg-slate-100 border border-slate-200 touch-target"
                >
                  {t('navStaffLogin') || 'Staff'}
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
    {isStaff && (
      <ChangePasswordModal
        isOpen={showChangePwdModal}
        onClose={() => setShowChangePwdModal(false)}
      />
    )}
    </>
  );
}
