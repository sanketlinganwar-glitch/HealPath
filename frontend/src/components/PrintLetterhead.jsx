import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Shared printable hospital letterhead rendered strictly inside `#healpath-print-root`
 * when printing an OPD pass, Appointment pass, or Lab Booking receipt.
 */
export function PrintLetterhead({ docType = 'OPD PASS', refCode = '' }) {
  const printedAt = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="border-b-2 border-[#062330] pb-4 mb-5 flex items-start justify-between gap-4">
      <div className="flex items-start gap-3">
        <div className="w-11 h-11 rounded-lg bg-[#062330] text-white flex items-center justify-center shrink-0">
          <svg
            viewBox="0 0 24 24"
            className="w-6 h-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path
              d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3z"
              stroke="#FFFFFF"
              strokeWidth="1.5"
              strokeOpacity="0.65"
              fill="#FFFFFF"
              fillOpacity="0.16"
            />
            <polyline points="5 12.5 8.5 12.5 10.5 8.5 13 15.5 15 11.5 19 11.5" stroke="#6CE0FA" strokeWidth="2.3" />
          </svg>
        </div>
        <div>
          <h1 className="text-[18px] font-black text-[#062330] leading-tight tracking-tight">
            Sanjeevan Multispecialty Hospital &amp; Research Institute
          </h1>
          <p className="text-[11px] font-semibold text-[#006B88] mt-0.5">
            HealPath Official Digital OPD &amp; Diagnostic Portal
          </p>
          <p className="text-[10.5px] text-slate-600 mt-0.5">
            Mahadev Mandir Road, Ratanlal Plots, Yavatmal, Maharashtra 445001
          </p>
          <p className="text-[10px] text-slate-600">
            24/7 Emergency &amp; Trauma: +91 95526 25262 &bull; OPD: Mon–Sat, 9:00 AM – 6:00 PM
          </p>
        </div>
      </div>

      <div className="text-right shrink-0">
        <span className="inline-block px-2.5 py-1 rounded bg-[#062330] text-white text-[10px] font-extrabold uppercase tracking-[0.12em]">
          {docType}
        </span>
        {refCode && (
          <p className="font-mono text-xs font-bold text-[#062330] mt-1.5">{refCode}</p>
        )}
        <p className="text-[9.5px] text-slate-500 mt-1">Printed: {printedAt}</p>
      </div>
    </div>
  );
}

/**
 * Mounts printable sheet into `#healpath-print-root` via portal and adds
 * `body.printing-sheet` while the browser print dialog is open so ONLY this
 * single document prints cleanly (hiding Navbar, Footer, AI Orb, and page chrome).
 */
export function usePrintSheet() {
  const [printContent, setPrintContent] = useState(null);

  useEffect(() => {
    if (!printContent) return undefined;
    document.body.classList.add('printing-sheet');

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('printing-sheet');
      setPrintContent(null);
    };

    const handleAfterPrint = () => cleanup();
    window.addEventListener('afterprint', handleAfterPrint);

    const frame = window.setTimeout(() => {
      window.print();
      // Safety fallback only for headless environments that never emit afterprint
      fallbackTimer = window.setTimeout(cleanup, 60000);
    }, 80);

    let fallbackTimer = null;
    return () => {
      window.clearTimeout(frame);
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('printing-sheet');
    };
  }, [printContent]);

  const triggerPrint = (node) => {
    setPrintContent(node);
  };

  const portal = printContent
    ? createPortal(
        <div id="healpath-print-root" className="hidden print:block">
          {printContent}
        </div>,
        document.body
      )
    : null;

  return { triggerPrint, printPortal: portal };
}

/**
 * Renders a crisp printable OPD / Appointment pass with hospital letterhead & QR image.
 */
