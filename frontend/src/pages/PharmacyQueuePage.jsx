import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Pill,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import {
  cancelPharmacyToken,
  createPharmacyToken,
  fetchPharmacyDisplay,
  getMyPharmacyTokens,
  getMyPrescriptions,
  showToast,
} from '../api/client';
import { PharmacyDeskPanel } from '../components/PharmacyDeskPanel';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useQueueEvents } from '../hooks/useQueueEvents';

const COPY = {
  en: {
    badge: 'In-House Pharmacy',
    title: 'Live Pharmacy Queue',
    subtitle: 'Track ready-for-pickup prescription tokens with zero personal info shown on public screens.',
    livePush: 'Live Push',
    autoSync: 'Auto-Sync',
    offline: 'Offline',
    refresh: 'Refresh',
    manageCounter: 'Manage Counter',
    readyNow: 'Ready for Pickup',
    preparing: 'Preparing',
    waiting: 'Waiting',
    dispensed: 'Dispensed Today',
    emptyReady: 'No tokens currently waiting at the pickup window.',
    emptyPreparing: 'No prescriptions currently being packed.',
    emptyWaiting: 'No waiting tokens right now.',
    sendRxTitle: 'Send Prescription to Pharmacy',
    selectRx: 'Choose Prescription (Optional)',
    walkInSlip: 'Walk-in / Paper Prescription Slip',
    priority: 'Priority',
    issueBtn: 'Get Pharmacy Token',
    loginPrompt: 'Sign in as Patient to send your digital prescription straight to the Pharmacy Counter.',
    loginBtn: 'Patient OTP / Google Login',
    myTokens: 'My Pharmacy Tokens',
    cancel: 'Cancel',
    errorLoad: 'Unable to reach live pharmacy queue.',
    retry: 'Retry',
  },
  hi: {
    badge: 'अस्पताल फ़ार्मेसी',
    title: 'लाइव फ़ार्मेसी कतार',
    subtitle: 'दवाई लेने के लिए तैयार टोकन नंबर लाइव देखें (सार्वजनिक स्क्रीन पर कोई व्यक्तिगत जानकारी नहीं)।',
    livePush: 'लाइव पुश',
    autoSync: 'ऑटो-सिंक',
    offline: 'ऑफ़लाइन',
    refresh: 'रिफ़्रेश',
    manageCounter: 'काउंटर प्रबंधन',
    readyNow: 'दवाई लेने के लिए तैयार',
    preparing: 'पैकिंग जारी',
    waiting: 'प्रतीक्षा में',
    dispensed: 'आज वितरित',
    emptyReady: 'अभी कोई टोकन पिकअप के लिए तैयार नहीं है।',
    emptyPreparing: 'अभी कोई पर्चा पैक नहीं हो रहा।',
    emptyWaiting: 'कोई प्रतीक्षित टोकन नहीं।',
    sendRxTitle: 'प्रिस्क्रिप्शन फ़ार्मेसी भेजें',
    selectRx: 'प्रिस्क्रिप्शन चुनें (वैकल्पिक)',
    walkInSlip: 'वॉक-इन / कागज़ की पर्ची',
    priority: 'प्राथमिकता',
    issueBtn: 'फ़ार्मेसी टोकन लें',
    loginPrompt: 'अपना डिजिटल प्रिस्क्रिप्शन सीधे फ़ार्मेसी काउंटर भेजने के लिए पेशेंट लॉगिन करें।',
    loginBtn: 'पेशेंट OTP / Google लॉगिन',
    myTokens: 'मेरे फ़ार्मेसी टोकन',
    cancel: 'रद्द करें',
    errorLoad: 'लाइव फ़ार्मेसी कतार लोड नहीं हो सकी।',
    retry: 'पुनः प्रयास करें',
  },
  mr: {
    badge: 'रुग्णालय फार्मसी',
    title: 'लाइव्ह फार्मसी रांग',
    subtitle: 'औषधे घेण्यासाठी तयार टोकन क्रमांक थेट पहा (सार्वजनिक स्क्रीनवर कोणतीही वैयक्तिक माहिती नाही).',
    livePush: 'लाइव्ह पुश',
    autoSync: 'ऑटो-सिंक',
    offline: 'ऑफलाइन',
    refresh: 'रिफ्रेश',
    manageCounter: 'काउंटर व्यवस्थापन',
    readyNow: 'औषध घेण्यासाठी तयार',
    preparing: 'तयारी सुरू',
    waiting: 'प्रतीक्षेत',
    dispensed: 'आज वितरित',
    emptyReady: 'सध्या कोणतेही टोकन पिकअपसाठी तयार नाही.',
    emptyPreparing: 'सध्या कोणतीही चिठ्ठी पॅक होत नाही.',
    emptyWaiting: 'सध्या प्रतीक्षेत टोकन नाही.',
    sendRxTitle: 'प्रिस्क्रिप्शन फार्मसीकडे पाठवा',
    selectRx: 'प्रिस्क्रिप्शन निवडा (ऐच्छिक)',
    walkInSlip: 'वॉक-इन / कागदी चिठ्ठी',
    priority: 'प्राधान्य',
    issueBtn: 'फार्मसी टोकन घ्या',
    loginPrompt: 'तुमचे डिजिटल प्रिस्क्रिप्शन थेट फार्मसी काउंटरला पाठवण्यासाठी पेशंट लॉगिन करा.',
    loginBtn: 'पेशंट OTP / Google लॉगिन',
    myTokens: 'माझे फार्मसी टोकन',
    cancel: 'रद्द करा',
    errorLoad: 'लाइव्ह फार्मसी रांग लोड होऊ शकली नाही.',
    retry: 'पुन्हा प्रयत्न करा',
  },
};

