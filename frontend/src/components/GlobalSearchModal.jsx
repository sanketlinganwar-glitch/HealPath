import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  X,
  Stethoscope,
  MapPin,
  FlaskConical,
  BedDouble,
  Pill,
  ShieldCheck,
  Ambulance,
  QrCode,
  Calendar,
  Mic,
  Monitor,
  PhoneCall,
  ArrowRight,
  Building2,
  LayoutTemplate,
} from 'lucide-react';
import { getDoctors, getDepartments, fetchLabTests } from '../api/client';
import { FLOORS } from '../data/hospitalFloorMapData';
import { useLanguage } from '../context/LanguageContext';

const STATIC_SHORTCUTS = [
  { id: 'pg-book', title: 'Book OPD Appointment', sub: 'Schedule specialist consultation slot', to: '/book-appointment', icon: Calendar, tone: 'bg-[#EBF6F9] text-[#006B88]' },
  { id: 'pg-triage', title: 'Smart Symptom → Right Department Triage', sub: 'Red-flag ER check + OPD prefill (EN/HI/MR)', to: '/triage', icon: Stethoscope, tone: 'bg-[#ECF8F3] text-[#117A54]' },
  { id: 'pg-map', title: 'Interactive Floor Map & Rooms', sub: '6-floor cabins, ICU & lab directions', to: '/floor-map', icon: MapPin, tone: 'bg-[#EBF6F9] text-[#006B88]' },
  { id: 'pg-beds', title: 'IPD Bed & ICU Availability', sub: 'Live ward, ventilator & O₂ status', to: '/beds', icon: BedDouble, tone: 'bg-[#ECF8F3] text-[#117A54]' },
  { id: 'pg-lab', title: 'Book Lab Tests & Scans', sub: 'Pathology, ECG, X-Ray & diagnostics', to: '/book-lab', icon: FlaskConical, tone: 'bg-[#EDF5FC] text-[#135F9E]' },
  { id: 'pg-pharmacy', title: 'Live Pharmacy Queue', sub: 'Prescription pickup token board', to: '/pharmacy', icon: Pill, tone: 'bg-[#FDF6E9] text-[#9F6110]' },
  { id: 'pg-insurance', title: 'Cashless Insurance & TPA', sub: 'MJPJAY, PM-JAY & pre-authorization', to: '/insurance', icon: ShieldCheck, tone: 'bg-[#F2F3FB] text-[#3F4B9A]' },
  { id: 'pg-ambulance', title: '24/7 Ambulance Dispatch', sub: 'BLS, ALS & ICU-on-Wheels request', to: '/ambulance', icon: Ambulance, tone: 'bg-[#FDF0F0] text-[#B83232]' },
  { id: 'pg-track', title: 'Track OPD Token', sub: 'Live queue position & wait time', to: '/patient/lookup', icon: Search, tone: 'bg-[#EBF6F9] text-[#006B88]' },
  { id: 'pg-checkin', title: 'QR Self Check-In', sub: 'Scan appointment QR pass at arrival', to: '/checkin', icon: QrCode, tone: 'bg-[#F4F6F8] text-[#1C4A5E]' },
  { id: 'pg-voice', title: 'Multilingual AI Voice Assistant', sub: 'Speak or type in EN / हिंदी / मराठी', to: '/voice', icon: Mic, tone: 'bg-[#EDF3F7] text-[#1E4E68]' },
  { id: 'pg-tv', title: 'Live OPD Queue TV Board', sub: 'Waiting room digital display', to: '/queue-tv-nordic', icon: Monitor, tone: 'bg-[#ECF8F3] text-[#117A54]' },
  { id: 'pg-nordic', title: 'Nordic Home Preview', sub: 'Calm editorial live hospital desk home layout', to: '/nordic-home', icon: LayoutTemplate, tone: 'bg-[#F4F6F1] text-[#1E5641]' },
  { id: 'pg-contact', title: 'Contact & Hospital Location', sub: 'Ratanlal Plots, Yavatmal & OPD hours', to: '/contact', icon: PhoneCall, tone: 'bg-[#F4F6F8] text-[#1C4A5E]' },
];