export function PrintableOPDPass({
  isAppointment,
  code,
  title,
  subtitle,
  detailRows,
  qrDataUrl,
}) {
  return (
    <div className="max-w-[180mm] mx-auto bg-white text-[#062330] font-sans">
      <PrintLetterhead
        docType={isAppointment ? 'APPOINTMENT PASS' : 'OPD TOKEN PASS'}
        refCode={code}
      />

      <div className="border-2 border-[#062330]/15 rounded-2xl p-6 flex flex-col sm:flex-row items-center justify-between gap-6">
        <div className="flex-1 space-y-4 w-full">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#006B88]">
              {title || (isAppointment ? 'Confirmed Appointment Code' : 'Active OPD Queue Token')}
            </p>
            <p className="text-[40px] font-black font-mono leading-none text-[#062330] mt-1 tracking-tight">
              {code || '—'}
            </p>
            {subtitle && (
              <p className="text-xs text-slate-600 font-medium mt-1.5">{subtitle}</p>
            )}
          </div>

          {Array.isArray(detailRows) && detailRows.length > 0 && (
            <table className="w-full text-xs border-collapse border border-slate-200">
              <tbody>
                {detailRows.map((row, idx) => (
                  <tr key={idx} className={idx % 2 === 0 ? 'bg-slate-50' : 'bg-white'}>
                    <td className="py-2 px-3 border border-slate-200 text-slate-600 font-semibold w-[38%]">
                      {row.label}
                    </td>
                    <td className="py-2 px-3 border border-slate-200 text-[#062330] font-bold">
                      {row.value}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {qrDataUrl && (
          <div className="flex flex-col items-center justify-center p-4 rounded-xl border border-slate-300 bg-slate-50 shrink-0">
            <img src={qrDataUrl} alt="OPD Verification QR Code" className="w-40 h-40 rounded-lg bg-white p-1" />
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#062330] mt-2">
              Scan at Reception Kiosk
            </p>
          </div>
        )}
      </div>

      <div className="mt-5 p-4 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-1">
        <p className="font-bold text-[#062330]">Patient Arrival Instructions</p>
        <p>1. Please arrive 10–15 minutes before your scheduled slot and present this QR pass at Ground Floor Reception.</p>
        <p>2. Keep your live token ready on the waiting area Digital Queue Display Board.</p>
        <p>3. For emergency symptoms or urgent assistance, call +91 95526 25262 or visit Casualty (Room 001, Ground Floor).</p>
      </div>

      <div className="mt-6 pt-3 border-t border-slate-200 flex items-center justify-between text-[10px] text-slate-500">
        <span>System-generated verified pass &bull; HealPath (Sanjeevan Hospital, Yavatmal)</span>
        <span>Valid only for scheduled OPD visit</span>
      </div>
    </div>
  );
}

/**
 * Renders a crisp printable diagnostic lab booking receipt with itemized fees.
 */
export function PrintableLabReceipt({ booking }) {
  if (!booking) return null;
  const items = Array.isArray(booking.items) ? booking.items : [];
  const patientLabel = booking.family_member_name
    ? `${booking.family_member_name}${booking.family_member_relation ? ` (${booking.family_member_relation})` : ''}`
    : booking.patient_name || 'Registered Patient';
  const collectionLabel =
    booking.collection_type === 'home_sample'
      ? 'Home Sample Pickup'
      : 'Walk-in — Central Pathology / Imaging (Ground Floor)';

  return (
    <div className="max-w-[180mm] mx-auto bg-white text-[#062330] font-sans">
      <PrintLetterhead docType="LAB BOOKING RECEIPT" refCode={booking.booking_code} />

      <div className="grid grid-cols-2 gap-3 text-xs border border-slate-200 rounded-xl p-4 bg-slate-50 mb-5">
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Patient</span>
          <span className="font-bold text-[#062330]">{patientLabel}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Booking Status</span>
          <span className="font-bold uppercase text-[#006B88]">
            {String(booking.status || 'booked').replace(/_/g, ' ')}
          </span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Preferred Date &amp; Slot</span>
          <span className="font-bold text-[#062330]">
            {booking.preferred_date} &bull; {booking.slot_window}
          </span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Collection Mode</span>
          <span className="font-bold text-[#062330]">{collectionLabel}</span>
        </div>
        {booking.contact_address && (
          <div className="col-span-2">
            <span className="text-[10px] uppercase font-bold text-slate-500 block">Pickup Address</span>
            <span className="font-semibold text-[#062330]">{booking.contact_address}</span>
          </div>
        )}
        {booking.notes && (
          <div className="col-span-2">
            <span className="text-[10px] uppercase font-bold text-slate-500 block">Notes</span>
            <span className="text-slate-700">{booking.notes}</span>
          </div>
        )}
      </div>

      <table className="w-full text-xs border-collapse border border-slate-300 mb-4">
        <thead>
          <tr className="bg-[#062330] text-white text-left">
            <th className="py-2.5 px-3 border border-[#062330] font-bold w-[16%]">Code</th>
            <th className="py-2.5 px-3 border border-[#062330] font-bold">Diagnostic Test</th>
            <th className="py-2.5 px-3 border border-[#062330] font-bold w-[18%]">Category</th>
            <th className="py-2.5 px-3 border border-[#062330] font-bold text-center w-[14%]">Fasting</th>
            <th className="py-2.5 px-3 border border-[#062330] font-bold text-right w-[18%]">Fee (₹)</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, idx) => (
            <tr key={it.test_code || idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
              <td className="py-2 px-3 border border-slate-200 font-mono font-bold text-[#006B88]">
                {it.test_code || '—'}
              </td>
              <td className="py-2 px-3 border border-slate-200 font-semibold text-[#062330]">
                {it.name}
              </td>
              <td className="py-2 px-3 border border-slate-200 capitalize text-slate-600">
                {it.category || 'diagnostic'}
              </td>
              <td className="py-2 px-3 border border-slate-200 text-center text-slate-700">
                {it.fasting_required ? 'Yes (8–12h)' : 'No'}
              </td>
              <td className="py-2 px-3 border border-slate-200 text-right font-mono font-bold text-[#062330]">
                ₹{Number(it.fee || 0).toLocaleString('en-IN')}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-[#EBF6F9]">
            <td colSpan={4} className="py-2.5 px-3 border border-slate-300 text-right font-black text-[#062330]">
              Total Payable at Pathology / Billing Desk
            </td>
            <td className="py-2.5 px-3 border border-slate-300 text-right font-mono font-black text-sm text-[#062330]">
              ₹{Number(booking.total_amount || 0).toLocaleString('en-IN')}
            </td>
          </tr>
        </tfoot>
      </table>

      {booking.fasting_required && (
        <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-300 text-[11px] font-semibold text-amber-950">
          Fasting Reminder: Please fast for 8–12 hours prior to sample collection (plain water is permitted).
        </div>
      )}

      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-[10.5px] text-slate-600 space-y-1">
        <p className="font-bold text-[#062330]">Important Information</p>
        <p>&bull; Indicative diagnostic rates — payment is collected directly at the Pathology / Billing Desk during sample collection.</p>
        <p>&bull; Bring this booking receipt (printed or on phone) along with your photo ID or prescription, if advised.</p>
        <p>&bull; For queries or rescheduling, contact Sanjeevan Hospital Reception at +91 95526 25262.</p>
      </div>

      <div className="mt-6 pt-3 border-t border-slate-200 flex items-center justify-between text-[10px] text-slate-500">
        <span>System-generated booking receipt &bull; HealPath (Sanjeevan Hospital, Yavatmal)</span>
        <span>Subject to confirmation at lab desk</span>
      </div>
    </div>
  );
}
