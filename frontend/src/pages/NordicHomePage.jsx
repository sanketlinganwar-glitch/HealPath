import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  Ambulance,
  ArrowRight,
  ArrowUpRight,
  BedDouble,
  Calendar,
  ChevronDown,
  Clock,
  FlaskConical,
  HeartPulse,
  MapPin,
  Menu,
  Mic,
  MonitorPlay,
  PhoneCall,
  Pill,
  QrCode,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import {
  fetchAmbulanceFleet,
  fetchHospitalBeds,
  fetchPharmacyDisplay,
  getDepartments,
  getDisplay,
  getDoctors,
} from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useQueueEvents } from '../hooks/useQueueEvents';
import { resolveAssetUrl } from '../utils/assets';
import '../styles/nordicHome.css';

const COPY = {
  en: {
    eyebrow: 'LIVE HOSPITAL DESK • YAVATMAL',
    heroTitle: 'Calm, clear care—without the waiting-room guesswork.',
    heroSub:
      'Sanjeevan Multispecialty Hospital & Research Institute. Check your live OPD token, find verified doctors, book guaranteed slots, and reach every hospital wing in seconds.',
    tabToken: 'Track Token',
    tabDoctor: 'Find Doctor',
    tabSearch: 'Search All',
    tokenPlaceholder: 'Enter 10-digit mobile number',
    doctorPlaceholder: 'Search doctor, specialty, or degree...',
    tokenBtn: 'Track',
    doctorBtn: 'Find',
    searchBtn: 'Open Search',
    ctaBook: 'Book OPD Appointment',
    ctaCheckin: 'QR Self Check-In',
    ctaEr: '24/7 ER: +91 95526 25262',
    pulseTitle: 'Live Hospital Pulse',
    liveBadge: 'LIVE • SSE',
    syncedBadge: 'SYNCED',
    kpiDoctors: 'Doctors on Duty',
    kpiWaiting: 'Waiting Now',
    kpiBeds: 'Beds Open',
    deptCol: 'Department',
    servingCol: 'Serving',
    waitingCol: 'Waiting',
    waitCol: 'Est. Wait',
    openTv: 'Open Nordic Queue TV',
    visitEyebrow: '01 — VISIT TODAY',
    visitTitle: 'Three steps, zero desk confusion.',
    servicesEyebrow: '02 — COMPLETE HOSPITAL PORTAL',
    servicesTitle: 'Every HealPath service, one calm directory.',
    servicesSub: 'All live hospital modules remain active—diagnostics, ICU beds, pharmacy, ambulance, insurance, AI voice, QR verification, and staff desks.',
    facultyEyebrow: '03 — MEDICAL FACULTY',
    facultyTitle: 'Verified consultants on duty.',
    viewAllDocs: 'View Full Directory',
    centresEyebrow: '04 — LIVE DEPARTMENT LEDGER',
    centresTitle: 'Centres of Excellence & OPD status.',
    campusEyebrow: '05 — CAMPUS & 24/7 CASUALTY',
    campusTitle: 'Sanjeevan Multispecialty Hospital & Research Institute',
    directions: 'Open in Google Maps',
    classicSwitch: 'Switch to Classic Home',
    navDoctors: 'Doctors',
    navBook: 'Book OPD',
    navFacilities: 'Facilities',
    navQueueTv: 'Queue TV',
    patientPortal: 'Patient Portal',
    myRecords: 'My Records',
  },
  hi: {
    eyebrow: 'लाइव हॉस्पिटल डेस्क • यवतमाल',
    heroTitle: 'शांत, साफ़ स्वास्थ्य सेवा—बिना इंतज़ार के अंदाज़े के।',
    heroSub:
      'संजीवन मल्टीस्पेशलिटी हॉस्पिटल एंड रिसर्च इंस्टिट्यूट। अपना लाइव OPD टोकन देखें, डॉक्टर खोजें, स्लॉट बुक करें और हर विभाग तक तुरंत पहुँचें।',
    tabToken: 'टोकन ट्रैक करें',
    tabDoctor: 'डॉक्टर खोजें',
    tabSearch: 'सब कुछ खोजें',
    tokenPlaceholder: 'टोकन देखने के लिए 10-अंकों का मोबाइल नंबर डालें',
    doctorPlaceholder: 'डॉक्टर, विभाग या डिग्री खोजें...',
    tokenBtn: 'देखें',
    doctorBtn: 'खोजें',
    searchBtn: 'सर्च खोलें',
    ctaBook: 'OPD अपॉइंटमेंट बुक करें',
    ctaCheckin: 'QR सेल्फ चेक-इन',
    ctaEr: '24/7 इमरजेंसी: +91 95526 25262',
    pulseTitle: 'लाइव हॉस्पिटल पल्स',
    liveBadge: 'लाइव • SSE',
    syncedBadge: 'सिंक किया गया',
    kpiDoctors: 'ड्यूटी पर डॉक्टर',
    kpiWaiting: 'प्रतीक्षा में',
    kpiBeds: 'खाली बेड',
    deptCol: 'विभाग',
    servingCol: 'चालू टोकन',
    waitingCol: 'प्रतीक्षा',
    waitCol: 'अनुमानित समय',
    openTv: 'नॉर्डिक Queue TV खोलें',
    visitEyebrow: '01 — आज की विज़िट',
    visitTitle: 'तीन सरल कदम, बिना किसी उलझन के।',
    servicesEyebrow: '02 — संपूर्ण हॉस्पिटल पोर्टल',
    servicesTitle: 'HealPath की हर सेवा, एक ही शांत सूची में।',
    servicesSub: 'लैब, ICU बेड, फ़ार्मेसी, एम्बुलेंस, बीमा/TPA, AI वॉइस, QR वेरिफिकेशन और स्टाफ़ डेस्क — सभी फीचर्स सक्रिय हैं।',
    facultyEyebrow: '03 — विशेषज्ञ डॉक्टर',
    facultyTitle: 'सत्यापित चिकित्सक टीम।',
    viewAllDocs: 'सभी डॉक्टर देखें',
    centresEyebrow: '04 — लाइव विभाग स्थिति',
    centresTitle: 'प्रमुख विभाग एवं OPD स्थिति।',
    campusEyebrow: '05 — कैंपस एवं 24/7 कैज़ुअल्टी',
    campusTitle: 'संजीवन मल्टीस्पेशलिटी हॉस्पिटल एंड रिसर्च इंस्टिट्यूट',
    directions: 'Google Maps में खोलें',
    classicSwitch: 'क्लासिक होम पर जाएँ',
    navDoctors: 'डॉक्टर',
    navBook: 'OPD बुक करें',
    navFacilities: 'सुविधाएँ',
    navQueueTv: 'Queue TV',
    patientPortal: 'पेशेंट पोर्टल',
    myRecords: 'मेरे रिकॉर्ड्स',
  },
  mr: {
    eyebrow: 'थेट रुग्णालय डेस्क • यवतमाळ',
    heroTitle: 'शांत, स्पष्ट आरोग्यसेवा—प्रतीक्षेच्या अंदाजाशिवाय.',
    heroSub:
      'संजीवन मल्टीस्पेशालिटी हॉस्पिटल अँड रिसर्च इन्स्टिट्यूट. तुमचा थेट OPD टोकन तपासा, डॉक्टर शोधा, स्लॉट बुक करा आणि प्रत्येक विभागापर्यंत सहज पोहोचा.',
    tabToken: 'टोकन ट्रॅक करा',
    tabDoctor: 'डॉक्टर शोधा',
    tabSearch: 'सर्व शोधा',
    tokenPlaceholder: 'टोकन पाहण्यासाठी १०-अंकी मोबाईल नंबर टाका',
    doctorPlaceholder: 'डॉक्टर, विभाग किंवा पदवी शोधा...',
    tokenBtn: 'पहा',
    doctorBtn: 'शोधा',
    searchBtn: 'शोध उघडा',
    ctaBook: 'OPD अपॉइंटमेंट बुक करा',
    ctaCheckin: 'QR सेल्फ चेक-इन',
    ctaEr: '२४/७ आपत्कालीन: +91 95526 25262',
    pulseTitle: 'थेट रुग्णालय पल्स',
    liveBadge: 'थेट • SSE',
    syncedBadge: 'अपडेटेड',
    kpiDoctors: 'ड्युटीवरील डॉक्टर',
    kpiWaiting: 'प्रतीक्षेत',
    kpiBeds: 'उपलब्ध बेड',
    deptCol: 'विभाग',
    servingCol: 'सुरू टोकन',
    waitingCol: 'प्रतीक्षा',
    waitCol: 'अंदाजे वेळ',
    openTv: 'नॉर्डिक Queue TV उघडा',
    visitEyebrow: '01 — आजची भेट',
    visitTitle: 'तीन सोप्या पायऱ्या, कोणतीही गोंधळ नाही.',
    servicesEyebrow: '02 — संपूर्ण हॉस्पिटल पोर्टल',
    servicesTitle: 'HealPath मधील सर्व सेवा, एका शांत यादीत.',
    servicesSub: 'लॅब, ICU बेड, फार्मसी, रुग्णवाहिका, विमा/TPA, AI व्हॉइस, QR पडताळणी आणि स्टाफ डेस्क — सर्व सुविधा सुरू आहेत.',
    facultyEyebrow: '03 — तज्ज्ञ डॉक्टर',
    facultyTitle: 'प्रमाणित वैद्यकीय तज्ज्ञ.',
    viewAllDocs: 'सर्व डॉक्टर पहा',
    centresEyebrow: '04 — थेट विभाग स्थिती',
    centresTitle: 'प्रमुख विभाग व OPD स्थिती.',
    campusEyebrow: '05 — कॅम्पस आणि २४/७ कॅज्युअल्टी',
    campusTitle: 'संजीवन मल्टीस्पेशालिटी हॉस्पिटल अँड रिसर्च इन्स्टिट्यूट',
    directions: 'Google Maps मध्ये उघडा',
    classicSwitch: 'क्लासिक होमवर जा',
    navDoctors: 'डॉक्टर',
    navBook: 'OPD बुक करा',
    navFacilities: 'सुविधा',
    navQueueTv: 'Queue TV',
    patientPortal: 'रुग्ण पोर्टल',
    myRecords: 'माझे रेकॉर्ड्स',
  },
};

