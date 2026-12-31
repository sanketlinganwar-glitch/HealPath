import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BedDouble,
  Clock,
  Info,
  MapPin,
  PhoneCall,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Wind,
  X,
} from 'lucide-react';
import { fetchHospitalBeds } from '../api/client';
import { BedsManagementPanel } from '../components/BedsManagementPanel';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useQueueEvents } from '../hooks/useQueueEvents';

const COPY = {
  en: {
    badge: 'Live IPD Capacity',
    title: 'IPD Bed & ICU Availability',
    subtitle: 'Non-PII ward-level bed, ICU, ventilator, and oxygen availability across Sanjeevan Multispecialty Hospital, Yavatmal.',
    livePush: 'Live Push',
    autoSync: 'Auto-Sync',
    offline: 'Offline',
    refresh: 'Refresh',
    manageBtn: 'Manage Beds',
    baselineTitle: 'Initial ward capacities configured',
    baselineBody: 'Live occupancy counts will appear here once the Reception / Nursing Desk records admissions or updates. Call Emergency Desk for urgent ICU bed confirmation.',
    kpiTotal: 'Total Beds',
    kpiAvailable: 'Available Now',
    kpiOccupied: 'Occupied',
    kpiIcu: 'ICU / CCU / NICU',
    kpiVents: 'Ventilators Free',
    kpiOxygen: 'Oxygen Beds Free',
    filterAll: 'All Wards',
    filterCritical: 'ICU / Critical',
    filterEmergency: 'Emergency',
    filterGeneral: 'General',
    filterSemiPrivate: 'Semi-Private',
    filterPrivate: 'Private',
    allFloors: 'All Floors',
    groundFloor: 'Ground Floor',
    floorPrefix: 'Floor',
    free: 'Free',
    occupied: 'Occupied',
    reserved: 'Reserved',
    maintenance: 'Maint.',
    oxygen: 'O₂ Beds',
    vents: 'Ventilators',
    locate: 'Locate on Map',
    baselineTag: 'Baseline',
    updatedLabel: 'Updated',
    empty: 'No wards match the selected filter.',
    errorTitle: 'Unable to reach live bed availability service',
    retry: 'Retry',
    emergencyHead: 'Need an urgent ICU or Trauma Bed?',
    emergencyBody: 'Please call our 24/7 Emergency & Trauma Desk before transfer so our team can confirm and hold clinical readiness.',
    disclaimer: 'Public counts exclude all patient identities for privacy. Figures reflect the latest desk update.',
  },
  hi: {
    badge: 'लाइव आईपीडी क्षमता',
    title: 'आईपीडी बेड और आईसीयू उपलब्धता',
    subtitle: 'संजीवन मल्टीस्पेशालिटी हॉस्पिटल, यवतमाल में वार्ड-स्तरीय बेड, आईसीयू, वेंटिलेटर और ऑक्सीजन बेड की जानकारी।',
    livePush: 'लाइव पुश',
    autoSync: 'ऑटो-सिंक',
    offline: 'ऑफ़लाइन',
    refresh: 'रिफ़्रेश',
    manageBtn: 'बेड प्रबंधित करें',
    baselineTitle: 'प्रारंभिक वार्ड क्षमता सेट है',
    baselineBody: 'रिसेप्शन / नर्सिंग डेस्क द्वारा अपडेट करने पर लाइव भर्ती संख्या दिखेगी। आपातकालीन आईसीयू बेड के लिए कृपया कॉल करें।',
    kpiTotal: 'कुल बेड',
    kpiAvailable: 'उपलब्ध बेड',
    kpiOccupied: 'भर्ती',
    kpiIcu: 'आईसीयू / सीसीयू / एनआईसीयू',
    kpiVents: 'वेंटिलेटर उपलब्ध',
    kpiOxygen: 'ऑक्सीजन बेड उपलब्ध',
    filterAll: 'सभी वार्ड',
    filterCritical: 'आईसीयू / क्रिटिकल',
    filterEmergency: 'इमरजेंसी',
    filterGeneral: 'जनरल',
    filterSemiPrivate: 'सेमी-प्राइवेट',
    filterPrivate: 'प्राइवेट',
    allFloors: 'सभी मंजिलें',
    groundFloor: 'भूतल',
    floorPrefix: 'मंजिल',
    free: 'खाली',
    occupied: 'भर्ती',
    reserved: 'आरक्षित',
    maintenance: 'मरम्मत',
    oxygen: 'O₂ बेड',
    vents: 'वेंटिलेटर',
    locate: 'नक्शे पर देखें',
    baselineTag: 'प्रारंभिक',
    updatedLabel: 'अपडेट',
    empty: 'चुने हुए फ़िल्टर के लिए कोई वार्ड नहीं मिला।',
    errorTitle: 'लाइव बेड सेवा से संपर्क नहीं हो पाया',
    retry: 'पुनः प्रयास करें',
    emergencyHead: 'तुरंत आईसीयू या ट्रॉमा बेड चाहिए?',
    emergencyBody: 'कृपया अस्पताल आने से पहले 24/7 इमरजेंसी डेस्क पर कॉल कर पुष्टि करें।',
    disclaimer: 'गोपनीयता के लिए यहाँ किसी भी रोगी का नाम या विवरण नहीं दिखाया जाता।',
  },
  mr: {
    badge: 'लाइव्ह आयपीडी क्षमता',
    title: 'आयपीडी बेड व आयसीयू उपलब्धता',
    subtitle: 'संजीवन मल्टीस्पेशालिटी हॉस्पिटल, यवतमाळ येथील वॉर्डनिहाय बेड, आयसीयू, व्हेंटिलेटर व ऑक्सिजन बेडची माहिती.',
    livePush: 'लाइव्ह पुश',
    autoSync: 'ऑटो-सिंक',
    offline: 'ऑफलाइन',
    refresh: 'रिफ्रेश',
    manageBtn: 'बेड व्यवस्थापित करा',
    baselineTitle: 'प्राथमिक वॉर्ड क्षमता निश्चित आहे',
    baselineBody: 'रिसेप्शन / नर्सिंग डेस्कने अपडेट केल्यानंतर थेट संख्या दिसेल. तातडीच्या आयसीयू बेडसाठी कृपया कॉल करा.',
    kpiTotal: 'एकूण बेड',
    kpiAvailable: 'उपलब्ध बेड',
    kpiOccupied: 'दाखल',
    kpiIcu: 'आयसीयू / सीसीयू / एनआयसीयू',
    kpiVents: 'व्हेंटिलेटर उपलब्ध',
    kpiOxygen: 'ऑक्सिजन बेड उपलब्ध',
    filterAll: 'सर्व वॉर्ड',
    filterCritical: 'आयसीयू / क्रिटिकल',
    filterEmergency: 'आपत्कालीन',
    filterGeneral: 'जनरल',
    filterSemiPrivate: 'सेमी-प्रायव्हेट',
    filterPrivate: 'प्रायव्हेट',
    allFloors: 'सर्व मजले',
    groundFloor: 'तळमजला',
    floorPrefix: 'मजला',
    free: 'उपलब्ध',
    occupied: 'दाखल',
    reserved: 'राखीव',
    maintenance: 'देखभाल',
    oxygen: 'O₂ बेड',
    vents: 'व्हेंटिलेटर',
    locate: 'नकाशावर पहा',
    baselineTag: 'प्राथमिक',
    updatedLabel: 'अपडेट',
    empty: 'निवडलेल्या फिल्टरसाठी कोणतेही वॉर्ड सापडले नाहीत.',
    errorTitle: 'लाइव्ह बेड सेवेशी संपर्क होऊ शकला नाही',
    retry: 'पुन्हा प्रयत्न करा',
    emergencyHead: 'तातडीने आयसीयू किंवा ट्रॉमा बेड हवा आहे का?',
    emergencyBody: 'कृपया येण्यापूर्वी 24/7 आपत्कालीन डेस्कवर कॉल करून खात्री करा.',
    disclaimer: 'गोपनीयतेसाठी येथे कोणत्याही रुग्णाची वैयक्तिक माहिती दाखवली जात नाही.',
  },
};

