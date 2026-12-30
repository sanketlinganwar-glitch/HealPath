import React, { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Accessibility,
  ArrowUpDown,
  Building2,
  Calendar,
  Clock,
  Compass,
  Copy,
  MapPin,
  Navigation,
  PhoneCall,
  Search,
  ShieldAlert,
  Stethoscope,
  UserCheck,
  X,
} from 'lucide-react';
import { showToast } from '../api/client';
import { FALLBACK_DOCTORS } from '../data/staticHospitalData';
import {
  FLOORS,
  ALL_FLOOR_ZONES,
  findZoneByRoom,
  buildWayfindingSteps,
} from '../data/hospitalFloorMapData';
import { useLanguage } from '../context/LanguageContext';

const COPY = {
  en: {
    badge: 'Hospital Wayfinder',
    title: 'Interactive Floor Map & Room Finder',
    subtitle: 'Locate OPD consultation rooms, ICU/OT wings, pathology labs, and 24/7 Emergency across all 6 levels.',
    searchPlaceholder: 'Search doctor, room (e.g. Room 201), department, or ICU/Lab...',
    emergencyBtn: 'Emergency Bay (001)',
    dirLive: 'Directory Live',
    dirLoading: 'Loading Directory…',
    dirOffline: 'Offline Directory',
    disclaimer: 'Indicative architectural schematic for room & wing wayfinding. Follow on-site signage or Reception for live room changes.',
    floorsLabel: 'Select Floor',
    legendOpd: 'OPD Clinic',
    legendDiag: 'Diagnostics / Lab',
    legendCritical: 'ICU / OT Critical',
    legendEmergency: '24/7 Emergency',
    legendLift: 'Lift & Stairs',
    directionsTitle: 'Step-by-Step Directions',
    copyDirs: 'Copy Directions',
    copied: 'Directions copied!',
    wheelchairOk: 'Wheelchair Lift Accessible',
    assignedDocs: 'Assigned Specialists',
    noDocs: 'Shared hospital facility — visit directly or ask Reception for assistance.',
    bookSlot: 'Book Slot',
    walkIn: 'Walk-In Token',
    noResults: 'No matching rooms or doctors found.',
    pickRoomHint: 'Tap any room on the schematic or search above to see walking directions and specialists.',
    roomCount: (n) => `${n} zones`,
    entranceTag: 'MAIN ENTRANCE',
  },
  hi: {
    badge: 'अस्पताल वेफाइंडर',
    title: 'इंटरैक्टिव फ्लोर मैप और रूम फाइंडर',
    subtitle: 'सभी 6 तलों पर ओपीडी कक्ष, आईसीयू/ओटी, लैब और 24/7 इमरजेंसी आसानी से खोजें।',
    searchPlaceholder: 'डॉक्टर, कक्ष (जैसे Room 201), विभाग या ICU/Lab खोजें...',
    emergencyBtn: 'इमरजेंसी (001)',
    dirLive: 'लाइव डायरेक्टरी',
    dirLoading: 'डायरेक्टरी लोड हो रही है…',
    dirOffline: 'ऑफ़लाइन डायरेक्टरी',
    disclaimer: 'यह फ्लोर प्लान दिशा-निर्देश के लिए एक सांकेतिक नक्शा है। ताज़ा कक्ष बदलाव के लिए अस्पताल बोर्ड या रिसेप्शन देखें।',
    floorsLabel: 'तल चुनें',
    legendOpd: 'ओपीडी क्लिनिक',
    legendDiag: 'जांच / लैब',
    legendCritical: 'आईसीयू / ओटी',
    legendEmergency: '24/7 इमरजेंसी',
    legendLift: 'लिफ्ट व सीढ़ियां',
    directionsTitle: 'रास्ता (कदम-दर-कदम)',
    copyDirs: 'रास्ता कॉपी करें',
    copied: 'रास्ता कॉपी हो गया!',
    wheelchairOk: 'व्हीलचेयर लिफ्ट उपलब्ध',
    assignedDocs: 'इस कक्ष के डॉक्टर',
    noDocs: 'साझा अस्पताल सुविधा — सीधे जाएं या रिसेप्शन पर सहायता लें।',
    bookSlot: 'स्लॉट बुक करें',
    walkIn: 'वॉक-इन टोकन',
    noResults: 'कोई मिलता-जुलता कक्ष या डॉक्टर नहीं मिला।',
    pickRoomHint: 'रास्ता और डॉक्टर देखने के लिए नक्शे पर किसी भी कक्ष को चुनें या ऊपर खोजें।',
    roomCount: (n) => `${n} क्षेत्र`,
    entranceTag: 'मुख्य द्वार',
  },
  mr: {
    badge: 'रुग्णालय वेफाइंडर',
    title: 'इंटरअॅक्टिव्ह फ्लोअर मॅप व रूम फाइंडर',
    subtitle: 'सर्व 6 मजल्यांवरील ओपीडी कक्ष, आयसीयू/ओटी, लॅब आणि 24/7 आपत्कालीन विभाग सहज शोधा.',
    searchPlaceholder: 'डॉक्टर, कक्ष (उदा. Room 201), विभाग किंवा ICU/Lab शोधा...',
    emergencyBtn: 'आपत्कालीन (001)',
    dirLive: 'लाइव्ह डायरेक्टरी',
    dirLoading: 'डायरेक्टरी लोड होत आहे…',
    dirOffline: 'ऑफलाइन डायरेक्टरी',
    disclaimer: 'हा मजल्याचा नकाशा दिशादर्शनासाठी सांकेतिक आहे. ताज्या बदलांसाठी रुग्णालय सूचनाफलक किंवा रिसेप्शन पहा.',
    floorsLabel: 'मजला निवडा',
    legendOpd: 'ओपीडी क्लिनिक',
    legendDiag: 'तपासणी / लॅब',
    legendCritical: 'आयसीयू / ओटी',
    legendEmergency: '24/7 आपत्कालीन',
    legendLift: 'लिफ्ट व जिने',
    directionsTitle: 'मार्गदर्शन (पायरी-पायरीने)',
    copyDirs: 'दिशा कॉपी करा',
    copied: 'दिशा कॉपी झाली!',
    wheelchairOk: 'व्हीलचेअर लिफ्ट सुविधा',
    assignedDocs: 'नियुक्त तज्ज्ञ डॉक्टर',
    noDocs: 'सामायिक रुग्णालय सुविधा — थेट जा किंवा रिसेप्शनची मदत घ्या.',
    bookSlot: 'स्लॉट बुक करा',
    walkIn: 'वॉक-इन टोकन',
    noResults: 'कोणताही जुळणारा कक्ष किंवा डॉक्टर आढळला नाही.',
    pickRoomHint: 'मार्गदर्शन व डॉक्टर पाहण्यासाठी नकाशावरील कोणताही कक्ष निवडा किंवा वर शोधा.',
    roomCount: (n) => `${n} विभाग`,
    entranceTag: 'मुख्य प्रवेशद्वार',
  },
};

