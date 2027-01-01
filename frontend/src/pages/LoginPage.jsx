import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  Lock,
  User,
  Key,
  ArrowRight,
  ShieldCheck,
  HeartPulse,
  Phone,
  Mail,
  CheckCircle2,
  RefreshCw,
  Eye,
  EyeOff,
  LogOut,
  AlertTriangle,
  FlaskConical,
} from 'lucide-react';
import { getPatientAuthConfig } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { sanitizeNextRoute } from '../utils/assets';

const SHOW_DEV_QUICK_FILL =
  import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEMO_CREDENTIALS === 'true';

function resolvePortalDestination(safeNext) {
  if (!safeNext) return null;
  if (safeNext.startsWith('/admin')) {
    return {
      title: 'Command Center Alerts & Revenue',
      roleHint: 'Requires Hospital Admin Staff account',
      summary: 'Unified critical alerts panel, Revenue vs Operating Expenses P&L, billing ledger & bottleneck analytics.',
      tone: 'bg-rose-50 border-rose-200 text-rose-950',
      badgeTone: 'bg-rose-600 text-white',
      requiredRoles: ['admin'],
    };
  }
  if (safeNext.startsWith('/reception')) {
    return {
      title: 'Reception OPD Billing & Queue Desk',
      roleHint: 'Requires Receptionist or Admin Staff account',
      summary: 'Walk-in token generation, UPI/Cash/Card/Insurance fee collection, invoices & emergency triage.',
      tone: 'bg-emerald-50 border-emerald-200 text-emerald-950',
      badgeTone: 'bg-emerald-600 text-white',
      requiredRoles: ['receptionist', 'admin'],
    };
  }
  if (safeNext.startsWith('/doctor')) {
    return {
      title: 'Doctor Consultation Console',
      roleHint: 'Requires Doctor or Admin account',
      summary: 'OPD patient queue, digital prescriptions, AI lab report review queue & video calls.',
      tone: 'bg-blue-50 border-blue-200 text-blue-950',
      badgeTone: 'bg-blue-600 text-white',
      requiredRoles: ['doctor', 'admin'],
    };
  }
  if (safeNext.includes('reports') || safeNext.startsWith('/lab-analyzer')) {
    return {
      title: 'AI Medical Report Analyzer & Health Wallet',
      roleHint: 'Patient Sign-In (Google or Hospital Mobile OTP)',
      summary: 'Upload CBC, blood sugar, lipid or thyroid photos/PDFs for OCR extraction, EN/HI/MR explanations & doctor flags.',
      tone: 'bg-teal-50 border-teal-200 text-teal-950',
      badgeTone: 'bg-teal-600 text-white',
      requiredRoles: ['patient'],
    };
  }
  return {
    title: 'Sanjeevan Protected Portal',
    roleHint: 'Sign in with authorized account',
    summary: `Continue to ${safeNext} after signing in.`,
    tone: 'bg-slate-50 border-slate-200 text-slate-900',
    badgeTone: 'bg-slate-700 text-white',
    requiredRoles: [],
  };
}

