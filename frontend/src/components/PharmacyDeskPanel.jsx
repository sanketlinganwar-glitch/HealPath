import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Pill,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  getAllPharmacyTokens,
  showToast,
  updatePharmacyTokenStatus,
} from '../api/client';

const STATUS_CLS = {
  waiting: 'bg-sky-50 text-sky-800 border-sky-200',
  preparing: 'bg-amber-50 text-amber-800 border-amber-200',
  ready: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  dispensed: 'bg-slate-100 text-slate-600 border-slate-200',
  cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
};

const COUNTERS = ['Counter 1', 'Counter 2', 'Fast Track'];

export function PharmacyDeskPanel({ onUpdated }) {
  const [tokens, setTokens] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [busyId, setBusyId] = useState(null);

  const loadTokens = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const params = statusFilter ? { status: statusFilter } : {};
      const data = await getAllPharmacyTokens(params);
      setTokens(Array.isArray(data) ? data : []);
    } catch (err) {
      setLoadError(err?.response?.data?.detail || 'Could not load pharmacy queue.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadTokens();
  }, [loadTokens]);

  const handleUpdate = async (row, payload, toastMsg) => {
    setBusyId(row.id);
    try {
      await updatePharmacyTokenStatus(row.id, payload);
      showToast(`${row.token_number}: ${toastMsg}`, 'success');
      await loadTokens();
      onUpdated?.();
    } catch {
      // global interceptor surfaces error toast
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 flex items-center space-x-2">
            <Pill className="w-5 h-5 text-teal-700" />
            <span>Pharmacy Counter Queue</span>
          </h3>
          <p className="text-xs text-slate-500">
            Pack prescriptions, assign pickup counters, and push live token updates to <strong>/pharmacy</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={loadTokens}
          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[
          ['', 'All Today'],
          ['waiting', 'Waiting'],
          ['preparing', 'Preparing'],
          ['ready', 'Ready'],
          ['dispensed', 'Dispensed'],
          ['cancelled', 'Cancelled'],
        ].map(([key, label]) => (
          <button
            key={key || 'all'}
            type="button"
            onClick={() => setStatusFilter(key)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition whitespace-nowrap ${
              statusFilter === key
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loadError && (
        <div role="alert" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{loadError}</span>
          <button type="button" onClick={loadTokens} className="px-3 py-1 rounded-lg bg-amber-600 text-white font-bold">
            Retry
          </button>
        </div>
      )}

      {loading && tokens.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500">Loading pharmacy tokens…</div>
      ) : tokens.length === 0 ? (
        <div className="p-8 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
          No pharmacy tokens in queue for this filter today.
        </div>
      ) : (
        <div className="space-y-2.5">
          {tokens.map((tok) => {
            const busy = busyId === tok.id;
            const cls = STATUS_CLS[tok.status] || STATUS_CLS.waiting;
            return (
              <div key={tok.id} className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-black text-base text-slate-900">{tok.token_number}</span>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${cls}`}>
                      {tok.status}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                      {tok.counter_number}
                    </span>
                    {tok.priority !== 'normal' && (
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                        tok.priority === 'urgent' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {tok.priority}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-bold text-slate-800">
                    {tok.patient_name || `Patient #${tok.patient_id}`}
                    {tok.prescription_number ? <span className="font-mono font-normal text-slate-500"> • {tok.prescription_number} ({tok.items_count} meds)</span> : null}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {['waiting', 'preparing', 'ready'].includes(tok.status) && (
                    <select
                      aria-label={`Counter for ${tok.token_number}`}
                      value={tok.counter_number}
                      disabled={busy}
                      onChange={(e) => handleUpdate(tok, { status: tok.status === 'waiting' ? 'preparing' : tok.status, counter_number: e.target.value }, `Assigned ${e.target.value}`)}
                      className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold"
                    >
                      {COUNTERS.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  )}
                  {tok.status === 'waiting' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleUpdate(tok, { status: 'preparing' }, 'Preparing medicines')}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-white text-[11px] font-bold"
                    >
                      Prepare
                    </button>
                  )}
                  {['waiting', 'preparing'].includes(tok.status) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleUpdate(tok, { status: 'ready' }, 'Marked ready for pickup')}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold"
                    >
                      Mark Ready
                    </button>
                  )}
                  {tok.status === 'ready' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleUpdate(tok, { status: 'dispensed' }, 'Dispensed')}
                      className="px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-40 text-white text-[11px] font-bold inline-flex items-center space-x-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Dispense</span>
                    </button>
                  )}
                  {['waiting', 'preparing', 'ready'].includes(tok.status) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleUpdate(tok, { status: 'cancelled' }, 'Cancelled')}
                      className="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600 text-[11px] font-bold inline-flex items-center"
                      aria-label={`Cancel ${tok.token_number}`}
                    >
                      <XCircle className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