function getDoctorInitials(name = '') {
  return name
    .replace(/^Dr\.?\s*/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'DR';
}

function formatClockIST(d) {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    }).format(d);
  } catch {
    return d.toLocaleTimeString();
  }
}

function NordicCrossMark({ dark = true, size = 'md' }) {
  const box = size === 'sm' ? 'w-8 h-8' : 'w-9 h-9';
  return (
    <span
      className={`${box} inline-flex items-center justify-center rounded-[4px] shrink-0 ${
        dark ? 'bg-[#182620] text-[#F7F8F3]' : 'bg-[#F7F8F3] text-[#182620]'
      }`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="none">
        <path d="M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5V4z" fill="currentColor" />
      </svg>
    </span>
  );
}

export function NordicHomePage() {
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const copy = COPY[lang] || COPY.en;

  const [departments, setDepartments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [displayPayload, setDisplayPayload] = useState(null);
  const [bedsSummary, setBedsSummary] = useState(null);
  const [pharmacyDisplay, setPharmacyDisplay] = useState(null);
  const [fleet, setFleet] = useState([]);
  const [clock, setClock] = useState(() => new Date());

  const [actionTab, setActionTab] = useState('token'); // 'token' | 'doctor' | 'search'
  const [queryInput, setQueryInput] = useState('');
  const [selectedDept, setSelectedDept] = useState('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef(null);

  const [fontScale, setFontScale] = useState(() => {
    try {
      return localStorage.getItem('healpath_font_scale') || 'md';
    } catch {
      return 'md';
    }
  });

  useEffect(() => {
    const scaleMap = { sm: '93.75%', md: '100%', lg: '110%' };
    document.documentElement.style.fontSize = scaleMap[fontScale] || '100%';
    try {
      localStorage.setItem('healpath_font_scale', fontScale);
    } catch {
      // ignore
    }
  }, [fontScale]);

  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, []);

  const loadLiveQueue = useCallback(async () => {
    const data = await getDisplay();
    if (data && Array.isArray(data.departments)) setDisplayPayload(data);
  }, []);

  const loadBeds = useCallback(async () => {
    const res = await fetchHospitalBeds();
    if (res?.ok && res.data?.summary) setBedsSummary(res.data.summary);
  }, []);

  const loadPharmacy = useCallback(async () => {
    const res = await fetchPharmacyDisplay();
    if (res?.ok && res.data) setPharmacyDisplay(res.data);
  }, []);

  const loadAmbulance = useCallback(async () => {
    const res = await fetchAmbulanceFleet();
    if (res?.ok && Array.isArray(res.data)) setFleet(res.data);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([getDepartments(), getDoctors()]).then(([depts, docs]) => {
      if (!active) return;
      if (Array.isArray(depts)) setDepartments(depts);
      if (Array.isArray(docs)) setDoctors(docs);
    });
    loadLiveQueue();
    loadBeds();
    loadPharmacy();
    loadAmbulance();
    return () => {
      active = false;
    };
  }, [loadLiveQueue, loadBeds, loadPharmacy, loadAmbulance]);

  const sseState = useQueueEvents({
    onQueueUpdate: loadLiveQueue,
    onBedsUpdate: loadBeds,
    onPharmacyUpdate: loadPharmacy,
    onAmbulanceUpdate: loadAmbulance,
    enabled: true,
  });

  const displayDepts = useMemo(
    () => (Array.isArray(displayPayload?.departments) ? displayPayload.departments : []),
    [displayPayload]
  );

  const dailyStats = displayPayload?.daily_stats || null;
  const totalDoctorsOnDuty = useMemo(() => {
    if (typeof dailyStats?.active_doctors_total === 'number') return dailyStats.active_doctors_total;
    if (displayDepts.length) {
      return displayDepts.reduce((sum, d) => sum + Number(d.active_doctors_count || 0), 0);
    }
    return doctors.length || 0;
  }, [dailyStats, displayDepts, doctors.length]);

  const totalWaiting = useMemo(() => {
    if (typeof dailyStats?.waiting_total === 'number') return dailyStats.waiting_total;
    return displayDepts.reduce((sum, d) => sum + Number(d.waiting_count || 0), 0);
  }, [dailyStats, displayDepts]);

  const readyAmbulances = useMemo(
    () => fleet.filter((u) => String(u.status || '').toLowerCase() === 'available').length,
    [fleet]
  );

  const filteredDoctors = useMemo(() => {
    const baseList = selectedDept === 'all'
      ? doctors
      : doctors.filter((d) => String(d.department_id) === String(selectedDept));
    return baseList.slice(0, 6);
  }, [doctors, selectedDept]);

  const openGlobalSearch = () => {
    window.dispatchEvent(new CustomEvent('healpath-open-search'));
  };

  const handleActionSubmit = (e) => {
    e.preventDefault();
    if (actionTab === 'search') {
      openGlobalSearch();
      return;
    }
    const q = queryInput.trim();
    if (actionTab === 'token') {
      const digits = q.replace(/\D/g, '').slice(-10);
      navigate(digits.length >= 6 ? `/patient/lookup?phone=${encodeURIComponent(digits)}` : '/patient/lookup');
      return;
    }
    navigate(q ? `/doctors-info?q=${encodeURIComponent(q)}` : '/doctors-info');
  };

  const portalLinkTarget = isAuthenticated
    ? user?.role === 'patient'
      ? '/patient/dashboard'
      : user?.role === 'doctor'
      ? '/doctor'
      : user?.role === 'reception'
      ? '/reception'
      : '/admin'
    : '/login';

  const facilitiesMenu = [
    {
      group: 'Diagnostics & Pharmacy',
      items: [
        { to: '/book-lab', label: 'Book Lab Tests & Scans', sub: 'Pathology, ECG, X-Ray & receipts', icon: FlaskConical },
        { to: '/lab-analyzer', label: 'AI Lab Report Analyzer', sub: 'OCR & EN/HI/MR explanations', icon: Sparkles },
        { to: '/pharmacy', label: 'Pharmacy Queue', sub: 'Live zero-PHI token display', icon: Pill },
      ],
    },
    {
      group: 'Inpatient, Maps & Schemes',
      items: [
        { to: '/beds', label: 'IPD Beds & ICU', sub: bedsSummary ? `${bedsSummary.available_beds} beds open now` : 'Live ward & ICU occupancy', icon: BedDouble },
        { to: '/floor-map', label: '6-Floor Interactive Map', sub: 'Locate OPD rooms & lifts', icon: MapPin },
        { to: '/insurance', label: 'Insurance & MJPJAY / TPA', sub: 'Cashless pre-authorization desk', icon: ShieldCheck },
      ],
    },
    {
      group: 'Emergency, AI & Displays',
      items: [
        { to: '/ambulance', label: '24/7 Ambulance Dispatch', sub: fleet.length ? `${readyAmbulances}/${fleet.length} units ready` : 'Emergency pickup & tracking', icon: Ambulance },
        { to: '/voice', label: 'AI Voice Assistant', sub: 'Marathi, Hindi & English help', icon: Mic },
        { to: '/queue-tv-nordic', label: 'Nordic Queue TV', sub: 'Waiting room editorial board', icon: MonitorPlay },
        { to: '/display', label: 'Classic Queue TV', sub: 'Existing dark waiting display', icon: Activity },
      ],
    },
  ];

  const allServicesLedger = [
    { to: '/book-lab', code: 'D1', title: 'Lab Test Booking & Receipts', desc: 'CBC, Thyroid, Lipid, ECG, fasting alerts & printable receipts', meta: 'Print Ready', icon: FlaskConical },
    { to: '/lab-analyzer', code: 'D2', title: 'AI Lab Report Analyzer', desc: 'Upload reports for OCR extraction & simple EN/HI/MR summary', meta: 'AI Assist', icon: Sparkles },
    { to: '/pharmacy', code: 'P1', title: 'In-House Pharmacy Queue', desc: 'Live dispensing tokens without exposing patient names', meta: pharmacyDisplay ? `${pharmacyDisplay.ready_count} ready • ${pharmacyDisplay.waiting_count} wait` : 'Live Board', icon: Pill },
    { to: '/beds', code: 'W1', title: 'IPD Beds, ICU & Ventilators', desc: 'Real-time occupancy across General, ICU, NICU & Oxygen wards', meta: bedsSummary ? `${bedsSummary.available_beds}/${bedsSummary.total_beds} free` : 'Live Sync', icon: BedDouble },
    { to: '/floor-map', code: 'M1', title: 'Interactive 6-Floor Map', desc: 'Room-by-room wayfinding across Ground to 5th Floor wings', meta: '6 Floors', icon: MapPin },
    { to: '/insurance', code: 'T1', title: 'Insurance, MJPJAY & TPA', desc: 'Cashless pre-auth submission & status tracking desk', meta: 'Cashless', icon: ShieldCheck },
    { to: '/ambulance', code: 'E1', title: '24/7 Ambulance Dispatch', desc: 'Fleet readiness, instant pickup request & live dispatch code', meta: fleet.length ? `${readyAmbulances}/${fleet.length} ready` : '24/7 ER', icon: Ambulance },
    { to: '/voice', code: 'A1', title: 'AI Voice Assistant', desc: 'Speak symptoms or ask hospital questions in EN / HI / MR', meta: 'Voice', icon: Mic },
    { to: '/checkin', code: 'Q1', title: 'QR Self Check-In', desc: 'Scan appointment QR at reception entrance to enter live queue', meta: 'Express', icon: QrCode },
    { to: '/queue-tv-nordic', code: 'TV', title: 'Nordic Queue TV Signage', desc: 'Editorial waiting-room screen with live SSE updates', meta: 'Full HD / 4K', icon: MonitorPlay },
    { to: '/display', code: 'TV2', title: 'Classic Dark Queue TV', desc: 'Original hospital waiting room TV display preserved intact', meta: 'Live TV', icon: Activity },
    { to: '/login', code: 'ST', title: 'Staff Operations Portals', desc: 'Reception, Doctor Console & Admin Command dashboards', meta: 'Role Auth', icon: Users },
  ];

  return (
    <div className="nh-root">
      {/* === UTILITY STRIP (Quiet Scandinavian Top Hairline) === */}
      <div className="bg-[#182620] text-[#E9EFEA] text-[11px] font-medium">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-9 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  sseState === 'connected' ? 'bg-[#86C9A2] nh-pulse-dot' : 'bg-[#D8A65D]'
                }`}
                aria-hidden="true"
              />
              <span className="font-semibold tracking-wide">
                {sseState === 'connected' ? 'Live Queue Sync' : 'Hospital Portal'}
              </span>
            </span>
            <span className="hidden md:inline text-[#6E8276]">|</span>
            <span className="hidden md:inline truncate text-[#CBD6CF]">
              Ratanlal Plots, Yavatmal &bull; OPD Mon–Sat, 9 AM – 6 PM
            </span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <Link
              to="/"
              className="hidden sm:inline-flex items-center gap-1 text-[#CBD6CF] hover:text-white transition whitespace-nowrap"
              title="Open current live homepage"
            >
              <span>{copy.classicSwitch}</span>
            </Link>
            <span className="hidden sm:inline text-[#6E8276]">|</span>
            <div className="hidden sm:inline-flex items-center border border-white/15 rounded-[3px] overflow-hidden" role="group" aria-label="Text size">
              {[
                { key: 'sm', label: 'A-' },
                { key: 'md', label: 'A' },
                { key: 'lg', label: 'A+' },
              ].map((sz) => (
                <button
                  key={sz.key}
                  type="button"
                  onClick={() => setFontScale(sz.key)}
                  aria-pressed={fontScale === sz.key}
                  className={`px-1.5 py-0.5 text-[10px] font-bold transition ${
                    fontScale === sz.key ? 'bg-[#F7F8F3] text-[#182620]' : 'text-[#CBD6CF] hover:text-white'
                  }`}
                >
                  {sz.label}
                </button>
              ))}
            </div>
            <div className="inline-flex items-center border border-white/15 rounded-[3px] overflow-hidden" role="group" aria-label="Language">
              {[
                { code: 'en', label: 'EN' },
                { code: 'hi', label: 'हिं' },
                { code: 'mr', label: 'मरा' },
              ].map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => setLang(item.code)}
                  className={`px-2 py-0.5 text-[10px] font-bold transition ${
                    lang === item.code ? 'bg-[#F7F8F3] text-[#182620]' : 'text-[#CBD6CF] hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* === MINIMAL SCANDINAVIAN HEADER === */}
      <header className="sticky top-0 z-40 bg-[#F7F8F3]/95 backdrop-blur-md border-b border-[#D5CFC1]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link to="/nordic-home" className="inline-flex items-center gap-2.5 shrink-0">
            <NordicCrossMark dark />
            <div className="leading-none">
              <span className="nh-display block text-[19px] font-extrabold text-[#182620]">
                HealPath
              </span>
              <span className="hidden sm:block text-[9.5px] font-semibold uppercase tracking-[0.16em] text-[#5C6C63] mt-1">
                Sanjeevan &bull; Yavatmal
              </span>
            </div>
          </Link>

          {/* Desktop 4-item Clean Navigation */}
          <nav className="hidden lg:flex items-center gap-7 text-[13.5px] font-semibold" aria-label="Nordic navigation">
            <Link to="/doctors-info" className="nh-nav-link">{copy.navDoctors}</Link>
            <Link to="/book-appointment" className="nh-nav-link">{copy.navBook}</Link>

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-expanded={menuOpen}
                className="nh-nav-link inline-flex items-center gap-1"
              >
                <span>{copy.navFacilities}</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
              </button>

              {menuOpen && (
                <div className="fixed left-1/2 -translate-x-1/2 top-[104px] w-[min(92vw,960px)] nh-sheet rounded-[4px] p-6 z-50">
                  <div className="grid grid-cols-3 gap-6">
                    {facilitiesMenu.map((col) => (
                      <div key={col.group} className="space-y-3">
                        <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#5C6C63] pb-2 border-b border-[#E8E4D9]">
                          {col.group}
                        </p>
                        <ul className="space-y-1">
                          {col.items.map((item) => {
                            const Icon = item.icon;
                            return (
                              <li key={item.to}>
                                <Link
                                  to={item.to}
                                  onClick={() => setMenuOpen(false)}
                                  className="flex items-start gap-2.5 p-2 rounded-[3px] hover:bg-[#E9F1E9] transition"
                                >
                                  <Icon className="w-4 h-4 text-[#1E4D38] mt-0.5 shrink-0" />
                                  <span>
                                    <span className="block text-[13px] font-semibold text-[#182620]">{item.label}</span>
                                    <span className="block text-[11px] text-[#5C6C63]">{item.sub}</span>
                                  </span>
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                  <div className="mt-5 pt-4 border-t border-[#E8E4D9] flex items-center justify-between text-xs">
                    <div className="flex items-center gap-4 text-[#4A5D52]">
                      <Link to="/about" onClick={() => setMenuOpen(false)} className="hover:text-[#182620] font-medium">About Hospital</Link>
                      <Link to="/services" onClick={() => setMenuOpen(false)} className="hover:text-[#182620] font-medium">Departments &amp; Services</Link>
                      <Link to="/contact" onClick={() => setMenuOpen(false)} className="hover:text-[#182620] font-medium">Contact &amp; Location</Link>
                    </div>
                    <Link to="/login" onClick={() => setMenuOpen(false)} className="font-semibold text-[#1E4D38] hover:underline">
                      Staff Login &rarr;
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <Link to="/queue-tv-nordic" className="nh-nav-link">{copy.navQueueTv}</Link>
          </nav>

          {/* Header Right Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openGlobalSearch}
              aria-label="Search doctors, lab tests, and services"
              title="Search (Ctrl+K)"
              className="hidden sm:inline-flex items-center gap-2 px-3 py-2 rounded-[4px] border border-[#D5CFC1] bg-white hover:bg-[#EFF1EA] text-xs font-medium text-[#4A5D52] transition"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Search</span>
              <kbd className="hidden xl:inline text-[10px] font-mono px-1 border border-[#D5CFC1] rounded-[2px] text-[#5C6C63]">⌘K</kbd>
            </button>

            <a
              href="tel:+919552625262"
              className="nh-btn-danger hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-[4px] text-xs font-bold nh-tabular whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>ER 95526 25262</span>
            </a>

            <Link
              to={portalLinkTarget}
              className="nh-btn-primary hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[4px] text-xs font-semibold whitespace-nowrap"
            >
              <span>{isAuthenticated ? copy.myRecords : copy.patientPortal}</span>
            </Link>

            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle menu"
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-[4px] border border-[#D5CFC1] bg-white text-[#182620]"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="lg:hidden bg-[#F7F8F3] border-t border-[#D5CFC1] max-h-[75vh] overflow-y-auto px-4 py-5 space-y-5">
            <div className="grid grid-cols-2 gap-2">
              <Link to="/book-appointment" onClick={() => setMobileOpen(false)} className="nh-btn-primary px-3 py-2.5 rounded-[4px] text-xs font-semibold text-center">{copy.navBook}</Link>
              <Link to={portalLinkTarget} onClick={() => setMobileOpen(false)} className="nh-btn-secondary px-3 py-2.5 rounded-[4px] text-xs font-semibold text-center">{isAuthenticated ? copy.myRecords : copy.patientPortal}</Link>
            </div>
            <button
              type="button"
              onClick={() => { setMobileOpen(false); openGlobalSearch(); }}
              className="w-full flex items-center gap-2 px-3 py-2.5 rounded-[4px] border border-[#D5CFC1] bg-white text-xs font-medium text-[#4A5D52]"
            >
              <Search className="w-4 h-4" />
              <span>Search doctors, lab tests, rooms...</span>
            </button>
            <div className="space-y-4">
              {facilitiesMenu.map((col) => (
                <div key={col.group}>
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#5C6C63] mb-2">{col.group}</p>
                  <div className="divide-y divide-[#E8E4D9] border-y border-[#E8E4D9]">
                    {col.items.map((item) => (
                      <Link
                        key={item.to}
                        to={item.to}
                        onClick={() => setMobileOpen(false)}
                        className="flex items-center justify-between py-2.5 text-sm font-medium text-[#182620]"
                      >
                        <span>{item.label}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#5C6C63]" />
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#4A5D52] pt-2">
              <Link to="/doctors-info" onClick={() => setMobileOpen(false)}>{copy.navDoctors}</Link>
              <Link to="/about" onClick={() => setMobileOpen(false)}>About</Link>
              <Link to="/services" onClick={() => setMobileOpen(false)}>Services</Link>
              <Link to="/contact" onClick={() => setMobileOpen(false)}>Contact</Link>
              <Link to="/" onClick={() => setMobileOpen(false)} className="font-semibold text-[#1E4D38]">{copy.classicSwitch}</Link>
            </div>
          </div>
        )}
      </header>

      {/* === HERO: CALM LIVE ACTION DESK === */}
      <section className="nh-hero-grid border-b border-[#D5CFC1]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Left Editorial Desk */}
            <div className="lg:col-span-7 space-y-7">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 bg-[#DCE8DC]/75 border border-[#BFD0BF] rounded-[3px] text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#1E4D38]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#1E4D38] nh-pulse-dot" aria-hidden="true" />
                <span>{copy.eyebrow}</span>
              </div>

              <h1 className="nh-display text-[clamp(2.2rem,4.6vw,3.9rem)] font-bold leading-[1.06] text-[#182620] max-w-2xl">
                {copy.heroTitle}
              </h1>

              <p className="text-[15px] sm:text-[16px] leading-[1.65] text-[#4A5D52] max-w-xl">
                {copy.heroSub}
              </p>

              {/* Unified Smart Action Bar */}
              <div className="bg-white border border-[#D5CFC1] rounded-[4px] p-3 sm:p-4 max-w-xl shadow-[0_1px_2px_rgba(24,38,32,0.03),0_12px_28px_-20px_rgba(24,38,32,0.2)]">
                <div className="flex items-center gap-5 border-b border-[#E8E4D9] mb-3" role="tablist" aria-label="Quick hospital action">
                  {[
                    { key: 'token', label: copy.tabToken },
                    { key: 'doctor', label: copy.tabDoctor },
                    { key: 'search', label: copy.tabSearch },
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={actionTab === tab.key}
                      onClick={() => setActionTab(tab.key)}
                      className={`pb-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap ${
                        actionTab === tab.key
                          ? 'border-[#182620] text-[#182620]'
                          : 'border-transparent text-[#5C6C63] hover:text-[#182620]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleActionSubmit} className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[#5C6C63] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={actionTab === 'token' ? 'tel' : 'text'}
                      aria-label={actionTab === 'token' ? copy.tabToken : copy.tabDoctor}
                      value={queryInput}
                      onChange={(e) => setQueryInput(e.target.value)}
                      onFocus={() => {
                        if (actionTab === 'search') openGlobalSearch();
                      }}
                      placeholder={
                        actionTab === 'token'
                          ? copy.tokenPlaceholder
                          : actionTab === 'doctor'
                          ? copy.doctorPlaceholder
                          : 'Search ECG, Dr. Mundhada, Room 201, ICU...'
                      }
                      className="w-full pl-9 pr-3 py-2.5 bg-[#F7F8F3] border border-[#D5CFC1] rounded-[3px] text-sm text-[#182620] placeholder:text-[#5C6C63] focus:outline-none focus:border-[#182620] focus:bg-white transition"
                    />
                  </div>
                  <button
                    type="submit"
                    className="nh-btn-primary px-5 py-2.5 rounded-[3px] text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1.5"
                  >
                    <span>
                      {actionTab === 'token' ? copy.tokenBtn : actionTab === 'doctor' ? copy.doctorBtn : copy.searchBtn}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>

              {/* Restrained CTA Strip */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to="/book-appointment"
                  className="nh-btn-primary px-5 py-3 rounded-[4px] text-sm font-semibold inline-flex items-center gap-2"
                >
                  <Calendar className="w-4 h-4" />
                  <span>{copy.ctaBook}</span>
                </Link>
                <Link
                  to="/checkin"
                  className="nh-btn-secondary px-4 py-3 rounded-[4px] text-sm font-semibold inline-flex items-center gap-2"
                >
                  <QrCode className="w-4 h-4 text-[#1E4D38]" />
                  <span>{copy.ctaCheckin}</span>
                </Link>
                <a
                  href="tel:+919552625262"
                  className="inline-flex items-center gap-1.5 px-2 py-2 text-xs font-bold text-[#9F3E34] hover:underline nh-tabular"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>{copy.ctaEr}</span>
                </a>
              </div>
            </div>

            {/* Right: Live Hospital Pulse Sheet (100% Real API / SSE) */}
            <aside className="lg:col-span-5 nh-sheet rounded-[4px] overflow-hidden border-t-[3px] border-t-[#182620]" aria-label="Live hospital status">
              <div className="px-5 py-3.5 bg-[#E9F1E9] border-b border-[#BFD0BF] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#1E4D38] nh-pulse-dot" aria-hidden="true" />
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#182620]">
                    {copy.pulseTitle}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 bg-white border border-[#BFD0BF] text-[#1E4D38] rounded-[2px]">
                    {sseState === 'connected' ? copy.liveBadge : copy.syncedBadge}
                  </span>
                  <span className="text-[11px] font-semibold text-[#3C4F44] nh-tabular">
                    {formatClockIST(clock)}
                  </span>
                </div>
              </div>

              {/* 3 Live KPI Strip */}
              <div className="grid grid-cols-3 divide-x divide-[#E8E4D9] border-b border-[#E8E4D9] bg-white">
                <div className="p-4">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-[#5C6C63]">
                    {copy.kpiDoctors}
                  </span>
                  <span className="nh-display block text-3xl font-bold text-[#182620] mt-1 nh-tabular leading-none">
                    {String(totalDoctorsOnDuty).padStart(2, '0')}
                  </span>
                </div>
                <div className="p-4">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-[#5C6C63]">
                    {copy.kpiWaiting}
                  </span>
                  <span className="nh-display block text-3xl font-bold text-[#1E4D38] mt-1 nh-tabular leading-none">
                    {String(totalWaiting).padStart(2, '0')}
                  </span>
                </div>
                <div className="p-4">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-[#5C6C63]">
                    {copy.kpiBeds}
                  </span>
                  <span className="nh-display block text-3xl font-bold text-[#182620] mt-1 nh-tabular leading-none">
                    {bedsSummary ? String(bedsSummary.available_beds).padStart(2, '0') : '—'}
                  </span>
                </div>
              </div>

              {/* Airport/Swiss-Rail Live Queue Table */}
              <div className="bg-white">
                <div className="grid grid-cols-12 px-5 py-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[#5C6C63] border-b border-[#E8E4D9] bg-[#F7F8F3]">
                  <span className="col-span-5">{copy.deptCol}</span>
                  <span className="col-span-3 text-center">{copy.servingCol}</span>
                  <span className="col-span-2 text-center">{copy.waitingCol}</span>
                  <span className="col-span-2 text-right">{copy.waitCol}</span>
                </div>

                {displayDepts.length === 0 ? (
                  <div className="px-5 py-6 text-xs text-[#5C6C63]">
                    Syncing live OPD departments from server...
                  </div>
                ) : (
                  <div className="divide-y divide-[#E8E4D9]">
                    {displayDepts.map((dept) => {
                      const servingToken = Array.isArray(dept.now_serving) && dept.now_serving.length > 0
                        ? dept.now_serving[0]?.token_number || '—'
                        : '—';
                      return (
                        <Link
                          key={dept.department_id}
                          to={`/book-appointment?dept_id=${dept.department_id}`}
                          className="grid grid-cols-12 items-center px-5 py-2.5 text-xs hover:bg-[#E9F1E9]/65 transition"
                        >
                          <span className="col-span-5 pr-2">
                            <span className="block font-semibold text-[#182620] truncate">{dept.department_name}</span>
                            <span className="block text-[10.5px] text-[#5C6C63] nh-tabular">
                              {dept.active_doctors_count || 0} docs on duty
                            </span>
                          </span>
                          <span className={`col-span-3 text-center font-mono font-bold nh-tabular ${servingToken !== '—' ? 'text-[#1E4D38]' : 'text-[#5C6C63]'}`}>
                            {servingToken}
                          </span>
                          <span className={`col-span-2 text-center font-bold nh-tabular ${dept.waiting_count > 0 ? 'text-[#7A4B02]' : 'text-[#4A5D52]'}`}>
                            {dept.waiting_count || 0}
                          </span>
                          <span className="col-span-2 text-right text-[#4A5D52] nh-tabular">
                            {dept.est_wait_min > 0 ? `${dept.est_wait_min}m` : 'Open'}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Support Pulse Footer */}
              <div className="px-5 py-3 bg-[#F7F8F3] border-t border-[#D5CFC1] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-3 text-[#4A5D52] nh-tabular">
                  <Link to="/pharmacy" className="hover:text-[#182620]">
                    Pharmacy: <strong className="text-[#182620]">{pharmacyDisplay ? `${pharmacyDisplay.ready_count} ready` : 'Open'}</strong>
                  </Link>
                  <span className="text-[#BFB9A9]">&bull;</span>
                  <Link to="/ambulance" className="hover:text-[#182620]">
                    Amb: <strong className="text-[#182620]">{fleet.length ? `${readyAmbulances}/${fleet.length}` : '24/7'}</strong>
                  </Link>
                </div>
                <Link
                  to="/queue-tv-nordic"
                  className="inline-flex items-center gap-1 font-semibold text-[#1E4D38] hover:underline"
                >
                  <span>{copy.openTv}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </aside>
          </div>
        </div>
      </section>

      {/* === BAND 1: VISIT TODAY (01 / 02 / 03 Hairline Editorial Journey) === */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 border-b border-[#D5CFC1]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-9">
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#1E4D38]">{copy.visitEyebrow}</p>
            <h2 className="nh-display text-2xl sm:text-3xl font-bold text-[#182620] mt-1.5">{copy.visitTitle}</h2>
          </div>
          <Link to="/about" className="text-xs font-semibold text-[#4A5D52] hover:text-[#182620] inline-flex items-center gap-1">
            <span>About Sanjeevan Hospital</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 border-y border-[#D5CFC1] divide-y md:divide-y-0 md:divide-x divide-[#D5CFC1] bg-white">
          {[
            {
              num: '01',
              title: 'Book Guaranteed OPD Slot',
              desc: 'Pick your department, specialist, and exact arrival window. Receive an instant printable QR OPD pass.',
              links: [
                { to: '/book-appointment', label: 'Book Appointment' },
                { to: '/doctors-info', label: 'Browse Doctors' },
              ],
            },
            {
              num: '02',
              title: 'Check In & Track Live Queue',
              desc: 'Scan your QR at reception or track your token from home in real time—with zero crowding outside cabins.',
              links: [
                { to: '/patient/lookup', label: 'Track Live Token' },
                { to: '/checkin', label: 'QR Self Check-In' },
              ],
            },
            {
              num: '03',
              title: 'Patient Digital Health Wallet',
              desc: 'Signed prescriptions, family dependent profiles, medicine reminders, follow-up alerts, and AI lab reports.',
              links: [
                { to: portalLinkTarget, label: isAuthenticated ? 'Open Dashboard' : 'Sign In to Wallet' },
                { to: '/verify-rx/demo', label: 'Verify Rx QR' },
              ],
            },
          ].map((step) => (
            <div key={step.num} className="p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <span className="font-mono text-xs font-bold text-[#1E4D38] nh-tabular">{step.num}</span>
                <h3 className="nh-display text-lg font-bold text-[#182620]">{step.title}</h3>
                <p className="text-sm leading-relaxed text-[#4A5D52]">{step.desc}</p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
                {step.links.map((lk, i) => (
                  <Link
                    key={lk.to}
                    to={lk.to}
                    className={i === 0 ? 'text-[#182620] hover:text-[#1E4D38] inline-flex items-center gap-1' : 'text-[#5C6C63] hover:text-[#182620]'}
                  >
                    <span>{lk.label}</span>
                    {i === 0 && <ArrowRight className="w-3.5 h-3.5" />}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* === BAND 2: ALL HEALPATH SERVICES (Swiss Hairline Directory) === */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 border-b border-[#D5CFC1]">
        <div className="max-w-2xl mb-9">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#1E4D38]">{copy.servicesEyebrow}</p>
          <h2 className="nh-display text-2xl sm:text-3xl font-bold text-[#182620] mt-1.5">{copy.servicesTitle}</h2>
          <p className="text-sm text-[#4A5D52] mt-2 leading-relaxed">{copy.servicesSub}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 md:gap-x-10 border-b border-[#D5CFC1]">
          {allServicesLedger.map((svc) => {
            const Icon = svc.icon;
            return (
              <Link
                key={svc.to}
                to={svc.to}
                className="nh-service-row flex items-center justify-between gap-4 py-4 px-2 group"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <span className="w-8 h-8 rounded-[3px] bg-[#E9F1E9] border border-[#BFD0BF] text-[#1E4D38] flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="text-[10px] font-mono font-bold text-[#5C6C63]">{svc.code}</span>
                      <span className="text-sm font-semibold text-[#182620] group-hover:text-[#1E4D38] truncate">
                        {svc.title}
                      </span>
                    </span>
                    <span className="block text-xs text-[#4A5D52] mt-0.5 line-clamp-1">{svc.desc}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="hidden sm:inline text-[10.5px] font-semibold px-2 py-0.5 bg-[#EFF1EA] border border-[#D5CFC1] text-[#3C4F44] rounded-[2px] nh-tabular whitespace-nowrap">
                    {svc.meta}
                  </span>
                  <ArrowUpRight className="w-4 h-4 text-[#5C6C63] group-hover:text-[#182620] transition" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* === BAND 3: MEDICAL FACULTY (Live from /api/doctors) === */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 border-b border-[#D5CFC1]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-7">
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#1E4D38]">{copy.facultyEyebrow}</p>
            <h2 className="nh-display text-2xl sm:text-3xl font-bold text-[#182620] mt-1.5">{copy.facultyTitle}</h2>
          </div>
          <Link
            to="/doctors-info"
            className="nh-btn-secondary px-4 py-2 rounded-[3px] text-xs font-semibold inline-flex items-center gap-1.5 self-start md:self-auto"
          >
            <span>{copy.viewAllDocs} ({doctors.length})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* Underline Department Filter */}
        <div className="flex items-center gap-5 overflow-x-auto border-b border-[#D5CFC1] mb-7 scrollbar-none">
          <button
            type="button"
            onClick={() => setSelectedDept('all')}
            className={`pb-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition ${
              selectedDept === 'all' ? 'border-[#182620] text-[#182620]' : 'border-transparent text-[#5C6C63] hover:text-[#182620]'
            }`}
          >
            All Departments ({doctors.length})
          </button>
          {departments.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setSelectedDept(d.id)}
              className={`pb-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition ${
                String(selectedDept) === String(d.id)
                  ? 'border-[#182620] text-[#182620]'
                  : 'border-transparent text-[#5C6C63] hover:text-[#182620]'
              }`}
            >
              {d.name}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredDoctors.map((doc) => (
            <article key={doc.id} className="bg-white border border-[#D5CFC1] rounded-[4px] flex flex-col justify-between">
              <div className="p-5 flex gap-4">
                {doc.image_url ? (
                  <div className="w-20 h-24 rounded-[3px] overflow-hidden bg-[#EFF1EA] border border-[#E8E4D9] shrink-0">
                    <img
                      src={resolveAssetUrl(doc.image_url)}
                      alt={doc.name}
                      loading="lazy"
                      className="w-full h-full object-cover object-top"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                        if (e.currentTarget.nextElementSibling) {
                          e.currentTarget.nextElementSibling.style.display = 'flex';
                        }
                      }}
                    />
                    <div className="w-full h-full hidden items-center justify-center bg-[#E9F1E9] text-[#1E4D38] font-bold text-sm">
                      {getDoctorInitials(doc.name)}
                    </div>
                  </div>
                ) : (
                  <div className="w-20 h-24 rounded-[3px] bg-[#E9F1E9] border border-[#BFD0BF] text-[#1E4D38] flex flex-col items-center justify-center shrink-0">
                    <Stethoscope className="w-5 h-5" />
                    <span className="text-xs font-bold mt-1">{getDoctorInitials(doc.name)}</span>
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#5C6C63] truncate">
                      {doc.department_name}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1E4D38] shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#1E4D38]" aria-hidden="true" />
                      <span>OPD</span>
                    </span>
                  </div>
                  <h3 className="nh-display text-[15.5px] font-bold text-[#182620] leading-snug">{doc.name}</h3>
                  <p className="text-xs text-[#1E4D38] font-medium line-clamp-1">{doc.specialization}</p>
                  <p className="text-[11px] text-[#5C6C63] line-clamp-1">{doc.qualification || 'MBBS, MD'}</p>
                  <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#4A5D52] nh-tabular">
                    <Link to={`/floor-map?room=${encodeURIComponent(doc.room || '')}`} className="hover:underline inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#5C6C63]" />
                      <span>{doc.room || 'OPD'}</span>
                    </Link>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3 text-[#5C6C63]" />
                      <span>{doc.shift_start || '09:00'}–{doc.shift_end || '17:00'}</span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 divide-x divide-[#E8E4D9] border-t border-[#E8E4D9] text-xs font-semibold">
                <Link
                  to={`/book-appointment?doctor_id=${doc.id}&dept_id=${doc.department_id}`}
                  className="py-2.5 text-center text-[#182620] hover:bg-[#182620] hover:text-[#F7F8F3] transition"
                >
                  Book Slot
                </Link>
                <Link
                  to={`/patient?dept_id=${doc.department_id}&doctor_id=${doc.id}`}
                  className="py-2.5 text-center text-[#4A5D52] hover:bg-[#E9F1E9] hover:text-[#182620] transition"
                >
                  Walk-In Token
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* === BAND 4: LIVE CENTRES OF EXCELLENCE LEDGER === */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 border-b border-[#D5CFC1]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-7">
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#1E4D38]">{copy.centresEyebrow}</p>
            <h2 className="nh-display text-2xl sm:text-3xl font-bold text-[#182620] mt-1.5">{copy.centresTitle}</h2>
          </div>
          <Link to="/services" className="text-xs font-semibold text-[#4A5D52] hover:text-[#182620] inline-flex items-center gap-1">
            <span>All Departments &amp; Services</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="bg-white border border-[#D5CFC1] rounded-[4px] overflow-x-auto">
          <table className="w-full text-left text-sm min-w-[600px]">
            <thead className="bg-[#EFF1EA] border-b border-[#D5CFC1] text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#4A5D52]">
              <tr>
                <th className="py-3 px-5">Department</th>
                <th className="py-3 px-4 text-center">On Duty</th>
                <th className="py-3 px-4 text-center">Now Serving</th>
                <th className="py-3 px-4 text-center">Waiting</th>
                <th className="py-3 px-4 text-center">Est. Wait</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8E4D9]">
              {(displayDepts.length ? displayDepts : departments.map((d) => ({
                department_id: d.id,
                department_name: d.name,
                active_doctors_count: '—',
                now_serving: [],
                waiting_count: 0,
                est_wait_min: 0,
              }))).map((row) => {
                const srv = Array.isArray(row.now_serving) && row.now_serving[0]?.token_number
                  ? row.now_serving[0].token_number
                  : 'Open';
                return (
                  <tr key={row.department_id} className="hover:bg-[#E9F1E9]/50 transition">
                    <td className="py-3.5 px-5 font-semibold text-[#182620]">{row.department_name}</td>
                    <td className="py-3.5 px-4 text-center nh-tabular text-[#4A5D52]">{row.active_doctors_count ?? '—'}</td>
                    <td className="py-3.5 px-4 text-center font-mono font-bold text-[#1E4D38] nh-tabular">{srv}</td>
                    <td className="py-3.5 px-4 text-center nh-tabular font-semibold text-[#182620]">{row.waiting_count ?? 0}</td>
                    <td className="py-3.5 px-4 text-center nh-tabular text-[#4A5D52]">
                      {row.est_wait_min > 0 ? `${row.est_wait_min} min` : 'No wait'}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <Link
                        to={`/book-appointment?dept_id=${row.department_id}`}
                        className="text-xs font-semibold text-[#1E4D38] hover:underline mr-4"
                      >
                        Book OPD
                      </Link>
                      <Link
                        to={`/doctors-info?dept_id=${row.department_id}`}
                        className="text-xs font-medium text-[#5C6C63] hover:text-[#182620]"
                      >
                        Doctors
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* === BAND 5: CAMPUS, TIMINGS & 24/7 CASUALTY === */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 border border-[#D5CFC1] rounded-[4px] overflow-hidden bg-white">
          <div className="lg:col-span-5 bg-[#182620] text-[#F7F8F3] p-7 sm:p-9 flex flex-col justify-between gap-8">
            <div className="space-y-4">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#A8C9B5]">{copy.campusEyebrow}</p>
              <h2 className="nh-display text-2xl sm:text-3xl font-bold leading-tight">{copy.campusTitle}</h2>

              <div className="space-y-3 pt-2 text-sm text-[#D7E0DA]">
                <p className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-[#A8C9B5] shrink-0 mt-1" />
                  <span>Mahadev Mandir Road, Ratanlal Plots, Yavatmal, Maharashtra 445001</span>
                </p>
                <p className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-[#A8C9B5] shrink-0" />
                  <span>OPD: Mon – Sat, 9:00 AM – 6:00 PM &bull; ER 24/7</span>
                </p>
                <p className="flex items-center gap-2.5 nh-tabular">
                  <PhoneCall className="w-4 h-4 text-[#F2B5AC] shrink-0" />
                  <a href="tel:+919552625262" className="font-bold text-white hover:underline">+91 95526 25262 / 112</a>
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-5 border-t border-white/15 text-xs text-[#CBD6CF]">
              <p>
                <strong className="text-white">Cashless TPA, MJPJAY &amp; PM-JAY</strong> helpdesk available on Ground Floor.
                Digital records follow DPDP Act 2023 privacy safeguards.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <Link to="/ambulance" className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#F7F8F3] text-[#182620] rounded-[3px] font-semibold hover:bg-[#DCE8DC] transition">
                  <Ambulance className="w-3.5 h-3.5" />
                  <span>Ambulance Dispatch</span>
                </Link>
                <Link to="/contact" className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-white/25 text-white rounded-[3px] font-semibold hover:bg-white/10 transition">
                  <span>Contact &amp; Desk</span>
                </Link>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col">
            <div className="relative flex-1 min-h-[260px] bg-[#EFF1EA]">
              <img
                src={resolveAssetUrl('/images/hospital-campus.jpg')}
                alt="Sanjeevan Multispecialty Hospital & Research Institute campus in Yavatmal"
                loading="eager"
                className="w-full h-full object-cover"
              />
              <a
                href="https://maps.google.com/?q=Sanjeevan+Multispecialty+Hospital+Ratanlal+Plots+Yavatmal"
                target="_blank"
                rel="noopener noreferrer"
                className="absolute bottom-4 right-4 inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#182620]/95 text-[#F7F8F3] text-xs font-semibold rounded-[3px] hover:bg-[#182620] transition"
              >
                <span>{copy.directions}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            </div>
            <div className="grid grid-cols-2 divide-x divide-[#E8E4D9] border-t border-[#E8E4D9] bg-[#F7F8F3] text-xs">
              <div className="p-4">
                <p className="font-semibold text-[#182620]">Parking &amp; Ambulance Bay</p>
                <p className="text-[#5C6C63] mt-0.5">Dedicated drop-off at main portico</p>
              </div>
              <div className="p-4">
                <p className="font-semibold text-[#182620]">Ground Floor Accessibility</p>
                <p className="text-[#5C6C63] mt-0.5">Wheelchairs, Pharmacy, Lab &amp; TPA desk</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* === NORDIC FOOTER (Unified #182620 Forest Slate) === */}
      <footer className="bg-[#182620] text-[#E9EFEA] border-t border-[#2D4238]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2.5">
              <NordicCrossMark dark={false} size="sm" />
              <span className="nh-display text-lg font-extrabold text-white">HealPath</span>
            </div>
            <p className="text-xs text-[#CBD6CF] leading-relaxed">
              Calm civic digital OPD &amp; live queue platform for Sanjeevan Multispecialty Hospital &amp; Research Institute, Yavatmal.
            </p>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#A8C9B5] hover:text-white transition"
            >
              <span>&larr; {copy.classicSwitch}</span>
            </Link>
          </div>

          <div>
            <h3 className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#A8C9B5] mb-3">Patient Care</h3>
            <ul className="space-y-2 text-xs">
              <li><Link to="/doctors-info" className="nh-footer-link">Find a Doctor</Link></li>
              <li><Link to="/book-appointment" className="nh-footer-link">Book OPD Appointment</Link></li>
              <li><Link to="/patient/lookup" className="nh-footer-link">Track Live Token</Link></li>
              <li><Link to="/checkin" className="nh-footer-link">QR Self Check-In</Link></li>
              <li><Link to="/patient/dashboard" className="nh-footer-link">Patient Health Wallet</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#A8C9B5] mb-3">Facilities &amp; TV</h3>
            <ul className="space-y-2 text-xs">
              <li><Link to="/book-lab" className="nh-footer-link">Lab Tests &amp; Receipts</Link></li>
              <li><Link to="/pharmacy" className="nh-footer-link">Pharmacy Queue</Link></li>
              <li><Link to="/beds" className="nh-footer-link">IPD Beds &amp; ICU</Link></li>
              <li><Link to="/floor-map" className="nh-footer-link">6-Floor Map</Link></li>
              <li><Link to="/queue-tv-nordic" className="nh-footer-link">Nordic Queue TV</Link></li>
              <li><Link to="/display" className="nh-footer-link">Classic Queue TV</Link></li>
            </ul>
          </div>

          <div className="space-y-3 text-xs">
            <h3 className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#A8C9B5]">Emergency Notice</h3>
            <p className="text-[#CBD6CF] leading-relaxed">
              Online tools support OPD navigation and do not replace clinical diagnosis. For emergencies dial{' '}
              <a href="tel:+919552625262" className="text-white font-semibold underline">+91 95526 25262</a> or <strong className="text-white">112</strong>.
            </p>
            <p className="text-[11px] text-[#9FB0A5]">
              Developed by Team BuildBridge &bull; Sanjana Gudwar, Anand Mohod, Sanket Linganwar, Seval Ade
            </p>
          </div>
        </div>

        <div className="border-t border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#B8C6BD]">
            <span>&copy; 2026 HealPath &bull; Sanjeevan Multispecialty Hospital &amp; Research Institute, Yavatmal</span>
            <div className="flex flex-wrap items-center gap-4">
              <Link to="/about" className="nh-footer-link">{t('aboutLinkLabel')}</Link>
              <Link to="/services" className="nh-footer-link">{t('servicesLinkLabel')}</Link>
              <Link to="/contact" className="nh-footer-link">{t('contactLinkLabel')}</Link>
              <Link to="/privacy" className="nh-footer-link">Privacy Policy</Link>
              <Link to="/terms" className="nh-footer-link">Terms</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
