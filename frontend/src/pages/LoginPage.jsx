import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
} from 'lucide-react';
import { getPatientAuthConfig } from '../api/client';
import { useAuth } from '../context/AuthContext';

const SHOW_DEV_QUICK_FILL =
  import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEMO_CREDENTIALS === 'true';

export function LoginPage() {
  const [activeTab, setActiveTab] = useState('patient'); // 'patient' | 'staff'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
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
  const [googlePending, setGooglePending] = useState(null);
  const [googlePhone, setGooglePhone] = useState('');
  const googleBtnRef = useRef(null);
  const { login, requestPatientOtp, verifyPatientOtp, loginPatientWithGoogle } = useAuth();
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
          navigate('/patient/dashboard');
          return;
        }
        setGooglePending({
          credential: response.credential,
          name: res.name || 'Patient',
          emailMasked: res.email_masked || '',
        });
        setGooglePhone('');
      } catch (err) {
        setErrorMsg(extractApiError(err, 'Google sign-in failed. Please try again.'));
      } finally {
        setLoading(false);
      }
    },
    [loginPatientWithGoogle, navigate]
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
      googlePending ||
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
    googleBtnRef.current.innerHTML = '';
    const containerWidth = Math.min(Math.max(googleBtnRef.current.offsetWidth || 320, 220), 400);
    window.google.accounts.id.renderButton(googleBtnRef.current, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      shape: 'pill',
      width: containerWidth,
    });
  }, [activeTab, googleClientId, googleScriptReady, googlePending, otpSent, handleGoogleCredential]);

  const handleCompleteGooglePhone = async (e) => {
    e.preventDefault();
    const cleanPhone = googlePhone.replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      setErrorMsg('Please enter a valid 10-digit mobile number.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await loginPatientWithGoogle(googlePending.credential, cleanPhone);
      if (res.status === 'authenticated') {
        navigate('/patient/dashboard');
      }
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Unable to link mobile number with Google account.'));
    } finally {
      setLoading(false);
    }
  };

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
        navigate('/admin');
      } else if (userData.role === 'receptionist') {
        navigate('/reception');
      } else if (userData.role === 'doctor') {
        navigate('/doctor');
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
      navigate('/patient/dashboard');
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
          <h2 className="text-2xl font-black text-[#003B4D] tracking-tight">
            Sanjeevan Hospital Portal
          </h2>
          <p className="text-xs text-slate-500 font-medium">
            Sanjeevan Multispecialty Hospital & Research Institute, Yavatmal
          </p>
        </div>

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
            <span>Health Wallet</span>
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
            <span>Staff Portal</span>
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

        {/* TAB 1: PATIENT HEALTH WALLET OTP + GOOGLE AUTH */}
        {activeTab === 'patient' ? (
          googlePending ? (
            <form onSubmit={handleCompleteGooglePhone} className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-[#F4FAFC] border border-[#B8DFEB] space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#007C9E]">
                  Google Account Verified
                </p>
                <p className="text-sm font-extrabold text-[#003B4D]">{googlePending.name}</p>
                {googlePending.emailMasked && (
                  <p className="text-xs text-slate-500">{googlePending.emailMasked}</p>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Link 10-Digit Mobile Number <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Phone className="w-4 h-4 text-[#007C9E]" />
                  </div>
                  <input
                    type="tel"
                    maxLength={10}
                    required
                    value={googlePhone}
                    onChange={(e) => setGooglePhone(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 10-digit mobile for hospital UHID & tokens"
                    className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#007C9E]/20 focus:border-[#007C9E] focus:bg-white font-medium"
                  />
                </div>
                <p className="text-[11px] text-slate-500">
                  Required once to create your Health Wallet UHID and queue alerts.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 px-4 bg-[#007C9E] hover:bg-[#00617D] disabled:opacity-50 text-white font-extrabold text-sm rounded-xl transition shadow-md shadow-[#007C9E]/30 flex items-center justify-center space-x-2 touch-target"
              >
                <HeartPulse className="w-4 h-4" />
                <span>{loading ? 'Completing Sign-In...' : 'Complete Google Sign-In'}</span>
                <ArrowRight className="w-4 h-4 ml-1" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setGooglePending(null);
                  setGooglePhone('');
                  setErrorMsg('');
                }}
                className="w-full py-2 text-xs font-bold text-slate-500 hover:text-[#007C9E] transition"
              >
                Back to OTP / Google Options
              </button>
            </form>
          ) : (
            <form onSubmit={otpSent ? handleVerifyOtp : handleRequestOtp} className="space-y-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700">Registered Mobile Number</label>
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
                    type="tel"
                    maxLength={10}
                    disabled={otpSent}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 10-digit mobile number"
                    className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#007C9E]/20 focus:border-[#007C9E] focus:bg-white font-medium disabled:opacity-70"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Email Address <span className="font-normal text-slate-400">(for Email OTP fallback)</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Mail className="w-4 h-4 text-[#007C9E]" />
                  </div>
                  <input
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
                    <label className="text-xs font-bold text-slate-700">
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
                    <span>Verify OTP & Access Health Wallet</span>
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

              {!otpSent && (
                <div className="space-y-3 pt-1">
                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-slate-200" />
                    <span className="shrink mx-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      OR
                    </span>
                    <div className="flex-grow border-t border-slate-200" />
                  </div>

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
                      className="w-full py-3 px-4 bg-white hover:bg-slate-50 text-slate-700 font-bold text-sm rounded-xl border border-slate-300 shadow-xs transition flex items-center justify-center space-x-2.5 touch-target"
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
              )}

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
          )
        ) : (
          /* TAB 2: HOSPITAL STAFF LOGIN */
          <form onSubmit={handleStaffLogin} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700">Staff Username</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4 text-[#007C9E]" />
                </div>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter staff username"
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#007C9E]/20 focus:border-[#007C9E] focus:bg-white font-medium"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700">Password</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Key className="w-4 h-4 text-[#007C9E]" />
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#007C9E]/20 focus:border-[#007C9E] focus:bg-white font-medium"
                />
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
