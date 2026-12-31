import React, { useCallback, useEffect, useState } from 'react';
import {
  Ambulance,
  CheckCircle2,
  PhoneCall,
  RefreshCw,
  Settings2,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  fetchAmbulanceFleet,
  requestAmbulanceDispatch,
  showToast,
  trackAmbulanceDispatch,
} from '../api/client';
import { AmbulanceDeskPanel } from '../components/AmbulanceDeskPanel';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useQueueEvents } from '../hooks/useQueueEvents';

const COPY = {
  en: {
    badge: '24/7 Emergency Transport',
    title: 'Smart Ambulance Dispatch',
    subtitle: 'Check hospital fleet availability (BLS / ALS / ICU-on-Wheels) and request emergency pickup in Yavatmal.',
    callAlert: 'Life-threatening emergency? Call 108 / 112 / +91 95526 25262 immediately. This form supplements emergency phone calls.',
    livePush: 'Live Push',
    autoSync: 'Auto-Sync',
    manageBtn: 'Dispatch Desk',
    fleetTitle: 'Live Ambulance Fleet',
    formTitle: 'Request Ambulance Pickup',
    nameLabel: 'Caller Name',
    phoneLabel: 'Contact Phone',
    addressLabel: 'Pickup Address',
    landmarkLabel: 'Nearest Landmark (Optional)',
    emergencyLabel: 'Emergency Type',
    severityLabel: 'Urgency',
    typeLabel: 'Ambulance Unit Needed',
    submitBtn: 'Request Emergency Ambulance',
    trackTitle: 'Track Existing Request',
    trackBtn: 'Check Status',
    noGpsNote: 'Statuses & ETAs are updated directly by our Emergency Desk (no simulated GPS coordinates).',
  },
  hi: {
    badge: '24/7 आपातकालीन एम्बुलेंस',
    title: 'स्मार्ट एम्बुलेंस डिस्पैच',
    subtitle: 'अस्पताल एम्बुलेंस उपलब्धता (BLS / ALS / ICU) देखें और यवतमाल में आपातकालीन पिकअप अनुरोध करें।',
    callAlert: 'गंभीर आपात स्थिति में तुरंत 108 / 112 / +91 95526 25262 पर कॉल करें। यह फॉर्म फोन कॉल का पूरक है।',
    livePush: 'लाइव पुश',
    autoSync: 'ऑटो-सिंक',
    manageBtn: 'डिस्पैच डेस्क',
    fleetTitle: 'उपलब्ध एम्बुलेंस बेड़ा',
    formTitle: 'एम्बुलेंस अनुरोध दर्ज करें',
    nameLabel: 'कॉलर का नाम',
    phoneLabel: 'संपर्क नंबर',
    addressLabel: 'पिकअप पता',
    landmarkLabel: 'पास का स्थान (वैकल्पिक)',
    emergencyLabel: 'आपात प्रकार',
    severityLabel: 'गंभीरता',
    typeLabel: 'आवश्यक एम्बुलेंस प्रकार',
    submitBtn: 'एम्बुलेंस अनुरोध भेजें',
    trackTitle: 'मौजूदा अनुरोध ट्रैक करें',
    trackBtn: 'स्थिति जांचें',
    noGpsNote: 'स्थिति और ETA सीधे इमरजेंसी डेस्क द्वारा अपडेट किए जाते हैं।',
  },
  mr: {
    badge: '24/7 आपत्कालीन रुग्णवाहिका',
    title: 'स्मार्ट रुग्णवाहिका डिस्पॅच',
    subtitle: 'रुग्णवाहिका उपलब्धता (BLS / ALS / ICU) पहा आणि यवतमाळमध्ये आपत्कालीन पिकअपची विनंती करा.',
    callAlert: 'गंभीर आपत्कालीन परिस्थितीत त्वरित 108 / 112 / +91 95526 25262 वर कॉल करा.',
    livePush: 'लाइव्ह पुश',
    autoSync: 'ऑटो-सिंक',
    manageBtn: 'डिस्पॅच डेस्क',
    fleetTitle: 'उपलब्ध रुग्णवाहिका',
    formTitle: 'रुग्णवाहिका विनंती नोंदवा',
    nameLabel: 'कॉलरचे नाव',
    phoneLabel: 'संपर्क क्रमांक',
    addressLabel: 'पिकअप पत्ता',
    landmarkLabel: 'जवळचे ठिकाण (ऐच्छिक)',
    emergencyLabel: 'आपत्कालीन प्रकार',
    severityLabel: 'तातडीची पातळी',
    typeLabel: 'आवश्यक रुग्णवाहिका प्रकार',
    submitBtn: 'रुग्णवाहिका विनंती पाठवा',
    trackTitle: 'चालू विनंती ट्रॅक करा',
    trackBtn: 'स्थिती पहा',
    noGpsNote: 'स्थिती आणि ETA थेट आपत्कालीन डेस्कद्वारे अपडेट केले जातात.',
  },
};

