import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Megaphone,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearBroadcast,
  createBroadcast,
  getAllBroadcasts,
  getDepartments,
  getDoctors,
  showToast,
} from '../api/client';

const PRESETS = [
  {
    key: 'delay15',
    label: '+15 min Delay',
    severity: 'warning',
    delay: 15,
    title: (scope) => `${scope} delayed by ~15 min`,
    message: 'Consultations are running about 15 minutes behind schedule. Thank you for waiting.',
  },
  {
    key: 'delay30',
    label: '+30 min Delay',
    severity: 'warning',
    delay: 30,
    title: (scope) => `${scope} delayed by ~30 min`,
    message: 'Doctor is attending an urgent case. OPD is expected to resume shortly (+30 min).',
  },
  {
    key: 'delay45',
    label: '+45 min Delay',
    severity: 'urgent',
    delay: 45,
    title: (scope) => `${scope} delayed by ~45 min`,
    message: 'Please remain seated or speak to Reception if you wish to reschedule your slot.',
  },
  {
    key: 'break',
    label: 'Short Break',
    severity: 'info',
    delay: null,
    title: (scope) => `${scope} on short break`,
    message: 'Consultations will resume shortly. Queue order remains preserved.',
  },
  {
    key: 'resumed',
    label: 'OPD Resumed',
    severity: 'info',
    delay: null,
    title: (scope) => `${scope} back in OPD`,
    message: 'Consultations have resumed normally. Please keep your token ready.',
  },
];

