import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ShieldAlert,
  BellRing,
  CheckCircle2,
  Check,
  X,
  Plus,
  RefreshCw,
  ArrowUpRight,
  Cpu,
  FlaskConical,
  MessageSquareWarning,
  IndianRupee,
  Activity,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  getCriticalAlerts,
  acknowledgeCriticalAlert,
  resolveCriticalAlert,
  createCustomAlert,
  showToast,
} from '../api/client';
import { usePolling } from '../hooks/usePolling';

const CATEGORY_META = {
  emergency: { label: 'Emergency Triage', icon: ShieldAlert, chipCls: 'bg-rose-100 text-rose-800 border-rose-200' },
  queue: { label: 'Queue / Doctor Coverage', icon: Activity, chipCls: 'bg-amber-100 text-amber-800 border-amber-200' },
  hardware: { label: 'Cabin Hardware LED', icon: Cpu, chipCls: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  clinical_lab: { label: 'Abnormal Lab Flags', icon: FlaskConical, chipCls: 'bg-cyan-100 text-cyan-800 border-cyan-200' },
  communications: { label: 'WhatsApp / SMS', icon: MessageSquareWarning, chipCls: 'bg-orange-100 text-orange-800 border-orange-200' },
  finance: { label: 'Emergency Billing', icon: IndianRupee, chipCls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  facility_stock: { label: 'Pharmacy / Vitals / Ops', icon: BellRing, chipCls: 'bg-purple-100 text-purple-800 border-purple-200' },
};

function getSeverityStyles(severity, state) {
  if (state === 'acknowledged') {
    return {
      card: 'bg-slate-50 border-slate-200 opacity-85',
      badge: 'bg-slate-200 text-slate-700',
      iconCls: 'text-slate-500',
    };
  }
  switch (severity) {
    case 'critical':
      return {
        card: 'bg-gradient-to-r from-rose-50 via-white to-white border-rose-300 shadow-sm',
        badge: 'bg-rose-600 text-white',
        iconCls: 'text-rose-600',
      };
    case 'high':
      return {
        card: 'bg-gradient-to-r from-amber-50/90 via-white to-white border-amber-300 shadow-sm',
        badge: 'bg-amber-600 text-white',
        iconCls: 'text-amber-600',
      };
    default:
      return {
        card: 'bg-white border-slate-200',
        badge: 'bg-sky-100 text-sky-800',
        iconCls: 'text-sky-600',
      };
  }
}

/**
 * Unified Command Center Critical Alerts Panel displayed at the top of Hospital Operations Dashboard.
 */
export function CommandCriticalAlertsPanel({ onNavigateTab }) {
  const navigate = useNavigate();
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [showAcknowledged, setShowAcknowledged] = useState(true);
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const [actingKey, setActingKey] = useState(null);
  const [showRaiseModal, setShowRaiseModal] = useState(false);
  const [customForm, setCustomForm] = useState({
    title: '',
    description: '',
    severity: 'high',
    category: 'facility_stock',
  });
  const [submittingCustom, setSubmittingCustom] = useState(false);

  const fetchAlerts = useCallback(async () => {
    setLoadError(null);
    try {
      const data = await getCriticalAlerts({
        include_acknowledged: showAcknowledged,
        category: categoryFilter || undefined,
      });
      setPayload(data);
    } catch (err) {
      setLoadError(
        err?.response?.data?.detail ||
          'Unable to reach hospital alert engine (server may be waking up).'
      );
    } finally {
      setLoading(false);
    }
  }, [showAcknowledged, categoryFilter]);

  useEffect(() => {
    fetchAlerts();
  }, [fetchAlerts]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setShowRaiseModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  usePolling(fetchAlerts, 8000);

  const handleAction = async (alertKey, type) => {
    setActingKey(alertKey);
    try {
      if (type === 'ack') {
        await acknowledgeCriticalAlert(alertKey, 'Reviewed on Command Center');
        showToast('Alert acknowledged.', 'success');
      } else {
        await resolveCriticalAlert(alertKey, 'Resolved from Command Center');
        showToast('Alert marked resolved.', 'success');
      }
      fetchAlerts();
    } catch (err) {
      // Handled globally
    } finally {
      setActingKey(null);
    }
  };

  const handleJump = (targetTab) => {
    if (!targetTab) return;
    if (targetTab.startsWith('/')) {
      navigate(targetTab);
    } else if (onNavigateTab) {
      onNavigateTab(targetTab);
    }
  };

  const handleRaiseCustom = async (e) => {
    e.preventDefault();
    setSubmittingCustom(true);
    try {
      await createCustomAlert(customForm);
      showToast('Operational incident alert broadcasted to Command Center.', 'success');
      setShowRaiseModal(false);
      setCustomForm({ title: '', description: '', severity: 'high', category: 'facility_stock' });
      fetchAlerts();
    } catch (err) {
      // Handled globally
    } finally {
      setSubmittingCustom(false);
    }
  };

  const summary = payload?.summary || { critical: 0, high: 0, warning: 0, unacknowledged_total: 0, acknowledged_count: 0 };
  const alerts = payload?.alerts || [];
  const health = payload?.system_health || [];

  const hasUrgent = summary.critical > 0 || summary.high > 0;

  return (
    <section
      className={`rounded-2xl sm:rounded-3xl border p-4 sm:p-5 shadow-sm transition-all print:hidden ${
        summary.critical > 0
          ? 'bg-gradient-to-br from-rose-50/80 via-white to-amber-50/40 border-rose-300'
          : hasUrgent
          ? 'bg-gradient-to-br from-amber-50/70 via-white to-white border-amber-300'
          : 'bg-white border-emerald-200/80'
      }`}
    >
      {/* Top Unified Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${
              summary.critical > 0
                ? 'bg-rose-600 text-white animate-pulse'
                : hasUrgent
                ? 'bg-amber-500 text-white'
                : 'bg-emerald-600 text-white'
            }`}
          >
            {summary.unacknowledged_total > 0 ? <BellRing className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-black text-slate-900">
                Unified Command Center Critical Alerts
              </h2>
              {summary.critical > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black uppercase">
                  {summary.critical} Critical
                </span>
              )}
              {summary.high > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black uppercase">
                  {summary.high} High
                </span>
              )}
              {summary.warning > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 border border-sky-200 text-[10px] font-black uppercase">
                  {summary.warning} Warning
                </span>
              )}
              {loading && !payload && (
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-extrabold uppercase">
                  Syncing Live Telemetry...
                </span>
              )}
              {!loading && loadError && !payload && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-extrabold uppercase">
                  Connection Delayed
                </span>
              )}
              {!loading && !loadError && payload && summary.unacknowledged_total === 0 && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold uppercase">
                  All Systems Nominal
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Single pane monitoring emergency triage, queue bottlenecks, doctor gaps, LED hardware, AI lab flags &amp; casualty billing.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAcknowledged((v) => !v)}
            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition ${
              showAcknowledged
                ? 'bg-slate-800 text-white border-slate-800'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {showAcknowledged ? `Showing Ack (${summary.acknowledged_count})` : 'Unack Only'}
          </button>

          <button
            type="button"
            onClick={() => setShowRaiseModal(true)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Raise Alert</span>
          </button>

          <button
            type="button"
            onClick={fetchAlerts}
            className="p-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
            title="Refresh alerts"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
            title={collapsed ? 'Expand alerts' : 'Minimize alerts'}
          >
            {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* System Health Radar Strip (Always Visible + Clickable Category Filter) */}
      <div className="flex flex-wrap items-center gap-1.5 mt-3.5 pt-3 border-t border-slate-200/70">
        <button
          type="button"
          onClick={() => setCategoryFilter('')}
          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
            categoryFilter === ''
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          All Subsystems ({alerts.length})
        </button>

        {health.map((sub) => {
          const active = categoryFilter === sub.key;
          const statusDot =
            sub.status === 'critical'
              ? 'bg-rose-500 animate-ping'
              : sub.status === 'high'
              ? 'bg-amber-500'
              : sub.status === 'warning'
              ? 'bg-sky-500'
              : 'bg-emerald-500';
          return (
            <button
              key={sub.key}
              type="button"
              onClick={() => setCategoryFilter(active ? '' : sub.key)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1.5 transition ${
                active
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className="relative flex h-2 w-2">
                {sub.status === 'critical' && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                )}
                <span className={`relative inline-flex rounded-full h-2 w-2 ${statusDot.replace(' animate-ping', '')}`} />
              </span>
              <span>{sub.label}</span>
              {sub.active_count > 0 && (
                <span className="px-1.5 py-0 rounded-full text-[10px] font-black bg-rose-100 text-rose-800">
                  {sub.active_count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Expandable Alert Cards */}
      {!collapsed && (
        <div className="mt-3 space-y-2.5">
          {loadError && payload && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2">
              <span>{loadError} (showing last synced snapshot)</span>
              <button
                type="button"
                onClick={fetchAlerts}
                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shrink-0"
              >
                Retry
              </button>
            </div>
          )}
          {loading && !payload ? (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-slate-600 text-xs flex items-center gap-2.5">
              <RefreshCw className="w-4 h-4 text-[#007C9E] animate-spin shrink-0" />
              <span>
                Connecting to Sanjeevan Command Center alert stream (waking backend server if idle)...
              </span>
            </div>
          ) : loadError && !payload ? (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                onClick={fetchAlerts}
                className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold shrink-0"
              >
                Retry Alerts Sync
              </button>
            </div>
          ) : alerts.length === 0 ? (
            <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                Zero active unacknowledged alerts{categoryFilter ? ` in selected subsystem` : ''}. Emergency triage, queues, hardware displays, labs, and comms are healthy.
              </span>
            </div>
          ) : (
            (showAllAlerts ? alerts : alerts.slice(0, 8)).map((alert) => {
              const cat = CATEGORY_META[alert.category] || CATEGORY_META.emergency;
              const Icon = cat.icon;
              const sty = getSeverityStyles(alert.severity, alert.state);
              const isBusy = actingKey === alert.alert_key;

              return (
                <div
                  key={alert.alert_key}
                  className={`p-3.5 rounded-2xl border flex flex-col md:flex-row md:items-center justify-between gap-3 ${sty.card}`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <AlertTriangle className={`w-5 h-5 shrink-0 mt-0.5 ${sty.iconCls}`} />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${sty.badge}`}>
                          {alert.severity}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border inline-flex items-center gap-1 ${cat.chipCls}`}>
                          <Icon className="w-3 h-3" />
                          {cat.label}
                        </span>
                        {alert.state === 'acknowledged' && (
                          <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
                            Ack by {alert.acted_by_username}
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                        {alert.title}
                      </p>
                      <p className="text-[11px] sm:text-xs text-slate-600 leading-snug">
                        {alert.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {alert.action_label && !alert.is_custom && (
                      <button
                        type="button"
                        onClick={() => handleJump(alert.target_tab)}
                        className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 transition"
                      >
                        <span>{alert.action_label}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {alert.state === 'open' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAction(alert.alert_key, 'ack')}
                        className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-extrabold inline-flex items-center gap-1 transition disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Ack</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAction(alert.alert_key, 'resolve')}
                      className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Resolve</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
          {alerts.length > 8 && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                onClick={() => setShowAllAlerts((prev) => !prev)}
                className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold transition"
              >
                {showAllAlerts ? 'Show Top 8 Alerts' : `Show All ${alerts.length} Alerts`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Raise Custom Incident Alert Modal */}
      {showRaiseModal && (
        <div role="dialog" aria-modal="true" aria-label="Broadcast Critical Hospital Alert" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="max-w-md w-full bg-white rounded-3xl shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <BellRing className="w-5 h-5 text-rose-600" />
                <h4 className="font-extrabold text-sm text-slate-900">Broadcast Critical Hospital Alert</h4>
              </div>
              <button type="button" onClick={() => setShowRaiseModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRaiseCustom} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Alert Title *</label>
                <input
                  type="text"
                  required
                  value={customForm.title}
                  onChange={(e) => setCustomForm({ ...customForm, title: e.target.value })}
                  placeholder="e.g. Low ICU Oxygen Reserve / Insulin Stock Alert"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-none focus:border-rose-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Severity</label>
                  <select
                    value={customForm.severity}
                    onChange={(e) => setCustomForm({ ...customForm, severity: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white font-bold outline-none"
                  >
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="warning">Warning</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Subsystem</label>
                  <select
                    value={customForm.category}
                    onChange={(e) => setCustomForm({ ...customForm, category: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white font-bold outline-none"
                  >
                    <option value="facility_stock">Pharmacy / Stock / Vitals</option>
                    <option value="emergency">Emergency Triage</option>
                    <option value="queue">OPD Queue / Staffing</option>
                    <option value="hardware">Hardware / Power</option>
                    <option value="clinical_lab">Lab / Diagnostics</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Details / Action Required *</label>
                <textarea
                  rows={3}
                  required
                  value={customForm.description}
                  onChange={(e) => setCustomForm({ ...customForm, description: e.target.value })}
                  placeholder="Describe immediate action needed by ward, pharmacy, or biomedical staff..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-none focus:border-rose-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRaiseModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingCustom}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold disabled:opacity-60"
                >
                  {submittingCustom ? 'Broadcasting...' : 'Broadcast Alert'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
