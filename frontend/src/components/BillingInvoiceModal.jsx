import React, { useState, useEffect } from 'react';
import { Receipt, Plus, Trash2, X, IndianRupee } from 'lucide-react';
import { createBillingInvoice, showToast } from '../api/client';

const DEFAULT_FEES_BY_CODE = {
  G: 400,
  C: 700,
  O: 600,
  P: 500,
  E: 450,
};

function formatInr(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/**
 * Shared patient billing & fee collection modal used by both Admin Command Center and Reception Desk.
 */
export function BillingInvoiceModal({
  isOpen,
  onClose,
  onCreated,
  departments = [],
  initialPatient = null,
  initialTokenId = null,
  initialDeptId = null,
}) {
  const [patientPhone, setPatientPhone] = useState('');
  const [patientName, setPatientName] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [category, setCategory] = useState('opd_consultation');
  const [items, setItems] = useState([{ description: 'OPD Consultation Fee', qty: 1, unit_price: 400 }]);
  const [discount, setDiscount] = useState(0);
  const [paidNow, setPaidNow] = useState(400);
  const [paymentMethod, setPaymentMethod] = useState('upi');
  const [insuranceProvider, setInsuranceProvider] = useState('');
  const [insuranceClaimId, setInsuranceClaimId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const deptId = initialDeptId || departments[0]?.id || '';
    const deptObj = departments.find((d) => String(d.id) === String(deptId));
    const defaultFee = DEFAULT_FEES_BY_CODE[deptObj?.code] || 400;

    setPatientPhone(initialPatient?.phone || '');
    setPatientName(initialPatient?.name || '');
    setDepartmentId(deptId ? String(deptId) : '');
    setCategory('opd_consultation');
    setItems([
      {
        description: deptObj ? `${deptObj.name} OPD Consultation` : 'OPD Consultation Fee',
        qty: 1,
        unit_price: defaultFee,
      },
    ]);
    setDiscount(0);
    setPaidNow(defaultFee);
    setPaymentMethod('upi');
    setInsuranceProvider('');
    setInsuranceClaimId('');
    setNotes('');
  }, [isOpen, initialPatient, initialDeptId, departments]);

  if (!isOpen) return null;

  const subtotal = items.reduce((sum, it) => sum + (Number(it.qty || 1) * Number(it.unit_price || 0)), 0);
  const cleanDisc = Math.min(Math.max(Number(discount || 0), 0), subtotal);
  const netTotal = Math.max(0, Math.round((subtotal - cleanDisc) * 100) / 100);

  const handleDeptChange = (val) => {
    setDepartmentId(val);
    const deptObj = departments.find((d) => String(d.id) === String(val));
    if (deptObj && category === 'opd_consultation' && items.length === 1) {
      const fee = DEFAULT_FEES_BY_CODE[deptObj.code] || 400;
      setItems([{ description: `${deptObj.name} OPD Consultation`, qty: 1, unit_price: fee }]);
      setPaidNow(fee);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanedPhone = patientPhone.replace(/\D/g, '');
    if (!initialPatient?.id && cleanedPhone.length !== 10) {
      showToast('Enter a valid 10-digit patient mobile number.', 'error');
      return;
    }
    const validItems = items
      .filter((i) => i.description.trim() && Number(i.unit_price) >= 0)
      .map((i) => ({
        description: i.description.trim(),
        qty: Math.max(1, parseInt(i.qty, 10) || 1),
        unit_price: Math.round(Number(i.unit_price || 0) * 100) / 100,
      }));
    if (validItems.length === 0) {
      showToast('Add at least one valid bill line item.', 'error');
      return;
    }

    const clampedPaidNow = Math.min(Math.max(Number(paidNow || 0), 0), netTotal);

    setSubmitting(true);
    try {
      const payload = {
        patient_id: initialPatient?.id || undefined,
        patient_phone: !initialPatient?.id ? cleanedPhone : undefined,
        patient_name: !initialPatient?.id ? patientName.trim() || undefined : undefined,
        token_id: initialTokenId || undefined,
        department_id: departmentId ? Number(departmentId) : undefined,
        category,
        items: validItems,
        discount_amount: cleanDisc,
        tax_amount: 0,
        paid_now: clampedPaidNow,
        payment_method: clampedPaidNow <= 0 ? 'pending' : paymentMethod,
        insurance_provider: paymentMethod === 'insurance' ? insuranceProvider.trim() || undefined : undefined,
        insurance_claim_id: paymentMethod === 'insurance' ? insuranceClaimId.trim() || undefined : undefined,
        notes: notes.trim() || undefined,
      };
      const created = await createBillingInvoice(payload);
      showToast(`Invoice ${created.invoice_number} created (${formatInr(created.total_amount)})`, 'success');
      if (onCreated) onCreated(created);
      onClose();
    } catch (err) {
      // Global axios error interceptor surfaces toast
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create Patient Billing Invoice"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4"
    >
      <div className="max-w-2xl w-full bg-white rounded-3xl shadow-2xl border border-slate-200 p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Create Patient Bill / Collect Fee
              </h3>
              <p className="text-[11px] text-slate-500">
                {initialPatient ? `${initialPatient.name} (+91 ${initialPatient.phone})` : 'OPD, Lab Diagnostics, Pharmacy or Emergency Billing'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {!initialPatient?.id && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Patient Mobile Number *</label>
                <input
                  type="tel"
                  required
                  value={patientPhone}
                  onChange={(e) => setPatientPhone(e.target.value)}
                  placeholder="10-digit mobile e.g. 9876543210"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:border-teal-500 outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Patient Name (if new)</label>
                <input
                  type="text"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="Full name"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:border-teal-500 outline-none"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Department</label>
              <select
                value={departmentId}
                onChange={(e) => handleDeptChange(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white outline-none"
              >
                <option value="">General / Unassigned</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} (Std OPD ₹{DEFAULT_FEES_BY_CODE[d.code] || 400})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Billing Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white outline-none"
              >
                <option value="opd_consultation">OPD Consultation</option>
                <option value="diagnostics_lab">Lab &amp; Diagnostics</option>
                <option value="pharmacy">Pharmacy &amp; Medicines</option>
                <option value="procedure_ipd">Procedure / IPD</option>
                <option value="emergency">Emergency &amp; Trauma</option>
              </select>
            </div>
          </div>

          {/* Line Items */}
          <div className="space-y-2 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-slate-700 uppercase tracking-wider text-[11px]">
                Itemized Services / Charges
              </span>
              <button
                type="button"
                onClick={() => setItems([...items, { description: '', qty: 1, unit_price: 0 }])}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-teal-50 text-teal-700 font-bold"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Item
              </button>
            </div>

            {items.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  required
                  placeholder="Service description (e.g. ECG, CBC Test)"
                  value={item.description}
                  onChange={(e) => {
                    const copy = [...items];
                    copy[idx].description = e.target.value;
                    setItems(copy);
                  }}
                  className="col-span-6 px-2.5 py-2 rounded-lg border border-slate-200 bg-white outline-none"
                />
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={item.qty}
                  onChange={(e) => {
                    const copy = [...items];
                    copy[idx].qty = e.target.value;
                    setItems(copy);
                  }}
                  className="col-span-2 px-2 py-2 rounded-lg border border-slate-200 bg-white text-center outline-none"
                  title="Quantity"
                />
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={item.unit_price}
                  onChange={(e) => {
                    const copy = [...items];
                    copy[idx].unit_price = e.target.value;
                    setItems(copy);
                  }}
                  className="col-span-3 px-2.5 py-2 rounded-lg border border-slate-200 bg-white font-mono outline-none"
                  title="Unit Fee (INR)"
                />
                <button
                  type="button"
                  disabled={items.length === 1}
                  onClick={() => setItems(items.filter((_, i) => i !== idx))}
                  className="col-span-1 p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-30"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          {/* Discount & Payment */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-emerald-50/60 p-3.5 rounded-2xl border border-emerald-200/80">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Discount (₹)</label>
              <input
                type="number"
                min={0}
                max={subtotal}
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white font-mono outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Collected Now (Net: {formatInr(netTotal)})
              </label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={netTotal}
                  value={paidNow}
                  onChange={(e) => setPaidNow(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white font-mono font-bold outline-none"
                />
                <button
                  type="button"
                  onClick={() => setPaidNow(netTotal)}
                  className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[10px] shrink-0"
                >
                  Full
                </button>
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Payment Mode</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white font-bold outline-none"
              >
                <option value="upi">UPI (PhonePe / GPay)</option>
                <option value="cash">Cash</option>
                <option value="card">Debit / Credit Card</option>
                <option value="insurance">Insurance / PM-JAY</option>
              </select>
            </div>
          </div>

          {paymentMethod === 'insurance' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Insurance Provider (e.g. Star Health / MJPJAY)"
                value={insuranceProvider}
                onChange={(e) => setInsuranceProvider(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-xl outline-none"
              />
              <input
                type="text"
                placeholder="Claim / Policy Reference ID"
                value={insuranceClaimId}
                onChange={(e) => setInsuranceClaimId(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-xl outline-none"
              />
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 mb-1">Receipt Remarks (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Settled at OPD reception counter"
              className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center gap-1.5 shadow-sm disabled:opacity-60"
            >
              <IndianRupee className="w-4 h-4" />
              <span>{submitting ? 'Generating...' : `Save Invoice (${formatInr(netTotal)})`}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