export function OPDBroadcastModal({
  isOpen,
  onClose,
  userRole = 'receptionist',
  ownDoctor = null,
}) {
  const isDoctor = userRole === 'doctor';
  const [departments, setDepartments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [broadcasts, setBroadcasts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [clearingId, setClearingId] = useState(null);

  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [severity, setSeverity] = useState('warning');
  const [delayMinutes, setDelayMinutes] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('120');
  const [scopeMode, setScopeMode] = useState(isDoctor ? 'doctor' : 'all'); // 'all' | 'department' | 'doctor'
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [selectedDocId, setSelectedDocId] = useState(ownDoctor?.id ? String(ownDoctor.id) : '');

  const loadData = async () => {
    setLoading(true);
    try {
      const [list, depts, docs] = await Promise.all([
        getAllBroadcasts(false),
        isDoctor ? Promise.resolve([]) : getDepartments(),
        isDoctor ? Promise.resolve([]) : getDoctors(),
      ]);
      setBroadcasts(Array.isArray(list) ? list : []);
      if (!isDoctor) {
        setDepartments(Array.isArray(depts) ? depts : []);
        setDoctors(Array.isArray(docs) ? docs : []);
      }
    } catch {
      // global interceptor surfaces error toast
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    loadData();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  if (!isOpen) return null;

  const applyPreset = (preset) => {
    let scopeName = 'OPD';
    if (isDoctor && ownDoctor?.name) {
      scopeName = ownDoctor.name;
    } else if (scopeMode === 'doctor' && selectedDocId) {
      const found = doctors.find((d) => String(d.id) === String(selectedDocId));
      scopeName = found?.name || 'Doctor OPD';
    } else if (scopeMode === 'department' && selectedDeptId) {
      const found = departments.find((d) => String(d.id) === String(selectedDeptId));
      scopeName = found ? `${found.name} OPD` : 'Department OPD';
    }
    setSeverity(preset.severity);
    setDelayMinutes(preset.delay ? String(preset.delay) : '');
    setTitle(preset.title(scopeName));
    setMessage(preset.message);
  };

  const handlePublish = async (e) => {
    e.preventDefault();
    if (title.trim().length < 3 || message.trim().length < 5) {
      showToast('Enter a clear headline and message before publishing.', 'warning');
      return;
    }
    const payload = {
      title: title.trim(),
      message: message.trim(),
      severity,
      duration_minutes: Number(durationMinutes) || 120,
      ...(delayMinutes ? { delay_minutes: Number(delayMinutes) } : {}),
    };
    if (isDoctor) {
      if (ownDoctor?.id) payload.doctor_id = ownDoctor.id;
    } else if (scopeMode === 'doctor' && selectedDocId) {
      payload.doctor_id = Number(selectedDocId);
    } else if (scopeMode === 'department' && selectedDeptId) {
      payload.department_id = Number(selectedDeptId);
    }

    setSubmitting(true);
    try {
      await createBroadcast(payload);
      showToast('OPD broadcast published live.', 'success');
      setTitle('');
      setMessage('');
      setDelayMinutes('');
      window.dispatchEvent(new CustomEvent('healpath-broadcasts-updated'));
      await loadData();
    } catch {
      // global interceptor shows backend error
    } finally {
      setSubmitting(false);
    }
  };

  const handleClear = async (id) => {
    setClearingId(id);
    try {
      await clearBroadcast(id);
      showToast('Broadcast cleared from live screens.', 'info');
      window.dispatchEvent(new CustomEvent('healpath-broadcasts-updated'));
      await loadData();
    } catch {
      // handled globally
    } finally {
      setClearingId(null);
    }
  };

  const activeList = broadcasts.filter((b) => b.is_active);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="OPD Broadcast & Delay Alerts"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl max-h-[92vh] overflow-y-auto space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Megaphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-[#002633]">
                {isDoctor ? 'Announce OPD Delay / Status' : 'Live OPD Broadcast Manager'}
              </h3>
              <p className="text-xs text-slate-500">
                {isDoctor
                  ? `Scoped to ${ownDoctor?.name || 'your OPD'} across patient tracker and lobby TVs.`
                  : 'Push real-time delay notices to patient pages, Queue TV & Nordic TV.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close broadcast dialog"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Presets */}
        <div className="space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Quick Delay Presets
          </span>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => applyPreset(p)}
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-[#EEF5F8] hover:text-[#003B4D] border border-slate-200 text-[11px] font-bold text-slate-700 transition"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Publish Form */}
        <form onSubmit={handlePublish} className="space-y-3.5 text-xs">
          {!isDoctor && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="bc-scope" className="block font-bold text-slate-700 mb-1">
                  Audience Scope
                </label>
                <select
                  id="bc-scope"
                  value={scopeMode}
                  onChange={(e) => setScopeMode(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl outline-none"
                >
                  <option value="all">Hospital-Wide (All OPD)</option>
                  <option value="department">Specific Department</option>
                  <option value="doctor">Specific Doctor</option>
                </select>
              </div>
              {scopeMode === 'department' && (
                <div>
                  <label htmlFor="bc-dept" className="block font-bold text-slate-700 mb-1">
                    Department
                  </label>
                  <select
                    id="bc-dept"
                    required
                    value={selectedDeptId}
                    onChange={(e) => setSelectedDeptId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl outline-none"
                  >
                    <option value="">Select department...</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>
              )}
              {scopeMode === 'doctor' && (
                <div>
                  <label htmlFor="bc-doc" className="block font-bold text-slate-700 mb-1">
                    Doctor
                  </label>
                  <select
                    id="bc-doc"
                    required
                    value={selectedDocId}
                    onChange={(e) => setSelectedDocId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl outline-none"
                  >
                    <option value="">Select doctor...</option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <div>
            <label htmlFor="bc-title" className="block font-bold text-slate-700 mb-1">
              Banner Headline
            </label>
            <input
              id="bc-title"
              type="text"
              required
              minLength={3}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Dr. Kalantri OPD delayed by ~20 min"
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-[#0B6E87]"
            />
          </div>

          <div>
            <label htmlFor="bc-msg" className="block font-bold text-slate-700 mb-1">
              Patient Guidance Message
            </label>
            <textarea
              id="bc-msg"
              required
              rows={2}
              minLength={5}
              maxLength={320}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Clear instruction for waiting patients (never include patient names or phone numbers)."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-[#0B6E87]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="bc-sev" className="block font-bold text-slate-700 mb-1">
                Priority Level
              </label>
              <select
                id="bc-sev"
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl outline-none"
              >
                <option value="info">Info / Resumed</option>
                <option value="warning">Delay / Warning</option>
                <option value="urgent">Urgent Alert</option>
              </select>
            </div>
            <div>
              <label htmlFor="bc-delay" className="block font-bold text-slate-700 mb-1">
                Delay Minutes (Optional)
              </label>
              <input
                id="bc-delay"
                type="number"
                min={5}
                max={240}
                value={delayMinutes}
                onChange={(e) => setDelayMinutes(e.target.value)}
                placeholder="e.g. 20"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl outline-none"
              />
            </div>
            <div>
              <label htmlFor="bc-dur" className="block font-bold text-slate-700 mb-1">
                Auto-Expire After
              </label>
              <select
                id="bc-dur"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl outline-none"
              >
                <option value="30">30 minutes</option>
                <option value="60">1 hour</option>
                <option value="120">2 hours</option>
                <option value="240">4 hours</option>
                <option value="480">8 hours</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-[#003B4D] hover:bg-[#002633] text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Megaphone className="w-3.5 h-3.5 text-[#FDB931]" />
              <span>{submitting ? 'Publishing...' : 'Publish Live Notice'}</span>
            </button>
          </div>
        </form>

        {/* Currently Active Notices */}
        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
              Active Broadcasts ({activeList.length})
            </h4>
            <button
              type="button"
              onClick={loadData}
              className="text-[11px] font-bold text-[#0B6E87] inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {activeList.length === 0 ? (
            <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              No live delay or OPD broadcast banners are active right now.
            </p>
          ) : (
            <div className="space-y-2">
              {activeList.map((b) => (
                <div
                  key={b.id}
                  className={`p-3 rounded-2xl border flex items-start justify-between gap-3 text-xs ${
                    b.severity === 'urgent'
                      ? 'bg-rose-50 border-rose-200'
                      : b.severity === 'warning'
                        ? 'bg-amber-50 border-amber-200'
                        : 'bg-[#EEF5F8] border-[#CFE1E8]'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {b.severity === 'urgent' ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      ) : b.severity === 'warning' ? (
                        <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#0B6E87] shrink-0" />
                      )}
                      <span className="font-extrabold text-slate-900">{b.title}</span>
                      {b.delay_minutes && (
                        <span className="px-1.5 py-0.5 rounded bg-black/10 text-[10px] font-bold tabular-nums">
                          +{b.delay_minutes} min
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-700">{b.message}</p>
                    <p className="text-[10px] text-slate-500">
                      Scope: {b.doctor_name || b.department_name || 'All OPD'} &bull; By {b.created_by_username}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={clearingId === b.id}
                    onClick={() => handleClear(b.id)}
                    className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-rose-50 hover:text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
