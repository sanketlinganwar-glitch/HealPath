import React, { useCallback, useEffect, useState } from 'react';
import {
  Ambulance,
  CheckCircle2,
  MapPin,
  PhoneCall,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  fetchAmbulanceFleet,
  getAllAmbulanceRequests,
  showToast,
  updateAmbulanceDispatch,
  updateAmbulanceUnitStatus,
} from '../api/client';

const STATUS_BADGE = {
  requested: 'bg-rose-50 text-rose-800 border-rose-200',
  dispatched: 'bg-amber-50 text-amber-800 border-amber-200',
  arrived_pickup: 'bg-sky-50 text-sky-800 border-sky-200',
  en_route_hospital: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

const FLEET_BADGE = {
  available: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  on_duty: 'bg-amber-50 text-amber-800 border-amber-200',
  maintenance: 'bg-slate-100 text-slate-700 border-slate-300',
};

export function AmbulanceDeskPanel({ onUpdated }) {
  const [fleet, setFleet] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [activeEdit, setActiveEdit] = useState(null);
  const [form, setForm] = useState({ status: 'dispatched', assigned_ambulance_id: '', eta_minutes: '', desk_notes: '' });
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [fleetRes, reqList] = await Promise.all([
        fetchAmbulanceFleet(),
        getAllAmbulanceRequests(),
      ]);
      if (fleetRes.ok) setFleet(fleetRes.data);
      setRequests(Array.isArray(reqList) ? reqList : []);
    } catch (err) {
      setLoadError(err?.response?.data?.detail || 'Could not load ambulance dispatch queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const openDispatch = (row) => {
    setActiveEdit(row);
    setForm({
      status: row.status === 'requested' ? 'dispatched' : row.status,
      assigned_ambulance_id: row.assigned_ambulance_id ? String(row.assigned_ambulance_id) : '',
      eta_minutes: row.eta_minutes != null ? String(row.eta_minutes) : '',
      desk_notes: row.desk_notes || '',
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!activeEdit) return;
    setSaving(true);
    try {
      await updateAmbulanceDispatch(activeEdit.id, {
        status: form.status,
        assigned_ambulance_id: form.assigned_ambulance_id ? Number(form.assigned_ambulance_id) : undefined,
        eta_minutes: form.eta_minutes.trim() ? Number(form.eta_minutes) : undefined,
        desk_notes: form.desk_notes.trim() || null,
      });
      showToast(`${activeEdit.dispatch_code} updated to ${form.status.replace(/_/g, ' ')}.`, 'success');
      setActiveEdit(null);
      await loadAll();
      onUpdated?.();
    } catch {
      // global interceptor surfaces error
    } finally {
      setSaving(false);
    }
  };

  const handleFleetToggle = async (unit, nextStatus) => {
    try {
      await updateAmbulanceUnitStatus(unit.id, nextStatus);
      showToast(`${unit.vehicle_code} marked ${nextStatus.replace('_', ' ')}.`, 'success');
      await loadAll();
      onUpdated?.();
    } catch {
      // global interceptor surfaces error
    }
  };

  const availableUnits = fleet.filter((u) => u.status === 'available' || (activeEdit && u.id === activeEdit.assigned_ambulance_id));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 flex items-center space-x-2">
            <Ambulance className="w-5 h-5 text-rose-600" />
            <span>Ambulance Fleet &amp; Dispatch Console</span>
          </h3>
          <p className="text-xs text-slate-500">
            Assign units, record desk-confirmed ETAs (no fake GPS), and update emergency status live.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Fleet Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {fleet.map((u) => (
          <div key={u.id} className="p-3 rounded-2xl bg-white border border-slate-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-black text-sm text-slate-900">{u.vehicle_code}</span>
              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${FLEET_BADGE[u.status] || FLEET_BADGE.available}`}>
                {u.status.replace('_', ' ')}
              </span>
            </div>
            <p className="text-[11px] font-bold text-slate-700 uppercase">{u.vehicle_type} &bull; {u.registration_number}</p>
            <div className="flex gap-1">
              {['available', 'maintenance'].map((st) => (
                <button
                  key={st}
                  type="button"
                  disabled={u.status === st}
                  onClick={() => handleFleetToggle(u, st)}
                  className="flex-1 px-2 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 disabled:opacity-40 border border-slate-200 text-[10px] font-bold capitalize"
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {activeEdit && (
        <form onSubmit={handleSave} className="p-4 rounded-2xl bg-slate-50 border-2 border-rose-300 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black text-slate-900">
              Dispatch {activeEdit.dispatch_code} — {activeEdit.caller_name}
            </h4>
            <button type="button" onClick={() => setActiveEdit(null)} className="p-1 text-slate-400 hover:text-slate-700">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label htmlFor="amb-edit-status" className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Status</label>
              <select
                id="amb-edit-status"
                name="amb_edit_status"
                value={form.status}
                onChange={(e) => setForm((prev) => ({ ...prev, status: e.target.value }))}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
              >
                <option value="dispatched">Dispatched</option>
                <option value="arrived_pickup">Arrived at Pickup</option>
                <option value="en_route_hospital">En Route to Hospital</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
            <div>
              <label htmlFor="amb-edit-unit" className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Assign Unit</label>
              <select
                id="amb-edit-unit"
                name="amb_edit_unit"
                value={form.assigned_ambulance_id}
                onChange={(e) => setForm((prev) => ({ ...prev, assigned_ambulance_id: e.target.value }))}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
              >
                <option value="">Select unit…</option>
                {availableUnits.map((u) => (
                  <option key={u.id} value={u.id}>{u.vehicle_code} ({u.vehicle_type.toUpperCase()})</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="amb-edit-eta" className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Desk ETA (min)</label>
              <input
                id="amb-edit-eta"
                name="amb_edit_eta"
                type="number"
                min={1}
                max={180}
                placeholder="Optional"
                value={form.eta_minutes}
                onChange={(e) => setForm((prev) => ({ ...prev, eta_minutes: e.target.value }))}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
              />
            </div>
          </div>
          <div>
            <label htmlFor="amb-edit-notes" className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Desk Notes (Shown to Caller)</label>
            <input
              id="amb-edit-notes"
              name="amb_edit_notes"
              type="text"
              maxLength={240}
              placeholder="e.g. Left hospital gate via Mahadev Mandir Road"
              value={form.desk_notes}
              onChange={(e) => setForm((prev) => ({ ...prev, desk_notes: e.target.value }))}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setActiveEdit(null)} className="px-3 py-1.5 rounded-lg text-slate-600 text-xs font-bold">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center space-x-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{saving ? 'Updating…' : 'Save Dispatch'}</span>
            </button>
          </div>
        </form>
      )}

      {loadError && (
        <div role="alert" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{loadError}</span>
          <button type="button" onClick={loadAll} className="px-3 py-1 rounded-lg bg-amber-600 text-white font-bold">Retry</button>
        </div>
      )}

      {loading && requests.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500">Loading dispatch requests…</div>
      ) : requests.length === 0 ? (
        <div className="p-8 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
          No ambulance dispatch requests recorded right now.
        </div>
      ) : (
        <div className="space-y-2.5">
          {requests.map((r) => {
            const canEdit = !['completed', 'cancelled'].includes(r.status);
            return (
              <div key={r.id} className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-black text-sm text-slate-900">{r.dispatch_code}</span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${STATUS_BADGE[r.status] || STATUS_BADGE.requested}`}>
                        {r.status.replace(/_/g, ' ')}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                        r.severity === 'critical' ? 'bg-rose-600 text-white' : 'bg-amber-100 text-amber-900'
                      }`}>
                        {r.severity}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold uppercase">
                        Req: {r.ambulance_type_requested}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-800 flex items-center space-x-2">
                      <span>{r.caller_name}</span>
                      <a href={`tel:${r.caller_phone}`} className="inline-flex items-center space-x-1 font-mono text-teal-700 hover:underline">
                        <PhoneCall className="w-3 h-3" />
                        <span>{r.caller_phone}</span>
                      </a>
                    </p>
                    <p className="text-[11px] text-slate-600 flex items-start space-x-1">
                      <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                      <span>{r.pickup_address}{r.landmark ? ` (Near: ${r.landmark})` : ''}</span>
                    </p>
                    {r.assigned_vehicle_code && (
                      <p className="text-[11px] font-bold text-indigo-800">
                        Unit: {r.assigned_vehicle_code}{r.eta_minutes ? ` • Desk ETA: ~${r.eta_minutes} min` : ''}
                      </p>
                    )}
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openDispatch(r)}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shrink-0"
                    >
                      Manage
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
