import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  getAllInsurancePreAuths,
  reviewInsurancePreAuth,
  showToast,
} from '../api/client';

const STATUS_BADGE = {
  submitted: 'bg-sky-50 text-sky-800 border-sky-200',
  under_review: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  query_raised: 'bg-amber-50 text-amber-800 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

const SCHEME_LABEL = {
  pmjay: 'PM-JAY',
  mjpjay: 'MJPJAY',
  private_tpa: 'Private TPA',
  corporate: 'Corporate',
};

export function InsuranceDeskPanel() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [revealedIds, setRevealedIds] = useState({});
  const [reviewing, setReviewing] = useState(null);
  const [reviewForm, setReviewForm] = useState({ status: 'under_review', approved_amount: '', desk_remarks: '' });
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      if (searchQ.trim()) params.q = searchQ.trim();
      const data = await getAllInsurancePreAuths(params);
      setRequests(Array.isArray(data) ? data : []);
    } catch (err) {
      setLoadError(err?.response?.data?.detail || 'Could not load TPA pre-auth queue.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchQ]);

  useEffect(() => { loadData(); }, [loadData]);

  const openReview = (row) => {
    setReviewing(row);
    setReviewForm({
      status: row.status === 'submitted' ? 'under_review' : row.status,
      approved_amount: row.approved_amount != null ? String(row.approved_amount) : String(row.estimated_amount),
      desk_remarks: row.desk_remarks || '',
    });
  };

  const handleSaveReview = async (e) => {
    e.preventDefault();
    if (!reviewing) return;
    const payload = {
      status: reviewForm.status,
      desk_remarks: reviewForm.desk_remarks.trim() || null,
    };
    if (reviewForm.status === 'approved') {
      const amt = Number(reviewForm.approved_amount);
      if (Number.isNaN(amt) || amt < 0 || amt > Number(reviewing.estimated_amount)) {
        showToast(`Approved amount must be between ₹0 and ₹${Number(reviewing.estimated_amount).toLocaleString('en-IN')}.`, 'error');
        return;
      }
      payload.approved_amount = amt;
    }

    setSaving(true);
    try {
      await reviewInsurancePreAuth(reviewing.id, payload);
      showToast(`${reviewing.request_code} updated to ${reviewForm.status.replace('_', ' ')}.`, 'success');
      setReviewing(null);
      await loadData();
    } catch {
      // global interceptor surfaces API error
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 flex items-center space-x-2">
            <ShieldCheck className="w-5 h-5 text-teal-700" />
            <span>Cashless &amp; TPA Pre-Authorization Desk</span>
          </h3>
          <p className="text-xs text-slate-500">
            Internal tracker for PM-JAY, MJPJAY, and private insurance pre-auth requests. Policy numbers stay masked by default.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap gap-1.5">
          {[
            ['', 'All'],
            ['submitted', 'Submitted'],
            ['under_review', 'Reviewing'],
            ['query_raised', 'Query'],
            ['approved', 'Approved'],
            ['rejected', 'Rejected'],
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
            id="tpa-desk-search"
            name="tpa_desk_search"
            type="text"
            placeholder="Search TPA-... or insurer"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
          />
        </div>
      </div>

      {reviewing && (
        <form onSubmit={handleSaveReview} className="p-4 rounded-2xl bg-slate-50 border-2 border-teal-300 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black text-slate-900">
              Review {reviewing.request_code} — {reviewing.insurer_name}
            </h4>
            <button type="button" onClick={() => setReviewing(null)} className="p-1 text-slate-400 hover:text-slate-700">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label htmlFor="tpa-review-status" className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Status</label>
              <select
                id="tpa-review-status"
                name="tpa_review_status"
                value={reviewForm.status}
                onChange={(e) => setReviewForm((prev) => ({ ...prev, status: e.target.value }))}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
              >
                <option value="under_review">Under Review</option>
                <option value="query_raised">Query Raised (Need Docs)</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
            {reviewForm.status === 'approved' && (
              <div>
                <label htmlFor="tpa-approved-amt" className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Approved ₹ (max ₹{Number(reviewing.estimated_amount).toLocaleString('en-IN')})
                </label>
                <input
                  id="tpa-approved-amt"
                  name="tpa_approved_amt"
                  type="number"
                  min={0}
                  max={reviewing.estimated_amount}
                  required
                  value={reviewForm.approved_amount}
                  onChange={(e) => setReviewForm((prev) => ({ ...prev, approved_amount: e.target.value }))}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                />
              </div>
            )}
          </div>
          <div>
            <label htmlFor="tpa-remarks" className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Desk Remarks</label>
            <textarea
              id="tpa-remarks"
              name="tpa_remarks"
              rows={2}
              maxLength={300}
              placeholder="Insurer ref #, missing document notes, or approval conditions..."
              value={reviewForm.desk_remarks}
              onChange={(e) => setReviewForm((prev) => ({ ...prev, desk_remarks: e.target.value }))}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReviewing(null)} className="px-3 py-1.5 rounded-lg text-slate-600 text-xs font-bold">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center space-x-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving…' : 'Save Decision'}</span>
            </button>
          </div>
        </form>
      )}

      {loadError && (
        <div role="alert" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{loadError}</span>
          <button type="button" onClick={loadData} className="px-3 py-1 rounded-lg bg-amber-600 text-white font-bold">Retry</button>
        </div>
      )}

      {loading && requests.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500">Loading TPA requests…</div>
      ) : requests.length === 0 ? (
        <div className="p-8 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
          No pre-authorization requests match this filter yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {requests.map((r) => {
            const cls = STATUS_BADGE[r.status] || STATUS_BADGE.submitted;
            const revealed = Boolean(revealedIds[r.id]);
            const canReview = ['submitted', 'under_review', 'query_raised'].includes(r.status);
            return (
              <div key={r.id} className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-black text-sm text-slate-900">{r.request_code}</span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${cls}`}>
                        {r.status.replace('_', ' ')}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                        {SCHEME_LABEL[r.scheme_type] || r.scheme_type}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-800">
                      {r.family_member_name ? `${r.family_member_name} (${r.family_member_relation})` : r.patient_name || `Patient #${r.patient_id}`}
                      {' • '}{r.insurer_name}
                    </p>
                    <p className="text-[11px] text-slate-600">{r.planned_procedure} &bull; Adm: {r.preferred_admission_date}</p>
                    <div className="flex items-center space-x-2 text-[11px] font-mono text-slate-600">
                      <span>Policy: {revealed ? r.policy_number : r.policy_number_masked}</span>
                      <button
                        type="button"
                        onClick={() => setRevealedIds((prev) => ({ ...prev, [r.id]: !prev[r.id] }))}
                        className="text-teal-700 hover:underline inline-flex items-center space-x-0.5 font-sans font-bold"
                      >
                        {revealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        <span>{revealed ? 'Hide' : 'Show'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="text-right space-y-1.5">
                    <div className="text-xs font-bold text-slate-700">
                      Est: ₹{Number(r.estimated_amount).toLocaleString('en-IN')}
                      {r.approved_amount != null && (
                        <span className="block text-emerald-700">Appr: ₹{Number(r.approved_amount).toLocaleString('en-IN')}</span>
                      )}
                    </div>
                    {canReview && (
                      <button
                        type="button"
                        onClick={() => openReview(r)}
                        className="px-3 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold"
                      >
                        Review
                      </button>
                    )}
                  </div>
                </div>
                {r.desk_remarks && (
                  <p className="text-[11px] bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 text-amber-950">
                    Desk: {r.desk_remarks}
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
