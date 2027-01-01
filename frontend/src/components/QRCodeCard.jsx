import React, { useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import { Download, Printer, QrCode, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { buildAppHashUrl } from '../utils/assets';
import { PrintableOPDPass, usePrintSheet } from './PrintLetterhead';

export function QRCodeCard({
  value,
  token,
  tokenNumber,
  patientName,
  departmentName,
  doctorName,
  room,
  appointmentCode,
  isAppointment = false,
  details,
  title,
  subtitle,
  secureHash,
}) {
  const canvasRef = useRef(null);
  const { t } = useLanguage();
  const { triggerPrint, printPortal } = usePrintSheet();

  const resolvedTokenNumber = tokenNumber || token?.token_number;
  const resolvedPatientName = patientName || token?.patient?.name;
  const resolvedDeptName = departmentName || token?.department_name;
  const resolvedDoctorName = doctorName || token?.doctor_name;
  const resolvedRoom = room || token?.room;
  const resolvedCode = isAppointment ? appointmentCode : resolvedTokenNumber;
  const resolvedHash = secureHash || token?.secure_hash;

  const resolvedValue =
    value ||
    (resolvedHash
      ? buildAppHashUrl(`/checkin?secure=${encodeURIComponent(resolvedHash)}`)
      : resolvedCode
      ? buildAppHashUrl(`/checkin?code=${encodeURIComponent(resolvedCode)}`)
      : '');

  useEffect(() => {
    if (canvasRef.current && resolvedValue) {
      QRCode.toCanvas(
        canvasRef.current,
        resolvedValue,
        {
          width: 180,
          margin: 2,
          color: {
            dark: '#003B4D',
            light: '#ffffff',
          },
        },
        (error) => {
          if (error) console.error('Error generating QR:', error);
        }
      );
    }
  }, [resolvedValue]);

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `HealPath-${resolvedCode || 'QR-Pass'}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handlePrint = () => {
    const qrDataUrl = canvasRef.current ? canvasRef.current.toDataURL('image/png') : '';
    triggerPrint(
      <PrintableOPDPass
        isAppointment={isAppointment}
        code={resolvedCode}
        title={title}
        subtitle={subtitle}
        detailRows={detailRows}
        qrDataUrl={qrDataUrl}
      />
    );
  };

  const detailRows =
    Array.isArray(details) && details.length > 0
      ? details
      : [
          resolvedPatientName && { label: 'Patient', value: resolvedPatientName },
          resolvedDeptName && { label: 'Department', value: resolvedDeptName },
          resolvedDoctorName && { label: 'Doctor', value: resolvedDoctorName },
          resolvedRoom && { label: 'Cabin / Room', value: resolvedRoom },
        ].filter(Boolean);

  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xl max-w-sm mx-auto text-center space-y-4 print:shadow-none print:border-none">
      {/* Header Badge */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div className="flex items-center space-x-1.5 text-teal-700 font-bold text-xs">
          <ShieldCheck className="w-4 h-4 text-teal-600" />
          <span>HealPath Verified</span>
        </div>
        <span className="text-[10px] bg-teal-50 text-teal-700 font-semibold px-2 py-0.5 rounded-full border border-teal-200">
          {isAppointment ? 'APPOINTMENT' : 'OPD TOKEN'}
        </span>
      </div>

      {/* Token / Appointment Code */}
      <div className="space-y-1">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
          {title || (isAppointment ? t('appointmentCode') : t('yourToken'))}
        </p>
        <p className="text-4xl font-black text-slate-900 tracking-tight font-mono">
          {resolvedCode || '—'}
        </p>
        {subtitle && <p className="text-xs text-slate-500 font-medium">{subtitle}</p>}
      </div>

      {/* Patient & Clinic Details */}
      {detailRows.length > 0 && (
        <div className="bg-slate-50 rounded-2xl p-3 text-xs space-y-1 text-slate-700 border border-slate-100">
          {detailRows.map((row, idx) => (
            <div key={idx} className="flex justify-between font-medium">
              <span className="text-slate-500">{row.label}:</span>
              <span className="font-bold text-slate-900">{row.value}</span>
            </div>
          ))}
        </div>
      )}

      {/* Canvas QR Code */}
      <div className="flex flex-col items-center justify-center p-3 bg-slate-50/80 rounded-2xl border border-slate-100">
        <canvas ref={canvasRef} className="rounded-xl shadow-sm" />
        <p className="text-[11px] text-slate-500 font-medium mt-2 flex items-center space-x-1">
          <QrCode className="w-3.5 h-3.5 text-slate-400" />
          <span>{t('scanQr')}</span>
        </p>
      </div>

      {/* Action Buttons (Hidden on Print) */}
      <div className="flex items-center justify-center space-x-2 pt-1 print:hidden">
        <button
          type="button"
          onClick={handleDownload}
          className="flex-1 inline-flex items-center justify-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t('downloadToken')}</span>
        </button>
        <button
          type="button"
          onClick={handlePrint}
          className="inline-flex items-center justify-center space-x-1.5 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs transition shadow-sm"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>Print</span>
        </button>
      </div>
      {printPortal}
    </div>
  );
}