export function GlobalSearchModal() {
  const { lang, t } = useLanguage();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [doctors, setDoctors] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [labTests, setLabTests] = useState([]);
  const loadedRef = useRef(false);
  const inputRef = useRef(null);

  // Build static real room list directly from hospitalFloorMapData.js
  const rooms = useMemo(() => {
    const list = [];
    for (const fl of FLOORS) {
      for (const z of fl.zones || []) {
        if (!z.name) continue;
        list.push({
          id: `room-${z.id}`,
          name: z.name,
          wing: z.wing || '',
          floorLabel: fl.label?.[lang] || fl.code,
          roomMatch: z.roomMatch || z.name,
          kind: z.kind || 'opd',
        });
      }
    }
    return list;
  }, [lang]);

  // Global keyboard shortcut (Ctrl+K / Cmd+K) + custom event from Navbar
  useEffect(() => {
    const onOpenEvent = () => setOpen(true);
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('healpath-open-search', onOpenEvent);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('healpath-open-search', onOpenEvent);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Focus input and lazily fetch live doctors, departments, and lab tests once
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 20);

    if (loadedRef.current) return;
    loadedRef.current = true;
    setLoading(true);
    Promise.allSettled([getDoctors(), getDepartments(), fetchLabTests()])
      .then(([docRes, deptRes, labRes]) => {
        if (docRes.status === 'fulfilled' && Array.isArray(docRes.value)) setDoctors(docRes.value);
        if (deptRes.status === 'fulfilled' && Array.isArray(deptRes.value)) setDepartments(deptRes.value);
        if (labRes.status === 'fulfilled') {
          const tests = Array.isArray(labRes.value) ? labRes.value : labRes.value?.data;
          if (Array.isArray(tests)) setLabTests(tests);
        }
      })
      .finally(() => setLoading(false));
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return STATIC_SHORTCUTS.slice(0, 6).map((s) => ({
        ...s,
        group: t('searchQuickLinks') || 'Quick Access',
      }));
    }

    const items = [];

    departments
      .filter((d) => `${d.name} ${d.code || ''}`.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach((d) => {
        items.push({
          id: `dept-${d.id}`,
          group: t('searchDepartments') || 'Departments',
          title: d.name,
          sub: `${d.code || 'OPD'} • Book consultation`,
          to: `/book-appointment?dept_id=${d.id}`,
          icon: Building2,
          tone: 'bg-[#EBF6F9] text-[#006B88]',
        });
      });

    doctors
      .filter((doc) =>
        `${doc.name || ''} ${doc.specialty || ''} ${doc.qualification || ''} ${doc.room || ''}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 6)
      .forEach((doc) => {
        items.push({
          id: `doc-${doc.id}`,
          group: t('searchDoctors') || 'Doctors',
          title: doc.name,
          sub: [doc.specialty, doc.room].filter(Boolean).join(' • ') || 'Consultant',
          to: '/doctors-info',
          icon: Stethoscope,
          tone: 'bg-[#ECF8F3] text-[#117A54]',
        });
      });

    rooms
      .filter((r) => `${r.name} ${r.wing} ${r.floorLabel} ${r.roomMatch}`.toLowerCase().includes(q))
      .slice(0, 5)
      .forEach((r) => {
        items.push({
          id: r.id,
          group: t('searchRooms') || 'Rooms & Floors',
          title: r.name,
          sub: `${r.floorLabel}${r.wing ? ` • ${r.wing}` : ''}`,
          to: `/floor-map?room=${encodeURIComponent(r.roomMatch)}`,
          icon: MapPin,
          tone: r.kind === 'emergency' ? 'bg-[#FDF0F0] text-[#B83232]' : 'bg-[#EBF6F9] text-[#006B88]',
        });
      });

    labTests
      .filter((lt) => `${lt.name || ''} ${lt.test_code || lt.code || ''} ${lt.category || ''}`.toLowerCase().includes(q))
      .slice(0, 5)
      .forEach((lt) => {
        const code = lt.test_code || lt.code || '';
        const price = lt.fee ?? lt.price_inr;
        items.push({
          id: `lab-${lt.id || code}`,
          group: t('searchLabTests') || 'Lab Tests',
          title: lt.name,
          sub: `${code ? `${code} • ` : ''}${lt.category || 'Diagnostic'}${price != null ? ` • ₹${price}` : ''}`,
          to: '/book-lab',
          icon: FlaskConical,
          tone: 'bg-[#EDF5FC] text-[#135F9E]',
        });
      });

    STATIC_SHORTCUTS.filter((s) => `${s.title} ${s.sub}`.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach((s) => {
        items.push({
          ...s,
          group: t('searchPages') || 'Services & Portals',
        });
      });

    return items.slice(0, 14);
  }, [query, doctors, departments, rooms, labTests, t]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const selectItem = (item) => {
    if (!item) return;
    setOpen(false);
    navigate(item.to);
  };

  const handleInputKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (results.length ? (prev + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (results.length ? (prev - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      selectItem(results[activeIndex]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-[#062330]/55 backdrop-blur-sm flex items-start justify-center px-3 sm:px-4 pt-16 sm:pt-24 animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t('searchModalTitle') || 'Search HealPath'}
    >
      <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-[0_30px_80px_-20px_rgba(6,35,48,0.45)] overflow-hidden animate-scale-up">
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200">
          <Search className="w-5 h-5 text-[#006B88] shrink-0" />
          <input
            ref={inputRef}
            id="healpath-global-search"
            name="global_search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={t('searchPlaceholder') || 'Search doctors, rooms (ICU, 201), lab tests (CBC, ECG)...'}
            className="flex-1 text-sm text-[#062330] placeholder-slate-400 bg-transparent focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="px-2 py-1 rounded-md bg-slate-100 text-[10px] font-bold text-slate-500 hover:bg-slate-200 transition"
          >
            ESC
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {loading && results.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">Loading hospital directory...</p>
          ) : results.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-2">
              <p className="text-sm font-bold text-[#062330]">
                {t('searchNoResults') || 'No matching doctors, rooms, or tests found.'}
              </p>
              <p className="text-xs text-slate-500">
                {t('searchNoResultsHint') || 'Try searching "Cardiology", "ICU", "ECG", or a doctor name.'}
              </p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {results.map((item, idx) => {
                const Icon = item.icon;
                const active = idx === activeIndex;
                const prevGroup = idx > 0 ? results[idx - 1].group : null;
                return (
                  <React.Fragment key={item.id}>
                    {item.group !== prevGroup && (
                      <p className="px-3 pt-2.5 pb-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-400">
                        {item.group}
                      </p>
                    )}
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectItem(item)}
                      className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-xl transition cursor-pointer ${
                        active ? 'bg-[#EBF6F9] text-[#062330]' : 'hover:bg-slate-50 text-[#062330]'
                      }`}
                    >
                      <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${item.tone}`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-[13px] font-bold truncate">{item.title}</p>
                        <p className="text-[11px] text-slate-500 truncate">{item.sub}</p>
                      </div>
                      <ArrowRight
                        className={`w-3.5 h-3.5 shrink-0 transition ${
                          active ? 'text-[#006B88] translate-x-0.5' : 'text-slate-300'
                        }`}
                      />
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-4 py-2.5 bg-[#F7FAFB] border-t border-slate-200 flex items-center justify-between text-[10.5px] text-slate-500">
          <span className="hidden sm:inline">↑↓ Navigate &bull; Enter Open &bull; Esc Close</span>
          <span className="sm:hidden">Tap a result to open</span>
          <span className="font-semibold text-[#006B88]">Ctrl / ⌘ + K</span>
        </div>
      </div>
    </div>
  );
}
