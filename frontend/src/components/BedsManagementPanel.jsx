import React, { useCallback, useEffect, useState } from 'react';
import {
  BedDouble,
  CheckCircle2,
  Edit3,
  RefreshCw,
  Wrench,
  X,
} from 'lucide-react';
import {
  fetchHospitalBeds,
  performWardBedAction,
  showToast,
  updateHospitalWard,
} from '../api/client';

const TYPE_BADGE = {
  emergency: 'bg-rose-50 text-rose-800 border-rose-200',
  icu: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  ccu: 'bg-sky-50 text-sky-800 border-sky-200',
  nicu: 'bg-purple-50 text-purple-800 border-purple-200',
  semi_private: 'bg-teal-50 text-teal-800 border-teal-200',
  private: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  general: 'bg-slate-100 text-slate-700 border-slate-200',
};

const FLOOR_LABEL = (lvl) => (lvl === 0 ? 'Ground Floor' : `Floor ${lvl}`);

export function BedsManagementPanel({ onUpdated }) {
  const [bundle, setBundle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busyWardId, setBusyWardId] = useState(null);
  const [editingWard, setEditingWard] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);

  const loadBeds = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const result = await fetchHospitalBeds();
    if (result.ok && result.data) {
      setBundle(result.data);
    } else {
      setLoadError(result.error || 'Unable to load hospital bed counts.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadBeds();
  }, [loadBeds]);

  const handleAction = async (ward, action, label) => {
    setBusyWardId(ward.id);
    try {
      await performWardBedAction(ward.id, action);
      showToast(`${ward.ward_code}: ${label}`, 'success');
      await loadBeds();
      onUpdated?.();
    } catch {
      // global interceptor shows API error toast
    } finally {
      setBusyWardId(null);
    }
  };

  const openEdit = (ward) => {
    setEditingWard(ward);
    setEditForm({
      total_beds: String(ward.total_beds),
      occupied_beds: String(ward.occupied_beds),
      reserved_beds: String(ward.reserved_beds),
      maintenance_beds: String(ward.maintenance_beds),
      ventilators_total: String(ward.ventilators_total),
      ventilators_available: String(ward.ventilators_available),
      oxygen_beds_total: String(ward.oxygen_beds_total),
      oxygen_beds_available: String(ward.oxygen_beds_available),
      note: ward.note || '',
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingWard) return;
    const total = Number(editForm.total_beds);
    const occupied = Number(editForm.occupied_beds);
    const reserved = Number(editForm.reserved_beds);
    const maintenance = Number(editForm.maintenance_beds);
    const vTot = Number(editForm.ventilators_total);
    const vAvail = Number(editForm.ventilators_available);
    const oTot = Number(editForm.oxygen_beds_total);
    const oAvail = Number(editForm.oxygen_beds_available);

    if (occupied + reserved + maintenance > total) {
      showToast('Occupied + Reserved + Maintenance cannot exceed Total beds.', 'error');
      return;
    }
    if (vTot > total || vAvail > vTot) {
      showToast('Check ventilator counts (available ≤ total ≤ ward beds).', 'error');
      return;
    }
    if (oTot > total || oAvail > oTot) {
      showToast('Check oxygen bed counts (available ≤ total ≤ ward beds).', 'error');
      return;
    }

    setSavingEdit(true);
    try {
      await updateHospitalWard(editingWard.id, {
        total_beds: total,
        occupied_beds: occupied,
        reserved_beds: reserved,
        maintenance_beds: maintenance,
        ventilators_total: vTot,
        ventilators_available: vAvail,
        oxygen_beds_total: oTot,
        oxygen_beds_available: oAvail,
        note: editForm.note.trim() || null,
      });
      showToast(`${editingWard.ward_code} counts updated.`, 'success');
      setEditingWard(null);
      await loadBeds();
      onUpdated?.();
    } catch {
      // global interceptor shows API error toast
    } finally {
      setSavingEdit(false);
    }
  };

  const summary = bundle?.summary;
  const wards = bundle?.wards || [];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 flex items-center space-x-2">
            <BedDouble className="w-5 h-5 text-teal-700" />
            <span>IPD Bed &amp; ICU Desk Controls</span>
          </h3>
          <p className="text-xs text-slate-500">
            Non-PII ward-level capacity only. Every update pushes live to <strong>/beds</strong> and is audit-logged.
          </p>
        </div>
        <button
          type="button"
          onClick={loadBeds}
          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Summary Strip */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-center">
          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-[10px] font-bold uppercase text-emerald-700">Available</div>
            <div className="text-lg font-black text-emerald-900">{summary.available_beds}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200">
            <div className="text-[10px] font-bold uppercase text-sky-700">Occupied</div>
            <div className="text-lg font-black text-sky-900">{summary.occupied_beds}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-[10px] font-bold uppercase text-amber-700">Reserved</div>
            <div className="text-lg font-black text-amber-900">{summary.reserved_beds}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-200">
            <div className="text-[10px] font-bold uppercase text-slate-600">Maintenance</div>
            <div className="text-lg font-black text-slate-800">{summary.maintenance_beds}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200">
            <div className="text-[10px] font-bold uppercase text-indigo-700">ICU / CCU / NICU</div>
            <div className="text-lg font-black text-indigo-900">
              {summary.icu_available}/{summary.icu_total}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-teal-50 border border-teal-200">
            <div className="text-[10px] font-bold uppercase text-teal-700">Ventilators</div>
            <div className="text-lg font-black text-teal-900">
              {summary.ventilators_available}/{summary.ventilators_total}
            </div>
          </div>
        </div>
      )}

      {/* Error State */}
      {loadError && (
        <div role="alert" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={loadBeds}
            className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Inline Ward Editor */}
      {editingWard && (
        <form onSubmit={handleSaveEdit} className="p-4 rounded-2xl bg-slate-50 border-2 border-teal-300 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black text-slate-900">
              Edit Counts — {editingWard.ward_name} ({editingWard.ward_code})
            </h4>
            <button
              type="button"
              aria-label="Close ward editor"
              onClick={() => setEditingWard(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            {[
              ['total_beds', 'Total Beds', 200],
              ['occupied_beds', 'Occupied', 200],
              ['reserved_beds', 'Reserved', 200],
              ['maintenance_beds', 'Maintenance', 200],
              ['ventilators_total', 'Vents Total', 100],
              ['ventilators_available', 'Vents Free', 100],
              ['oxygen_beds_total', 'O2 Total', 200],
              ['oxygen_beds_available', 'O2 Free', 200],
            ].map(([key, label, max]) => (
              <div key={key}>
                <label htmlFor={`ward-edit-${key}`} className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  {label}
                </label>
                <input
                  id={`ward-edit-${key}`}
                  name={key}
                  type="number"
                  min={0}
                  max={max}
                  required
                  value={editForm[key]}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                />
              </div>
            ))}
          </div>
          <div>
            <label htmlFor="ward-edit-note" className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Desk Note (Public, Non-PII)
            </label>
            <input
              id="ward-edit-note"
              name="ward_note"
              type="text"
              maxLength={200}
              placeholder="e.g. 1 bed undergoing deep sanitization until 5 PM"
              value={editForm.note}
              onChange={(e) => setEditForm((prev) => ({ ...prev, note: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
            />
          </div>
          <div className="flex items-center justify-end space-x-2">
            <button
              type="button"
              onClick={() => setEditingWard(null)}
              className="px-3 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 font-bold text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="px-4 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-bold text-xs flex items-center space-x-1"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{savingEdit ? 'Saving…' : 'Save Counts'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Wards List */}
      {loading && wards.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500">Loading wards…</div>
      ) : (
        <div className="space-y-2.5">
          {wards.map((ward) => {
            const busy = busyWardId === ward.id;
            const badgeCls = TYPE_BADGE[ward.ward_type] || TYPE_BADGE.general;
            return (
              <div
                key={ward.id}
                className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-extrabold text-slate-900">{ward.ward_name}</span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${badgeCls}`}>
                        {ward.ward_type.replace('_', ' ')}
                      </span>
                      {ward.is_baseline && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                          Baseline
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {FLOOR_LABEL(ward.floor_level)} &bull; {ward.wing} &bull; Code: <span className="font-mono">{ward.ward_code}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 whitespace-nowrap">
                      {ward.available_beds} Free / {ward.total_beds}
                    </span>
                    <span className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 whitespace-nowrap">
                      Occ: {ward.occupied_beds} &bull; Res: {ward.reserved_beds} &bull; Mnt: {ward.maintenance_beds}
                    </span>
                  </div>
                </div>

                {/* Quick 1-click actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={busy || ward.available_beds <= 0}
                      onClick={() => handleAction(ward, 'admit', 'Admitted 1 bed')}
                      className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-[11px] font-bold transition"
                    >
                      + Admit
                    </button>
                    <button
                      type="button"
                      disabled={busy || ward.occupied_beds <= 0}
                      onClick={() => handleAction(ward, 'discharge', 'Discharged 1 bed')}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold transition"
                    >
                      − Discharge
                    </button>
                    <button
                      type="button"
                      disabled={busy || ward.available_beds <= 0}
                      onClick={() => handleAction(ward, 'reserve', 'Reserved 1 bed')}
                      className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-white text-[11px] font-bold transition"
                    >
                      Reserve
                    </button>
                    <button
                      type="button"
                      disabled={busy || ward.reserved_beds <= 0}
                      onClick={() => handleAction(ward, 'occupy_reserved', 'Reserved bed admitted')}
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-[11px] font-bold transition"
                    >
                      Admit Res.
                    </button>
                    <button
                      type="button"
                      disabled={busy || ward.reserved_beds <= 0}
                      onClick={() => handleAction(ward, 'release_reserved', 'Released reserved bed')}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 text-[11px] font-bold transition"
                    >
                      Release
                    </button>
                    <button
                      type="button"
                      disabled={busy || ward.available_beds <= 0}
                      onClick={() => handleAction(ward, 'mark_maintenance', 'Marked 1 bed maintenance')}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 text-[11px] font-bold inline-flex items-center space-x-1 transition"
                    >
                      <Wrench className="w-3 h-3" />
                      <span>+ Maint</span>
                    </button>
                    {ward.maintenance_beds > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAction(ward, 'clear_maintenance', 'Cleared 1 maintenance bed')}
                        className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-40 text-teal-800 text-[11px] font-bold transition"
                      >
                        Clear Maint
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEdit(ward)}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-[11px] font-bold transition shrink-0"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Edit Counts</span>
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