const FLEET_CLS = {
  available: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  on_duty: 'bg-amber-50 text-amber-800 border-amber-200',
  maintenance: 'bg-slate-100 text-slate-600 border-slate-300',
};

const STEPS = ['requested', 'dispatched', 'arrived_pickup', 'en_route_hospital', 'completed'];

export function AmbulanceDispatchPage() {
  const { lang } = useLanguage();
  const { isAuthenticated, user } = useAuth();
  const copy = COPY[lang] || COPY.en;
  const canManage = isAuthenticated && ['receptionist', 'admin'].includes(user?.role);

  const [fleet, setFleet] = useState([]);
  const [loadingFleet, setLoadingFleet] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showDeskModal, setShowDeskModal] = useState(false);

  const [form, setForm] = useState({
    caller_name: '',
    caller_phone: '',
    pickup_address: '',
    landmark: '',
    emergency_type: 'cardiac',
    severity: 'critical',
    ambulance_type_requested: 'als',
  });

  const [activeTrack, setActiveTrack] = useState(null);
  const [activeToken, setActiveToken] = useState('');
  const [trackCodeInput, setTrackCodeInput] = useState('');
  const [trackTokenInput, setTrackTokenInput] = useState('');
  const [trackErr, setTrackErr] = useState('');

  const loadFleet = useCallback(async () => {
    const res = await fetchAmbulanceFleet();
    if (res.ok) setFleet(res.data);
    setLoadingFleet(false);
  }, []);

  const refreshTrack = useCallback(async (code, tok) => {
    if (!code || !tok) return;
    const res = await trackAmbulanceDispatch(code, tok);
    if (res.ok) {
      setActiveTrack(res.data);
      setTrackErr('');
    } else {
      setTrackErr(res.error || 'Could not locate dispatch request.');
    }
  }, []);

  useEffect(() => { loadFleet(); }, [loadFleet]);

  const streamState = useQueueEvents({
    onAmbulanceUpdate: () => {
      loadFleet();
      if (activeTrack?.dispatch_code && activeToken) {
        refreshTrack(activeTrack.dispatch_code, activeToken);
      }
    },
    enabled: true,
  });

  const handleRequest = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const created = await requestAmbulanceDispatch({
        caller_name: form.caller_name.trim(),
        caller_phone: form.caller_phone.trim(),
        pickup_address: form.pickup_address.trim(),
        landmark: form.landmark.trim() || null,
        emergency_type: form.emergency_type,
        severity: form.severity,
        ambulance_type_requested: form.ambulance_type_requested,
      });
      setActiveTrack(created);
      setActiveToken(created.tracking_token);
      setTrackCodeInput(created.dispatch_code);
      setTrackTokenInput(created.tracking_token);
      setForm({
        caller_name: '',
        caller_phone: '',
        pickup_address: '',
        landmark: '',
        emergency_type: 'cardiac',
        severity: 'critical',
        ambulance_type_requested: 'als',
      });
      showToast(`Emergency request ${created.dispatch_code} received!`, 'success');
      loadFleet();
    } catch {
      // global interceptor surfaces API error
    } finally {
      setSubmitting(false);
    }
  };

  const handleTrackSubmit = (e) => {
    e.preventDefault();
    setActiveToken(trackTokenInput.trim());
    refreshTrack(trackCodeInput.trim(), trackTokenInput.trim());
  };

  const stepIdx = activeTrack ? STEPS.indexOf(activeTrack.status) : -1;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      {/* Critical Call First Ribbon */}
      <div className="rounded-2xl bg-rose-700 text-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md">
        <div className="flex items-start space-x-3">
          <ShieldAlert className="w-6 h-6 text-[#FDB931] shrink-0 mt-0.5" />
          <p className="text-xs sm:text-sm font-bold leading-snug">{copy.callAlert}</p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <a href="tel:108" className="px-3.5 py-2 rounded-xl bg-white text-rose-800 font-black text-xs whitespace-nowrap">
            Call 108
          </a>
          <a href="tel:+919552625262" className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-[#FDB931] text-[#0F2A33] font-black text-xs whitespace-nowrap">
            <PhoneCall className="w-3.5 h-3.5" />
            <span>+91 95526 25262</span>
          </a>
        </div>
      </div>

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center space-x-1.5 text-xs font-extrabold uppercase tracking-wider text-rose-800 bg-rose-50 border border-rose-200 px-3 py-1 rounded-full">
              <Ambulance className="w-3.5 h-3.5" />
              <span>{copy.badge}</span>
            </span>
            <span className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold ${
              streamState === 'connected' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-sky-50 text-sky-800 border-sky-200'
            }`}>
              <span className={`w-2 h-2 rounded-full ${streamState === 'connected' ? 'bg-emerald-500' : 'bg-sky-500'}`} />
              <span>{streamState === 'connected' ? copy.livePush : copy.autoSync}</span>
            </span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">{copy.title}</h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">{copy.subtitle}</p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={loadFleet}
            className="inline-flex items-center space-x-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold text-xs shadow-sm transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingFleet ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowDeskModal(true)}
              className="inline-flex items-center space-x-1.5 px-4 py-2.5 rounded-xl bg-[#003B4D] hover:bg-[#002633] text-white font-bold text-xs shadow-sm transition"
            >
              <Settings2 className="w-3.5 h-3.5 text-[#FDB931]" />
              <span>{copy.manageBtn}</span>
            </button>
          )}
        </div>
      </div>

      {/* Public Fleet Cards */}
      <div className="space-y-2.5">
        <h2 className="text-sm font-black uppercase tracking-wider text-slate-700">{copy.fleetTitle}</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {fleet.map((u) => (
            <div key={u.id} className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-black text-base text-slate-900">{u.vehicle_code}</span>
                <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${FLEET_CLS[u.status] || FLEET_CLS.available}`}>
                  {u.status.replace('_', ' ')}
                </span>
              </div>
              <div className="text-xs font-extrabold text-teal-800 uppercase">{u.vehicle_type} Ambulance &bull; {u.registration_number}</div>
              <p className="text-[11px] text-slate-600">{u.equipment_summary}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Active Dispatch Status Card */}
      {activeTrack && (
        <div role="status" className="rounded-3xl bg-emerald-50 border-2 border-emerald-300 p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center space-x-2 text-emerald-950 font-black text-base">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>Dispatch: <span className="font-mono">{activeTrack.dispatch_code}</span></span>
              </div>
              <p className="text-xs text-emerald-800 mt-0.5">
                Status: <strong className="uppercase">{activeTrack.status.replace(/_/g, ' ')}</strong>
                {activeTrack.assigned_vehicle_code ? ` • Unit ${activeTrack.assigned_vehicle_code}` : ''}
                {activeTrack.eta_minutes ? ` • Desk ETA: ~${activeTrack.eta_minutes} min` : ''}
              </p>
              {activeToken && (
                <p className="text-[11px] text-slate-700 font-mono mt-1">
                  Tracking Token (save privately): {activeToken}
                </p>
              )}
              {activeTrack.desk_notes && (
                <p className="text-xs text-emerald-950 font-semibold mt-1">Desk Note: {activeTrack.desk_notes}</p>
              )}
            </div>
          </div>

          {activeTrack.status !== 'cancelled' && (
            <div className="grid grid-cols-5 gap-1.5 pt-1">
              {STEPS.map((st, idx) => (
                <div key={st} className="space-y-1">
                  <div className={`h-1.5 rounded-full ${idx <= stepIdx ? 'bg-emerald-600' : 'bg-emerald-200'}`} />
                  <span className={`block text-[10px] font-bold capitalize ${idx <= stepIdx ? 'text-emerald-900' : 'text-emerald-700'}`}>
                    {st.replace(/_/g, ' ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Request Form + Private Tracker */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <form onSubmit={handleRequest} className="lg:col-span-2 bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
          <h2 className="text-base font-black text-slate-900">{copy.formTitle}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label htmlFor="amb-name" className="block font-bold text-slate-700 mb-1">{copy.nameLabel}</label>
              <input id="amb-name" name="amb_name" type="text" required minLength={2} maxLength={100} value={form.caller_name} onChange={(e) => setForm((p) => ({ ...p, caller_name: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
            <div>
              <label htmlFor="amb-phone" className="block font-bold text-slate-700 mb-1">{copy.phoneLabel}</label>
              <input id="amb-phone" name="amb_phone" type="tel" required minLength={10} maxLength={16} placeholder="98XXXXXXXX" value={form.caller_phone} onChange={(e) => setForm((p) => ({ ...p, caller_phone: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="amb-address" className="block font-bold text-slate-700 mb-1">{copy.addressLabel}</label>
              <textarea id="amb-address" name="amb_address" rows={2} required minLength={8} maxLength={240} placeholder="Full pickup location in / near Yavatmal" value={form.pickup_address} onChange={(e) => setForm((p) => ({ ...p, pickup_address: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
            <div>
              <label htmlFor="amb-landmark" className="block font-bold text-slate-700 mb-1">{copy.landmarkLabel}</label>
              <input id="amb-landmark" name="amb_landmark" type="text" maxLength={120} value={form.landmark} onChange={(e) => setForm((p) => ({ ...p, landmark: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
            <div>
              <label htmlFor="amb-type" className="block font-bold text-slate-700 mb-1">{copy.typeLabel}</label>
              <select id="amb-type" name="amb_type" value={form.ambulance_type_requested} onChange={(e) => setForm((p) => ({ ...p, ambulance_type_requested: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold">
                <option value="bls">BLS (Oxygen &amp; Basic Care)</option>
                <option value="als">ALS (Cardiac Monitor &amp; Defib)</option>
                <option value="icu">ICU-on-Wheels (Ventilator)</option>
              </select>
            </div>
            <div>
              <label htmlFor="amb-emergency" className="block font-bold text-slate-700 mb-1">{copy.emergencyLabel}</label>
              <select id="amb-emergency" name="amb_emergency" value={form.emergency_type} onChange={(e) => setForm((p) => ({ ...p, emergency_type: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold">
                <option value="cardiac">Cardiac / Chest Pain</option>
                <option value="trauma">Accident / Trauma</option>
                <option value="stroke">Stroke / Unconscious</option>
                <option value="maternity">Maternity / Delivery</option>
                <option value="respiratory">Severe Breathing Difficulty</option>
                <option value="transfer">Hospital Transfer</option>
                <option value="other">Other Emergency</option>
              </select>
            </div>
            <div>
              <label htmlFor="amb-severity" className="block font-bold text-slate-700 mb-1">{copy.severityLabel}</label>
              <select id="amb-severity" name="amb_severity" value={form.severity} onChange={(e) => setForm((p) => ({ ...p, severity: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold">
                <option value="critical">Critical (Immediate)</option>
                <option value="urgent">Urgent</option>
                <option value="planned">Planned Transfer</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-extrabold text-sm shadow-sm transition"
          >
            {submitting ? 'Sending Request…' : copy.submitBtn}
          </button>
          <p className="text-[11px] text-slate-500 text-center">{copy.noGpsNote}</p>
        </form>

        <form onSubmit={handleTrackSubmit} className="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3 text-xs">
          <h2 className="text-sm font-black text-slate-900">{copy.trackTitle}</h2>
          <div>
            <label htmlFor="amb-track-code" className="block font-bold text-slate-700 mb-1">Dispatch Code</label>
            <input id="amb-track-code" name="amb_track_code" type="text" required placeholder="AMB-2026-XXXXXX" value={trackCodeInput} onChange={(e) => setTrackCodeInput(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono" />
          </div>
          <div>
            <label htmlFor="amb-track-token" className="block font-bold text-slate-700 mb-1">Tracking Token</label>
            <input id="amb-track-token" name="amb_track_token" type="text" required minLength={16} placeholder="Private 32-char token" value={trackTokenInput} onChange={(e) => setTrackTokenInput(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono" />
          </div>
          {trackErr && <p className="text-rose-700 font-bold text-[11px]">{trackErr}</p>}
          <button type="submit" className="w-full py-2.5 rounded-xl bg-[#003B4D] hover:bg-[#002633] text-white font-bold transition">
            {copy.trackBtn}
          </button>
        </form>
      </div>

      {canManage && showDeskModal && (
        <div role="dialog" aria-modal="true" aria-label="Ambulance Dispatch Desk" className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-slate-50 rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <h2 className="text-base font-black text-slate-900">{copy.manageBtn}</h2>
              <button type="button" aria-label="Close ambulance modal" onClick={() => setShowDeskModal(false)} className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200 transition">
                <X className="w-5 h-5" />
              </button>
            </div>
            <AmbulanceDeskPanel onUpdated={loadFleet} />
          </div>
        </div>
      )}
    </div>
  );
}