const ZONE_STYLE = {
  opd: { fill: '#FFFFFF', stroke: '#94A3B8', activeFill: '#E6F4F7', activeStroke: '#0B6E87', badge: '#0B6E87' },
  diagnostics: { fill: '#F0F9FF', stroke: '#7DD3FC', activeFill: '#E0F2FE', activeStroke: '#0284C7', badge: '#0369A1' },
  critical: { fill: '#FEF3C7', stroke: '#F59E0B', activeFill: '#FDE68A', activeStroke: '#B45309', badge: '#B45309' },
  emergency: { fill: '#FEF2F2', stroke: '#EF4444', activeFill: '#FEE2E2', activeStroke: '#B91C1C', badge: '#B91C1C' },
  facility: { fill: '#ECFDF5', stroke: '#34D399', activeFill: '#D1FAE5', activeStroke: '#047857', badge: '#047857' },
  lift: { fill: '#F1F5F9', stroke: '#64748B', activeFill: '#E2E8F0', activeStroke: '#003B4D', badge: '#003B4D' },
};

function pointsToSvgPath(points) {
  if (!Array.isArray(points) || points.length === 0) return '';
  return points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
}

export function FloorMapPage() {
  const { lang } = useLanguage();
  const c = COPY[lang] || COPY.en;
  const [searchParams, setSearchParams] = useSearchParams();

  const [doctors, setDoctors] = useState(FALLBACK_DOCTORS);
  const [dirStatus, setDirStatus] = useState('loading'); // 'loading' | 'live' | 'offline'
  const [activeFloor, setActiveFloor] = useState(0);
  const [selectedZoneId, setSelectedZoneId] = useState('g-reception');
  const [query, setQuery] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const apiBase = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://healpath-2.onrender.com' : '');

    fetch(`${apiBase}/api/doctors`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((list) => {
        if (!active) return;
        if (Array.isArray(list) && list.length > 0) {
          setDoctors(list);
          try { localStorage.setItem('healpath_cached_doctors', JSON.stringify(list)); } catch {}
          setDirStatus('live');
        } else {
          setDirStatus('offline');
        }
      })
      .catch(() => {
        if (!active) return;
        try {
          const cached = JSON.parse(localStorage.getItem('healpath_cached_doctors') || 'null');
          if (Array.isArray(cached) && cached.length > 0) setDoctors(cached);
        } catch {}
        setDirStatus('offline');
      })
      .finally(() => clearTimeout(timer));

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  // Resolve deep links (?room=..., ?floor=..., ?dept=...)
  useEffect(() => {
    const roomParam = searchParams.get('room');
    const floorParam = searchParams.get('floor');
    const deptParam = searchParams.get('dept');

    if (roomParam) {
      const matched = findZoneByRoom(roomParam);
      if (matched) {
        setActiveFloor(matched.floorLevel);
        setSelectedZoneId(matched.id);
        return;
      }
    }
    if (floorParam !== null && floorParam !== '') {
      const f = Number(floorParam);
      if (!Number.isNaN(f) && f >= 0 && f <= 5) {
        setActiveFloor(f);
        const firstZone = FLOORS[f]?.zones.find((z) => z.kind !== 'lift') || FLOORS[f]?.zones[0];
        if (firstZone) setSelectedZoneId(firstZone.id);
        return;
      }
    }
    if (deptParam) {
      const dId = Number(deptParam);
      const zone = ALL_FLOOR_ZONES.find((z) => z.departmentId === dId);
      if (zone) {
        setActiveFloor(zone.floorLevel);
        setSelectedZoneId(zone.id);
      }
    }
  }, [searchParams]);

  const floorObj = FLOORS[activeFloor] || FLOORS[0];

  const selectedZone = useMemo(() => {
    return (
      ALL_FLOOR_ZONES.find((z) => z.id === selectedZoneId) ||
      floorObj.zones.find((z) => z.kind !== 'lift') ||
      floorObj.zones[0]
    );
  }, [selectedZoneId, floorObj]);

  const doctorsForZone = useMemo(() => {
    if (!selectedZone || selectedZone.kind === 'lift' || selectedZone.kind === 'facility' || selectedZone.kind === 'emergency') {
      return [];
    }
    const zMatch = selectedZone.roomMatch.toLowerCase();
    return doctors.filter((doc) => String(doc.room || '').toLowerCase().includes(zMatch));
  }, [doctors, selectedZone]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits = [];
    const seen = new Set();

    // Match zones directly
    for (const z of ALL_FLOOR_ZONES) {
      const hay = `${z.name} ${z.wing} ${z.floorCode} ${z.kind}`.toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          key: `z-${z.id}`,
          label: z.name,
          sub: `${z.floorCode} • ${z.wing}`,
          zone: z,
          doctor: null,
        });
        seen.add(z.id);
      }
    }

    // Match doctors and map them to their real room zone
    for (const doc of doctors) {
      const hay = `${doc.name} ${doc.specialization || ''} ${doc.department_name || ''} ${doc.room || ''}`.toLowerCase();
      if (hay.includes(q)) {
        const z = findZoneByRoom(doc.room);
        if (z) {
          hits.push({
            key: `d-${doc.id}`,
            label: doc.name,
            sub: `${doc.room} • ${doc.department_name || doc.specialization || ''} (${z.floorCode})`,
            zone: z,
            doctor: doc,
          });
        }
      }
    }
    return hits.slice(0, 10);
  }, [query, doctors]);

  const selectZone = (zone) => {
    setActiveFloor(zone.floorLevel);
    setSelectedZoneId(zone.id);
    setShowDropdown(false);
    setSearchParams({ room: zone.roomMatch }, { replace: true });
  };

  const directions = useMemo(() => buildWayfindingSteps(selectedZone, lang), [selectedZone, lang]);

  const handleCopyDirections = async () => {
    const text = [
      `Sanjeevan Hospital — ${selectedZone.name} (${selectedZone.floorCode})`,
      ...directions.map((s, i) => `${i + 1}. ${s}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast(c.copied, 'success');
    } catch {
      showToast(text, 'info');
    }
  };

  const handleFloorSwitch = (level) => {
    setActiveFloor(level);
    const nextFirst = FLOORS[level]?.zones.find((z) => z.kind !== 'lift') || FLOORS[level]?.zones[0];
    if (nextFirst) setSelectedZoneId(nextFirst.id);
  };

  const activePathD = selectedZone && selectedZone.floorLevel === floorObj.level
    ? pointsToSvgPath(selectedZone.path)
    : '';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      <style>{`
        @keyframes hpWayDash {
          to { stroke-dashoffset: -28; }
        }
        .hp-way-path {
          animation: hpWayDash 1.1s linear infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .hp-way-path { animation: none; }
        }
      `}</style>

      {/* Top Hero Header */}
      <section className="bg-gradient-to-r from-[#002633] via-[#003B4D] to-[#0B6E87] text-white rounded-3xl p-6 sm:p-8 shadow-lg border border-white/10 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-bold uppercase tracking-wider text-cyan-100">
                <Compass className="w-3.5 h-3.5 text-[#FDB931]" />
                <span>{c.badge}</span>
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                  dirStatus === 'live'
                    ? 'bg-emerald-500/20 border-emerald-300/40 text-emerald-100'
                    : dirStatus === 'loading'
                      ? 'bg-white/10 border-white/20 text-cyan-100'
                      : 'bg-amber-500/20 border-amber-300/40 text-amber-100'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    dirStatus === 'live'
                      ? 'bg-emerald-300'
                      : dirStatus === 'loading'
                        ? 'bg-cyan-200 animate-pulse'
                        : 'bg-amber-300'
                  }`}
                />
                <span>
                  {dirStatus === 'live' ? c.dirLive : dirStatus === 'loading' ? c.dirLoading : c.dirOffline}
                </span>
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{c.title}</h1>
            <p className="text-xs sm:text-sm text-cyan-100/90 leading-relaxed">{c.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setShowDropdown(false);
                selectZone(ALL_FLOOR_ZONES.find((z) => z.id === 'g-emergency'));
              }}
              className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition touch-target"
            >
              <ShieldAlert className="w-4 h-4" />
              <span>{c.emergencyBtn}</span>
            </button>
            <a
              href="tel:+919552625262"
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 transition touch-target"
            >
              <PhoneCall className="w-4 h-4 text-[#FDB931]" />
              <span>+91 95526 25262</span>
            </a>
          </div>
        </div>

        {/* Search Input with Instant Room & Doctor Jump */}
        <div className="relative max-w-2xl">
          <Search className="w-4 h-4 text-slate-400 absolute left-4 top-3.5 pointer-events-none" />
          <input
            id="floormap-search"
            name="floormap-search"
            type="text"
            aria-label={c.searchPlaceholder}
            value={query}
            onFocus={() => setShowDropdown(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setShowDropdown(true);
            }}
            placeholder={c.searchPlaceholder}
            className="w-full pl-11 pr-10 py-3 rounded-2xl bg-white text-slate-900 placeholder:text-slate-400 text-xs sm:text-sm font-medium shadow-md focus:outline-none focus:ring-2 focus:ring-[#FDB931]"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => { setQuery(''); setShowDropdown(false); }}
              className="absolute right-3 top-3 p-1 rounded-lg text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {showDropdown && query.trim().length > 0 && (
            <div className="absolute left-0 right-0 mt-2 bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-2xl z-30 max-h-72 overflow-y-auto divide-y divide-slate-100">
              {searchResults.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 text-center">{c.noResults}</p>
              ) : (
                searchResults.map((hit) => (
                  <button
                    key={hit.key}
                    type="button"
                    onClick={() => {
                      selectZone(hit.zone);
                      setQuery(hit.label);
                      setShowDropdown(false);
                    }}
                    className="w-full px-4 py-3 text-left hover:bg-[#EEF5F8] transition flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 truncate">{hit.label}</p>
                      <p className="text-[11px] text-slate-500 truncate">{hit.sub}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-[#003B4D] text-white text-[10px] font-bold shrink-0">
                      L{hit.zone.floorLevel}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </section>

      {/* Floor Selector Strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none" role="tablist" aria-label={c.floorsLabel}>
        {FLOORS.map((f) => {
          const isCurrent = f.level === activeFloor;
          const roomCount = f.zones.filter((z) => z.kind !== 'lift').length;
          return (
            <button
              key={f.level}
              role="tab"
              aria-selected={isCurrent}
              type="button"
              onClick={() => handleFloorSwitch(f.level)}
              className={`shrink-0 px-4 py-3 rounded-2xl border text-left transition flex items-center gap-3 touch-target ${
                isCurrent
                  ? 'bg-[#003B4D] border-[#003B4D] text-white shadow-md'
                  : 'bg-white border-slate-200 text-slate-700 hover:border-[#0B6E87] hover:bg-[#F4F9FB]'
              }`}
            >
              <span
                className={`w-9 h-9 rounded-xl font-black text-sm flex items-center justify-center shrink-0 ${
                  isCurrent ? 'bg-white/15 text-[#FDB931]' : 'bg-[#EEF5F8] text-[#003B4D]'
                }`}
              >
                {f.shortLabel}
              </span>
              <div>
                <p className="text-xs font-extrabold whitespace-nowrap">{f.label?.[lang] || f.code}</p>
                <p className={`text-[10px] font-semibold whitespace-nowrap ${isCurrent ? 'text-cyan-100' : 'text-slate-500'}`}>
                  {c.roomCount(roomCount)}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Schematic + Wayfinding Directions Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Interactive SVG Floor Plan */}
        <div className="xl:col-span-8 bg-white rounded-3xl border border-slate-200 shadow-sm p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-[#002633]">
                {floorObj.title[lang] || floorObj.title.en}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {floorObj.subtitle[lang] || floorObj.subtitle.en}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0B6E87] bg-[#EEF5F8] px-3 py-1.5 rounded-full border border-[#CFE1E8] shrink-0 self-start">
              <Accessibility className="w-3.5 h-3.5" />
              <span>{c.wheelchairOk}</span>
            </span>
          </div>

          <div className="rounded-2xl bg-[#F4F7FA] border border-slate-200 p-2 sm:p-3 overflow-x-auto">
            <svg
              viewBox="0 0 1000 540"
              className="w-full min-w-[500px] h-auto block select-none"
              role="img"
              aria-label={floorObj.title.en}
            >
              {/* Outer Building Frame */}
              <rect x="14" y="14" width="972" height="500" rx="22" fill="#EBF1F5" stroke="#CBD5E1" strokeWidth="3" />

              {/* Central Corridor Spine */}
              <rect x="285" y="150" width="400" height="330" rx="14" fill="#F8FAFC" stroke="#E2E8F0" strokeDasharray="6 6" strokeWidth="2" />
              <text x="485" y="270" textAnchor="middle" fill="#94A3B8" fontSize="13" fontWeight="700" letterSpacing="2" opacity="0.8">
                CENTRAL CORRIDOR
              </text>

              {/* Main Entrance Indicator on Level 0 */}
              {floorObj.level === 0 && (
                <g>
                  <rect x="405" y="488" width="160" height="24" rx="7" fill="#003B4D" />
                  <text x="485" y="504" textAnchor="middle" fill="#FDB931" fontSize="11" fontWeight="800" letterSpacing="1.2">
                    {c.entranceTag}
                  </text>
                </g>
              )}

              {/* Room Zones */}
              {floorObj.zones.map((zone) => {
                const st = ZONE_STYLE[zone.kind] || ZONE_STYLE.opd;
                const isSelected = selectedZone?.id === zone.id;
                const roomDocCount = doctors.filter((d) =>
                  zone.kind !== 'lift' && zone.kind !== 'facility' && zone.kind !== 'emergency' &&
                  String(d.room || '').toLowerCase().includes(zone.roomMatch.toLowerCase())
                ).length;

                return (
                  <g
                    key={zone.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`${zone.name}, ${zone.wing}`}
                    onClick={() => selectZone({ ...zone, floorLevel: floorObj.level, floorCode: floorObj.code })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectZone({ ...zone, floorLevel: floorObj.level, floorCode: floorObj.code });
                      }
                    }}
                    style={{ cursor: 'pointer', outline: 'none' }}
                  >
                    <rect
                      x={zone.x}
                      y={zone.y}
                      width={zone.w}
                      height={zone.h}
                      rx="14"
                      fill={isSelected ? st.activeFill : st.fill}
                      stroke={isSelected ? st.activeStroke : st.stroke}
                      strokeWidth={isSelected ? 4 : 2}
                    />
                    {/* Top accent bar */}
                    <rect
                      x={zone.x + 12}
                      y={zone.y + 10}
                      width={Math.min(54, zone.w - 24)}
                      height="5"
                      rx="3"
                      fill={st.badge}
                      opacity={isSelected ? 1 : 0.65}
                    />
                    <text
                      x={zone.x + 14}
                      y={zone.y + (zone.h <= 80 ? 29 : 34)}
                      fill="#0F172A"
                      fontSize={zone.h <= 80 ? 12.5 : 13.5}
                      fontWeight="800"
                    >
                      {zone.name.length > 29 ? `${zone.name.slice(0, 28)}…` : zone.name}
                    </text>
                    <text
                      x={zone.x + 14}
                      y={zone.y + (zone.h <= 80 ? 46 : 53)}
                      fill="#475569"
                      fontSize={zone.h <= 80 ? 10.5 : 11.5}
                      fontWeight="600"
                    >
                      {zone.wing}
                    </text>
                    {roomDocCount > 0 && zone.h >= 72 && (
                      <text
                        x={zone.x + 14}
                        y={zone.y + zone.h - 10}
                        fill="#0B6E87"
                        fontSize="10.5"
                        fontWeight="700"
                      >
                        {roomDocCount} {roomDocCount === 1 ? 'Doctor' : 'Doctors'}
                      </text>
                    )}
                    {zone.kind === 'emergency' && (
                      <text x={zone.x + 14} y={zone.y + zone.h - 14} fill="#B91C1C" fontSize="11.5" fontWeight="800">
                        24/7 CASUALTY &amp; AMBULANCE
                      </text>
                    )}
                    {zone.kind === 'lift' && (
                      <text x={zone.x + 14} y={zone.y + zone.h - 14} fill="#003B4D" fontSize="11" fontWeight="800">
                        LEVELS 0–5 ▲▼
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Animated Walking Route Line */}
              {activePathD && (
                <g pointerEvents="none">
                  <path d={activePathD} fill="none" stroke="#FFFFFF" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
                  <path
                    d={activePathD}
                    fill="none"
                    stroke="#0B6E87"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="10 8"
                    className="hp-way-path"
                  />
                  {/* Origin dot (skip on Reception where origin borders entrance badge) */}
                  {selectedZone.id !== 'g-reception' && (
                    <circle cx={floorObj.origin.x} cy={floorObj.origin.y} r="7" fill="#003B4D" stroke="#FFFFFF" strokeWidth="2.5" />
                  )}
                  {/* Destination marker */}
                  <circle cx={selectedZone.entry.x} cy={selectedZone.entry.y} r="9" fill="#FDB931" stroke="#002633" strokeWidth="3" />
                </g>
              )}
            </svg>
          </div>

          {/* Color Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-bold text-slate-600 pt-1">
            {[
              { color: 'bg-[#0B6E87]', label: c.legendOpd },
              { color: 'bg-sky-600', label: c.legendDiag },
              { color: 'bg-amber-600', label: c.legendCritical },
              { color: 'bg-rose-600', label: c.legendEmergency },
              { color: 'bg-[#003B4D]', label: c.legendLift },
            ].map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-sm ${item.color}`} />
                <span>{item.label}</span>
              </span>
            ))}
          </div>

          <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
            {c.disclaimer}
          </p>
        </div>

        {/* Selected Room Details & Directions Panel */}
        <aside className="xl:col-span-4 space-y-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EEF5F8] text-[#003B4D] border border-[#CFE1E8] text-[10px] font-extrabold uppercase">
                  <Building2 className="w-3 h-3 text-[#0B6E87]" />
                  <span>{selectedZone?.floorCode}</span>
                </span>
                <span className="text-[11px] font-semibold text-slate-500">{selectedZone?.wing}</span>
              </div>
              <h3 className="text-lg font-extrabold text-[#002633]">{selectedZone?.name}</h3>
              {selectedZone?.description && (
                <p className="text-xs text-slate-600 leading-relaxed">
                  {selectedZone.description[lang] || selectedZone.description.en}
                </p>
              )}
            </div>

            {/* Step-by-Step Walking Path */}
            <div className="bg-[#F4F7FA] rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#003B4D]">
                  <Navigation className="w-4 h-4 text-[#0B6E87]" />
                  <span>{c.directionsTitle}</span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyDirections}
                  className="text-[11px] font-bold text-[#0B6E87] hover:text-[#003B4D] inline-flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" />
                  <span>{c.copyDirs}</span>
                </button>
              </div>
              <ol className="space-y-2.5">
                {directions.map((step, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed">
                    <span className="w-5 h-5 rounded-full bg-[#003B4D] text-white text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5">
                      {i + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Assigned Specialists */}
            <div className="space-y-2.5">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Stethoscope className="w-3.5 h-3.5 text-[#0B6E87]" />
                <span>{c.assignedDocs} ({doctorsForZone.length})</span>
              </h4>

              {doctorsForZone.length === 0 ? (
                <p className="text-xs text-slate-500 bg-slate-50 rounded-2xl border border-slate-200 p-3.5">
                  {c.noDocs}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {doctorsForZone.map((doc) => {
                    const isBusy = doc.duty_status === 'busy' || doc.status === 'busy';
                    const isOff = doc.duty_status === 'off_duty' || doc.status === 'off';
                    return (
                      <div key={doc.id} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-slate-900 truncate">{doc.name}</p>
                            <p className="text-[11px] text-[#0B6E87] font-semibold truncate">{doc.specialization}</p>
                            <p className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>{doc.shift_start || '09:00'} – {doc.shift_end || '17:00'}</span>
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase shrink-0 ${
                              isOff
                                ? 'bg-slate-200 text-slate-600'
                                : isBusy
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {isOff ? 'Off Duty' : isBusy ? 'Consulting' : 'In OPD'}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Link
                            to={`/book-appointment?doctor_id=${doc.id}&dept_id=${doc.department_id}`}
                            className="py-1.5 px-2.5 rounded-xl bg-[#003B4D] hover:bg-[#002633] text-white text-[11px] font-bold text-center inline-flex items-center justify-center gap-1"
                          >
                            <Calendar className="w-3 h-3" />
                            <span>{c.bookSlot}</span>
                          </Link>
                          <Link
                            to={`/patient?dept=${doc.department_id}&doctor=${doc.id}`}
                            className="py-1.5 px-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-bold text-center inline-flex items-center justify-center gap-1"
                          >
                            <UserCheck className="w-3 h-3 text-[#0B6E87]" />
                            <span>{c.walkIn}</span>
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