export function LoginPage() {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const rawNext = searchParams.get('next') || '';
  const safeNext = sanitizeNextRoute(rawNext);
  const switchRequested = searchParams.get('switch') === '1';
  const requiredRolesParam = searchParams.get('required') || '';
  const portalInfo = resolvePortalDestination(safeNext);

  const [activeTab, setActiveTab] = useState(requestedTab === 'staff' ? 'staff' : 'patient'); // 'patient' | 'staff'

  useEffect(() => {
    if (requestedTab === 'staff' || requestedTab === 'patient') {
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showStaffPassword, setShowStaffPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [deliveryChannel, setDeliveryChannel] = useState('sms');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [googleClientId, setGoogleClientId] = useState(
    (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim()
  );
  const [googleScriptReady, setGoogleScriptReady] = useState(false);
  const googleBtnRef = useRef(null);
  const {
    user,
    isAuthenticated,
    logout,
    login,
    requestPatientOtp,
    verifyPatientOtp,
    loginPatientWithGoogle,
  } = useAuth();
  const navigate = useNavigate();

  const extractApiError = (err, fallback) => {
    const rawDetail = err.response?.data?.detail;
    if (typeof rawDetail === 'string') return rawDetail;
    if (Array.isArray(rawDetail)) {
      return rawDetail.map((d) => d?.msg || 'Validation error').join(', ');
    }
    return fallback;
  };

  useEffect(() => {
    let cancelled = false;
    getPatientAuthConfig()
      .then((cfg) => {
        if (!cancelled && cfg?.google_client_id && !googleClientId) {
          setGoogleClientId(cfg.google_client_id);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [googleClientId]);

  const handleGoogleCredential = useCallback(
    async (response) => {
      if (!response?.credential) {
        setErrorMsg('Google sign-in was cancelled.');
        return;
      }
      setLoading(true);
      setErrorMsg('');
      setStatusMsg('');
      try {
        const res = await loginPatientWithGoogle(response.credential);
        if (res.status === 'authenticated') {
          navigate(
            safeNext && (safeNext.startsWith('/patient') || safeNext.startsWith('/lab-analyzer'))
              ? safeNext
              : '/patient/dashboard'
          );
        }
      } catch (err) {
        setErrorMsg(extractApiError(err, 'Google sign-in failed. Please try again.'));
      } finally {
        setLoading(false);
      }
    },
    [loginPatientWithGoogle, navigate, safeNext]
  );

  useEffect(() => {
    if (!googleClientId) return;
    if (window.google?.accounts?.id) {
      setGoogleScriptReady(true);
      return;
    }
    let script = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    const onLoad = () => setGoogleScriptReady(true);
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    script.addEventListener('load', onLoad);
    return () => {
      script.removeEventListener('load', onLoad);
    };
  }, [googleClientId]);

  useEffect(() => {
    if (
      activeTab !== 'patient' ||
      !googleClientId ||
      !googleScriptReady ||
      otpSent ||
      !googleBtnRef.current ||
      !window.google?.accounts?.id
    ) {
      return;
    }
    window.google.accounts.id.initialize({
      client_id: googleClientId,
      callback: handleGoogleCredential,
    });
    googleBtnRef.current.replaceChildren();
    const containerWidth = Math.min(Math.max(googleBtnRef.current.offsetWidth || 320, 220), 400);
    window.google.accounts.id.renderButton(googleBtnRef.current, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      shape: 'pill',
      width: containerWidth,
    });
  }, [activeTab, googleClientId, googleScriptReady, otpSent, handleGoogleCredential]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handleStaffLogin = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setErrorMsg('Please enter both username and password.');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const userData = await login(username.trim(), password.trim());
      if (userData.role === 'admin') {
        navigate(safeNext && !safeNext.startsWith('/patient') ? safeNext : '/admin');
      } else if (userData.role === 'receptionist') {
        navigate(safeNext.startsWith('/reception') ? safeNext : '/reception');
      } else if (userData.role === 'doctor') {
        navigate(safeNext.startsWith('/doctor') ? safeNext : '/doctor');
      } else {
        navigate('/');
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || 'Invalid username or password.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async (e) => {
    if (e) e.preventDefault();
    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      setErrorMsg('Please enter a valid 10-digit mobile number.');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await requestPatientOtp(cleanPhone, email.trim() || null);
      const channel = res.delivery_channel || 'sms';
      setDeliveryChannel(channel);
      setOtpSent(true);
      setOtp('');
      setResendCooldown(res.resend_cooldown_seconds || 30);
      if (channel === 'dev_mock') {
        setStatusMsg('');
        setErrorMsg(
          'Live SMS/Email OTP gateway is not configured on this server (dev_mock mode) — no external OTP was sent. Configure Twilio, Fast2SMS, Brevo, or Resend keys in backend environment.'
        );
      } else {
        setStatusMsg(res.message || 'Verification OTP sent.');
      }
    } catch (err) {
      const retry = err.response?.headers?.['retry-after'];
      if (retry && !Number.isNaN(Number(retry))) {
        setResendCooldown(Number(retry));
      }
      const rawDetail = err.response?.data?.detail;
      const detail =
        typeof rawDetail === 'string'
          ? rawDetail
          : Array.isArray(rawDetail)
            ? rawDetail.map((d) => d?.msg || 'Validation error').join(', ')
            : 'Unable to send verification OTP at this time.';
      setErrorMsg(detail);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const cleanPhone = phone.replace(/\D/g, '');
    const cleanOtp = otp.replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      setErrorMsg('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (cleanOtp.length !== 6) {
      setErrorMsg('Please enter the 6-digit verification OTP.');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    try {
      await verifyPatientOtp(cleanPhone, cleanOtp);
      navigate(
        safeNext && (safeNext.startsWith('/patient') || safeNext.startsWith('/lab-analyzer'))
          ? safeNext
          : '/patient/dashboard'
      );
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || 'OTP verification failed. Please check the code and retry.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[82vh] flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full bg-white rounded-3xl shadow-xl border border-slate-200/90 p-6 sm:p-8 space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-tr from-[#007C9E] to-[#2582A1] flex items-center justify-center text-white shadow-lg shadow-[#007C9E]/25 border border-[#FDB931]/40">
            <Activity className="w-8 h-8 stroke-[2.5]" />
          </div>
          <h1 className="text-2xl font-black text-[#003B4D] tracking-tight">
            {t('portalHeader')}
          </h1>
          <p className="text-xs text-slate-500 font-medium">
            {t('hospitalSubtitle')}
          </p>
        </div>

        {/* Destination Context Banner */}
        {portalInfo && (
          <div className={`p-3.5 rounded-2xl border text-xs space-y-1.5 ${portalInfo.tone}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-black text-xs sm:text-sm">{portalInfo.title}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase shrink-0 ${portalInfo.badgeTone}`}>
                {portalInfo.requiredRoles.includes('patient') ? 'Patient' : 'Staff Auth'}
              </span>
            </div>
            <p className="opacity-85 leading-snug">{portalInfo.summary}</p>
            <p className="text-[11px] font-bold opacity-90">{portalInfo.roleHint}</p>
            {(safeNext.includes('reports') || safeNext.startsWith('/lab-analyzer')) && (
              <div className="pt-1">
                <Link
                  to="/lab-analyzer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-teal-300 text-teal-800 text-[11px] font-extrabold hover:bg-teal-50 transition"
                >
                  <FlaskConical className="w-3.5 h-3.5" />
                  <span>Try Interactive Sample Lab Analyzer Without Signing In</span>
                </Link>
              </div>
            )}
          </div>
        )}

        {/* Active Wrong-Role Session Switcher */}
        {isAuthenticated && (
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-extrabold">
                  Signed in as {user?.name || user?.username || 'User'} ({user?.role})
                </p>
                <p className="text-[11px] text-amber-900">
                  {switchRequested || (requiredRolesParam && !requiredRolesParam.split(',').includes(user?.role))
                    ? `This portal requires ${requiredRolesParam || (portalInfo?.requiredRoles?.join(' or ') || 'a different role')}. Sign out below or sign in with the required account.`
                    : 'You already have an active session. Continue to your dashboard or switch accounts below.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => logout()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out &amp; Switch Account</span>
              </button>
              <Link
                to={
                  user?.role === 'admin'
                    ? '/admin'
                    : user?.role === 'receptionist'
                    ? '/reception'
                    : user?.role === 'doctor'
                    ? '/doctor'
                    : '/patient/dashboard'
                }
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-bold transition"
              >
                Return to My {user?.role} Portal
              </Link>
            </div>
          </div>
        )}

        {/* Tab Switcher */}
        <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-2xl border border-slate-200 text-xs font-bold">
          <button
            type="button"
            onClick={() => { setActiveTab('patient'); setErrorMsg(''); setStatusMsg(''); }}
            className={`py-2.5 px-3 rounded-xl transition-all flex items-center justify-center space-x-1.5 touch-target ${
              activeTab === 'patient'
                ? 'bg-[#007C9E] text-white shadow-md shadow-[#007C9E]/20'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <HeartPulse className="w-4 h-4" />
            <span>{t('healthWalletTab')}</span>
          </button>

          <button
            type="button"
            onClick={() => { setActiveTab('staff'); setErrorMsg(''); setStatusMsg(''); }}
            className={`py-2.5 px-3 rounded-xl transition-all flex items-center justify-center space-x-1.5 touch-target ${
              activeTab === 'staff'
                ? 'bg-[#007C9E] text-white shadow-md shadow-[#007C9E]/20'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Lock className="w-4 h-4" />
            <span>{t('staffPortalTab')}</span>
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium rounded-xl">
            {errorMsg}
          </div>
        )}

        {statusMsg && !errorMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded-xl flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* TAB 1: PATIENT HEALTH WALLET (GOOGLE 1-CLICK + HOSPITAL OTP) */}
        {activeTab === 'patient' ? (
          <div className="space-y-4">
            {!otpSent && (
              <div className="space-y-2">
                <div className="p-3 rounded-2xl bg-[#F4FAFC] border border-[#D5E7ED] space-y-2.5">
                  <p className="text-[11px] font-bold text-[#003B4D] text-center">
                    Instant 1-Click Access &bull; No OTP Needed
                  </p>
                  {googleClientId ? (
                    <div
                      ref={googleBtnRef}
                      className="flex justify-center items-center min-h-[44px]"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setErrorMsg(
                          'Google Sign-In is installed — add GOOGLE_CLIENT_ID in Render Environment to activate 1-click Google login.'
                        )
                      }
                      className="w-full py-3 px-4 bg-white hover:bg-slate-50 text-slate-700 font-bold text-sm rounded-xl border border-slate-300 shadow-sm transition flex items-center justify-center space-x-2.5 touch-target"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                        />
                      </svg>
                      <span>Continue with Google</span>
                    </button>
                  )}
                </div>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200" />
                  <span className="shrink mx-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    OR SIGN IN WITH HOSPITAL OTP
                  </span>
                  <div className="flex-grow border-t border-slate-200" />
                </div>
              </div>
            )}

            <form onSubmit={otpSent ? handleVerifyOtp : handleRequestOtp} className="space-y-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="login-patient-phone" className="text-xs font-bold text-slate-700">Hospital Mobile Number</label>
                  {otpSent && (
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setOtp('');
                        setDeliveryChannel('sms');
                        setStatusMsg('');
                        setErrorMsg('');
                      }}
                      className="text-[11px] font-bold text-[#007C9E] hover:underline"
                    >
                      Change Number / Email
                    </button>
                  )}
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Phone className="w-4 h-4 text-[#007C9E]" />
                  </div>
                  <input
                    id="login-patient-phone"
                    type="tel"
                    maxLength={10}
                    disabled={otpSent}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 10-digit mobile number"
                    className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#007C9E]/20 focus:border-[#007C9E] focus:bg-white font-medium disabled:opacity-70"
                  />
                </div>
                {!otpSent && (
                  <p className="text-[11px] text-slate-400">
                    Used to look up your OPD walk-in tokens, appointments &amp; prescriptions.
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor="login-patient-email" className="text-xs font-bold text-slate-700">
                  Email Address <span className="font-normal text-slate-400">(Optional — for Email OTP delivery)</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Mail className="w-4 h-4 text-[#007C9E]" />
                  </div>
                  <input
                    id="login-patient-email"
                    type="email"
                    disabled={otpSent}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com (receives OTP if SMS is off)"
                    className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#007C9E]/20 focus:border-[#007C9E] focus:bg-white font-medium disabled:opacity-70"
                  />
                </div>
              </div>

              {otpSent && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="login-patient-otp" className="text-xs font-bold text-slate-700">
                      {deliveryChannel === 'email' ? '6-Digit Email Verification OTP' : '6-Digit Verification OTP'}
                    </label>
                    <button
                      type="button"
                      disabled={loading || resendCooldown > 0}
                      onClick={handleRequestOtp}
                      className="text-[11px] font-bold text-[#007C9E] hover:underline disabled:text-slate-400 disabled:no-underline flex items-center space-x-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}</span>
                    </button>
                  </div>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Key className="w-4 h-4 text-[#007C9E]" />
                    </div>
                    <input
                      id="login-patient-otp"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                      placeholder="Enter 6-digit OTP"
                      className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-[#007C9E]/20 focus:border-[#007C9E] focus:bg-white font-bold"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 px-4 bg-[#007C9E] hover:bg-[#00617D] disabled:opacity-50 text-white font-extrabold text-sm rounded-xl transition shadow-md shadow-[#007C9E]/30 flex items-center justify-center space-x-2 touch-target"
              >
                {loading ? (
                  <span>{otpSent ? 'Verifying OTP...' : 'Sending OTP...'}</span>
                ) : otpSent ? (
                  <>
                    <HeartPulse className="w-4 h-4" />
                    <span>Verify OTP &amp; Access Health Wallet</span>
                    <ArrowRight className="w-4 h-4 ml-1" />
                  </>
                ) : (
                  <>
                    <Phone className="w-4 h-4" />
                    <span>Send Verification OTP</span>
                    <ArrowRight className="w-4 h-4 ml-1" />
                  </>
                )}
              </button>

              {SHOW_DEV_QUICK_FILL && (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-[11px] font-bold text-slate-400 mb-2 uppercase tracking-wider text-center">
                    Dev Sandbox Patient Numbers
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                    {['9876543210', '9876543211', '9876543213'].map((num, i) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => { setPhone(num); setOtpSent(false); }}
                        className="p-1.5 bg-slate-50 hover:bg-teal-50 border border-slate-200 rounded-lg text-slate-700 font-semibold text-center transition"
                      >
                        Patient {i + 1}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </form>
          </div>
        ) : (
          /* TAB 2: HOSPITAL STAFF LOGIN */
          <form onSubmit={handleStaffLogin} className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="login-staff-username" className="text-xs font-bold text-slate-700">Staff Username</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4 text-[#007C9E]" />
                </div>
                <input
                  id="login-staff-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter staff username"
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#007C9E]/20 focus:border-[#007C9E] focus:bg-white font-medium"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="login-staff-password" className="text-xs font-bold text-slate-700">Password</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Key className="w-4 h-4 text-[#007C9E]" />
                </div>
                <input
                  id="login-staff-password"
                  type={showStaffPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-10 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#007C9E]/20 focus:border-[#007C9E] focus:bg-white font-medium"
                />
                <button
                  type="button"
                  onClick={() => setShowStaffPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600"
                  aria-label="Toggle staff password visibility"
                >
                  {showStaffPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-extrabold text-sm rounded-xl transition shadow-md flex items-center justify-center space-x-2 touch-target"
            >
              {loading ? (
                <span>Verifying Credentials...</span>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  <span>Sign In as Staff</span>
                  <ArrowRight className="w-4 h-4 ml-1" />
                </>
              )}
            </button>
          </form>
        )}

        <div className="pt-2 flex items-center justify-center space-x-1 text-slate-400 text-xs">
          <ShieldCheck className="w-4 h-4 text-[#007C9E]" />
          <span>OTP & JWT Authenticated • DPDP Act 2023 Compliant</span>
        </div>
      </div>
    </div>
  );
}
