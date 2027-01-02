import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { LabReportAnalyzerPanel } from '../components/LabReportAnalyzerPanel';
import { FamilyProfilesPanel } from '../components/FamilyProfilesPanel';
import { MedicineRemindersPanel } from '../components/MedicineRemindersPanel';
import { ConsentsAndDischargePanel } from '../components/ConsentsAndDischargePanel';
import {
  getMyLabReports,
  getMyBillingInvoices,
  getFamilyMembers,
  getPatientReminders,
  createRemindersFromPrescription,
} from '../api/client';
import QRCode from 'qrcode';
import {
  HeartPulse,
  FileText,
  Calendar,
  Clock,
  Download,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Search,
  ExternalLink,
  ChevronRight,
  User,
  Phone,
  QrCode,
  Activity,
  Printer,
  Sparkles,
  Mic,
  LogOut,
  Pencil,
  ArrowRight,
  Bell,
  Check,
  Info,
  CalendarCheck,
  Users,
  Pill,
  CalendarClock,
  ClipboardCheck
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  getPatientWallet,
  updatePatientProfile,
  downloadPrescriptionPdf,
  downloadPrescriptionFhir,
  cancelAppointment,
  rescheduleAppointment,
  getAppointmentSlots,
  optOutNotification,
  optInNotification,
  showToast
} from '../api/client';
import { QRCodeCard } from '../components/QRCodeCard';
import { buildAppHashUrl } from '../utils/assets';

