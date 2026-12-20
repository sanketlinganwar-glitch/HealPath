import React, { useState, useEffect, useCallback } from 'react';
import {
  FlaskConical,
  AlertTriangle,
  CheckCircle2,
  Stethoscope,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  getPatientLabReports,
  getFlaggedLabReports,
  reviewLabReport,
  showToast,
} from '../api/client';

/**
 * Displays analyzed lab reports for the active patient inside DoctorConsole,
 * highlighting out-of-range parameters and allowing instant clinician review sign-off.
 */
export function DoctorLabReportsReview({ patientId, patientName }) {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(false);
  const [notesByReport, setNotesByReport] = useState({});
  const [savingId, setSavingId] = useState(null);

  const loadPatientReports = useCallback(async () => {
    if (!patientId) {
      setReports([]);
      return;
    }
    setLoading(true);
    try {
      const data = await getPatientLabReports(patientId);
      const list = Array.isArray(data) ? data : [];
      setReports(list);
      const seededNotes = {};
      list.forEach((rep) => {
        if (rep.doctor_notes) seededNotes[rep.id] = rep.doctor_notes;
      });
      setNotesByReport((prev) => ({ ...seededNotes, ...prev }));
    } catch (err) {
      setReports([]);
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    loadPatientReports();
  }, [loadPatientReports]);

  const handleSaveReview = async (reportId) => {
    const noteText = (notesByReport[reportId] || '').trim();
    if (noteText.length < 2) {
      showToast('Please enter at least 2 characters for the clinical review note.', 'error');
      return;
    }
    setSavingId(reportId);
    try {
      const updated = await reviewLabReport(reportId, noteText);
      setReports((prev) => prev.map((r) => (r.id === reportId ? updated : r)));
      showToast('Lab report clinical review saved to Patient Health Wallet!', 'success');
    } catch (err) {
      // Error surfaced globally
    } finally {
      setSavingId(null);
    }
  };

  if (!patientId) return null;

  const flaggedTotal = reports.filter((r) => r.flagged_for_doctor).length;

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center space-x-2">
          <FlaskConical className="w-4 h-4 text-cyan-600" />
          <h4 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-800">
            Patient Lab Reports & AI Flags ({reports.length})
          </h4>
        </div>
        {flaggedTotal > 0 ? (
          <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[11px] font-extrabold flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" />
            {flaggedTotal} Flagged Report{flaggedTotal > 1 ? 's' : ''}
          </span>
        ) : (
          <span className="text-[11px] font-semibold text-slate-400">
            {patientName || 'Patient'}
          </span>
        )}
      </div>

      {loading ? (
        <p className="text-xs text-slate-400 py-2">Loading patient lab reports...</p>
      ) : reports.length === 0 ? (
        <p className="text-xs text-slate-400 italic py-2">
          No uploaded blood test, CBC, or sugar reports on file for this patient yet.
        </p>
      ) : (
        <div className="space-y-4">
          {reports.map((rep) => {
            const abnormalParams = (rep.parameters || []).filter((p) => p.is_abnormal);
            return (
              <div
                key={rep.id}
                className={`p-4 rounded-2xl border space-y-3 ${
                  rep.flagged_for_doctor && !rep.reviewed_by_doctor_name
                    ? 'bg-rose-50/50 border-rose-300'
                    : rep.flagged_for_doctor
                    ? 'bg-amber-50/30 border-amber-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">
                      {rep.report_title}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {new Date(rep.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} • {rep.parameters?.length || 0} markers parsed
                    </p>
                  </div>

                  {rep.reviewed_by_doctor_name ? (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-[11px] font-extrabold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Reviewed by {rep.reviewed_by_doctor_name}
                    </span>
                  ) : rep.flagged_for_doctor ? (
                    <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-extrabold flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      Needs Review ({rep.abnormal_count})
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                      Within Normal Range
                    </span>
                  )}
                </div>

                {/* Highlighted Out-of-Range Values */}
                {abnormalParams.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {abnormalParams.map((p) => (
                      <div
                        key={p.code}
                        className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                          p.status === 'critical'
                            ? 'bg-rose-600 text-white border-rose-700'
                            : p.status === 'high'
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : 'bg-sky-100 text-sky-900 border-sky-300'
                        }`}
                      >
                        <span className="uppercase text-[10px] font-black">[{p.status}]</span>
                        <span>{p.name}:</span>
                        <span className="font-mono font-extrabold">
                          {p.display_value} {p.unit}
                        </span>
                        <span className="opacity-75 text-[10px] font-normal">
                          (Ref: {p.reference_range})
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <p className="text-xs text-slate-700 leading-relaxed bg-white/80 p-2.5 rounded-xl border border-slate-200/70">
                  {rep.summary_en}
                </p>

                {/* Doctor Sign-off Note Input */}
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <div className="flex-1 relative">
                    <Stethoscope className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      value={notesByReport[rep.id] ?? rep.doctor_notes ?? ''}
                      onChange={(e) =>
                        setNotesByReport((prev) => ({ ...prev, [rep.id]: e.target.value }))
                      }
                      placeholder="Add clinical review note / follow-up advice for patient..."
                      className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={savingId === rep.id}
                    onClick={() => handleSaveReview(rep.id)}
                    className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shrink-0 transition disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{savingId === rep.id ? 'Saving...' : 'Save Clinical Review'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Compact hospital-wide sidebar alert widget for DoctorConsole showing unreviewed
 * out-of-range patient lab reports needing clinician attention.
 */
export function FlaggedLabAlertsSidebar({ onSelectPatient }) {
  const [flagged, setFlagged] = useState([]);
  const [fetchError, setFetchError] = useState(false);

  const fetchFlagged = useCallback(async () => {
    try {
      const list = await getFlaggedLabReports(true);
      if (Array.isArray(list)) {
        setFlagged(list.slice(0, 5));
        setFetchError(false);
      }
    } catch (err) {
      setFetchError(true);
    }
  }, []);

  useEffect(() => {
    fetchFlagged();
    const timer = setInterval(fetchFlagged, 20000);
    return () => {
      clearInterval(timer);
    };
  }, [fetchFlagged]);

  return (
    <div className="bg-white rounded-3xl p-5 border border-rose-200/80 shadow-sm space-y-3">
      <div className="flex items-center justify-between pb-2.5 border-b border-rose-100">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-rose-800 flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4 text-rose-600" />
          <span>Flagged Lab Alerts</span>
        </h3>
        <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-black">
          {flagged.length} Pending
        </span>
      </div>

      {fetchError && flagged.length === 0 ? (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
          <span>Unable to sync lab alerts.</span>
          <button
            type="button"
            onClick={fetchFlagged}
            className="px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-bold hover:bg-amber-700"
          >
            Retry
          </button>
        </div>
      ) : flagged.length === 0 ? (
        <p className="text-xs text-slate-400 italic py-2 text-center">
          No unreviewed abnormal lab reports.
        </p>
      ) : (
        <div className="space-y-2">
          {flagged.map((rep) => {
            const Tag = onSelectPatient ? 'button' : 'div';
            return (
              <Tag
                key={rep.id}
                {...(onSelectPatient
                  ? {
                      type: 'button',
                      onClick: () => onSelectPatient(rep),
                    }
                  : {})}
                className={`w-full text-left p-3 rounded-2xl bg-rose-50/70 border border-rose-200 space-y-1 ${
                  onSelectPatient ? 'hover:bg-rose-100/70 transition cursor-pointer' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 truncate">
                    {rep.patient_name || `Patient #${rep.patient_id}`}
                  </span>
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-600 text-white shrink-0">
                    {rep.abnormal_count} Out-of-Range
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-rose-900 truncate">
                  {rep.report_title}
                </p>
              </Tag>
            );
          })}
        </div>
      )}
    </div>
  );
}