export function PharmacyQueuePage() {
  const { lang } = useLanguage();
  const { isAuthenticated, user } = useAuth();
  const copy = COPY[lang] || COPY.en;
  const isPatient = isAuthenticated && user?.role === 'patient';
  const canManage = isAuthenticated && ['receptionist', 'admin'].includes(user?.role);

  const [display, setDisplay] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [myTokens, setMyTokens] = useState([]);
  const [myRxList, setMyRxList] = useState([]);
  const [selectedRxId, setSelectedRxId] = useState('');
  const [priority, setPriority] = useState('normal');
  const [submitting, setSubmitting] = useState(false);
  const [showManageModal, setShowManageModal] = useState(false);

  const loadBoard = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    const res = await fetchPharmacyDisplay();
    if (res.ok && res.data) {
      setDisplay(res.data);
      setErrorMsg('');
    } else {
      setErrorMsg(res.error || copy.errorLoad);
    }
    if (!silent) setLoading(false);
  }, [copy.errorLoad]);

  const loadPatientData = useCallback(async () => {
    if (!isPatient) return;
    try {
      const [toks, rxs] = await Promise.all([
        getMyPharmacyTokens(),
        getMyPrescriptions().catch(() => []),
      ]);
      setMyTokens(Array.isArray(toks) ? toks : []);
      setMyRxList(Array.isArray(rxs) ? rxs : []);
    } catch {
      // ignore quiet initial load error
    }
  }, [isPatient]);

  useEffect(() => { loadBoard(); }, [loadBoard]);
  useEffect(() => { loadPatientData(); }, [loadPatientData]);

  const streamState = useQueueEvents({
    onPharmacyUpdate: () => {
      loadBoard({ silent: true });
      if (isPatient) loadPatientData();
    },
    enabled: true,
  });

  useEffect(() => {
    const ms = streamState === 'connected' ? 15000 : 10000;
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadBoard({ silent: true });
    }, ms);
    return () => clearInterval(id);
  }, [streamState, loadBoard]);

  const handleIssue = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const created = await createPharmacyToken({
        prescription_id: selectedRxId ? Number(selectedRxId) : null,
        priority,
      });
      showToast(`Issued pharmacy token ${created.token_number}!`, 'success');
      setSelectedRxId('');
      await Promise.all([loadBoard({ silent: true }), loadPatientData()]);
    } catch {
      // global interceptor shows API error
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id) => {
    try {
      await cancelPharmacyToken(id);
      showToast('Pharmacy token cancelled.', 'success');
      await Promise.all([loadBoard({ silent: true }), loadPatientData()]);
    } catch {
      // global interceptor shows API error
    }
  };

  const badge = errorMsg
    ? { label: copy.offline, cls: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500' }
    : streamState === 'connected'
    ? { label: copy.livePush, cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', dot: 'bg-emerald-500' }
    : { label: copy.autoSync, cls: 'bg-sky-50 text-sky-800 border-sky-200', dot: 'bg-sky-500' };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center space-x-1.5 text-xs font-extrabold uppercase tracking-wider text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1 rounded-full">
              <Pill className="w-3.5 h-3.5" />
              <span>{copy.badge}</span>
            </span>
            <span className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold ${badge.cls}`}>
              <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
              <span>{badge.label}</span>
            </span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">{copy.title}</h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">{copy.subtitle}</p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={() => loadBoard()}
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
              <span>{copy.manageCounter}</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-2xl bg-rose-50 border border-rose-200 p-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2 text-rose-900 text-xs font-bold">
            <ShieldAlert className="w-4 h-4 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => loadBoard()} className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold">
            {copy.retry}
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200">
          <span className="text-[11px] font-bold uppercase text-emerald-700">{copy.readyNow}</span>
          <p className="text-3xl font-black text-emerald-900 mt-1">{display ? display.ready_count : '—'}</p>
        </div>
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200">
          <span className="text-[11px] font-bold uppercase text-amber-700">{copy.preparing}</span>
          <p className="text-3xl font-black text-amber-900 mt-1">{display ? display.preparing_count : '—'}</p>
        </div>
        <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200">
          <span className="text-[11px] font-bold uppercase text-sky-700">{copy.waiting}</span>
          <p className="text-3xl font-black text-sky-900 mt-1">{display ? display.waiting_count : '—'}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200">
          <span className="text-[11px] font-bold uppercase text-slate-500">{copy.dispensed}</span>
          <p className="text-3xl font-black text-slate-900 mt-1">{display ? display.dispensed_today_count : '—'}</p>
        </div>
      </div>

      {/* Public Live Board (Zero PHI) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-emerald-900 text-white rounded-3xl p-5 space-y-4">
          <div className="flex items-center space-x-2 text-emerald-200 text-xs font-extrabold uppercase tracking-wider">
            <CheckCircle2 className="w-4 h-4 text-emerald-300" />
            <span>{copy.readyNow}</span>
          </div>
          {!display || display.ready_now.length === 0 ? (
            <p className="text-xs text-emerald-100/80 py-6">{copy.emptyReady}</p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {display.ready_now.map((tok) => (
                <div key={tok.token_number} className="rounded-2xl bg-white text-emerald-950 p-3 text-center shadow-sm">
                  <div className="font-mono font-black text-2xl">{tok.token_number}</div>
                  <div className="text-[11px] font-bold text-emerald-700">{tok.counter_number}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center space-x-2 text-amber-800 text-xs font-extrabold uppercase tracking-wider">
            <Sparkles className="w-4 h-4 text-amber-500" />
            <span>{copy.preparing}</span>
          </div>
          {!display || display.preparing.length === 0 ? (
            <p className="text-xs text-slate-500 py-6">{copy.emptyPreparing}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {display.preparing.map((tok) => (
                <div key={tok.token_number} className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-center">
                  <div className="font-mono font-black text-base text-amber-950">{tok.token_number}</div>
                  <div className="text-[10px] font-bold text-amber-800">{tok.counter_number}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center space-x-2 text-sky-800 text-xs font-extrabold uppercase tracking-wider">
            <Clock className="w-4 h-4 text-sky-600" />
            <span>{copy.waiting}</span>
          </div>
          {!display || display.waiting.length === 0 ? (
            <p className="text-xs text-slate-500 py-6">{copy.emptyWaiting}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {display.waiting.map((tok) => (
                <div key={tok.token_number} className="px-3 py-2 rounded-xl bg-sky-50 border border-sky-200 text-center">
                  <div className="font-mono font-black text-base text-sky-950">{tok.token_number}</div>
                  <div className="text-[10px] font-bold text-sky-700">{tok.priority !== 'normal' ? tok.priority.toUpperCase() : tok.counter_number}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Patient Submit Prescription Card */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
        <h2 className="text-base font-black text-slate-900">{copy.sendRxTitle}</h2>
        {isPatient ? (
          <form onSubmit={handleIssue} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-6">
              <label htmlFor="pharmacy-rx-select" className="block text-[11px] font-bold text-slate-700 mb-1">
                {copy.selectRx}
              </label>
              <select
                id="pharmacy-rx-select"
                name="pharmacy_rx"
                value={selectedRxId}
                onChange={(e) => setSelectedRxId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
              >
                <option value="">{copy.walkInSlip}</option>
                {myRxList.map((rx) => (
                  <option key={rx.id} value={rx.id}>
                    {rx.prescription_number || `RX-${rx.id}`} — {rx.diagnosis} ({rx.medicines?.length || 0} meds)
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <label htmlFor="pharmacy-priority" className="block text-[11px] font-bold text-slate-700 mb-1">
                {copy.priority}
              </label>
              <select
                id="pharmacy-priority"
                name="pharmacy_priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
              >
                <option value="normal">Normal</option>
                <option value="senior">Senior Citizen (Fast Track)</option>
                <option value="urgent">Urgent Post-ER</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-extrabold text-xs transition"
              >
                {submitting ? 'Issuing…' : copy.issueBtn}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <p className="text-xs font-semibold text-slate-700">{copy.loginPrompt}</p>
            <Link
              to={`/login?${isAuthenticated ? 'switch=1&required=patient&' : ''}next=${encodeURIComponent('/pharmacy')}`}
              className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              {copy.loginBtn}
            </Link>
          </div>
        )}

        {isPatient && myTokens.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">{copy.myTokens}</h3>
            <div className="space-y-2">
              {myTokens.map((tok) => (
                <div key={tok.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-black text-sm text-slate-900">{tok.token_number}</span>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-[10px] font-bold uppercase text-slate-700">
                      {tok.status}
                    </span>
                    <span className="text-slate-600">{tok.counter_number}</span>
                    {tok.prescription_number && (
                      <span className="font-mono text-[11px] text-teal-800">{tok.prescription_number}</span>
                    )}
                  </div>
                  {tok.status === 'waiting' && (
                    <button
                      type="button"
                      onClick={() => handleCancel(tok.id)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 font-bold text-[11px]"
                    >
                      {copy.cancel}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {canManage && showManageModal && (
        <div role="dialog" aria-modal="true" aria-label="Manage Pharmacy Counter" className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-slate-50 rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <h2 className="text-base font-black text-slate-900">{copy.manageCounter}</h2>
              <button
                type="button"
                aria-label="Close pharmacy modal"
                onClick={() => setShowManageModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <PharmacyDeskPanel onUpdated={() => loadBoard({ silent: true })} />
          </div>
        </div>
      )}
    </div>
  );
}
