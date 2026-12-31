import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  FlaskConical,
  Home,
  RefreshCw,
  Search,
  TestTube2,
  XCircle,
} from 'lucide-react';
import {
  getAllLabBookings,
  showToast,
  updateLabBookingStatus,
} from '../api/client';

const STATUS_BADGE = {
  booked: 'bg-sky-50 text-sky-800 border-sky-200',
  sample_collected: 'bg-amber-50 text-amber-800 border-amber-200',
  processing: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  report_ready: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

const STATUS_LABEL = {
  booked: 'Booked',
  sample_collected: 'Sample Collected',
  processing: 'Processing',
  report_ready: 'Report Ready',
  cancelled: 'Cancelled',
};

export function LabBookingsDeskPanel() {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchCode, setSearchCode] = useState('');
  const [busyId, setBusyId] = useState(null);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      if (searchCode.trim()) params.q = searchCode.trim();
      const data = await getAllLabBookings(params);
      setBookings(Array.isArray(data) ? data : []);
    } catch (err) {
      setLoadError(err?.response?.data?.detail || 'Could not load lab bookings.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchCode]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  const handleTransition = async (row, nextStatus, toastLabel) => {
    setBusyId(row.id);
    try {
      await updateLabBookingStatus(row.id, nextStatus);
      showToast(`${row.booking_code}: ${toastLabel}`, 'success');
      await loadBookings();
    } catch {
      // global interceptor surfaces API error toast
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 flex items-center space-x-2">
            <FlaskConical className="w-5 h-5 text-teal-700" />
            <span>Pathology &amp; Diagnostics Bookings Desk</span>
          </h3>
          <p className="text-xs text-slate-500">
            Track walk-in and home sample collections, mark specimens collected, and publish readiness.
          </p>
        </div>
        <button
          type="button"
          onClick={loadBookings}
          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap gap-1.5">
          {[
            ['', 'All'],
            ['booked', 'Booked'],
            ['sample_collected', 'Collected'],
            ['processing', 'Processing'],
            ['report_ready', 'Ready'],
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
        <div className="relative w-full sm:w-56">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="lab-desk-search"
            name="lab_desk_search"
            type="text"
            placeholder="Search LAB-2026-..."
            value={searchCode}
            onChange={(e) => setSearchCode(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
          />
        </div>
      </div>

      {loadError && (
        <div role="alert" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{loadError}</span>
          <button type="button" onClick={loadBookings} className="px-3 py-1 rounded-lg bg-amber-600 text-white font-bold">
            Retry
          </button>
        </div>
      )}

      {loading && bookings.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500">Loading lab bookings…</div>
      ) : bookings.length === 0 ? (
        <div className="p-8 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
          No diagnostic bookings match this filter yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {bookings.map((b) => {
            const busy = busyId === b.id;
            const cls = STATUS_BADGE[b.status] || STATUS_BADGE.booked;
            return (
              <div key={b.id} className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-black text-sm text-slate-900">{b.booking_code}</span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${cls}`}>
                        {STATUS_LABEL[b.status] || b.status}
                      </span>
                      {b.fasting_required && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-bold">
                          Fasting
                        </span>
                      )}
                      {b.collection_type === 'home_sample' && (
                        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-purple-50 border border-purple-200 text-purple-800 text-[10px] font-bold">
                          <Home className="w-3 h-3" />
                          <span>Home Pickup</span>
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-bold text-slate-800">
                      {b.family_member_name ? `${b.family_member_name} (${b.family_member_relation})` : b.patient_name || `Patient #${b.patient_id}`}
                      {b.patient_phone ? <span className="font-mono text-slate-500 font-normal"> • {b.patient_phone}</span> : null}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {b.preferred_date} &bull; Slot {b.slot_window} &bull; ₹{Number(b.total_amount).toLocaleString('en-IN')}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {b.status === 'booked' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleTransition(b, 'sample_collected', 'Sample collected')}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-white text-[11px] font-bold inline-flex items-center space-x-1"
                      >
                        <TestTube2 className="w-3.5 h-3.5" />
                        <span>Collect Sample</span>
                      </button>
                    )}
                    {b.status === 'sample_collected' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleTransition(b, 'processing', 'Moved to processing')}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-[11px] font-bold"
                      >
                        Start Processing
                      </button>
                    )}
                    {b.status === 'processing' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleTransition(b, 'report_ready', 'Report marked ready')}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold inline-flex items-center space-x-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Report Ready</span>
                      </button>
                    )}
                    {['booked', 'sample_collected', 'processing'].includes(b.status) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleTransition(b, 'cancelled', 'Booking cancelled')}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 text-slate-600 text-[11px] font-bold inline-flex items-center space-x-1"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                  {(b.items || []).map((item) => (
                    <span key={item.test_code} className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-700">
                      {item.name}
                    </span>
                  ))}
                </div>
                {b.contact_address && (
                  <p className="text-[11px] text-purple-900 bg-purple-50 border border-purple-200 rounded-lg px-2.5 py-1.5">
                    Pickup Address: {b.contact_address}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
