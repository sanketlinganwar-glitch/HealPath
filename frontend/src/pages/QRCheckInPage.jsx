import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import {
  QrCode,
  Camera,
  Keyboard,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Clock,
  RefreshCw,
  Monitor,
  Ticket,
  MapPin,
  SwitchCamera,
  StopCircle,
  Play,
  ArrowRight,
  CalendarPlus,
  UserCheck,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { verifyQrCheckIn, showToast, saveTokenCapability } from '../api/client';
import { useLanguage } from '../context/LanguageContext';

const READER_ELEMENT_ID = 'healpath-qr-reader';
const FILE_READER_ELEMENT_ID = 'healpath-qr-file-reader';

function playScanBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.18);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
    osc.onended = () => {
      ctx.close().catch(() => {});
    };
    setTimeout(() => {
      if (ctx.state !== 'closed') {
        ctx.close().catch(() => {});
      }
    }, 350);
  } catch {
    // Ignore audio context restriction errors
  }
}

export function QRCheckInPage() {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState('scanner'); // 'scanner' | 'manual'
  const [viewState, setViewState] = useState('idle'); // 'idle' | 'loading' | 'success' | 'already' | 'expired' | 'error'
  const [resultData, setResultData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Scanner state
  const [isScanning, setIsScanning] = useState(false);
  const [facingMode, setFacingMode] = useState('environment');
  const [scannerAlert, setScannerAlert] = useState('Point your camera at your HealPath QR pass or upload a saved QR image.');
  const [fileDecoding, setFileDecoding] = useState(false);

  // Manual entry state
  const [manualCode, setManualCode] = useState('');
  const [manualPhone, setManualPhone] = useState('');

  const scannerRef = useRef(null);
  const cameraOpPromiseRef = useRef(null);
  const scanSessionRef = useRef(0);
  const fileInputRef = useRef(null);
  const isMountedRef = useRef(true);
  const autoCheckedKeyRef = useRef(null);

  const stopCamera = useCallback(async () => {
    scanSessionRef.current += 1;
    if (cameraOpPromiseRef.current) {
      try {
        await cameraOpPromiseRef.current;
      } catch {
        // Wait for any in-flight camera initialization to settle before clearing
      }
      cameraOpPromiseRef.current = null;
    }
    const inst = scannerRef.current;
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
        await inst.clear();
      } catch {
        // Ignore cleanup errors when stream is already closed
      }
      scannerRef.current = null;
    }
    if (isMountedRef.current) {
      setIsScanning(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera, searchParams]);

  const performVerification = useCallback(async (payload) => {
    await stopCamera();
    setViewState('loading');
    setErrorMsg('');

    try {
      const data = await verifyQrCheckIn(payload);
      if (!isMountedRef.current) return;

      const cap = data?.token?.secure_hash || payload?.secure_hash || searchParams.get('secure') || searchParams.get('secure_hash');
      if (data?.token?.id && cap) {
        saveTokenCapability(data.token.id, cap);
      }
      setResultData(data);
      if (data.status === 'already_checked_in' || data.status === 'completed') {
        setViewState('already');
        showToast(data.message || 'Pass already checked in.', 'info');
      } else {
        setViewState('success');
        showToast(data.message || 'Check-in confirmed!', 'success');
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      const status = err.response?.status;
      const detail =
        err.response?.data?.detail ||
        err.response?.data?.message ||
        'Unable to verify QR pass. Please confirm the code or visit reception.';

      setErrorMsg(detail);
      if (status === 410) {
        setViewState('expired');
      } else {
        setViewState('error');
      }
    }
  }, [stopCamera, searchParams]);

  // Auto-verify if launched directly from a scanned QR URL (?code=..., ?secure=..., ?token=..., ?uhid=...)
  useEffect(() => {
    const code = searchParams.get('code');
    const token = searchParams.get('token');
    const sig = searchParams.get('sig');
    const secure = searchParams.get('secure') || searchParams.get('secure_hash');
    const uhid = searchParams.get('uhid');
    const phone = searchParams.get('phone');
    const apptId = searchParams.get('appointment_id');

    const queryKey = searchParams.toString();
    if (!queryKey || autoCheckedKeyRef.current === queryKey) return;

    if (code || token || secure || uhid || phone || apptId) {
      autoCheckedKeyRef.current = queryKey;
      performVerification({
        code: code || uhid || (apptId ? `appointment_id=${apptId}` : undefined),
        token: token || undefined,
        sig: sig || undefined,
        secure_hash: secure || undefined,
        phone: phone || undefined,
      });
    }
  }, [searchParams, performVerification]);

  const startCamera = async (overrideFacingMode) => {
    const targetFacing = overrideFacingMode || facingMode;
    setScannerAlert('Requesting camera access...');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setScannerAlert('Camera API unavailable on this browser/device. Use "Upload QR Image" or "Manual Entry".');
      return;
    }

    await stopCamera();
    const mySession = ++scanSessionRef.current;

    const qr = new Html5Qrcode(READER_ELEMENT_ID);
    scannerRef.current = qr;
    const startPromise = qr.start(
      { facingMode: targetFacing },
      { fps: 10, qrbox: { width: 230, height: 230 } },
      (decodedText) => {
        playScanBeep();
        performVerification({ code: decodedText });
      },
      () => {
        // Ignore per-frame decode misses
      }
    );
    cameraOpPromiseRef.current = startPromise;

    try {
      await startPromise;
      cameraOpPromiseRef.current = null;

      if (mySession !== scanSessionRef.current) {
        await stopCamera();
        return;
      }

      if (isMountedRef.current) {
        setIsScanning(true);
        setScannerAlert('Camera active — hold QR pass steady inside the frame.');
      }
    } catch (err) {
      cameraOpPromiseRef.current = null;
      console.warn('Camera start error:', err);
      const stale = mySession !== scanSessionRef.current;
      await stopCamera();
      if (!stale && isMountedRef.current) {
        setScannerAlert(
          'Could not access camera (permission denied or no camera attached). You can upload a QR image below or switch to Manual Entry.'
        );
      }
    }
  };

  const handleSwitchCamera = async () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    await startCamera(nextFacing);
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    await stopCamera();
    setFileDecoding(true);
    setScannerAlert('Decoding uploaded QR image...');

    try {
      const fileScanner = new Html5Qrcode(FILE_READER_ELEMENT_ID);
      const decodedText = await fileScanner.scanFile(file, false);
      try {
        await fileScanner.clear();
      } catch {
        // Ignore clear errors
      }
      playScanBeep();
      await performVerification({ code: decodedText });
    } catch (err) {
      console.warn('QR file decode failed:', err);
      setScannerAlert('No readable QR code detected in that image. Try uploading a clear QR PNG or use Manual Entry.');
      showToast('Could not read QR code from uploaded image.', 'warning');
    } finally {
      if (isMountedRef.current) {
        setFileDecoding(false);
      }
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    const cleanedCode = manualCode.trim();
    const cleanedPhone = manualPhone.trim();
    if (!cleanedCode && !cleanedPhone) return;

    await performVerification({
      code: cleanedCode || undefined,
      phone: cleanedPhone || undefined,
    });
  };

  const handleReset = () => {
    setViewState('idle');
    setResultData(null);
    setErrorMsg('');
    setScannerAlert('Point your camera at your HealPath QR pass or upload a saved QR image.');
  };

  const switchMode = async (nextMode) => {
    if (nextMode !== 'scanner') {
      await stopCamera();
    }
    setMode(nextMode);
  };

  const activeToken = resultData?.token;
  const activeAppt = resultData?.appointment;
  const displayTokenNum = activeToken?.token_number || activeAppt?.appointment_code || resultData?.token_number || 'CONFIRMED';
  const displayRoom = activeToken?.room || activeAppt?.room || resultData?.room || 'OPD Reception Counter';
  const displayDoctor = activeToken?.doctor_name || activeAppt?.doctor_name || resultData?.doctor_name || 'Duty Specialist';
  const displayDept = activeToken?.department_name || activeAppt?.department_name || resultData?.department_name || 'General OPD';
  const displayPatient = activeToken?.patient?.name || activeAppt?.patient?.name || resultData?.patient_name || 'Patient';

  return (
    <div className="min-h-[82vh] py-10 px-4 sm:px-6 lg:px-8 flex items-center justify-center bg-gradient-to-b from-[#F4FAFC] to-[#E6F4F8]">
      <div className="max-w-xl w-full bg-white rounded-3xl border border-[#D5E7ED] shadow-2xl shadow-[#003B4D]/10 overflow-hidden border-t-4 border-t-[#007C9E]">
        {/* Top Kiosk Header */}
        <div className="px-6 pt-7 pb-5 text-center border-b border-slate-100 bg-[#F0F8FA]/70">
          <div className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-[#FEF6DF] border border-[#FDB931]/60 text-[#0F2A33] text-[11px] font-bold uppercase tracking-wider mb-3">
            <ShieldCheck className="w-3.5 h-3.5 text-[#007C9E]" />
            <span>{t('qrKioskBadge')}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#003B4D] tracking-tight">
            {t('qrCheckinTitle')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {t('qrCheckinSub')}
          </p>
        </div>

        {/* Mode Switcher Tabs (Only visible when idle) */}
        {viewState === 'idle' && (
          <div className="px-6 pt-5">
            <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-2xl gap-1">
              <button
                type="button"
                onClick={() => switchMode('scanner')}
                className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center space-x-2 transition ${
                  mode === 'scanner'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Camera className="w-4 h-4 text-teal-600" />
                <span>{t('qrScannerTab')}</span>
              </button>
              <button
                type="button"
                onClick={() => switchMode('manual')}
                className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center space-x-2 transition ${
                  mode === 'manual'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Keyboard className="w-4 h-4 text-teal-600" />
                <span>{t('manualEntryTab')}</span>
              </button>
            </div>
          </div>
        )}

        <div className="p-6 sm:p-7">
          {/* Hidden mount element exclusively for scanFile() */}
          <div id={FILE_READER_ELEMENT_ID} className="hidden" />

          {/* STATE 1: SCANNER */}
          {viewState === 'idle' && mode === 'scanner' && (
            <div className="space-y-4">
              <div className="relative bg-slate-950 rounded-2xl overflow-hidden border-2 border-slate-200 min-h-[260px] flex flex-col items-center justify-center">
                {!isScanning && (
                  <div className="p-6 text-center space-y-2 z-10">
                    <div className="w-16 h-16 rounded-2xl bg-teal-500/15 border border-teal-400/30 text-teal-400 flex items-center justify-center mx-auto mb-2">
                      <QrCode className="w-9 h-9" />
                    </div>
                    <h3 className="text-sm font-bold text-white">Ready to Scan Digital Pass</h3>
                    <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                      Start your webcam/phone camera OR upload a downloaded HealPath QR pass image.
                    </p>
                  </div>
                )}
                <div id={READER_ELEMENT_ID} className={`w-full ${isScanning ? 'block' : 'hidden'}`} />
              </div>

              {/* Camera & Upload Action Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {!isScanning ? (
                  <button
                    type="button"
                    onClick={() => startCamera()}
                    className="py-3 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-teal-600/20 flex items-center justify-center space-x-2 transition touch-target"
                  >
                    <Play className="w-4 h-4" />
                    <span>{t('startCameraBtn')}</span>
                  </button>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="py-3 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center justify-center space-x-1.5 transition"
                    >
                      <StopCircle className="w-4 h-4" />
                      <span>Stop</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSwitchCamera}
                      className="py-3 px-3 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs flex items-center justify-center space-x-1.5 transition"
                    >
                      <SwitchCamera className="w-4 h-4" />
                      <span>Flip Cam</span>
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={fileDecoding}
                  onClick={() => fileInputRef.current?.click()}
                  className="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold text-xs sm:text-sm flex items-center justify-center space-x-2 transition touch-target disabled:opacity-50"
                >
                  <Upload className="w-4 h-4 text-teal-700" />
                  <span>{fileDecoding ? 'Reading QR...' : t('uploadQrBtn')}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </div>

              <p className="text-center text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2">
                {scannerAlert}
              </p>
            </div>
          )}

          {/* STATE 2: MANUAL ENTRY */}
          {viewState === 'idle' && mode === 'manual' && (
            <form onSubmit={handleManualSubmit} className="space-y-4">
              <div className="bg-teal-50/70 border border-teal-200 rounded-2xl p-3.5 text-xs text-teal-900 flex items-start space-x-2.5">
                <Sparkles className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Accepted Check-In Identifiers:</span> Appointment Code (e.g.{' '}
                  <code className="bg-white px-1 py-0.5 rounded font-mono text-[11px]">APT-C-XXXXXX</code>), Token (e.g.{' '}
                  <code className="bg-white px-1 py-0.5 rounded font-mono text-[11px]">G-003</code>), Health ID (
                  <code className="bg-white px-1 py-0.5 rounded font-mono text-[11px]">SH-445001-...</code>), or 10-digit Mobile Number.
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Appointment Code / Token / UHID / Mobile *
                </label>
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="e.g. APT-C-1A2B3C or G-003 or 9899011111"
                  required={!manualPhone.trim()}
                  className="w-full px-4 py-3 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600 focus:bg-white transition"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Registered Mobile Number (Optional Verification)
                </label>
                <input
                  type="tel"
                  maxLength={15}
                  value={manualPhone}
                  onChange={(e) => setManualPhone(e.target.value.replace(/[^\d+]/g, ''))}
                  placeholder="10-digit mobile number"
                  className="w-full px-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600 focus:bg-white transition"
                />
              </div>

              <button
                type="submit"
                className="w-full py-3.5 px-5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-sm shadow-lg shadow-teal-600/25 flex items-center justify-center space-x-2 transition touch-target"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>Verify & Confirm Check-In</span>
              </button>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>Need a new appointment code?</span>
                <Link to="/book-appointment" className="text-teal-700 font-bold hover:underline flex items-center space-x-1">
                  <span>Book Appointment</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </form>
          )}

          {/* STATE 3: LOADING */}
          {viewState === 'loading' && (
            <div className="py-12 text-center space-y-4">
              <RefreshCw className="w-12 h-12 text-teal-600 animate-spin mx-auto" />
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">Verifying Digital Pass...</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Confirming arrival with HealPath hospital queue engine.
                </p>
              </div>
            </div>
          )}

          {/* STATE 4 & 5: SUCCESS OR ALREADY CHECKED IN */}
          {(viewState === 'success' || viewState === 'already') && (
            <div className="text-center space-y-5 animate-fadeIn">
              <div
                className={`w-16 h-16 rounded-full mx-auto flex items-center justify-center shadow-md ${
                  viewState === 'success'
                    ? 'bg-emerald-100 text-emerald-600'
                    : 'bg-amber-100 text-amber-600'
                }`}
              >
                {viewState === 'success' ? (
                  <CheckCircle2 className="w-9 h-9" />
                ) : (
                  <UserCheck className="w-9 h-9" />
                )}
              </div>

              <div>
                <h2
                  className={`text-2xl font-black tracking-tight ${
                    viewState === 'success' ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {resultData?.status === 'requeued'
                    ? 'Token Restored to Queue!'
                    : resultData?.status === 'completed'
                    ? 'Consultation Completed'
                    : viewState === 'success'
                    ? 'Checked In Successfully!'
                    : 'Already Checked In!'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  {resultData?.message || 'Arrival verified in hospital queue.'}
                </p>
              </div>

              {/* Token Highlight Card */}
              <div className="bg-gradient-to-br from-slate-900 via-teal-950 to-slate-900 text-white rounded-2xl p-5 shadow-lg space-y-2">
                <span className="text-[10px] uppercase tracking-widest font-bold text-teal-300">
                  Live OPD Queue Token
                </span>
                <div className="text-5xl font-black font-mono tracking-tight text-white">
                  {displayTokenNum}
                </div>
                <div className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-xs font-bold">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Proceed to {displayRoom}</span>
                </div>
              </div>

              {/* Metadata Grid */}
              <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-4 text-xs space-y-2 text-left">
                <div className="flex justify-between">
                  <span className="text-slate-500">Patient Name</span>
                  <span className="font-bold text-slate-900">{displayPatient}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Department</span>
                  <span className="font-semibold text-teal-700">{displayDept}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Consulting Doctor</span>
                  <span className="font-semibold text-slate-900">{displayDoctor}</span>
                </div>
                {activeToken?.position != null && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Live Queue Position</span>
                    <span className="font-bold text-blue-700">
                      #{activeToken.position} (~{activeToken.est_wait_min ?? 0} min wait)
                    </span>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {activeToken?.id ? (
                  <Link
                    to={
                      (activeToken.secure_hash || searchParams.get('secure') || searchParams.get('secure_hash'))
                        ? `/patient/track/${activeToken.id}?secure=${encodeURIComponent(
                            activeToken.secure_hash || searchParams.get('secure') || searchParams.get('secure_hash')
                          )}`
                        : `/patient/track/${activeToken.id}`
                    }
                    className="py-3 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center space-x-2 shadow-md shadow-teal-600/20 transition"
                  >
                    <Ticket className="w-4 h-4" />
                    <span>Track Live Turn</span>
                  </Link>
                ) : (
                  <Link
                    to="/display"
                    className="py-3 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center space-x-2 shadow-md shadow-teal-600/20 transition"
                  >
                    <Monitor className="w-4 h-4" />
                    <span>Queue Display Board</span>
                  </Link>
                )}

                <button
                  type="button"
                  onClick={handleReset}
                  className="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs sm:text-sm flex items-center justify-center space-x-2 transition"
                >
                  <QrCode className="w-4 h-4" />
                  <span>Scan Another Pass</span>
                </button>
              </div>
            </div>
          )}

          {/* STATE 6: EXPIRED / CANCELLED */}
          {viewState === 'expired' && (
            <div className="text-center space-y-4 py-4">
              <div className="w-16 h-16 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
                <Clock className="w-9 h-9" />
              </div>
              <div>
                <h2 className="text-xl font-black text-rose-700">Appointment Slot Unavailable</h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">{errorMsg}</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                <Link
                  to="/book-appointment"
                  className="py-3 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center space-x-2"
                >
                  <CalendarPlus className="w-4 h-4" />
                  <span>Book New Slot</span>
                </Link>
                <button
                  type="button"
                  onClick={handleReset}
                  className="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs sm:text-sm"
                >
                  Try Another Code
                </button>
              </div>
            </div>
          )}

          {/* STATE 7: ERROR */}
          {viewState === 'error' && (
            <div className="text-center space-y-4 py-4">
              <div className="w-16 h-16 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
                <AlertTriangle className="w-9 h-9" />
              </div>
              <div>
                <h2 className="text-xl font-black text-rose-700">Check-In Verification Failed</h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">{errorMsg}</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    handleReset();
                    setMode('scanner');
                  }}
                  className="py-3 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs sm:text-sm"
                >
                  Try Scanning Again
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleReset();
                    setMode('manual');
                  }}
                  className="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs sm:text-sm"
                >
                  Enter Code Manually
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
