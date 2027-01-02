import React, { useEffect, useState } from 'react';
import { BarChart2, Download, FileText, RefreshCw, Target, TrendingUp } from 'lucide-react';
import { downloadSLACsv, downloadSLAPdf, getQueueSLADashboard, showToast } from '../api/client';

const SLA_BADGES = {
  within_sla: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  near_sla: 'bg-amber-100 text-amber-800 border-amber-200',
  breached: 'bg-rose-100 text-rose-800 border-rose-200',
  no_data: 'bg-slate-100 text-slate-600 border-slate-200',
};

export function QueueSLADashboardPanel() {
  const [range, setRange] = useState('today');
  const [targetSla, setTargetSla] = useState(15);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await getQueueSLADashboard({ range, target_sla_min: targetSla });
      setData(res);
    } catch (err) {
      showToast(err?.response?.data?.detail || 'Failed to load Queue SLA analytics.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [range, targetSla]);

  const handleCsv = async () => {
    setExporting('csv');
    try {
      await downloadSLACsv(range, targetSla);
      showToast('Daily Hospital SLA CSV exported.', 'success');
    } catch {
      // handled by axios interceptor
    } finally {
      setExporting(null);
    }
  };

  const handlePdf = async () => {
    setExporting('pdf');
    try {
      await downloadSLAPdf(range, targetSla);
      showToast('Daily Hospital SLA PDF exported.', 'success');
    } catch {
      // handled by axios interceptor
    } finally {
      setExporting(null);
    }
  };

  const kpis = data?.kpis;
  const hourly = Array.isArray(data?.hourly_load) ? data.hourly_load : [];
  const maxArr = Math.max(1, ...hourly.map((h) => Number(h.arrivals || 0)));

  return (
    <div className="space-y-6">
      {/* Controls Header */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-lg font-extrabold text-[#062330] flex items-center gap-2">
            <Target className="w-5 h-5 text-[#006B88] shrink-0" />
            <span>Doctor Analytics &amp; Queue SLA Dashboard</span>
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Live hourly OPD load, average wait vs target SLA, no-show rate, top departments &amp; exportable daily hospital summaries.
          </p>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-bold shrink-0">
            {[
              { key: 'today', label: 'Today' },
              { key: '7d', label: '7D' },
              { key: '30d', label: '30D' },
            ].map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setRange(r.key)}
                className={`px-3 py-1.5 rounded-lg whitespace-nowrap transition ${
                  range === r.key ? 'bg-[#062330] text-white' : 'text-slate-600 hover:text-[#062330]'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Target SLA minutes"
            value={targetSla}
            onChange={(e) => setTargetSla(Number(e.target.value))}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-[#062330] shrink-0 whitespace-nowrap"
          >
            <option value={10}>SLA: 10 min</option>
            <option value={15}>SLA: 15 min</option>
            <option value={20}>SLA: 20 min</option>
            <option value={30}>SLA: 30 min</option>
          </select>

          <button
            type="button"
            onClick={loadData}
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 shrink-0"
            title="Refresh SLA Metrics"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            disabled={exporting !== null}
            onClick={handleCsv}
            className="px-3.5 py-2 rounded-xl bg-[#EBF6F9] hover:bg-[#D8EDF3] border border-[#BFDDE6] text-[#062330] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-[#006B88] shrink-0" />
            <span>{exporting === 'csv' ? 'Exporting...' : 'CSV'}</span>
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={handlePdf}
            className="px-3.5 py-2 rounded-xl bg-[#006B88] hover:bg-[#005268] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>{exporting === 'pdf' ? 'Exporting...' : 'PDF'}</span>
          </button>
        </div>
      </div>

      {/* KPI Tiles */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <span className="text-[11px] font-bold uppercase text-slate-500">Total Tokens</span>
          <p className="text-2xl font-black text-[#062330] mt-1 tabular-nums">{kpis?.total_tokens ?? 0}</p>
          <span className="text-[11px] text-slate-500">{kpis?.completed ?? 0} completed</span>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <span className="text-[11px] font-bold uppercase text-slate-500">Avg Wait vs SLA</span>
          <p className="text-2xl font-black text-[#006B88] mt-1 tabular-nums">
            {kpis?.avg_wait_min ?? 0}m
            <span className="text-xs font-bold text-slate-500"> / {targetSla}m</span>
          </p>
          <span className="text-[11px] text-slate-500">Sample: {kpis?.wait_sample_size ?? 0} calls</span>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <span className="text-[11px] font-bold uppercase text-slate-500">SLA Compliance</span>
          <p className="text-2xl font-black text-emerald-700 mt-1 tabular-nums">{kpis?.sla_compliance_pct ?? 0}%</p>
          <span className="text-[11px] text-slate-500">Served within {targetSla}m</span>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <span className="text-[11px] font-bold uppercase text-slate-500">No-Show Rate</span>
          <p className="text-2xl font-black text-rose-700 mt-1 tabular-nums">{kpis?.no_show_rate_pct ?? 0}%</p>
          <span className="text-[11px] text-slate-500">{kpis?.no_show_count ?? 0} skipped/cancelled</span>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm col-span-2 md:col-span-1">
          <span className="text-[11px] font-bold uppercase text-slate-500">Peak OPD Hour</span>
          <p className="text-2xl font-black text-[#062330] mt-1 tabular-nums">{kpis?.peak_hour_label || '—'}</p>
          <span className="text-[11px] text-slate-500">Avg consult: {kpis?.avg_consult_min ?? 0}m</span>
        </div>
      </div>

      {/* Hourly OPD Load Bar Chart (Zero external chart library) */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-extrabold text-[#062330] flex items-center gap-2">
            <BarChart2 className="w-4 h-4 text-[#006B88]" />
            <span>Hourly OPD Load (09:00 – 18:00)</span>
          </h4>
          <div className="flex items-center gap-3 text-[11px] text-slate-600 font-semibold">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#062330]" /> Arrivals</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#006B88]" /> Completed</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> No-Show</span>
          </div>
        </div>

        <div className="grid grid-cols-10 gap-2 items-end h-44 pt-4 border-b border-slate-200">
          {hourly.map((h) => {
            const arrPct = h.arrivals > 0 ? Math.max(8, Math.round((h.arrivals / maxArr) * 100)) : 2;
            const compPct = h.completed > 0 ? Math.max(6, Math.round((h.completed / maxArr) * 100)) : 0;
            const nsPct = h.no_show > 0 ? Math.max(6, Math.round((h.no_show / maxArr) * 100)) : 0;
            return (
              <div key={h.hour} className="flex flex-col items-center justify-end h-full gap-1.5">
                <span className="text-[10px] font-bold text-[#062330] tabular-nums">{h.arrivals || ''}</span>
                <div className="w-full max-w-[36px] flex-1 flex items-end justify-center gap-0.5">
                  <div
                    className="w-2.5 bg-[#062330] rounded-t"
                    style={{ height: `${arrPct}%` }}
                    title={`${h.label}: ${h.arrivals} arrivals`}
                  />
                  {compPct > 0 && (
                    <div
                      className="w-2.5 bg-[#006B88] rounded-t"
                      style={{ height: `${compPct}%` }}
                      title={`${h.label}: ${h.completed} completed`}
                    />
                  )}
                  {nsPct > 0 && (
                    <div
                      className="w-2 bg-rose-500 rounded-t"
                      style={{ height: `${nsPct}%` }}
                      title={`${h.label}: ${h.no_show} no-show`}
                    />
                  )}
                </div>
                <span className="text-[10px] font-semibold text-slate-600 tabular-nums">{h.label.slice(0, 2)}h</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Top Departments vs Target SLA + Doctor Workload */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-3xl border border-slate-200/90 p-6 shadow-sm space-y-4 overflow-x-auto">
          <h4 className="text-sm font-extrabold text-[#062330] flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#006B88]" />
            <span>Top Departments vs Target SLA</span>
          </h4>
          {!data?.top_departments?.length ? (
            <p className="text-xs text-slate-500 py-6 text-center">No OPD token records in this window yet.</p>
          ) : (
            <table className="w-full text-xs text-left min-w-[400px]">
              <thead className="text-[10.5px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 pr-2">Department</th>
                  <th className="py-2 px-2 text-center">Tokens</th>
                  <th className="py-2 px-2 text-center">Avg Wait</th>
                  <th className="py-2 px-2 text-center">SLA %</th>
                  <th className="py-2 pl-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.top_departments.map((d) => (
                  <tr key={d.department_id}>
                    <td className="py-2.5 pr-2 font-bold text-[#062330]">{d.department_name}</td>
                    <td className="py-2.5 px-2 text-center tabular-nums">{d.tokens}</td>
                    <td className="py-2.5 px-2 text-center tabular-nums font-semibold">{d.avg_wait_min}m</td>
                    <td className="py-2.5 px-2 text-center tabular-nums">{d.sla_compliance_pct}%</td>
                    <td className="py-2.5 pl-2 text-right">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${SLA_BADGES[d.sla_status] || SLA_BADGES.no_data}`}>
                        {d.sla_status.replace('_', ' ')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white rounded-3xl border border-slate-200/90 p-6 shadow-sm space-y-4 overflow-x-auto">
          <h4 className="text-sm font-extrabold text-[#062330]">Doctor Workload &amp; Velocity</h4>
          {!data?.doctor_performance?.length ? (
            <p className="text-xs text-slate-500 py-6 text-center">No doctor consultation metrics in this window yet.</p>
          ) : (
            <table className="w-full text-xs text-left min-w-[400px]">
              <thead className="text-[10.5px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 pr-2">Doctor</th>
                  <th className="py-2 px-2">Department</th>
                  <th className="py-2 px-2 text-center">Done / Tot</th>
                  <th className="py-2 px-2 text-center">Avg Wait</th>
                  <th className="py-2 pl-2 text-right">Consult</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.doctor_performance.map((doc) => (
                  <tr key={doc.doctor_id}>
                    <td className="py-2.5 pr-2 font-bold text-[#062330]">{doc.doctor_name}</td>
                    <td className="py-2.5 px-2 text-slate-600">{doc.department_name}</td>
                    <td className="py-2.5 px-2 text-center tabular-nums font-semibold">{doc.completed} / {doc.tokens}</td>
                    <td className="py-2.5 px-2 text-center tabular-nums">{doc.avg_wait_min}m</td>
                    <td className="py-2.5 pl-2 text-right tabular-nums text-[#005B75] font-semibold">{doc.avg_consult_min}m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