const TYPE_STYLE = {
  emergency: 'bg-rose-50 text-rose-800 border-rose-200',
  icu: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  ccu: 'bg-sky-50 text-sky-800 border-sky-200',
  nicu: 'bg-purple-50 text-purple-800 border-purple-200',
  semi_private: 'bg-teal-50 text-teal-800 border-teal-200',
  private: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  general: 'bg-slate-100 text-slate-700 border-slate-200',
};

const formatUpdated = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
};

export function BedAvailabilityPage() {
  const { lang } = useLanguage();
  const { user, isAuthenticated } = useAuth();
  const copy = COPY[lang] || COPY.en;
  const canManage = isAuthenticated && ['receptionist', 'admin'].includes(user?.role);

  const [bundle, setBundle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'critical' | 'emergency' | 'general' | 'semi_private' | 'private'
  const [floorFilter, setFloorFilter] = useState('all');
  const [showManageModal, setShowManageModal] = useState(false);

  const loadBeds = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    const res = await fetchHospitalBeds();
    if (res.ok && res.data) {
      setBundle(res.data);
      setErrorMsg('');
    } else {
      setErrorMsg(res.error || copy.errorTitle);
    }
    if (!silent) setLoading(false);
  }, [copy.errorTitle]);

  useEffect(() => {
    loadBeds();
  }, [loadBeds]);

  const streamState = useQueueEvents({
    onBedsUpdate: () => loadBeds({ silent: true }),
    enabled: true,
  });

  // 15s reconciliation when SSE live, 10s fallback polling when disconnected
  useEffect(() => {
    const intervalMs = streamState === 'connected' ? 15000 : 10000;
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadBeds({ silent: true });
    }, intervalMs);
    return () => clearInterval(id);
  }, [streamState, loadBeds]);

  const summary = bundle?.summary;
  const allWards = bundle?.wards || [];
  const filteredWards = allWards.filter((w) => {
    if (typeFilter === 'critical' && !['icu', 'ccu', 'nicu'].includes(w.ward_type)) return false;
    if (typeFilter !== 'all' && typeFilter !== 'critical' && w.ward_type !== typeFilter) return false;
    if (floorFilter !== 'all' && Number(w.floor_level) !== Number(floorFilter)) return false;
    return true;
  });

  const statusBadge = errorMsg
    ? { label: copy.offline, cls: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500' }
    : streamState === 'connected'
    ? { label: copy.livePush, cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', dot: 'bg-emerald-500' }
    : { label: copy.autoSync, cls: 'bg-sky-50 text-sky-800 border-sky-200', dot: 'bg-sky-500' };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center space-x-1.5 text-xs font-extrabold uppercase tracking-wider text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1 rounded-full">
              <BedDouble className="w-3.5 h-3.5" />
              <span>{copy.badge}</span>
            </span>
            <span className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold ${statusBadge.cls}`}>
              <span className={`w-2 h-2 rounded-full ${statusBadge.dot}`} />
              <span>{statusBadge.label}</span>
            </span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">{copy.title}</h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">{copy.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => loadBeds()}
            className="inline-flex items-center space-x-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold text-xs shadow-sm transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{copy.refresh}</span>
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowManageModal(true)}
              className="inline-flex items-center space-x-1.5 px-4 py-2.5 rounded-xl bg-[#003B4D] hover:bg-[#002633] text-white font-bold text-xs shadow-sm transition"
            >
              <Settings2 className="w-3.5 h-3.5 text-[#FDB931]" />
              <span>{copy.manageBtn}</span>
            </button>
          )}
        </div>
      </div>

      {/* Baseline Honesty Notice */}
      {bundle && !bundle.has_desk_update && (
        <div className="rounded-2xl bg-sky-50 border border-sky-200 px-4 py-3 flex items-start space-x-3 text-xs text-sky-950">
          <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-extrabold">{copy.baselineTitle}</p>
            <p className="text-sky-800 mt-0.5">{copy.baselineBody}</p>
          </div>
        </div>
      )}

      {/* Honest Error State */}
      {errorMsg && (
        <div role="alert" className="rounded-2xl bg-rose-50 border border-rose-200 p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5 text-rose-900">
            <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
            <div>
              <p className="text-sm font-extrabold">{copy.errorTitle}</p>
              <p className="text-xs text-rose-700">{errorMsg}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadBeds()}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition"
          >
            {copy.retry}
          </button>
        </div>
      )}

      {/* KPI Strip */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{copy.kpiTotal}</span>
            <p className="text-2xl font-black text-slate-900 mt-1">{summary.total_beds}</p>
          </div>
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 shadow-sm">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">{copy.kpiAvailable}</span>
            <p className="text-2xl font-black text-emerald-900 mt-1">{summary.available_beds}</p>
          </div>
          <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 shadow-sm">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-700">{copy.kpiOccupied}</span>
            <p className="text-2xl font-black text-sky-900 mt-1">{summary.occupied_beds}</p>
          </div>
          <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 shadow-sm">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">{copy.kpiIcu}</span>
            <p className="text-2xl font-black text-indigo-900 mt-1">
              {summary.icu_available}<span className="text-sm font-bold text-indigo-600">/{summary.icu_total}</span>
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-teal-50 border border-teal-200 shadow-sm">
            <span className="text-[11px] font-bold uppercase tracking-wider text-teal-700">{copy.kpiVents}</span>
            <p className="text-2xl font-black text-teal-900 mt-1">
              {summary.ventilators_available}<span className="text-sm font-bold text-teal-600">/{summary.ventilators_total}</span>
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-cyan-50 border border-cyan-200 shadow-sm">
            <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-800">{copy.kpiOxygen}</span>
            <p className="text-2xl font-black text-cyan-950 mt-1">
              {summary.oxygen_beds_available}<span className="text-sm font-bold text-cyan-700">/{summary.oxygen_beds_total}</span>
            </p>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          {[
            ['all', copy.filterAll],
            ['critical', copy.filterCritical],
            ['emergency', copy.filterEmergency],
            ['general', copy.filterGeneral],
            ['semi_private', copy.filterSemiPrivate],
            ['private', copy.filterPrivate],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTypeFilter(key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
                typeFilter === key
                  ? 'bg-[#007C9E] text-white border-[#007C9E] shadow-sm'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          id="beds-floor-filter"
          name="beds_floor_filter"
          aria-label="Filter by floor"
          value={floorFilter}
          onChange={(e) => setFloorFilter(e.target.value)}
          className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-slate-700 focus:ring-2 focus:ring-[#007C9E] focus:outline-none shrink-0"
        >
          <option value="all">{copy.allFloors}</option>
          <option value="0">{copy.groundFloor}</option>
          <option value="1">{copy.floorPrefix} 1</option>
          <option value="2">{copy.floorPrefix} 2</option>
          <option value="3">{copy.floorPrefix} 3</option>
          <option value="4">{copy.floorPrefix} 4</option>
        </select>
      </div>

      {/* Ward Grid */}
      {loading && allWards.length === 0 ? (
        <div className="py-16 flex flex-col items-center space-y-3 text-slate-500 text-sm">
          <Activity className="w-7 h-7 animate-spin text-[#007C9E]" />
          <span>Loading live ward capacities…</span>
        </div>
      ) : filteredWards.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          {copy.empty}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredWards.map((w) => {
            const total = Math.max(1, w.total_beds);
            const occPct = (w.occupied_beds / total) * 100;
            const resPct = (w.reserved_beds / total) * 100;
            const mntPct = (w.maintenance_beds / total) * 100;
            const freePct = (w.available_beds / total) * 100;
            const typeCls = TYPE_STYLE[w.ward_type] || TYPE_STYLE.general;
            const isFull = w.available_beds === 0;

            return (
              <div
                key={w.id}
                className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold uppercase ${typeCls}`}>
                          {w.ward_type.replace('_', ' ')}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold">
                          {w.floor_level === 0 ? copy.groundFloor : `${copy.floorPrefix} ${w.floor_level}`}
                        </span>
                        {w.is_baseline && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                            {copy.baselineTag}
                          </span>
                        )}
                      </div>
                      <h2 className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">
                        {w.ward_name}
                      </h2>
                      <p className="text-xs text-slate-500">{w.wing}</p>
                    </div>

                    <div className={`px-3 py-2 rounded-xl border text-center shrink-0 min-w-[78px] ${
                      isFull
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    }`}>
                      <div className="text-2xl font-black leading-none">{w.available_beds}</div>
                      <div className="text-[10px] font-bold uppercase mt-1">{copy.free} / {w.total_beds}</div>
                    </div>
                  </div>

                  {/* Proportional Capacity Bar */}
                  <div className="space-y-1.5">
                    <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden flex" aria-label={`${w.available_beds} of ${w.total_beds} beds free`}>
                      {freePct > 0 && <div className="bg-emerald-500 h-full" style={{ width: `${freePct}%` }} />}
                      {occPct > 0 && <div className="bg-sky-600 h-full" style={{ width: `${occPct}%` }} />}
                      {resPct > 0 && <div className="bg-amber-400 h-full" style={{ width: `${resPct}%` }} />}
                      {mntPct > 0 && <div className="bg-slate-400 h-full" style={{ width: `${mntPct}%` }} />}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-600">
                      <span className="inline-flex items-center space-x-1">
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        <span>{copy.free}: {w.available_beds}</span>
                      </span>
                      <span className="inline-flex items-center space-x-1">
                        <span className="w-2 h-2 rounded-full bg-sky-600" />
                        <span>{copy.occupied}: {w.occupied_beds}</span>
                      </span>
                      <span className="inline-flex items-center space-x-1">
                        <span className="w-2 h-2 rounded-full bg-amber-400" />
                        <span>{copy.reserved}: {w.reserved_beds}</span>
                      </span>
                      <span className="inline-flex items-center space-x-1">
                        <span className="w-2 h-2 rounded-full bg-slate-400" />
                        <span>{copy.maintenance}: {w.maintenance_beds}</span>
                      </span>
                    </div>
                  </div>

                  {/* Equipment Badges */}
                  <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                    {w.oxygen_beds_total > 0 && (
                      <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-cyan-50 border border-cyan-200 text-cyan-900">
                        <Wind className="w-3.5 h-3.5 text-cyan-700" />
                        <span>{copy.oxygen}: {w.oxygen_beds_available}/{w.oxygen_beds_total}</span>
                      </span>
                    )}
                    {w.ventilators_total > 0 && (
                      <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900">
                        <Activity className="w-3.5 h-3.5 text-indigo-700" />
                        <span>{copy.vents}: {w.ventilators_available}/{w.ventilators_total}</span>
                      </span>
                    )}
                  </div>

                  {w.note && (
                    <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                      {w.note}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-[11px]">
                  <span className="inline-flex items-center space-x-1 text-slate-500 font-medium">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{w.is_baseline ? copy.baselineTag : `${copy.updatedLabel}: ${formatUpdated(w.updated_at)}`}</span>
                  </span>
                  <Link
                    to="/floor-map"
                    className="inline-flex items-center space-x-1 text-[#007C9E] hover:text-[#005C78] font-bold"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{copy.locate}</span>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Emergency Assistance Footer Banner */}
      <div className="rounded-2xl bg-[#003344] text-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-black text-white">{copy.emergencyHead}</h3>
          <p className="text-xs text-slate-200 max-w-xl">{copy.emergencyBody}</p>
        </div>
        <a
          href="tel:+919552625262"
          className="inline-flex items-center justify-center space-x-2 px-5 py-3 rounded-xl bg-[#FDB931] hover:bg-[#F5A60A] text-[#0F2A33] font-extrabold text-sm shadow-md transition shrink-0 whitespace-nowrap"
        >
          <PhoneCall className="w-4 h-4" />
          <span>+91 95526 25262</span>
        </a>
      </div>

      <p className="text-[11px] text-slate-500 text-center">{copy.disclaimer}</p>

      {/* Staff Management Modal */}
      {canManage && showManageModal && (
        <div role="dialog" aria-modal="true" aria-label="Manage IPD Beds" className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-slate-50 rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <h2 className="text-base font-black text-slate-900">{copy.manageBtn}</h2>
              <button
                type="button"
                aria-label="Close manage beds modal"
                onClick={() => setShowManageModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <BedsManagementPanel onUpdated={() => loadBeds({ silent: true })} />
          </div>
        </div>
      )}
    </div>
  );
}
