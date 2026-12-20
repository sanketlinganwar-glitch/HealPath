import React, { useState, useEffect, useCallback } from 'react';
import {
  IndianRupee,
  TrendingUp,
  TrendingDown,
  Wallet,
  Receipt,
  PlusCircle,
  Download,
  RefreshCw,
  Search,
  Trash2,
  CheckCircle2,
  Clock,
  CreditCard,
  X,
} from 'lucide-react';
import {
  getFinanceSummary,
  getBillingInvoices,
  collectInvoicePayment,
  deleteBillingInvoice,
  getHospitalExpenses,
  createHospitalExpense,
  updateHospitalExpenseStatus,
  deleteHospitalExpense,
  exportFinanceCsvBlob,
  getDepartments,
  showToast,
} from '../api/client';
import { BillingInvoiceModal } from './BillingInvoiceModal';

function formatInr(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function AdminFinancePanel() {
  const [range, setRange] = useState('30d');
  const [summary, setSummary] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [invSearch, setInvSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [invStatusFilter, setInvStatusFilter] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(invSearch.trim()), 300);
    return () => clearTimeout(t);
  }, [invSearch]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setCollectTarget(null);
        setShowExpenseModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Modals
  const [showBillModal, setShowBillModal] = useState(false);
  const [collectTarget, setCollectTarget] = useState(null);
  const [collectForm, setCollectForm] = useState({ amount: '', payment_method: 'upi', notes: '' });
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [expenseForm, setExpenseForm] = useState({
    title: '',
    category: 'medical_supplies',
    department_id: '',
    vendor_name: '',
    amount: '',
    payment_method: 'bank_transfer',
    status: 'paid',
    notes: '',
  });
  const [savingExpense, setSavingExpense] = useState(false);

  const loadFinanceData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [sumRes, invRes, expRes, deptRes] = await Promise.all([
        getFinanceSummary({ range }),
        getBillingInvoices({
          payment_status: invStatusFilter || undefined,
          search: debouncedSearch || undefined,
          limit: 60,
        }),
        getHospitalExpenses({ limit: 60 }),
        getDepartments(),
      ]);
      setSummary(sumRes);
      setInvoices(invRes || []);
      setExpenses(expRes || []);
      setDepartments(deptRes || []);
    } catch (err) {
      setLoadError(
        err?.response?.data?.detail ||
          'Unable to load hospital revenue & billing ledger (server may be waking up).'
      );
    } finally {
      setLoading(false);
    }
  }, [range, invStatusFilter, debouncedSearch]);

  useEffect(() => {
    loadFinanceData();
  }, [loadFinanceData]);

  const handleExportCsv = async () => {
    try {
      const blob = await exportFinanceCsvBlob({ range });
      const url = window.URL.createObjectURL(new Blob([blob], { type: 'text/csv;charset=utf-8;' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `healpath_finance_${range}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      showToast('Financial ledger CSV downloaded.', 'success');
    } catch (err) {
      showToast('Failed to export financial CSV.', 'error');
    }
  };

  const handleCollectSubmit = async (e, waive = false) => {
    e?.preventDefault();
    if (!collectTarget) return;
    try {
      await collectInvoicePayment(collectTarget.id, {
        amount: waive ? 0 : Number(collectForm.amount || 0),
        payment_method: collectForm.payment_method,
        waive,
        notes: collectForm.notes.trim() || undefined,
      });
      showToast(waive ? 'Balance waived.' : `Payment recorded for ${collectTarget.invoice_number}`, 'success');
      setCollectTarget(null);
      loadFinanceData();
    } catch (err) {
      // Handled globally
    }
  };

  const handleCreateExpense = async (e) => {
    e.preventDefault();
    setSavingExpense(true);
    try {
      await createHospitalExpense({
        title: expenseForm.title.trim(),
        category: expenseForm.category,
        department_id: expenseForm.department_id ? Number(expenseForm.department_id) : undefined,
        vendor_name: expenseForm.vendor_name.trim() || undefined,
        amount: Number(expenseForm.amount),
        payment_method: expenseForm.payment_method,
        status: expenseForm.status,
        notes: expenseForm.notes.trim() || undefined,
      });
      showToast('Hospital expense logged cleanly.', 'success');
      setShowExpenseModal(false);
      setExpenseForm({
        title: '',
        category: 'medical_supplies',
        department_id: '',
        vendor_name: '',
        amount: '',
        payment_method: 'bank_transfer',
        status: 'paid',
        notes: '',
      });
      loadFinanceData();
    } catch (err) {
      // Handled globally
    } finally {
      setSavingExpense(false);
    }
  };

  const dailySeries = summary?.daily_series || [];
  const maxDailyVal = Math.max(
    1,
    ...dailySeries.map((d) => Math.max(d.collected || 0, d.expenses || 0))
  );

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200/80 p-4 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
            <IndianRupee className="w-5 h-5 text-emerald-600" />
            <span>Hospital Revenue, Billing &amp; Operating Expenses</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Track OPD/Lab/Pharmacy collections, pending patient dues, vendor expenses, and net hospital surplus.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
            {[
              { id: 'today', label: 'Today' },
              { id: '7d', label: '7D' },
              { id: '30d', label: '30D' },
              { id: 'all', label: 'All' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRange(item.id)}
                className={`px-3 py-1 rounded-lg transition ${
                  range === item.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadFinanceData}
            className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
            title="Refresh ledger"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV Ledger</span>
          </button>

          <button
            type="button"
            onClick={() => setShowExpenseModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Record Expense</span>
          </button>

          <button
            type="button"
            onClick={() => setShowBillModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>New Patient Bill</span>
          </button>
        </div>
      </div>

      {/* 4 Financial KPI Cards */}
      {loading && !summary && (
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-slate-600 text-xs flex items-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-emerald-600 shrink-0" />
          <span>Loading live hospital revenue, billing invoices &amp; expense ledger...</span>
        </div>
      )}
      {!loading && loadError && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={loadFinanceData}
            className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs shrink-0"
          >
            Retry Ledger Sync
          </button>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-emerald-200/80 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Collected Revenue</span>
            <p className="text-2xl font-black text-emerald-700 mt-1">{formatInr(summary?.collected_revenue)}</p>
            <p className="text-[11px] text-slate-500 mt-1">
              Collection Rate: <strong className="text-emerald-700">{summary?.collection_rate_pct ?? 100}%</strong>
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-rose-200/80 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Hospital Expenses</span>
            <p className="text-2xl font-black text-rose-700 mt-1">{formatInr(summary?.total_expenses)}</p>
            <p className="text-[11px] text-slate-500 mt-1">
              {summary?.expense_count || 0} realized entries
              {(summary?.pending_expenses || 0) > 0 && ` (+ ${formatInr(summary.pending_expenses)} pending)`}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
            <TrendingDown className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Net Surplus / Balance</span>
            <p className={`text-2xl font-black mt-1 ${(summary?.net_balance || 0) >= 0 ? 'text-blue-700' : 'text-rose-700'}`}>
              {(summary?.net_balance || 0) >= 0 ? '+' : '-'}{formatInr(Math.abs(summary?.net_balance || 0))}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Gross Billed: {formatInr(summary?.gross_billed)}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Wallet className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-amber-200/80 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Pending Patient Dues</span>
            <p className="text-2xl font-black text-amber-700 mt-1">{formatInr(summary?.pending_receivables)}</p>
            <p className="text-[11px] text-amber-700 font-semibold mt-1">
              {summary?.pending_invoice_count || 0} unpaid / partial bills
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Revenue vs Expenses Trend + Breakdown Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Dual Bar Chart */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-extrabold text-slate-900">Daily Revenue vs Operating Expenses</h4>
            <div className="flex items-center gap-4 text-[11px] font-bold">
              <span className="flex items-center gap-1.5 text-emerald-700">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Collected Revenue
              </span>
              <span className="flex items-center gap-1.5 text-rose-700">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-400 inline-block" /> Expenses
              </span>
            </div>
          </div>

          <div className="flex items-end gap-1.5 h-44 pt-4 overflow-x-auto pb-1">
            {(dailySeries.slice(-14)).map((day) => {
              const revPct = Math.round(((day.collected || 0) / maxDailyVal) * 100);
              const expPct = Math.round(((day.expenses || 0) / maxDailyVal) * 100);
              return (
                <div
                  key={day.date}
                  className="flex-1 min-w-[26px] flex flex-col items-center justify-end h-full group"
                  title={`${day.label}: Revenue ${formatInr(day.collected)} | Expense ${formatInr(day.expenses)}`}
                >
                  <div className="w-full flex items-end justify-center gap-1 h-32">
                    <div
                      style={{ height: `${Math.max(4, revPct)}%` }}
                      className="w-2.5 sm:w-3 rounded-t-md bg-emerald-500 group-hover:bg-emerald-600 transition-all"
                    />
                    <div
                      style={{ height: `${Math.max(4, expPct)}%` }}
                      className="w-2.5 sm:w-3 rounded-t-md bg-rose-400 group-hover:bg-rose-500 transition-all"
                    />
                  </div>
                  <span className="text-[9px] text-slate-400 font-semibold mt-1.5 whitespace-nowrap">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Payment Method & Expense Breakdown */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm space-y-4">
          <h4 className="text-sm font-extrabold text-slate-900">Collection Channels &amp; Cost Heads</h4>

          <div className="grid grid-cols-2 gap-2.5">
            {(summary?.revenue_by_payment_method || []).length === 0 ? (
              <p className="col-span-2 text-xs text-slate-400 italic">No collected payments in selected range.</p>
            ) : (
              summary.revenue_by_payment_method.map((m) => (
                <div key={m.method} className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                  <span className="text-[10px] font-extrabold text-slate-500 uppercase flex items-center gap-1">
                    <CreditCard className="w-3 h-3 text-teal-600" />
                    {m.method}
                  </span>
                  <p className="text-sm font-black text-slate-900 mt-1">{formatInr(m.amount)}</p>
                </div>
              ))
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 block">
              Top Department Revenue
            </span>
            {(summary?.revenue_by_department || []).slice(0, 4).map((dep) => {
              const pct = summary?.collected_revenue
                ? Math.min(100, Math.round((dep.collected / summary.collected_revenue) * 100))
                : 0;
              return (
                <div key={dep.department_name} className="space-y-1 text-xs">
                  <div className="flex justify-between font-bold text-slate-700">
                    <span>{dep.department_name}</span>
                    <span>{formatInr(dep.collected)}</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-teal-600 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Billing & Fee Collection Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h4 className="text-sm font-extrabold text-slate-900">
            Patient Billing &amp; Fee Collection Ledger ({invoices.length})
          </h4>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={invSearch}
                onChange={(e) => setInvSearch(e.target.value)}
                placeholder="Search invoice, patient, phone..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 outline-none focus:border-teal-500"
              />
            </div>
            <select
              value={invStatusFilter}
              onChange={(e) => setInvStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-bold outline-none"
            >
              <option value="">All Statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="pending">Pending</option>
              <option value="waived">Waived</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[720px]">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-extrabold tracking-wider border-b border-slate-200">
              <tr>
                <th className="py-3 px-3">Invoice</th>
                <th className="py-3 px-3">Patient</th>
                <th className="py-3 px-3">Department / Category</th>
                <th className="py-3 px-3">Billed</th>
                <th className="py-3 px-3">Paid</th>
                <th className="py-3 px-3">Status &amp; Mode</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-3 font-mono font-bold text-slate-800">{inv.invoice_number}</td>
                  <td className="py-3 px-3">
                    <div className="font-bold text-slate-900">{inv.patient_name}</div>
                    <div className="text-[11px] text-slate-400">{inv.patient_phone}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-800">{inv.department_name || 'General'}</div>
                    <div className="text-[11px] text-slate-400 capitalize">{inv.category.replace('_', ' ')}</div>
                  </td>
                  <td className="py-3 px-3 font-mono font-bold text-slate-800">{formatInr(inv.total_amount)}</td>
                  <td className="py-3 px-3 font-mono font-bold text-emerald-700">{formatInr(inv.paid_amount)}</td>
                  <td className="py-3 px-3">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                      inv.payment_status === 'paid'
                        ? 'bg-emerald-100 text-emerald-800'
                        : inv.payment_status === 'partial'
                        ? 'bg-sky-100 text-sky-800'
                        : inv.payment_status === 'waived'
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}>
                      {inv.payment_status} ({inv.payment_method})
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                    {(inv.payment_status === 'pending' || inv.payment_status === 'partial') && (
                      <button
                        type="button"
                        onClick={() => {
                          setCollectTarget(inv);
                          setCollectForm({
                            amount: String(inv.balance_due || inv.total_amount),
                            payment_method: 'upi',
                            notes: '',
                          });
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]"
                      >
                        Collect {formatInr(inv.balance_due)}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Delete invoice ${inv.invoice_number}? This action cannot be undone.`)) return;
                        try {
                          await deleteBillingInvoice(inv.id);
                          showToast('Invoice deleted.', 'success');
                          loadFinanceData();
                        } catch (err) {
                          // Global interceptor handles error toast
                        }
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                      title="Delete invoice"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Hospital Expenses Ledger */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-extrabold text-slate-900">
            Hospital Operating Expenses ({expenses.length})
          </h4>
          <button
            type="button"
            onClick={() => setShowExpenseModal(true)}
            className="text-xs font-bold text-rose-600 hover:text-rose-700"
          >
            + Add Expense
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[680px]">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-extrabold tracking-wider border-b border-slate-200">
              <tr>
                <th className="py-3 px-3">Ref #</th>
                <th className="py-3 px-3">Expense Title &amp; Vendor</th>
                <th className="py-3 px-3">Category / Dept</th>
                <th className="py-3 px-3">Date</th>
                <th className="py-3 px-3">Amount</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expenses.map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-3 font-mono font-bold text-slate-700">{exp.expense_number}</td>
                  <td className="py-3 px-3">
                    <div className="font-bold text-slate-900">{exp.title}</div>
                    <div className="text-[11px] text-slate-400">{exp.vendor_name || 'Internal Payout'}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-800 capitalize">{exp.category.replace('_', ' ')}</div>
                    <div className="text-[11px] text-slate-400">{exp.department_name}</div>
                  </td>
                  <td className="py-3 px-3 text-slate-600">{exp.incurred_date}</td>
                  <td className="py-3 px-3 font-mono font-extrabold text-rose-700">{formatInr(exp.amount)}</td>
                  <td className="py-3 px-3">
                    <select
                      value={exp.status}
                      onChange={async (e) => {
                        try {
                          await updateHospitalExpenseStatus(exp.id, e.target.value);
                          showToast('Expense status updated.', 'success');
                          loadFinanceData();
                        } catch (err) {
                          // Global interceptor handles error toast
                        }
                      }}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase border outline-none ${
                        exp.status === 'paid'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : exp.status === 'approved'
                          ? 'bg-blue-50 border-blue-200 text-blue-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      <option value="paid">Paid</option>
                      <option value="approved">Approved</option>
                      <option value="pending">Pending</option>
                    </select>
                  </td>
                  <td className="py-3 px-3 text-right">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Delete expense ${exp.expense_number}?`)) return;
                        try {
                          await deleteHospitalExpense(exp.id);
                          showToast('Expense deleted.', 'success');
                          loadFinanceData();
                        } catch (err) {
                          // Global interceptor handles error toast
                        }
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                      title="Delete expense"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Shared Create Bill Modal */}
      <BillingInvoiceModal
        isOpen={showBillModal}
        onClose={() => setShowBillModal(false)}
        onCreated={loadFinanceData}
        departments={departments}
      />

      {/* Collect Due Payment Modal */}
      {collectTarget && (
        <div role="dialog" aria-modal="true" aria-label="Collect Due Balance" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="max-w-md w-full bg-white rounded-3xl p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="font-extrabold text-sm text-slate-900">Collect Due Balance</h4>
                <p className="text-xs text-slate-500">{collectTarget.invoice_number} • {collectTarget.patient_name}</p>
              </div>
              <button type="button" onClick={() => setCollectTarget(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => handleCollectSubmit(e, false)} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Amount to Collect (Due: {formatInr(collectTarget.balance_due)})</label>
                <input
                  type="number"
                  min={1}
                  max={collectTarget.balance_due}
                  required
                  value={collectForm.amount}
                  onChange={(e) => setCollectForm({ ...collectForm, amount: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono font-bold outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Payment Method</label>
                <select
                  value={collectForm.payment_method}
                  onChange={(e) => setCollectForm({ ...collectForm, payment_method: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white font-bold outline-none"
                >
                  <option value="upi">UPI</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="insurance">Insurance</option>
                </select>
              </div>
              <input
                type="text"
                placeholder="Payment note (optional)"
                value={collectForm.notes}
                onChange={(e) => setCollectForm({ ...collectForm, notes: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-none"
              />
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => handleCollectSubmit(null, true)}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                >
                  Waive Balance
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Confirm Collection</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Hospital Expense Modal */}
      {showExpenseModal && (
        <div role="dialog" aria-modal="true" aria-label="Record Hospital Operating Expense" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="max-w-lg w-full bg-white rounded-3xl p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="font-extrabold text-sm text-slate-900">Record Hospital Operating Expense</h4>
              <button type="button" onClick={() => setShowExpenseModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateExpense} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Expense Title *</label>
                <input
                  type="text"
                  required
                  value={expenseForm.title}
                  onChange={(e) => setExpenseForm({ ...expenseForm, title: e.target.value })}
                  placeholder="e.g. Monthly Biomedical Calibration Service"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category</label>
                  <select
                    value={expenseForm.category}
                    onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white outline-none"
                  >
                    <option value="staff_payroll">Staff Payroll &amp; Consultants</option>
                    <option value="medical_supplies">Medical &amp; Surgical Supplies</option>
                    <option value="pharmacy_restock">Pharmacy Medicine Restock</option>
                    <option value="utilities_power">Electricity, Water &amp; Generator</option>
                    <option value="equipment_maintenance">Equipment Maintenance</option>
                    <option value="housekeeping_facility">Housekeeping &amp; Facility</option>
                    <option value="ambulance_ops">Ambulance &amp; Oxygen Ops</option>
                    <option value="other">Other Operating Expense</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount (₹) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={expenseForm.amount}
                    onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono font-bold outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Department</label>
                  <select
                    value={expenseForm.department_id}
                    onChange={(e) => setExpenseForm({ ...expenseForm, department_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white outline-none"
                  >
                    <option value="">General Hospital Ops</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Vendor / Payee</label>
                  <input
                    type="text"
                    placeholder="Vendor / Payee Name"
                    value={expenseForm.vendor_name}
                    onChange={(e) => setExpenseForm({ ...expenseForm, vendor_name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Mode</label>
                  <select
                    value={expenseForm.payment_method}
                    onChange={(e) => setExpenseForm({ ...expenseForm, payment_method: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white outline-none"
                  >
                    <option value="bank_transfer">Bank Transfer (NEFT/RTGS)</option>
                    <option value="upi">UPI</option>
                    <option value="cash">Petty Cash</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Settlement Status</label>
                  <select
                    value={expenseForm.status}
                    onChange={(e) => setExpenseForm({ ...expenseForm, status: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white outline-none"
                  >
                    <option value="paid">Paid</option>
                    <option value="approved">Approved</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>
              </div>
              <input
                type="text"
                placeholder="Notes (optional)"
                value={expenseForm.notes}
                onChange={(e) => setExpenseForm({ ...expenseForm, notes: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-none"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowExpenseModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingExpense}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold disabled:opacity-60"
                >
                  {savingExpense ? 'Recording...' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