export function PatientDashboard() {
  const { user, isAuthenticated, logout } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const VALID_TABS = ['overview', 'prescriptions', 'history', 'appointments', 'reports', 'reminders', 'family', 'ipd', 'card'];
  const initialTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState(
    VALID_TABS.includes(initialTab)
      ? initialTab
      : 'overview'
  ); // 'overview' | 'prescriptions' | 'history' | 'appointments' | 'reports' | 'reminders' | 'family' | 'card'

  useEffect(() => {
    const urlTab = searchParams.get('tab');
    if (VALID_TABS.includes(urlTab)) {
      setActiveTab(urlTab);
    }
  }, [searchParams]);
  const [labStats, setLabStats] = useState({ total: 0, flagged: 0 });
  const [familyCount, setFamilyCount] = useState(0);
  const [remindersSummary, setRemindersSummary] = useState({
    pendingToday: 0,
    dueSoonFollowUps: 0,
    upcomingFollowUps: [],
  });
  const [remindersRefreshKey, setRemindersRefreshKey] = useState(0);
  const [creatingFromRxId, setCreatingFromRxId] = useState(null);
  const [myInvoices, setMyInvoices] = useState([]);
  const [showAllInvoices, setShowAllInvoices] = useState(false);

  const getHospitalTodayISO = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  // Appointment cancel & reschedule state
  const [cancelingApptId, setCancelingApptId] = useState(null);
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [rescheduleDate, setRescheduleDate] = useState(() => getHospitalTodayISO());
  const [rescheduleSlots, setRescheduleSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedNewSlot, setSelectedNewSlot] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [rescheduling, setRescheduling] = useState(false);

  // Notification preference toggle
  const [notifOptedOut, setNotifOptedOut] = useState(false);
  const [updatingNotifPref, setUpdatingNotifPref] = useState(false);

  const switchTab = (tabName) => {
    setActiveTab(tabName);
    setSearchParams(tabName === 'overview' ? {} : { tab: tabName }, { replace: true });
  };

  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'patient') return;
    getMyLabReports()
      .then((list) => {
        if (Array.isArray(list)) {
          setLabStats({
            total: list.length,
            flagged: list.filter((r) => r.flagged_for_doctor).length,
          });
        }
      })
      .catch(() => { });
    getMyBillingInvoices()
      .then((invList) => {
        if (Array.isArray(invList)) setMyInvoices(invList);
      })
      .catch(() => { });
    getFamilyMembers()
      .then((famList) => {
        if (Array.isArray(famList)) setFamilyCount(famList.length);
      })
      .catch(() => { });
    getPatientReminders(true)
      .then((bundle) => {
        if (bundle?.stats) {
          setRemindersSummary({
            pendingToday: bundle.stats.pending_today_doses || 0,
            dueSoonFollowUps: bundle.stats.due_soon_follow_ups || 0,
            upcomingFollowUps: Array.isArray(bundle.follow_ups) ? bundle.follow_ups : [],
          });
        }
      })
      .catch(() => { });
  }, [isAuthenticated, user?.role]);
  const [walletData, setWalletData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRx, setSelectedRx] = useState(null);
  const [expandedQrApptId, setExpandedQrApptId] = useState(null);
  const idQrCanvasRef = useRef(null);

  // Edit Profile Modal State (strict allowlist: Blood Group, Allergies & optional ABHA)
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editBloodGroup, setEditBloodGroup] = useState('');
  const [editAllergies, setEditAllergies] = useState('');
  const [editAbhaNumber, setEditAbhaNumber] = useState('');
  const [editAbhaAddress, setEditAbhaAddress] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'patient') {
      const tabParam = searchParams.get('tab');
      const nextTarget = tabParam
        ? `/patient/dashboard?tab=${encodeURIComponent(tabParam)}`
        : '/patient/dashboard';
      navigate(`/login?next=${encodeURIComponent(nextTarget)}`, { replace: true });
      return;
    }
    fetchWallet();
  }, [isAuthenticated, user?.role, user?.patient_id, navigate]);

  useEffect(() => {
    if (activeTab === 'card' && idQrCanvasRef.current && walletData?.patient) {
      const p = walletData.patient;
      const qrPath = p.uhid_checkin_url || `/checkin?uhid=${encodeURIComponent(p.uhid || '')}`;
      const qrVal = buildAppHashUrl(qrPath);
      QRCode.toCanvas(
        idQrCanvasRef.current,
        qrVal,
        {
          width: 72,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' }
        },
        (err) => {
          if (err) console.error('ID QR error:', err);
        }
      );
    }
  }, [activeTab, walletData]);

  const fetchWallet = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await getPatientWallet();
      setWalletData(data);
      if (data.patient) {
        setEditBloodGroup(data.patient.blood_group || 'B+');
        setEditAllergies(data.patient.allergies || 'None reported');
        setEditAbhaNumber(data.patient.abha_number || '');
        setEditAbhaAddress(data.patient.abha_address || '');
        if (typeof data.patient.whatsapp_consent === 'boolean') {
          setNotifOptedOut(!data.patient.whatsapp_consent);
        }
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || 'Failed to load Digital Health Wallet records.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updatePatientProfile({
        blood_group: editBloodGroup,
        allergies: editAllergies,
        abha_number: editAbhaNumber.trim(),
        abha_address: editAbhaAddress.trim(),
      });
      setIsEditingProfile(false);
      await fetchWallet();
      showToast('Medical profile updated successfully!', 'success');
    } catch (err) {
      // Global axios interceptor shows error toast
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCancelAppointment = async (appt) => {
    if (!window.confirm(`Cancel appointment ${appt.appointment_code} with ${appt.doctor_name}?`)) {
      return;
    }
    setCancelingApptId(appt.id);
    try {
      await cancelAppointment(appt.id, 'Cancelled by patient from Health Wallet');
      showToast(`Appointment ${appt.appointment_code} cancelled.`, 'success');
      await fetchWallet();
    } catch (err) {
      console.error(err);
    } finally {
      setCancelingApptId(null);
    }
  };

  const loadSlotsForReschedule = async (doctorId, dateStr) => {
    setLoadingSlots(true);
    setSelectedNewSlot('');
    try {
      const list = await getAppointmentSlots(doctorId, dateStr);
      setRescheduleSlots(Array.isArray(list) ? list : []);
    } catch (err) {
      setRescheduleSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  };

  const handleOpenReschedule = (appt) => {
    const baseDate = appt.slot_time ? appt.slot_time.split('T')[0] : new Date().toISOString().split('T')[0];
    setRescheduleTarget(appt);
    setRescheduleDate(baseDate);
    setRescheduleReason('');
    setSelectedNewSlot('');
    loadSlotsForReschedule(appt.doctor_id, baseDate);
  };

  const handleSubmitReschedule = async (e) => {
    e.preventDefault();
    if (!rescheduleTarget || !selectedNewSlot) {
      showToast('Please select a new available slot.', 'warning');
      return;
    }
    setRescheduling(true);
    try {
      await rescheduleAppointment(
        rescheduleTarget.id,
        selectedNewSlot,
        rescheduleReason.trim() || 'Rescheduled by patient'
      );
      showToast(`Appointment ${rescheduleTarget.appointment_code} rescheduled!`, 'success');
      setRescheduleTarget(null);
      await fetchWallet();
    } catch (err) {
      console.error(err);
    } finally {
      setRescheduling(false);
    }
  };

  const handleToggleNotifConsent = async () => {
    const phone = walletData?.patient?.phone;
    if (!phone || (phone.startsWith('00') && phone.length === 12)) {
      showToast('SMS/WhatsApp reminders require a 10-digit mobile number.', 'warning');
      return;
    }
    setUpdatingNotifPref(true);
    try {
      if (notifOptedOut) {
        await optInNotification(phone);
        setNotifOptedOut(false);
        showToast('SMS & WhatsApp reminders enabled.', 'success');
      } else {
        await optOutNotification(phone, 'Patient disabled alerts from Health Wallet');
        setNotifOptedOut(true);
        showToast('SMS & WhatsApp reminders paused.', 'info');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setUpdatingNotifPref(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSelectedRx(null);
        setIsEditingProfile(false);
        setRescheduleTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleDownloadPdf = async (rxId, rxNumber) => {
    try {
      await downloadPrescriptionPdf(rxId, rxNumber);
    } catch (err) {
      showToast(err.response?.data?.detail || 'Unable to download authorized prescription PDF.', 'error');
    }
  };

  const handleExportFhir = async (rxId, rxNumber) => {
    try {
      await downloadPrescriptionFhir(rxId, rxNumber);
      showToast('FHIR R4 prescription JSON exported (ABDM sandbox-ready).', 'success');
    } catch (err) {
      showToast(err.response?.data?.detail || 'Unable to export FHIR R4 prescription JSON.', 'error');
    }
  };

  const handleCreateRemindersFromRx = async (rx) => {
    if (!rx?.id) return;
    setCreatingFromRxId(rx.id);
    try {
      const res = await createRemindersFromPrescription(rx.id);
      const parts = [];
      if (res.created > 0) parts.push(`${res.created} reminder${res.created === 1 ? '' : 's'} created`);
      if (res.skipped_duplicates > 0) parts.push(`${res.skipped_duplicates} already active`);
      if (res.skipped_sos > 0) parts.push(`${res.skipped_sos} SOS/PRN skipped`);
      const baseMsg = parts.length ? parts.join(' • ') : 'No scheduled medicines found on this prescription.';
      const suffix = res.needs_review_count > 0 ? ' Please verify timings against your printed prescription.' : '';
      showToast(baseMsg + suffix, res.created > 0 ? 'success' : 'info');
      setRemindersRefreshKey((k) => k + 1);
      const updated = await getPatientReminders(true).catch(() => null);
      if (updated?.stats) {
        setRemindersSummary({
          pendingToday: updated.stats.pending_today_doses || 0,
          dueSoonFollowUps: updated.stats.due_soon_follow_ups || 0,
          upcomingFollowUps: Array.isArray(updated.follow_ups) ? updated.follow_ups : [],
        });
      }
      if (res.created > 0) {
        setSelectedRx(null);
        switchTab('reminders');
      }
    } catch (err) {
      showToast(err?.response?.data?.detail || 'Could not create reminders from prescription.', 'error');
    } finally {
      setCreatingFromRxId(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center space-y-3">
        <div className="w-12 h-12 border-4 border-teal-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-semibold text-slate-600">Loading Digital Health Wallet...</p>
      </div>
    );
  }

  if (errorMsg || !walletData) {
    return (
      <div className="max-w-xl mx-auto my-12 p-8 bg-white rounded-3xl border border-slate-200 text-center space-y-4 shadow-md">
        <AlertCircle className="w-12 h-12 text-rose-500 mx-auto" />
        <h3 className="text-lg font-bold text-slate-800">Health Wallet Unavailable</h3>
        <p className="text-sm text-slate-500">{errorMsg || 'No patient health record found.'}</p>
        <div className="flex justify-center gap-3">
          <button
            onClick={() => navigate('/login')}
            className="px-4 py-2 bg-teal-600 text-white rounded-xl text-sm font-semibold hover:bg-teal-700"
          >
            Sign In with Mobile
          </button>
          <button
            onClick={fetchWallet}
            className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-sm font-semibold hover:bg-slate-200"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const { patient, active_token, total_visits, prescriptions, appointments, medical_history_summary } = walletData;

  // Filter prescriptions by search term
  const filteredPrescriptions = (prescriptions || []).filter((rx) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      rx.diagnosis?.toLowerCase().includes(term) ||
      rx.doctor_name?.toLowerCase().includes(term) ||
      rx.prescription_number?.toLowerCase().includes(term) ||
      (rx.medicines || []).some((m) => m.name?.toLowerCase().includes(term))
    );
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      {/* 1. TOP HEALTH IDENTITY BANNER (Harmonized #062330 Hospital Identity) */}
      <section className="bg-[#062330] text-white rounded-3xl p-6 sm:p-8 shadow-[0_20px_50px_-24px_rgba(6,35,48,0.45)] relative overflow-hidden border border-white/10">
        <div className="absolute right-0 top-0 bottom-0 w-1/2 bg-[radial-gradient(circle_at_right,rgba(0,124,158,0.30),transparent_70%)] pointer-events-none" />
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-gradient-to-r from-[#006B88] via-[#47B5CE] to-transparent" aria-hidden="true" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center space-x-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/[0.08] border border-white/15 flex items-center justify-center text-[#6CE0FA] shrink-0">
              <HeartPulse className="w-9 h-9 text-[#6CE0FA]" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-[-0.025em]">{patient.name}</h1>
                <span className="px-3 py-1 rounded-full bg-[#006B88]/30 border border-[#47B5CE]/40 text-[#9CE5F6] font-mono text-xs font-bold">
                  UHID: {patient.uhid || `SH-445001-${patient.id}`}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>{patient.age} Yrs • {patient.gender?.toUpperCase()}</span>
                <span>
                  {String(patient.phone || '').startsWith('00')
                    ? 'Account: Google Verified'
                    : `Phone: +91 ${patient.phone}`}
                </span>
                <span>Hospital: Sanjeevan Multispecialty, Yavatmal</span>
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                <span className="px-2.5 py-0.5 rounded-md bg-rose-500/20 border border-rose-400/30 text-rose-200 text-xs font-semibold">
                  Blood Group: {patient.blood_group || 'B+'}
                </span>
                <span className="px-2.5 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/30 text-amber-200 text-xs font-semibold">
                  Allergies: {patient.allergies || 'None reported'}
                </span>
                {patient.abha_number || patient.abha_address ? (
                  <span
                    className="px-2.5 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/30 text-emerald-100 text-xs font-semibold font-mono"
                    title="Self-declared ABDM/ABHA identifier (sandbox verification pending)"
                  >
                    ABHA: {patient.abha_number || patient.abha_address}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsEditingProfile(true)}
                    className="px-2.5 py-0.5 rounded-md bg-white/10 hover:bg-white/20 border border-white/20 text-[#9CE5F6] text-xs font-semibold transition"
                  >
                    + Add ABHA ID (Optional)
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap md:flex-col items-start md:items-end justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsEditingProfile(true)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-bold flex items-center space-x-1.5 transition touch-target"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Profile</span>
              </button>
              {user && (
                <button
                  onClick={() => { logout(); navigate('/login'); }}
                  className="px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/30 text-xs font-bold flex items-center space-x-1 transition touch-target"
                  title="Sign Out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              )}
            </div>
            <p className="text-[11px] text-[#6CE0FA] font-semibold tabular-nums">
              Casualty Helpline: +91 95526 25262
            </p>
          </div>
        </div>
      </section>

      {/* 2. ACTIVE OPD TOKEN ALERT (IF IN PROGRESS OR WAITING) */}
      {active_token && (
        <section className="bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent border border-amber-300 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start space-x-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Clock className="w-5 h-5 animate-spin" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-xs uppercase font-extrabold tracking-wider px-2 py-0.5 rounded-md bg-amber-100 text-amber-800">
                  Active OPD Visit
                </span>
                <span className="font-bold text-slate-900 text-sm">
                  Token #{active_token.token_number}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Department: <span className="font-semibold text-slate-900">{active_token.department_name}</span> •
                Patients ahead: <span className="font-bold text-amber-700">{active_token.people_ahead || 0}</span> •
                Est. wait: <span className="font-bold text-slate-900">~{active_token.est_wait_min || 0} mins</span>
              </p>
            </div>
          </div>
          <Link
            to={`/patient/track/${active_token.id}`}
            className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl flex items-center justify-center space-x-1.5 shadow-sm transition shrink-0 touch-target"
          >
            <span>Live Queue Tracker</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </section>
      )}

      {/* 3. NAVIGATION TABS */}
      <div className="flex items-center space-x-1 border-b border-slate-200 overflow-x-auto pb-1 text-xs sm:text-[13px] font-bold scrollbar-none">
        <button
          onClick={() => switchTab('overview')}
          className={`shrink-0 px-2.5 py-2.5 rounded-t-xl transition-all flex items-center space-x-1.5 border-b-2 whitespace-nowrap touch-target ${activeTab === 'overview'
            ? 'border-[#006B88] text-[#062330] bg-[#EBF6F9]/70 font-extrabold'
            : 'border-transparent text-slate-600 hover:text-[#062330] hover:bg-slate-50'
            }`}
        >
          <Activity className="w-4 h-4 text-[#006B88]" />
          <span>Overview</span>
        </button>

        <button
          onClick={() => switchTab('prescriptions')}
          className={`shrink-0 px-2.5 py-2.5 rounded-t-xl transition-all flex items-center space-x-1.5 border-b-2 whitespace-nowrap touch-target ${activeTab === 'prescriptions'
            ? 'border-[#006B88] text-[#062330] bg-[#EBF6F9]/70 font-extrabold'
            : 'border-transparent text-slate-600 hover:text-[#062330] hover:bg-slate-50'
            }`}
        >
          <FileText className="w-4 h-4 text-[#117A54]" />
          <span>Prescriptions ({prescriptions?.length || 0})</span>
        </button>

        <button
          onClick={() => switchTab('history')}
          className={`shrink-0 px-2.5 py-2.5 rounded-t-xl transition-all flex items-center space-x-1.5 border-b-2 whitespace-nowrap touch-target ${activeTab === 'history'
            ? 'border-[#006B88] text-[#062330] bg-[#EBF6F9]/70 font-extrabold'
            : 'border-transparent text-slate-600 hover:text-[#062330] hover:bg-slate-50'
            }`}
        >
          <Clock className="w-4 h-4 text-[#006B88]" />
          <span>Timeline ({total_visits || 0})</span>
        </button>

        <button
          onClick={() => switchTab('appointments')}
          className={`shrink-0 px-2.5 py-2.5 rounded-t-xl transition-all flex items-center space-x-1.5 border-b-2 whitespace-nowrap touch-target ${activeTab === 'appointments'
            ? 'border-[#006B88] text-[#062330] bg-[#EBF6F9]/70 font-extrabold'
            : 'border-transparent text-slate-600 hover:text-[#062330] hover:bg-slate-50'
            }`}
        >
          <Calendar className="w-4 h-4 text-[#006B88]" />
          <span>Appointments ({appointments?.length || 0})</span>
        </button>

        <button
          onClick={() => switchTab('reports')}
          className={`shrink-0 px-2.5 py-2.5 rounded-t-xl transition-all flex items-center space-x-1.5 border-b-2 whitespace-nowrap touch-target ${activeTab === 'reports'
            ? 'border-[#006B88] text-[#062330] bg-[#EBF6F9]/70 font-extrabold'
            : 'border-transparent text-slate-600 hover:text-[#062330] hover:bg-slate-50'
            }`}
        >
          <FileText className="w-4 h-4 text-[#006B88]" />
          <span>{t('labReportsTab')} ({labStats.total})</span>
          {labStats.flagged > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-extrabold rounded-full bg-rose-100 text-rose-700 border border-rose-200">
              {labStats.flagged}
            </span>
          )}
        </button>

        <button
          onClick={() => switchTab('reminders')}
          className={`shrink-0 px-2.5 py-2.5 rounded-t-xl transition-all flex items-center space-x-1.5 border-b-2 whitespace-nowrap touch-target ${activeTab === 'reminders'
            ? 'border-[#006B88] text-[#062330] bg-[#EBF6F9]/70 font-extrabold'
            : 'border-transparent text-slate-600 hover:text-[#062330] hover:bg-slate-50'
            }`}
        >
          <Pill className="w-4 h-4 text-amber-600" />
          <span>Reminders</span>
          {(remindersSummary.pendingToday > 0 || remindersSummary.dueSoonFollowUps > 0) && (
            <span className="px-1.5 py-0.5 text-[10px] font-extrabold rounded-full bg-amber-100 text-amber-800 border border-amber-200">
              {remindersSummary.pendingToday + remindersSummary.dueSoonFollowUps}
            </span>
          )}
        </button>

        <button
          onClick={() => switchTab('family')}
          className={`shrink-0 px-2.5 py-2.5 rounded-t-xl transition-all flex items-center space-x-1.5 border-b-2 whitespace-nowrap touch-target ${activeTab === 'family'
            ? 'border-[#006B88] text-[#062330] bg-[#EBF6F9]/70 font-extrabold'
            : 'border-transparent text-slate-600 hover:text-[#062330] hover:bg-slate-50'
            }`}
        >
          <Users className="w-4 h-4 text-[#006B88]" />
          <span>Family ({familyCount})</span>
        </button>

        <button
          onClick={() => switchTab('ipd')}
          className={`shrink-0 px-2.5 py-2.5 rounded-t-xl transition-all flex items-center space-x-1.5 border-b-2 whitespace-nowrap touch-target ${activeTab === 'ipd'
            ? 'border-[#006B88] text-[#062330] bg-[#EBF6F9]/70 font-extrabold'
            : 'border-transparent text-slate-600 hover:text-[#062330] hover:bg-slate-50'
            }`}
        >
          <ClipboardCheck className="w-4 h-4 text-[#006B88]" />
          <span>Consents &amp; IPD</span>
        </button>

        <button
          onClick={() => switchTab('card')}
          className={`shrink-0 px-2.5 py-2.5 rounded-t-xl transition-all flex items-center space-x-1.5 border-b-2 whitespace-nowrap touch-target ${activeTab === 'card'
            ? 'border-[#006B88] text-[#062330] bg-[#EBF6F9]/70 font-extrabold'
            : 'border-transparent text-slate-600 hover:text-[#062330] hover:bg-slate-50'
            }`}
        >
          <QrCode className="w-4 h-4 text-[#062330]" />
          <span>Health ID</span>
        </button>
      </div>

      {/* 4. TAB CONTENTS */}

      {/* --- TAB 1: WALLET OVERVIEW & NOTIFICATIONS --- */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Quick Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-sm">
              <span className="text-xs text-slate-500 font-semibold">Total Consultations</span>
              <p className="text-2xl sm:text-3xl font-black text-[#062330] mt-1 tabular-nums">{total_visits || 0}</p>
              <span className="text-[11px] text-[#006B88] font-semibold">Sanjeevan OPD Records</span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-sm">
              <span className="text-xs text-slate-500 font-semibold">Verified Prescriptions</span>
              <p className="text-2xl sm:text-3xl font-black text-[#117A54] mt-1 tabular-nums">{prescriptions?.length || 0}</p>
              <span className="text-[11px] text-slate-500 font-semibold">Digitally Signed & QR</span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-sm">
              <span className="text-xs text-slate-500 font-semibold">Consultations Booked</span>
              <p className="text-2xl sm:text-3xl font-black text-[#006B88] mt-1 tabular-nums">{appointments?.length || 0}</p>
              <span className="text-[11px] text-slate-500 font-semibold">Guaranteed Slots</span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-sm">
              <span className="text-xs text-slate-500 font-semibold">Recorded Allergies</span>
              <p className="text-base sm:text-lg font-bold text-rose-600 mt-1 truncate">{patient.allergies || 'None'}</p>
              <span className="text-[11px] text-slate-500 font-semibold">Clinical Alert</span>
            </div>
          </div>

          {/* Patient In-App Notification Center (Section 7 & 13) */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Bell className="w-5 h-5 text-[#006B88]" />
                <h3 className="text-base font-bold text-[#062330]">Hospital Notification Center</h3>
              </div>
              <span className="text-xs font-bold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-full">
                Active Updates
              </span>
            </div>

            <div className="space-y-3">
              {active_token && (
                <div className="p-3.5 bg-amber-50 rounded-2xl border border-amber-200 flex items-start space-x-3 text-xs">
                  <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-bold text-slate-900">Queue Status: Token #{active_token.token_number} is active</p>
                    <p className="text-slate-600 mt-0.5">
                      Your position is advancing. Approximately {active_token.people_ahead || 0} patient(s) ahead in {active_token.department_name}.
                    </p>
                  </div>
                </div>
              )}

              {appointments && appointments.length > 0 && (
                <div className="p-3.5 bg-teal-50 rounded-2xl border border-teal-200 flex items-start space-x-3 text-xs">
                  <CalendarCheck className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-bold text-slate-900">Appointment Scheduled: {appointments[0].appointment_code}</p>
                    <p className="text-slate-600 mt-0.5">
                      {appointments[0].doctor_name} ({appointments[0].room}) at {new Date(appointments[0].slot_time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.
                    </p>
                  </div>
                </div>
              )}

              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="flex items-start space-x-3">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-slate-900">Digital Health ID &amp; Reminder Consent</p>
                    <p className="text-slate-600 mt-0.5">
                      Health ID <strong>{patient.uhid || `SH-445001-${patient.id}`}</strong> •{' '}
                      {patient.phone?.startsWith('00') && patient.phone?.length === 12
                        ? 'Google-linked profile (SMS reminders disabled until mobile is linked)'
                        : notifOptedOut
                          ? 'Queue SMS/WhatsApp reminders paused'
                          : 'Queue SMS/WhatsApp reminders active'}
                    </p>
                  </div>
                </div>
                {!(patient.phone?.startsWith('00') && patient.phone?.length === 12) && (
                  <button
                    type="button"
                    disabled={updatingNotifPref}
                    onClick={handleToggleNotifConsent}
                    className={`px-3 py-1.5 rounded-xl font-bold text-[11px] border shrink-0 transition disabled:opacity-50 ${notifOptedOut
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                  >
                    {updatingNotifPref ? 'Updating...' : notifOptedOut ? 'Enable Reminders' : 'Pause SMS/WhatsApp'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Upcoming Follow-Up Alert Banner */}
          {remindersSummary.upcomingFollowUps.length > 0 && (
            <div className="bg-amber-50 rounded-3xl border border-amber-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
              <div className="flex items-start space-x-3.5">
                <div className="w-11 h-11 rounded-2xl bg-amber-600 text-white flex items-center justify-center shrink-0">
                  <CalendarClock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                    Upcoming Follow-Up: {remindersSummary.upcomingFollowUps[0].doctor_name}
                  </h3>
                  <p className="text-xs text-slate-700 mt-0.5">
                    {remindersSummary.upcomingFollowUps[0].prescription_number} &bull; Due{' '}
                    <strong>
                      {new Date(`${remindersSummary.upcomingFollowUps[0].follow_up_date}T00:00:00`).toLocaleDateString([], { dateStyle: 'medium' })}
                    </strong>
                    {remindersSummary.upcomingFollowUps.length > 1
                      ? ` (+${remindersSummary.upcomingFollowUps.length - 1} more)`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => switchTab('reminders')}
                className="px-4 py-2.5 rounded-xl bg-[#003B4D] hover:bg-[#002633] text-white text-xs font-extrabold inline-flex items-center justify-center space-x-1.5 shrink-0 touch-target"
              >
                <span>Open Reminders</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* AI Lab Report Analyzer Highlight Banner */}
          <div className="bg-gradient-to-r from-cyan-50 via-teal-50 to-white rounded-3xl border border-cyan-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
            <div className="flex items-start space-x-3.5">
              <div className="w-11 h-11 rounded-2xl bg-cyan-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                    {t('labAnalyzerTitle')}
                  </h3>
                  {labStats.flagged > 0 && (
                    <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">
                      {labStats.flagged} Flagged for Doctor
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Upload CBC, blood sugar, thyroid, or lipid reports for instant OCR extraction and simple English/Hindi/Marathi explanations.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => switchTab('reports')}
              className="px-4 py-2.5 rounded-xl bg-cyan-700 hover:bg-cyan-800 text-white text-xs font-extrabold flex items-center justify-center space-x-1.5 shadow-sm transition shrink-0 touch-target"
            >
              <span>Open Lab Analyzer</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Hospital Bills & Payment Receipts Card */}
          {myInvoices.length > 0 && (
            <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  Billing &amp; Payment Receipts ({myInvoices.length})
                </h3>
                <span className="text-[11px] font-bold text-slate-500">
                  Total Paid: ₹{myInvoices.reduce((s, inv) => s + Number(inv.paid_amount || 0), 0).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(showAllInvoices ? myInvoices : myInvoices.slice(0, 4)).map((inv) => (
                  <div
                    key={inv.id}
                    className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-slate-800">{inv.invoice_number}</p>
                      <p className="text-slate-600 truncate">
                        {inv.department_name || 'Hospital'} &bull; {inv.items?.[0]?.description || inv.category}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Paid ₹{Number(inv.paid_amount || 0).toLocaleString('en-IN')} of ₹{Number(inv.total_amount || 0).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase shrink-0 ${inv.payment_status === 'paid'
                      ? 'bg-emerald-100 text-emerald-800'
                      : inv.payment_status === 'partial'
                        ? 'bg-sky-100 text-sky-800'
                        : 'bg-amber-100 text-amber-800'
                      }`}>
                      {inv.payment_status}
                    </span>
                  </div>
                ))}
              </div>
              {myInvoices.length > 4 && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAllInvoices((prev) => !prev)}
                    className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
                  >
                    {showAllInvoices ? 'Show Fewer Receipts' : `View All ${myInvoices.length} Receipts`}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Quick Action Cards */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Link
              to="/book-appointment"
              className="p-5 bg-gradient-to-br from-teal-50 to-white rounded-2xl border border-teal-200/90 hover:shadow-md transition flex items-center space-x-3.5 group touch-target"
            >
              <div className="w-12 h-12 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <Calendar className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">Book Doctor</h4>
                <p className="text-xs text-slate-500 mt-0.5">Guaranteed slot with specialist</p>
              </div>
            </Link>

            <Link
              to="/patient"
              className="p-5 bg-gradient-to-br from-emerald-50 to-white rounded-2xl border border-emerald-200/90 hover:shadow-md transition flex items-center space-x-3.5 group touch-target"
            >
              <div className="w-12 h-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <Activity className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">OPD Token</h4>
                <p className="text-xs text-slate-500 mt-0.5">Join digital queue without waiting</p>
              </div>
            </Link>

            <Link
              to="/checkin"
              className="p-5 bg-gradient-to-br from-purple-50 to-white rounded-2xl border border-purple-200/90 hover:shadow-md transition flex items-center space-x-3.5 group touch-target"
            >
              <div className="w-12 h-12 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <QrCode className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">QR Check-In</h4>
                <p className="text-xs text-slate-500 mt-0.5">Camera arrival confirmation</p>
              </div>
            </Link>

            <Link
              to="/voice"
              className="p-5 bg-gradient-to-br from-indigo-50 to-white rounded-2xl border border-indigo-200/90 hover:shadow-md transition flex items-center space-x-3.5 group touch-target"
            >
              <div className="w-12 h-12 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <Mic className="w-6 h-6 text-amber-300 animate-pulse" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">Voice Assistant</h4>
                <p className="text-xs text-slate-500 mt-0.5">Marathi / Hindi / English voice</p>
              </div>
            </Link>
          </div>

          {/* Recent Prescription Card */}
          {prescriptions && prescriptions.length > 0 && (
            <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Latest Issued Prescription</h3>
                  <p className="text-xs text-slate-500">Most recent clinical treatment plan from your attending doctor</p>
                </div>
                <button
                  type="button"
                  onClick={() => switchTab('prescriptions')}
                  className="text-xs font-bold text-teal-600 hover:text-teal-800 flex items-center space-x-1"
                >
                  <span>View All ({prescriptions.length})</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <span className="text-xs font-bold text-slate-900">
                      {prescriptions[0].prescription_number}
                    </span>
                    <span className="text-[11px] px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold">
                      Verified & Signed
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    <span className="font-bold text-slate-800">{prescriptions[0].doctor_name}</span> ({prescriptions[0].doctor_specialization})
                  </p>
                  <p className="text-xs text-slate-500 font-medium">
                    Diagnosis: <span className="text-slate-800 font-semibold">{prescriptions[0].diagnosis}</span> •
                    Medicines: <span className="font-semibold">{prescriptions[0].medicines?.length || 0} prescribed</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setSelectedRx(prescriptions[0])}
                    className="px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-bold rounded-xl transition"
                  >
                    View Details
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportFhir(prescriptions[0].id, prescriptions[0].prescription_number)}
                    className="px-3.5 py-2 bg-[#EBF6F9] border border-[#BFDDE6] hover:bg-[#D8EDF3] text-[#062330] text-xs font-bold rounded-xl transition flex items-center space-x-1.5"
                    title="Export ABDM / NRCeS-aligned HL7 FHIR R4 Bundle JSON"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#006B88]" />
                    <span>FHIR JSON</span>
                  </button>
                  <button
                    onClick={() => handleDownloadPdf(prescriptions[0].id, prescriptions[0].prescription_number)}
                    className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl shadow-sm flex items-center space-x-1.5 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* --- TAB 2: PRESCRIPTIONS LIST --- */}
      {activeTab === 'prescriptions' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by diagnosis, medicine, or doctor..."
                className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600 transition"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="text-xs text-slate-500 font-semibold">
                Showing {filteredPrescriptions.length} of {prescriptions?.length || 0} prescriptions
              </p>
              <Link
                to="/pharmacy"
                className="inline-flex items-center px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition whitespace-nowrap"
              >
                Send to Pharmacy &rarr;
              </Link>
            </div>
          </div>

          {filteredPrescriptions.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-slate-500 space-y-2">
              <FileText className="w-12 h-12 mx-auto text-slate-300" />
              <h4 className="font-bold text-slate-800">No Prescriptions Found</h4>
              <p className="text-xs text-slate-500">Your doctor has not issued prescriptions matching this query.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredPrescriptions.map((rx) => (
                <div
                  key={rx.id}
                  className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm hover:border-teal-400 transition flex flex-col justify-between space-y-4 group"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-black text-slate-900 bg-slate-100 px-2.5 py-1 rounded-lg">
                        {rx.prescription_number || `RX-${rx.id}`}
                      </span>
                      <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 flex items-center space-x-1">
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>Digitally Signed</span>
                      </span>
                    </div>

                    <h4 className="text-base font-bold text-slate-900">{rx.doctor_name}</h4>
                    <p className="text-xs text-teal-700 font-medium">{rx.doctor_specialization}</p>
                    <p className="text-xs text-slate-600">
                      <strong>Diagnosis:</strong> {rx.diagnosis}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Date: {new Date(rx.created_at).toLocaleDateString([], { dateStyle: 'medium' })}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <button
                      onClick={() => setSelectedRx(rx)}
                      className="px-3 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition"
                    >
                      View Medicines ({rx.medicines?.length || 0})
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={creatingFromRxId === rx.id}
                        onClick={() => handleCreateRemindersFromRx(rx)}
                        className="px-3 py-2 rounded-xl text-xs font-bold text-[#003B4D] bg-[#EEF5F8] hover:bg-[#DCECF2] border border-[#CFE1E8] flex items-center space-x-1 transition disabled:opacity-50"
                      >
                        <Pill className="w-3.5 h-3.5 text-[#0B6E87]" />
                        <span>{creatingFromRxId === rx.id ? 'Creating...' : 'Set Reminders'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportFhir(rx.id, rx.prescription_number)}
                        className="px-3 py-2 rounded-xl text-xs font-bold text-[#062330] bg-[#EBF6F9] hover:bg-[#D8EDF3] border border-[#BFDDE6] flex items-center space-x-1 transition"
                        title="Export HL7 FHIR R4 Prescription Bundle (ABDM Sandbox)"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#006B88]" />
                        <span>FHIR</span>
                      </button>
                      <button
                        onClick={() => handleDownloadPdf(rx.id, rx.prescription_number)}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 shadow-sm flex items-center space-x-1.5 transition"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* --- TAB 3: MEDICAL HISTORY TIMELINE --- */}
      {activeTab === 'history' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-slate-900">Hospital Consultation Timeline</h3>
            <p className="text-xs text-slate-500">Comprehensive chronological log of your OPD visits and treatments</p>
          </div>

          {!medical_history_summary || medical_history_summary.length === 0 ? (
            <p className="text-xs text-slate-500">No previous consultations recorded.</p>
          ) : (
            <div className="relative border-l-2 border-teal-200 ml-4 space-y-6 py-2">
              {medical_history_summary.map((event, idx) => (
                <div key={idx} className="relative pl-6">
                  <div className="absolute -left-2 top-1.5 w-4 h-4 rounded-full bg-teal-600 ring-4 ring-white" />
                  <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/80 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-bold text-teal-700 bg-teal-100/60 px-2 py-0.5 rounded-md">
                        {event.date}
                      </span>
                      {event.prescription_number && (
                        <span className="text-[10px] font-mono font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                          {event.prescription_number}
                        </span>
                      )}
                      {event.appointment_code && (
                        <span className="text-[10px] font-mono font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
                          {event.appointment_code}
                        </span>
                      )}
                      {event.status && (
                        <span className="text-[10px] font-bold uppercase text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                          {event.status.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                    <h5 className="text-sm font-bold text-slate-900 mt-1">{event.doctor} ({event.department})</h5>
                    {event.diagnosis ? (
                      <p className="text-xs text-slate-600"><strong>Finding:</strong> {event.diagnosis}</p>
                    ) : (
                      <p className="text-xs text-slate-600">Checked in for scheduled OPD consultation.</p>
                    )}
                    {event.tests_recommended && (
                      <p className="text-xs text-slate-600"><strong>Tests Recommended:</strong> {event.tests_recommended}</p>
                    )}
                    {event.follow_up_date && (
                      <p className="text-xs text-teal-700 font-semibold">Follow-up: {event.follow_up_date}</p>
                    )}
                    {(event.clinical_notes || event.notes) && (
                      <p className="text-xs text-slate-500 italic">Notes: {event.clinical_notes || event.notes}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* --- TAB 4: APPOINTMENTS --- */}
      {activeTab === 'appointments' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Booked Doctor Appointments</h3>
            <Link
              to="/book-appointment"
              className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs rounded-xl shadow-sm flex items-center space-x-1.5 transition touch-target"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Book New Slot</span>
            </Link>
          </div>

          {!appointments || appointments.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-slate-500 space-y-3">
              <Calendar className="w-12 h-12 mx-auto text-slate-300" />
              <h4 className="font-bold text-slate-800">No Appointments Booked</h4>
              <p className="text-xs text-slate-500">Schedule your consultation online to avoid waiting.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {appointments.map((appt) => (
                <div
                  key={appt.id}
                  className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-bold text-teal-800 bg-teal-50 px-2.5 py-1 rounded-lg">
                      {appt.appointment_code}
                    </span>
                    <span className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full ${appt.status === 'booked' || appt.status === 'confirmed'
                      ? 'bg-emerald-100 text-emerald-800'
                      : appt.status === 'checked_in'
                        ? 'bg-blue-100 text-blue-800'
                        : 'bg-slate-100 text-slate-600'
                      }`}>
                      {appt.status}
                    </span>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold text-slate-900">{appt.doctor_name}</h4>
                    <p className="text-xs text-teal-700 font-medium">{appt.department_name} • {appt.room}</p>
                    {appt.family_member_name && (
                      <p className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-[#EEF5F8] border border-[#CFE1E8] text-[11px] font-bold text-[#0B6E87]">
                        <Users className="w-3 h-3" />
                        <span>For: {appt.family_member_name} ({appt.family_member_relation || 'Family'})</span>
                      </p>
                    )}
                    <p className="text-xs text-slate-600 font-semibold mt-1">
                      Slot: {new Date(appt.slot_time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                  </div>

                  {appt.status === 'booked' && (
                    <div className="pt-2 border-t border-slate-100 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/checkin?code=${encodeURIComponent(appt.appointment_code)}`}
                          className="flex-1 min-w-[120px] py-2 px-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs flex items-center justify-center space-x-1.5 transition"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>Self Check-In</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => setExpandedQrApptId(expandedQrApptId === appt.id ? null : appt.id)}
                          className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition"
                        >
                          {expandedQrApptId === appt.id ? 'Hide QR' : 'QR Pass'}
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenReschedule(appt)}
                          className="flex-1 py-1.5 px-3 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-bold text-xs transition"
                        >
                          Reschedule
                        </button>
                        <button
                          type="button"
                          disabled={cancelingApptId === appt.id}
                          onClick={() => handleCancelAppointment(appt)}
                          className="flex-1 py-1.5 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs transition disabled:opacity-50"
                        >
                          {cancelingApptId === appt.id ? 'Cancelling...' : 'Cancel'}
                        </button>
                      </div>

                      {expandedQrApptId === appt.id && (
                        <div className="pt-2">
                          <QRCodeCard
                            value={buildAppHashUrl(`/checkin?code=${encodeURIComponent(appt.appointment_code)}`)}
                            appointmentCode={appt.appointment_code}
                            tokenNumber={appt.appointment_code}
                            patientName={patient.name}
                            departmentName={appt.department_name}
                            doctorName={appt.doctor_name}
                            room={appt.room}
                            isAppointment={true}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* --- TAB 5: DIGITAL HEALTH ID CARD --- */}
      {activeTab === 'reminders' && (
        <MedicineRemindersPanel
          refreshKey={remindersRefreshKey}
          onBundleChange={(bundle) => {
            if (bundle?.stats) {
              setRemindersSummary({
                pendingToday: bundle.stats.pending_today_doses || 0,
                dueSoonFollowUps: bundle.stats.due_soon_follow_ups || 0,
                upcomingFollowUps: Array.isArray(bundle.follow_ups) ? bundle.follow_ups : [],
              });
            }
          }}
          onOpenPrescriptions={() => switchTab('prescriptions')}
        />
      )}

      {activeTab === 'family' && (
        <FamilyProfilesPanel
          primaryPatient={walletData?.patient}
          onCountChange={setFamilyCount}
        />
      )}

      {activeTab === 'card' && (
        <div className="max-w-md mx-auto space-y-4">
          <div className="bg-gradient-to-br from-slate-900 via-teal-950 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-teal-800/40 relative overflow-hidden space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 rounded-xl bg-teal-600 flex items-center justify-center text-white font-black text-sm">
                  H
                </div>
                <div>
                  <h4 className="text-xs font-black tracking-tight leading-tight">HealPath Health ID</h4>
                  <p className="text-[9px] text-teal-300">Sanjeevan Hospital, Yavatmal</p>
                </div>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-200 border border-teal-400/30">
                OFFICIAL HEALTH ID
              </span>
            </div>

            <div className="space-y-2">
              <p className="text-xl font-black text-white">{patient.name}</p>
              <div className="grid grid-cols-2 gap-2 text-xs text-teal-100">
                <div>
                  <span className="text-[10px] text-teal-300 font-bold uppercase">UHID:</span>
                  <p className="font-mono font-bold">{patient.uhid || `SH-445001-${patient.id}`}</p>
                </div>
                <div>
                  <span className="text-[10px] text-teal-300 font-bold uppercase">Mobile:</span>
                  <p className="font-mono font-bold">
                    {String(patient.phone || '').startsWith('00')
                      ? 'Google Auth'
                      : `+91 ${patient.phone}`}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-teal-300 font-bold uppercase">Blood Group:</span>
                  <p className="font-bold text-rose-300">{patient.blood_group || 'B+'}</p>
                </div>
                <div>
                  <span className="text-[10px] text-teal-300 font-bold uppercase">Emergency:</span>
                  <p className="font-bold">+91 95526 25262</p>
                </div>
                {(patient.abha_number || patient.abha_address) && (
                  <div className="col-span-2 pt-1.5 border-t border-white/10">
                    <span className="text-[10px] text-emerald-300 font-bold uppercase">ABHA ID (Self-Declared • Sandbox Ready):</span>
                    <p className="font-mono font-bold text-emerald-100">
                      {patient.abha_number || '—'}
                      {patient.abha_address ? ` • ${patient.abha_address}` : ''}
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-4 border-t border-white/10 flex items-center justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[10px] text-slate-400 block">Present QR pass at entrance kiosk for zero-touch check-in</span>
                <Link
                  to={patient.uhid_checkin_url || `/checkin?uhid=${encodeURIComponent(patient.uhid || `SH-445001-${patient.id}`)}`}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/30 text-teal-200 text-[11px] font-bold transition"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Open Self Check-In</span>
                </Link>
              </div>
              <div className="bg-white rounded-xl p-1.5 flex items-center justify-center shrink-0 shadow-md">
                <canvas ref={idQrCanvasRef} className="rounded-lg" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- TAB: DIGITAL CONSENTS & IPD DISCHARGE SUMMARIES --- */}
      {activeTab === 'ipd' && (
        <ConsentsAndDischargePanel patientName={patient.name || ''} />
      )}

      {/* --- TAB 6: AI MEDICAL REPORT ANALYZER --- */}
      {activeTab === 'reports' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-teal-50 border border-teal-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-teal-950">Need a Blood Test, X-Ray, or ECG?</h3>
              <p className="text-xs text-teal-800">Book pathology walk-in or home sample collection at Sanjeevan Central Lab.</p>
            </div>
            <Link
              to="/book-lab"
              className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold transition shrink-0"
            >
              Book Lab Tests &rarr;
            </Link>
          </div>
          <LabReportAnalyzerPanel
            activeTokenId={active_token?.id || null}
            onReportsUpdated={(list) =>
              setLabStats({
                total: list.length,
                flagged: list.filter((r) => r.flagged_for_doctor).length,
              })
            }
          />
        </div>
      )}

      {/* MODAL: EDIT HEALTH PROFILE */}
      {isEditingProfile && (
        <div role="dialog" aria-modal="true" aria-label="Edit Patient Health Profile" className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 space-y-4 shadow-2xl animate-scale-up">
            <h3 className="text-lg font-bold text-slate-900">Edit Patient Health Profile</h3>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700">Blood Group</label>
                <select
                  value={editBloodGroup}
                  onChange={(e) => setEditBloodGroup(e.target.value)}
                  className="w-full mt-1 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                >
                  <option value="A+">A+</option>
                  <option value="A-">A-</option>
                  <option value="B+">B+</option>
                  <option value="B-">B-</option>
                  <option value="O+">O+</option>
                  <option value="O-">O-</option>
                  <option value="AB+">AB+</option>
                  <option value="AB-">AB-</option>
                </select>
              </div>

              <div>
                <label htmlFor="edit-allergies" className="text-xs font-bold text-slate-700">Known Drug Allergies</label>
                <input
                  id="edit-allergies"
                  type="text"
                  value={editAllergies}
                  onChange={(e) => setEditAllergies(e.target.value)}
                  placeholder="e.g. Penicillin, Sulfa drugs, None"
                  className="w-full mt-1 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#062330]">ABDM / ABHA ID (Optional)</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#EBF6F9] text-[#005B75] border border-[#BFDDE6]">
                    Sandbox Ready
                  </span>
                </div>
                <div>
                  <label htmlFor="edit-abha-number" className="text-xs font-semibold text-slate-700">14-Digit ABHA Number</label>
                  <input
                    id="edit-abha-number"
                    type="text"
                    value={editAbhaNumber}
                    onChange={(e) => setEditAbhaNumber(e.target.value)}
                    placeholder="XX-XXXX-XXXX-XXXX"
                    className="w-full mt-1 px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="edit-abha-address" className="text-xs font-semibold text-slate-700">ABHA Address (PHR Handle)</label>
                  <input
                    id="edit-abha-address"
                    type="text"
                    value={editAbhaAddress}
                    onChange={(e) => setEditAbhaAddress(e.target.value)}
                    placeholder="yourname@sbx or yourname@abdm"
                    className="w-full mt-1 px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <p className="text-[11px] text-slate-500">
                  Self-declared for HL7 FHIR R4 prescription exports. Live NHA/ABDM gateway verification is not yet enabled.
                </p>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
                Clinical medical history notes are clinician-managed to preserve record integrity.
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditingProfile(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 shadow-sm"
                >
                  {savingProfile ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RESCHEDULE APPOINTMENT */}
      {rescheduleTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reschedule Appointment"
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Reschedule {rescheduleTarget.appointment_code}
                </h3>
                <p className="text-xs text-slate-500">
                  {rescheduleTarget.doctor_name} • {rescheduleTarget.department_name}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close reschedule dialog"
                onClick={() => setRescheduleTarget(null)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitReschedule} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Select Date</label>
                <input
                  type="date"
                  min={getHospitalTodayISO()}
                  value={rescheduleDate}
                  onChange={(e) => {
                    const nextD = e.target.value;
                    setRescheduleDate(nextD);
                    loadSlotsForReschedule(rescheduleTarget.doctor_id, nextD);
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Available Consultation Slots</label>
                {loadingSlots ? (
                  <p className="text-slate-500 py-3">Loading doctor schedule...</p>
                ) : rescheduleSlots.filter((s) => s.is_available).length === 0 ? (
                  <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">
                    No free slots available on {rescheduleDate}. Choose another date.
                  </p>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-44 overflow-y-auto">
                    {rescheduleSlots
                      .filter((s) => s.is_available)
                      .map((slot) => (
                        <button
                          key={slot.slot_datetime}
                          type="button"
                          onClick={() => setSelectedNewSlot(slot.slot_datetime)}
                          className={`py-2 px-2 rounded-xl font-bold border text-center transition ${selectedNewSlot === slot.slot_datetime
                            ? 'bg-teal-600 text-white border-teal-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-teal-400'
                            }`}
                        >
                          {slot.time}
                        </button>
                      ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Reason (Optional)</label>
                <input
                  type="text"
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                  placeholder="e.g. Schedule conflict"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRescheduleTarget(null)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={rescheduling || !selectedNewSlot}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl disabled:opacity-50"
                >
                  {rescheduling ? 'Saving...' : 'Confirm Reschedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PRESCRIPTION DETAILS VIEW */}
      {selectedRx && (
        <div role="dialog" aria-modal="true" aria-label="Prescription Details" className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-8 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Prescription #{selectedRx.prescription_number || selectedRx.id}
                </h3>
                <p className="text-xs text-slate-500">{selectedRx.doctor_name} ({selectedRx.doctor_specialization})</p>
              </div>
              <button
                onClick={() => setSelectedRx(null)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 bg-teal-50 rounded-xl border border-teal-200">
                <span className="font-bold text-teal-900">Clinical Diagnosis:</span>
                <p className="text-teal-800 text-sm font-semibold mt-0.5">{selectedRx.diagnosis}</p>
              </div>

              <div>
                <h5 className="font-bold text-slate-900 mb-2">Prescribed Medicines:</h5>
                <div className="space-y-2">
                  {(selectedRx.medicines || []).map((med, idx) => (
                    <div key={idx} className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                      <div className="flex items-center justify-between font-bold text-slate-900">
                        <span>{idx + 1}. {med.name}</span>
                        <span className="text-teal-700">{med.dosage}</span>
                      </div>
                      <p className="text-slate-600">Frequency: {med.frequency} • Duration: {med.duration}</p>
                      {med.instructions && <p className="text-slate-500 italic">Directions: {med.instructions}</p>}
                    </div>
                  ))}
                </div>
              </div>

              {selectedRx.clinical_notes && (
                <div>
                  <h5 className="font-bold text-slate-900">Clinical Advice:</h5>
                  <p className="text-slate-600 mt-0.5">{selectedRx.clinical_notes}</p>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleDownloadPdf(selectedRx.id, selectedRx.prescription_number)}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl shadow-sm flex items-center space-x-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Official PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportFhir(selectedRx.id, selectedRx.prescription_number)}
                  className="px-4 py-2 bg-[#EBF6F9] hover:bg-[#D8EDF3] text-[#062330] border border-[#BFDDE6] text-xs font-bold rounded-xl flex items-center space-x-1.5"
                >
                  <FileText className="w-3.5 h-3.5 text-[#006B88]" />
                  <span>Export FHIR R4 JSON</span>
                </button>
                <button
                  type="button"
                  disabled={creatingFromRxId === selectedRx.id}
                  onClick={() => handleCreateRemindersFromRx(selectedRx)}
                  className="px-4 py-2 bg-[#EEF5F8] hover:bg-[#DCECF2] text-[#003B4D] border border-[#CFE1E8] text-xs font-bold rounded-xl flex items-center space-x-1.5 disabled:opacity-50"
                >
                  <Pill className="w-3.5 h-3.5 text-[#0B6E87]" />
                  <span>{creatingFromRxId === selectedRx.id ? 'Creating...' : 'Set Medicine Reminders'}</span>
                </button>
              </div>
              <button
                onClick={() => setSelectedRx(null)}
                className="px-4 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
