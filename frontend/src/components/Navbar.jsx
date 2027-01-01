import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Activity,
  LogIn,
  LogOut,
  Monitor,
  UserCheck,
  Stethoscope,
  Calendar,
  WifiOff,
  Mic,
  HeartPulse,
  PhoneCall,
  MapPin,
  Menu,
  X,
  Clock,
  QrCode,
  KeyRound,
  Search,
  ChevronDown,
  BedDouble,
  FlaskConical,
  Pill,
  ShieldCheck,
  Ambulance,
  ArrowRight,
  Layers,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { ChangePasswordModal } from './ChangePasswordModal';

const SERVICE_PATHS = [
  '/services',
  '/floor-map',
  '/beds',
  '/book-lab',
  '/pharmacy',
  '/insurance',
  '/ambulance',
  '/checkin',
  '/patient/lookup',
  '/lab-analyzer',
];

export function Navbar({ onMobileMenuChange }) {
  const { user, logout, isAuthenticated } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [servicesOpen, setServicesOpen] = useState(false);
  const [showChangePwdModal, setShowChangePwdModal] = useState(false);
  const servicesMenuRef = useRef(null);
  const isStaff = isAuthenticated && ['admin', 'receptionist', 'doctor'].includes(user?.role);

  useEffect(() => {
    onMobileMenuChange?.(mobileMenuOpen);
    return () => onMobileMenuChange?.(false);
  }, [mobileMenuOpen, onMobileMenuChange]);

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

  const hospitalServices = [
    {
      path: '/floor-map',
      label: t('navFloorMap') || 'Floor Map & Rooms',
      desc: t('navFloorMapDesc') || '6-floor cabins, ICU & lab directions',
      icon: MapPin,
      badgeBg: 'bg-[#E8F6FA] text-[#006885] border-[#B8DFEB]',
    },
    {
      path: '/beds',
      label: t('navBedsIcu') || 'IPD Beds & ICU',
      desc: t('navBedsIcuDesc') || 'Live ward, ventilator & O₂ counts',
      icon: BedDouble,
      badgeBg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    },
    {
      path: '/book-lab',
      label: t('navLabBooking') || 'Lab Test Booking',
      desc: t('navLabBookingDesc') || 'Pathology, ECG, X-Ray & scans',
      icon: FlaskConical,
      badgeBg: 'bg-sky-50 text-sky-700 border-sky-200',
    },
    {
      path: '/pharmacy',
      label: t('navPharmacy') || 'Pharmacy Queue',
      desc: t('navPharmacyDesc') || 'Live Rx pickup token board',
      icon: Pill,
      badgeBg: 'bg-amber-50 text-amber-700 border-amber-200',
    },
    {
      path: '/insurance',
      label: t('navInsurance') || 'Insurance & TPA',
      desc: t('navInsuranceDesc') || 'MJPJAY, PM-JAY & cashless desk',
      icon: ShieldCheck,
      badgeBg: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    },
    {
      path: '/ambulance',
      label: t('navAmbulance') || 'Ambulance Dispatch',
      desc: t('navAmbulanceDesc') || '24/7 BLS, ALS & ICU-on-Wheels',
      icon: Ambulance,
      badgeBg: 'bg-rose-50 text-rose-700 border-rose-200',
    },
    {
      path: '/checkin',
      label: t('navCheckIn') || 'QR Check-In',
      desc: t('navCheckInDesc') || 'Scan QR pass to join live queue',
      icon: QrCode,
      badgeBg: 'bg-purple-50 text-purple-700 border-purple-200',
    },
    {
      path: '/patient/lookup',
      label: t('navTrackOpd') || 'Track OPD',
      desc: t('navTrackOpdDesc') || 'Check live OPD token & wait time',
      icon: Search,
      badgeBg: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    },
  ];

  const desktopPrimaryLinks = [
    { path: '/', label: t('navHome') || 'Home', icon: null, iconColor: '' },
    { path: '/doctors-info', label: t('navDoctors') || 'Doctors', icon: Stethoscope, iconColor: 'text-teal-600' },
    { path: '/book-appointment', label: t('navBook') || 'Book OPD', icon: Calendar, iconColor: 'text-emerald-600' },
  ];

  const desktopTrailingLinks = [
    { path: '/voice', label: t('navVoice') || 'AI Voice', icon: Mic, iconColor: 'text-purple-600', activeClass: 'text-purple-700 bg-purple-50/90 border-purple-200 font-bold' },
    { path: '/queue-tv-nordic', label: t('navBoard') || 'Queue TV', icon: Monitor, iconColor: 'text-slate-500' },
  ];

  return (
    <>
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-sm">
      {/* Offline Alert Strip */}
      {!isOnline && (
        <div className="bg-amber-500 text-slate-900 px-4 py-1 text-xs font-semibold flex items-center justify-center space-x-2 animate-pulse">
          <WifiOff className="w-3.5 h-3.5" />
          <span>Offline Mode Active — changes are cached and will sync automatically.</span>
        </div>
      )}

      {/* Top Clinical Utility Bar */}
      <div className="bg-[#003344] text-slate-200 text-xs py-1.5 px-4 sm:px-6 lg:px-8 border-b border-[#004D66]">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="hidden xl:flex items-center space-x-1.5 text-slate-200 whitespace-nowrap">
              <MapPin className="w-3.5 h-3.5 text-[#FDB931] shrink-0" />
              <span>Ratanlal Plots, Yavatmal (445001) &bull; Multispecialty Care</span>
            </span>
            <a
              href="tel:+919552625262"
              className="flex items-center space-x-1.5 text-[#FEF6DF] hover:text-white font-semibold transition whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5 text-[#FDB931] shrink-0" />
              <span className="hidden sm:inline">24/7 Emergency &amp; Trauma: <strong className="text-[#FDB931]">+91 95526 25262</strong></span>
              <span className="sm:hidden">Emergency: <strong className="text-[#FDB931]">+91 95526 25262</strong></span>
            </a>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* OPD Timings */}
            <span className="hidden md:flex items-center space-x-1 text-teal-200 whitespace-nowrap">
              <Clock className="w-3.5 h-3.5 text-[#FDB931] shrink-0" />
              <span>OPD: Mon–Sat 9:00 AM – 6:00 PM</span>
            </span>

            {/* Language Switcher */}
            <div className="flex items-center bg-[#00222E] rounded-md p-0.5 border border-[#005A75]">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold transition ${
                  lang === 'en' ? 'bg-[#007C9E] text-white' : 'text-slate-300 hover:text-white'
                }`}
                title="English"
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('hi')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold transition ${
                  lang === 'hi' ? 'bg-[#007C9E] text-white' : 'text-slate-300 hover:text-white'
                }`}
                title="Hindi"
              >
                हिंदी
              </button>
              <button
                type="button"
                onClick={() => setLang('mr')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold transition ${
                  lang === 'mr' ? 'bg-[#007C9E] text-white' : 'text-slate-300 hover:text-white'
                }`}
                title="Marathi"
              >
                मराठी
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Navbar Navigation */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-3 h-[74px]">
          {/* Hospital Logo & Identity */}
          <Link to="/" className="flex items-center space-x-2.5 group shrink-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#006685] to-[#0088AE] flex items-center justify-center text-white shadow-md shadow-[#007C9E]/20 border border-[#7AC3D9]/30 group-hover:scale-105 transition-transform">
              <Activity className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center space-x-1.5 whitespace-nowrap">
                <span className="text-lg xl:text-xl font-extrabold text-[#003344] tracking-tight">
                  Heal<span className="text-[#007C9E]">Path</span>
                </span>
                <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#E8F6FA] border border-[#B8DFEB] text-[11px] font-bold text-[#005C78]">
                  Sanjeevan
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-semibold tracking-tight -mt-0.5 hidden xl:block whitespace-nowrap">
                Sanjeevan Multispecialty Hospital, Yavatmal
              </p>
            </div>
          </Link>

          {/* Desktop Navigation Links (Single-line layout across all laptop viewports) */}
          <nav className="hidden lg:flex items-center gap-0.5 xl:gap-1" aria-label="Primary navigation">
            {desktopPrimaryLinks.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.path);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 px-2.5 xl:px-3 h-10 rounded-xl text-xs xl:text-[13px] font-semibold border transition-all ${
                    active
                      ? 'text-[#006885] bg-[#E8F6FA] border-[#B8DFEB] font-bold'
                      : 'text-slate-700 border-transparent hover:text-[#007C9E] hover:bg-slate-50'
                  }`}
                >
                  {Icon && <Icon className={`w-3.5 h-3.5 shrink-0 ${item.iconColor}`} />}
                  <span>{item.label}</span>
                </Link>
              );
            })}

            {/* Hospital Services Dropdown (exposes Floor Map, Beds, Lab, Pharmacy, TPA, Ambulance, QR Check-In, Token Track) */}
            <div className="relative" ref={servicesMenuRef}>
              <button
                type="button"
                onClick={() => setServicesOpen((prev) => !prev)}
                aria-expanded={servicesOpen}
                aria-controls="desktop-services-menu"
                className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 px-2.5 xl:px-3 h-10 rounded-xl text-xs xl:text-[13px] font-semibold border transition-all cursor-pointer ${
                  isServicesActive || servicesOpen
                    ? 'text-[#006885] bg-[#E8F6FA] border-[#B8DFEB] font-bold'
                    : 'text-slate-700 border-transparent hover:text-[#007C9E] hover:bg-slate-50'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0 text-[#0B6E87]" />
                <span>{t('navServices') || 'Services'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                    servicesOpen ? 'rotate-180 text-[#006885]' : 'text-slate-400'
                  }`}
                />
              </button>

              {servicesOpen && (
                <div
                  id="desktop-services-menu"
                  className="absolute right-0 xl:right-auto xl:left-1/2 xl:-translate-x-1/2 top-full mt-2.5 w-[560px] max-w-[calc(100vw-2rem)] bg-white rounded-2xl border border-slate-200 shadow-2xl shadow-slate-900/10 overflow-hidden z-50 animate-fadeIn"
                >
                  <div className="px-4 py-2.5 bg-slate-50/90 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      {t('navHospitalServicesGroup') || 'Hospital Services'}
                    </span>
                    <Link
                      to="/services"
                      onClick={() => setServicesOpen(false)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#007C9E] hover:text-[#005C78] transition"
                    >
                      <span>{t('navAllServices') || 'All Departments & Services'}</span>
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>

                  <div className="p-2.5 grid grid-cols-2 gap-1.5">
                    {hospitalServices.map((svc) => {
                      const Icon = svc.icon;
                      const active = isActive(svc.path);
                      return (
                        <Link
                          key={svc.path}
                          to={svc.path}
                          onClick={() => setServicesOpen(false)}
                          className={`group flex items-start gap-2.5 p-2.5 rounded-xl border transition-all ${
                            active
                              ? 'bg-[#E8F6FA]/70 border-[#B8DFEB]'
                              : 'border-transparent hover:bg-slate-50 hover:border-slate-200/70'
                          }`}
                        >
                          <div
                            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 transition-transform group-hover:scale-105 ${svc.badgeBg}`}
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-bold leading-snug ${
                                active ? 'text-[#005C78]' : 'text-slate-800 group-hover:text-[#007C9E]'
                              }`}
                            >
                              {svc.label}
                            </p>
                            <p className="text-[11px] text-slate-500 leading-tight mt-0.5 line-clamp-1">
                              {svc.desc}
                            </p>
                          </div>
                        </Link>
                      );
                    })}
                  </div>

                  <div className="px-4 py-2.5 bg-[#F4F9FB] border-t border-[#DCEBF0] flex items-center justify-between gap-2 text-xs">
                    <Link
                      to="/lab-analyzer"
                      onClick={() => setServicesOpen(false)}
                      className="inline-flex items-center gap-1.5 font-semibold text-[#005C78] hover:text-[#003344] transition"
                    >
                      <FlaskConical className="w-3.5 h-3.5 text-[#007C9E]" />
                      <span>{t('navLabAnalyzer') || 'AI Lab Report Analyzer'}</span>
                    </Link>
                    <a
                      href="tel:+919552625262"
                      className="inline-flex items-center gap-1.5 font-bold text-rose-600 hover:text-rose-700 transition whitespace-nowrap"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      <span>+91 95526 25262</span>
                    </a>
                  </div>
                </div>
              )}
            </div>

            {desktopTrailingLinks.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.path);
              const activeStyle = item.activeClass || 'text-[#006885] bg-[#E8F6FA] border-[#B8DFEB] font-bold';
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 px-2.5 xl:px-3 h-10 rounded-xl text-xs xl:text-[13px] font-semibold border transition-all ${
                    active
                      ? activeStyle
                      : 'text-slate-700 border-transparent hover:text-[#007C9E] hover:bg-slate-50'
                  }`}
                >
                  {Icon && <Icon className={`w-3.5 h-3.5 shrink-0 ${item.iconColor}`} />}
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right Action: Auth / User Menu */}
          <div className="hidden lg:flex items-center space-x-2 shrink-0">
            {isAuthenticated ? (
              <div className="flex items-center space-x-2">
                <div className="flex flex-col text-right max-w-[95px] xl:max-w-[130px]">
                  <span className="text-xs font-bold text-slate-900 leading-tight truncate">
                    {user?.name || 'Authenticated User'}
                  </span>
                  <span className="text-[10px] uppercase font-semibold text-teal-600 tracking-wider truncate">
                    {user?.role === 'patient' ? `UHID: ${user?.uhid || 'Verified'}` : user?.role}
                  </span>
                </div>

                {user?.role === 'patient' ? (
                  <Link
                    to="/patient/dashboard"
                    className={`whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 h-9 rounded-xl text-xs font-bold border transition ${
                      isActive('/patient/dashboard')
                        ? 'bg-[#007C9E] text-white border-[#007C9E] shadow-sm'
                        : 'bg-teal-50 hover:bg-teal-100 text-teal-800 border-teal-200'
                    }`}
                    title={t('healthWallet') || 'My Health Records'}
                  >
                    <HeartPulse className="w-4 h-4 shrink-0" />
                    <span className="hidden xl:inline">{t('navRecords') || 'My Records'}</span>
                  </Link>
                ) : (
                  <Link
                    to={user?.role === 'doctor' ? '/doctor' : user?.role === 'admin' ? '/admin' : '/reception'}
                    className="p-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 transition"
                    title="Staff Portal"
                  >
                    <UserCheck className="w-5 h-5" />
                  </Link>
                )}

                {isStaff && (
                  <button
                    type="button"
                    onClick={() => setShowChangePwdModal(true)}
                    className="p-2 rounded-xl text-slate-500 hover:text-teal-700 hover:bg-teal-50 border border-transparent hover:border-teal-200 transition cursor-pointer"
                    title="Change Password"
                    aria-label="Change Password"
                  >
                    <KeyRound className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleLogout}
                  className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                  title="Logout"
                  aria-label="Logout"
                >
                  <LogOut className="w-5 h-5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center space-x-1.5">
                <Link
                  to="/login"
                  className="whitespace-nowrap inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl text-xs font-bold text-white bg-[#007C9E] hover:bg-[#00617D] shadow-sm shadow-[#007C9E]/25 transition"
                >
                  <LogIn className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('navPatientLogin') || 'Patient Login'}</span>
                </Link>
                <Link
                  to="/login?tab=staff"
                  className="whitespace-nowrap inline-flex items-center px-3 h-10 rounded-xl text-xs font-semibold text-slate-600 hover:text-[#007C9E] hover:bg-slate-50 border border-slate-200 transition"
                >
                  <span>{t('navStaffLogin') || 'Staff'}</span>
                </Link>
              </div>
            )}
          </div>

          {/* Mobile Menu Hamburger Button */}
          <div className="flex items-center space-x-2 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2.5 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 transition touch-target"
              aria-label="Toggle menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-slate-200 bg-white px-4 pt-3 pb-6 space-y-4 shadow-xl max-h-[calc(100dvh-110px)] overflow-y-auto animate-fadeIn">
          <div className="space-y-1">
            <p className="px-3 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              {t('navCoreGroup') || 'OPD & Care'}
            </p>
            <nav className="flex flex-col space-y-0.5" aria-label="Primary mobile navigation">
              {[
                { path: '/', label: t('home') || 'Home', icon: Activity, iconColor: 'text-teal-600' },
                { path: '/doctors-info', label: t('findDoctor') || 'Find My Doctor', icon: Stethoscope, iconColor: 'text-teal-600' },
                { path: '/book-appointment', label: t('bookAppointment') || 'Book Appointment', icon: Calendar, iconColor: 'text-emerald-600' },
                { path: '/patient', label: t('patientModule') || 'OPD Token Registration', icon: Activity, iconColor: 'text-teal-600' },
                { path: '/voice', label: t('voiceAssistantTitle') || 'Voice Assistant', icon: Mic, iconColor: 'text-purple-600', activeClass: 'bg-purple-50 text-purple-800 font-bold' },
                { path: '/queue-tv-nordic', label: t('displayBoard') || 'Queue Board', icon: Monitor, iconColor: 'text-slate-500' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`px-3 py-2.5 rounded-xl text-sm font-semibold flex items-center space-x-3 ${
                      isActive(item.path)
                        ? item.activeClass || 'bg-teal-50 text-teal-800 font-bold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className={`w-[18px] h-[18px] shrink-0 ${item.iconColor}`} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-slate-100">
            <div className="px-1 flex items-center justify-between">
              <p className="px-2 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                {t('navHospitalServicesGroup') || 'Hospital Services'}
              </p>
              <Link
                to="/services"
                onClick={() => setMobileMenuOpen(false)}
                className="text-[11px] font-bold text-[#007C9E] hover:underline"
              >
                {t('navAllServices') || 'All Services'}
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {hospitalServices.map((svc) => {
                const Icon = svc.icon;
                const active = isActive(svc.path);
                return (
                  <Link
                    key={svc.path}
                    to={svc.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`px-2.5 py-2.5 rounded-xl text-xs font-bold border flex items-center gap-2 transition ${
                      active
                        ? 'bg-[#E8F6FA] text-[#005C78] border-[#B8DFEB]'
                        : 'bg-slate-50/70 text-slate-700 border-slate-200/70 hover:bg-slate-100'
                    }`}
                  >
                    <span className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${svc.badgeBg}`}>
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <span className="leading-tight truncate">{svc.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col space-y-2">
            {isAuthenticated ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">{user?.name}</p>
                  <p className="text-[10px] text-teal-600 font-semibold uppercase">{user?.role}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {user?.role === 'patient' && (
                    <Link
                      to="/patient/dashboard"
                      onClick={() => setMobileMenuOpen(false)}
                      className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 transition"
                    >
                      <HeartPulse className="w-3.5 h-3.5" />
                      <span>{t('navRecords') || 'My Records'}</span>
                    </Link>
                  )}
                  {isStaff && (
                    <Link
                      to={user?.role === 'doctor' ? '/doctor' : user?.role === 'admin' ? '/admin' : '/reception'}
                      onClick={() => setMobileMenuOpen(false)}
                      className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-white bg-[#007C9E] hover:bg-[#00617D] transition"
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
                      className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 transition"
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
                  className="w-full py-3 rounded-xl text-xs font-bold text-center text-white bg-teal-600 shadow-md touch-target"
                >
                  {t('navPatientLogin') || 'Patient Login'}
                </Link>
                <Link
                  to="/login?tab=staff"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-full py-3 rounded-xl text-xs font-bold text-center text-slate-700 bg-slate-100 border border-slate-200 touch-target"
                >
                  {t('navStaffLogin') || 'Staff Login'}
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
