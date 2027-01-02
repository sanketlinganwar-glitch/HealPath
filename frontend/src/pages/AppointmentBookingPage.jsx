import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  Calendar,
  Clock,
  User,
  Phone,
  Stethoscope,
  Building2,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ShieldCheck,
  CalendarCheck,
  MessageSquare,
  ChevronRight,
  ChevronLeft,
  Sparkles,
  MapPin,
  HeartPulse,
  Info,
  QrCode
} from 'lucide-react';
import {
  getDepartments,
  getDoctors,
  getAppointmentSlots,
  holdAppointmentSlot,
  releaseAppointmentSlotHold,
  bookAppointment,
  getFamilyMembers,
  getPaymentConfig,
  createPaymentOrder,
  verifyPayment,
  showToast
} from '../api/client';
import { useAuth } from '../context/AuthContext';
import { FALLBACK_DEPARTMENTS, FALLBACK_DOCTORS } from '../data/staticHospitalData';
import { useLanguage } from '../context/LanguageContext';
import { QRCodeCard } from '../components/QRCodeCard';
import { resolveAssetUrl, buildAppHashUrl } from '../utils/assets';

// Helper to extract initials for placeholder
function getDoctorInitials(name) {
  if (!name) return 'DR';
  const clean = name.replace(/^Dr\.?\s+/i, '').trim();
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function formatLocalDate(dateObj) {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isSlotOpen(slot) {
  return Boolean(slot?.is_available ?? slot?.available);
}

export function AppointmentBookingPage() {
  const { t } = useLanguage();
  const { user, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isPatientLoggedIn = Boolean(isAuthenticated && user?.role === 'patient');

  // Family / Dependent Profile Selection (authenticated patients only)
  const [familyMembers, setFamilyMembers] = useState([]);
  const [selectedFamilyMemberId, setSelectedFamilyMemberId] = useState(null);

  // Multi-Step Stepper State (Steps 1 to 4)
  const [currentStep, setCurrentStep] = useState(1);

  // Step 1 & 2: Department & Doctor selection (pre-populated with verified hospital roster)
  const [departments, setDepartments] = useState(() => {
    try {
      const cached = localStorage.getItem('healpath_cached_departments');
      return cached ? JSON.parse(cached) : FALLBACK_DEPARTMENTS;
    } catch {
      return FALLBACK_DEPARTMENTS;
    }
  });
  const [selectedDept, setSelectedDept] = useState(1);
  const [doctors, setDoctors] = useState(() => {
    try {
      const cached = localStorage.getItem('healpath_cached_doctors');
      const all = cached ? JSON.parse(cached) : FALLBACK_DOCTORS;
      return all.filter(d => d.department_id === 1);
    } catch {
      return FALLBACK_DOCTORS.filter(d => d.department_id === 1);
    }
  });
  const [selectedDoctor, setSelectedDoctor] = useState(FALLBACK_DOCTORS[0]);

  // Step 3 & 4: Date & Slot selection
  const [selectedDate, setSelectedDate] = useState(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return formatLocalDate(tomorrow);
  });
  const [slots, setSlots] = useState([]);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [loadingSlots, setLoadingSlots] = useState(false);

  // Step 5: Patient details
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('male');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  // Step 8: Confirmation state
  const [bookedAppt, setBookedAppt] = useState(null);

  // #16 Slot Hold & #28 Online Payment Gateway state
  const [holdToken, setHoldToken] = useState(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState(null);
  const [holdSecondsLeft, setHoldSecondsLeft] = useState(0);
  const [holdingSlot, setHoldingSlot] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState({ provider: 'razorpay', enabled: false, mode: 'unconfigured', currency: 'INR' });
  const [paymentMethod, setPaymentMethod] = useState('hospital'); // 'hospital' | 'online'

  useEffect(() => {
    getPaymentConfig()
      .then((cfg) => {
        if (cfg && typeof cfg.enabled === 'boolean') setPaymentConfig(cfg);
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    if (!isPatientLoggedIn) {
      setFamilyMembers([]);
      setSelectedFamilyMemberId(null);
      return;
    }
    const qp = new URLSearchParams(location.search);
    const requestedFamId = qp.get('family_member_id');
    if (user?.phone && !phone) {
      setPhone(String(user.phone).replace(/\D/g, '').slice(-10));
    }
    getFamilyMembers()
      .then((list) => {
        const safe = Array.isArray(list) ? list : [];
        setFamilyMembers(safe);
        if (requestedFamId) {
          const found = safe.find((m) => String(m.id) === String(requestedFamId));
          if (found) {
            setSelectedFamilyMemberId(found.id);
            setName(found.name || '');
            setAge(found.age != null ? String(found.age) : '');
            setGender(found.gender || 'male');
            if (user?.phone) setPhone(String(user.phone).replace(/\D/g, '').slice(-10));
            setPaymentMethod('hospital');
          }
        }
      })
      .catch(() => { });
  }, [isPatientLoggedIn, user?.patient_id, location.search]);

  const handleSelectBookingFor = (memberOrNull) => {
    if (!memberOrNull) {
      setSelectedFamilyMemberId(null);
      setName(user?.name || '');
      if (user?.phone) setPhone(String(user.phone).replace(/\D/g, '').slice(-10));
      return;
    }
    setSelectedFamilyMemberId(memberOrNull.id);
    setName(memberOrNull.name || '');
    setAge(memberOrNull.age != null ? String(memberOrNull.age) : '');
    setGender(memberOrNull.gender || 'male');
    if (user?.phone) setPhone(String(user.phone).replace(/\D/g, '').slice(-10));
    setPaymentMethod('hospital');
  };

  useEffect(() => {
    if (!holdExpiresAt) {
      setHoldSecondsLeft(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(holdExpiresAt).getTime() - Date.now()) / 1000));
      setHoldSecondsLeft(diff);
      if (diff === 0) {
        setHoldToken(null);
        setHoldExpiresAt(null);
        setSelectedSlot(null);
        showToast('Your slot hold expired. Please select an open slot again.', 'warning');
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [holdExpiresAt]);

  useEffect(() => {
    return () => {
      if (holdToken && !bookedAppt) {
        releaseAppointmentSlotHold(holdToken).catch(() => { });
      }
    };
  }, [holdToken, bookedAppt]);

  const handleSelectSlot = async (slot) => {
    if (!isSlotOpen(slot) || holdingSlot) return;
    if (selectedSlot?.time === slot.time && holdToken) return;
    setHoldingSlot(true);
    try {
      if (holdToken) {
        await releaseAppointmentSlotHold(holdToken).catch(() => { });
      }
      const res = await holdAppointmentSlot({
        department_id: Number(selectedDept),
        doctor_id: selectedDoctor.id,
        slot_time: slot.slot_datetime,
      });
      setSelectedSlot(slot);
      setHoldToken(res.hold_token);
      setHoldExpiresAt(res.hold_expires_at);
    } catch {
      // Refresh slots on conflict
      getAppointmentSlots(selectedDoctor.id, selectedDate)
        .then((data) => setSlots(Array.isArray(data) ? data : []))
        .catch(() => { });
    } finally {
      setHoldingSlot(false);
    }
  };

  // Parse query params (e.g. ?doctor_id=1&dept_id=1)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const deptParam = params.get('dept_id') || params.get('dept');
    const docParam = params.get('doctor_id') || params.get('doctor');
    const symptomParam = params.get('symptom');
    if (symptomParam) {
      setNotes((prev) => prev || symptomParam.slice(0, 200));
    }

    getDepartments()
      .then((data) => {
        setDepartments(data);
        if (data.length > 0) {
          const matchedDept = deptParam ? data.find((d) => d.id === Number(deptParam)) : null;
          const initialDeptId = matchedDept ? matchedDept.id : data[0].id;
          setSelectedDept(initialDeptId);

          // Fetch doctors for initial dept
          getDoctors(initialDeptId).then((docs) => {
            setDoctors(docs);
            if (docParam) {
              const matchedDoc = docs.find((d) => d.id === Number(docParam));
              if (matchedDoc) {
                setSelectedDoctor(matchedDoc);
                setCurrentStep(2); // Jump directly to slot selection
              } else if (docs.length > 0) {
                setSelectedDoctor(docs[0]);
              }
            } else if (docs.length > 0) {
              setSelectedDoctor(docs[0]);
            }
          });
        }
      })
      .catch((err) => console.error('Failed to load departments', err));
  }, [location.search]);

  // Load doctors when department manually changes
  const handleDepartmentChange = (deptId) => {
    const idNum = Number(deptId);
    setSelectedDept(idNum);
    setSelectedDoctor(null);
    setSelectedSlot(null);
    getDoctors(idNum)
      .then((docs) => {
        setDoctors(docs);
        if (docs.length > 0) {
          setSelectedDoctor(docs[0]);
        }
      })
      .catch((err) => console.error('Failed to load doctors', err));
  };

  // Load slots when doctor or date changes
  useEffect(() => {
    if (!selectedDoctor || !selectedDate) {
      setSlots([]);
      return;
    }
    setLoadingSlots(true);
    getAppointmentSlots(selectedDoctor.id, selectedDate)
      .then((data) => {
        setSlots(Array.isArray(data) ? data : []);
        setSelectedSlot(null);
      })
      .catch((err) => {
        console.error('Failed to load slots', err);
        setSlots([]);
      })
      .finally(() => setLoadingSlots(false));
  }, [selectedDoctor, selectedDate]);

  const validateStep = (step) => {
    const errs = {};
    if (step === 1) {
      if (!selectedDept) errs.dept = 'Please select a department.';
      if (!selectedDoctor) errs.doctor = 'Please select a specialist doctor.';
    } else if (step === 2) {
      if (!selectedSlot) errs.slot = 'Please select an available consultation time slot.';
    } else if (step === 3) {
      if (!name.trim() || name.trim().length < 2) {
        errs.name = 'Patient name must be at least 2 characters.';
      }
      if (!/^\d{10}$/.test(phone.trim())) {
        errs.phone = 'Mobile number must be exactly 10 digits.';
      }
      const ageNum = parseInt(age, 10);
      if (isNaN(ageNum) || ageNum < 0 || ageNum > 120) {
        errs.age = 'Age must be between 0 and 120.';
      }
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const scrollToPageTop = () => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
  };

  const nextStep = () => {
    if (validateStep(currentStep)) {
      setCurrentStep((prev) => Math.min(prev + 1, 4));
      scrollToPageTop();
    }
  };

  const prevStep = () => {
    setCurrentStep((prev) => Math.max(prev - 1, 1));
    scrollToPageTop();
  };

  const handleFinalSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!validateStep(3)) {
      setCurrentStep(3);
      return;
    }

    setSubmitting(true);
    const idempotencyKey = `appt-${phone.trim()}-${selectedDoctor.id}-${selectedSlot.time}-${selectedDate}`;

    try {
      if (paymentMethod === 'online') {
        if (!paymentConfig.enabled) {
          showToast('Online payment gateway is not configured. Please choose Pay at Reception Desk.', 'warning');
          return;
        }
        const order = await createPaymentOrder({
          department_id: Number(selectedDept),
          doctor_id: selectedDoctor.id,
          slot_time: selectedSlot.slot_datetime,
          name: name.trim(),
          phone: phone.trim(),
          age: Number(age),
          gender,
          notes: notes.trim() || undefined,
          hold_token: holdToken || undefined,
        });
        if (order?.hold_token) {
          setHoldToken(order.hold_token);
        }
        if (order?.hold_expires_at) {
          setHoldExpiresAt(order.hold_expires_at);
        }
        await new Promise((resolve, reject) => {
          const openCheckout = () => {
            const rz = new window.Razorpay({
              key: order.key_id,
              amount: order.amount_paise,
              currency: order.currency,
              name: 'Sanjeevan Multispecialty Hospital',
              description: `OPD Consultation (${order.appointment_code})`,
              order_id: order.order_id,
              prefill: { name: name.trim(), contact: phone.trim() },
              handler: async (response) => {
                try {
                  const verified = await verifyPayment({
                    appointment_code: order.appointment_code,
                    hold_token: order.hold_token,
                    razorpay_order_id: response.razorpay_order_id,
                    razorpay_payment_id: response.razorpay_payment_id,
                    razorpay_signature: response.razorpay_signature,
                  });
                  resolve(verified);
                } catch (verErr) {
                  reject(verErr);
                }
              },
              modal: { ondismiss: () => reject(new Error('PAYMENT_CANCELLED')) },
            });
            rz.open();
          };
          if (window.Razorpay) {
            openCheckout();
          } else {
            const s = document.createElement('script');
            s.src = 'https://checkout.razorpay.com/v1/checkout.js';
            s.onload = openCheckout;
            s.onerror = () => reject(new Error('Unable to load Razorpay Checkout script.'));
            document.body.appendChild(s);
          }
        }).then((verified) => {
          setHoldToken(null);
          setHoldExpiresAt(null);
          setBookedAppt(verified);
          scrollToPageTop();
          showToast('Payment verified & appointment confirmed!', 'success');
        });
        return;
      }

      const res = await bookAppointment({
        department_id: Number(selectedDept),
        doctor_id: selectedDoctor.id,
        slot_time: selectedSlot.slot_datetime,
        name: name.trim(),
        phone: phone.trim(),
        age: Number(age),
        gender,
        notes: notes.trim() || undefined,
        idempotency_key: idempotencyKey,
        hold_token: holdToken || undefined,
        family_member_id: selectedFamilyMemberId || undefined,
      });

      setHoldToken(null);
      setHoldExpiresAt(null);
      setBookedAppt(res);
      scrollToPageTop();
      showToast(t('bookSuccess') || 'Appointment confirmed successfully!', 'success');
    } catch (err) {
      if (err?.message !== 'PAYMENT_CANCELLED') {
        console.error('Booking failed', err);
      }
    } finally {
      setSubmitting(false);
    }
  };

  // STEP 8: BOOKING CONFIRMATION SCREEN
  if (bookedAppt) {
    const currentDept = departments.find((d) => d.id === bookedAppt.department_id);
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 space-y-8 animate-fadeIn">
        <div className="text-center space-y-3">
          <div className="inline-flex p-3.5 bg-emerald-100 text-emerald-700 rounded-full mb-1 shadow-md">
            <CheckCircle2 className="w-10 h-10" />
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">
            Consultation Confirmed!
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
            Your appointment has been registered at Sanjeevan Multispecialty Hospital. Confirmation code and SMS have been issued to <strong>{bookedAppt.patient.phone}</strong>.
          </p>
        </div>

        {/* Verifiable QR Card */}
        <QRCodeCard
          value={buildAppHashUrl(`/checkin?code=${encodeURIComponent(bookedAppt.appointment_code)}`)}
          appointmentCode={bookedAppt.appointment_code}
          tokenNumber={bookedAppt.appointment_code}
          patientName={bookedAppt.family_member_name || bookedAppt.patient.name}
          departmentName={currentDept?.name || 'Hospital Department'}
          doctorName={bookedAppt.doctor_name}
          room={bookedAppt.room}
          isAppointment={true}
        />

        {/* Important Hospital Instructions */}
        <div className="bg-teal-50 border border-teal-200 rounded-2xl p-5 text-xs text-teal-900 space-y-3">
          <div className="flex items-center space-x-2 font-bold text-sm text-teal-800">
            <CalendarCheck className="w-4 h-4 text-teal-600" />
            <span>Consultation & Check-In Protocol</span>
          </div>
          <ul className="space-y-1.5 list-disc list-inside text-teal-800/90 leading-relaxed">
            <li>Please arrive at the hospital reception <strong>15 minutes before</strong> your scheduled slot ({new Date(bookedAppt.slot_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}).</li>
            <li>Scan your QR pass at the entrance kiosk or present your code <strong>{bookedAppt.appointment_code}</strong> at the reception desk to enter the live queue.</li>
            <li>Consultation Room: <strong>{bookedAppt.room}</strong> with <strong>{bookedAppt.doctor_name}</strong>.</li>
          </ul>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            to={`/checkin?code=${encodeURIComponent(bookedAppt.appointment_code)}`}
            className="px-6 py-3 rounded-xl bg-[#FDB931] hover:bg-[#F5A60A] text-[#0F2A33] font-black text-xs sm:text-sm transition shadow-md shadow-black/15 flex items-center space-x-2 touch-target"
          >
            <QrCode className="w-4 h-4" />
            <span>Self QR Check-In</span>
          </Link>

          <button
            onClick={() => {
              setBookedAppt(null);
              setCurrentStep(1);
            }}
            className="px-5 py-3 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs sm:text-sm transition touch-target"
          >
            Book Another Appointment
          </button>

          <Link
            to="/patient/dashboard"
            className="px-6 py-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs sm:text-sm transition shadow-md shadow-teal-600/30 flex items-center space-x-2 touch-target"
          >
            <HeartPulse className="w-4 h-4" />
            <span>View in Health Wallet</span>
          </Link>

          <Link
            to="/"
            className="px-5 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs sm:text-sm transition touch-target"
          >
            Home
          </Link>
        </div>
      </div>
    );
  }

  const selectedDeptObj = departments.find((d) => d.id === Number(selectedDept));

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      {/* Institutional Booking Header */}
      <div className="bg-[#062330] text-white rounded-3xl p-7 sm:p-9 border border-white/10 shadow-[0_20px_50px_-24px_rgba(6,35,48,0.45)] relative overflow-hidden">
        <div className="absolute inset-y-0 right-0 w-1/2 bg-[radial-gradient(circle_at_right,rgba(0,124,158,0.28),transparent_70%)] pointer-events-none" />
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-gradient-to-r from-[#006B88] via-[#47B5CE] to-transparent" aria-hidden="true" />
        <div className="relative z-10 space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.08] border border-white/15 text-[#6CE0FA] text-[11px] font-bold uppercase tracking-[0.14em]">
            <Calendar className="w-3.5 h-3.5" />
            <span>{t('apptBadge')}</span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-[-0.025em] leading-tight">
            {t('apptPageTitle')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            {t('apptPageSub')}
          </p>
        </div>
      </div>

      {/* Progress Stepper (Harmonized #062330 / #006B88 Clinical Flow) */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200/90 shadow-sm">
        <div className="grid grid-cols-4 gap-2 text-center text-xs">
          <div className={`p-2.5 rounded-xl transition ${currentStep === 1 ? 'bg-[#062330] text-white font-bold shadow-sm' : currentStep > 1 ? 'text-[#005B75] font-semibold bg-[#EBF6F9] border border-[#CCE6EE]' : 'text-slate-600'}`}>
            <span>{t('step1Short')}</span>
          </div>
          <div className={`p-2.5 rounded-xl transition ${currentStep === 2 ? 'bg-[#062330] text-white font-bold shadow-sm' : currentStep > 2 ? 'text-[#005B75] font-semibold bg-[#EBF6F9] border border-[#CCE6EE]' : 'text-slate-600'}`}>
            <span>{t('step2Short')}</span>
          </div>
          <div className={`p-2.5 rounded-xl transition ${currentStep === 3 ? 'bg-[#062330] text-white font-bold shadow-sm' : currentStep > 3 ? 'text-[#005B75] font-semibold bg-[#EBF6F9] border border-[#CCE6EE]' : 'text-slate-600'}`}>
            <span>{t('step3Short')}</span>
          </div>
          <div className={`p-2.5 rounded-xl transition ${currentStep === 4 ? 'bg-[#062330] text-white font-bold shadow-sm' : 'text-slate-600'}`}>
            <span>{t('step4Short')}</span>
          </div>
        </div>
      </div>

      {/* STEP 1: CHOOSE DEPARTMENT & SPECIALIST */}
      {currentStep === 1 && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/90 shadow-md space-y-6 animate-fadeIn">
          <div className="flex items-center space-x-2 text-[#062330] font-black text-lg">
            <Building2 className="w-5 h-5 text-[#006B88]" />
            <h2>Step 1: Choose Medical Department &amp; Doctor</h2>
          </div>

          <div className="space-y-4">
            {/* Department Selection */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Select Department <span className="text-rose-700">*</span>
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {departments.map((d, idx) => (
                  <button
                    type="button"
                    key={d.id}
                    onClick={() => handleDepartmentChange(d.id)}
                    className={`p-3.5 rounded-2xl text-left border text-xs font-bold transition flex items-center justify-between gap-2 touch-target ${departments.length % 2 === 1 && idx === departments.length - 1 ? 'col-span-2 sm:col-span-1' : ''
                      } ${selectedDept === d.id
                        ? 'bg-teal-50 border-teal-600 text-teal-900 ring-2 ring-teal-500/20'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                  >
                    <span className="leading-tight min-w-0">{d.name}</span>
                    {selectedDept === d.id && <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />}
                  </button>
                ))}
              </div>
              {errors.dept && <p className="text-xs text-rose-600 font-medium">{errors.dept}</p>}
            </div>

            {/* Doctor Selection */}
            <div className="space-y-2 pt-2">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Select Specialist Doctor <span className="text-rose-700">*</span>
              </label>
              {doctors.length === 0 ? (
                <p className="text-xs text-slate-500 p-4 bg-slate-50 rounded-xl">
                  No specialists currently listed for this department.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {doctors.map((doc) => (
                    <div
                      key={doc.id}
                      onClick={() => setSelectedDoctor(doc)}
                      className={`p-4 rounded-2xl border cursor-pointer transition flex items-start justify-between space-x-3 ${selectedDoctor?.id === doc.id
                          ? 'bg-teal-50/80 border-teal-600 ring-2 ring-teal-500/20 shadow-sm'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                    >
                      <div className="flex items-start space-x-3">
                        {doc.image_url ? (
                          <div className="w-12 h-14 rounded-xl overflow-hidden border border-teal-200 shrink-0 mt-0.5 bg-slate-100 shadow-sm">
                            <img
                              src={resolveAssetUrl(doc.image_url)}
                              alt={doc.name}
                              loading="lazy"
                              className="w-full h-full object-cover object-top"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                                if (e.currentTarget.nextElementSibling) {
                                  e.currentTarget.nextElementSibling.style.display = 'flex';
                                }
                              }}
                            />
                            <div className="w-full h-full hidden items-center justify-center bg-teal-100 text-teal-800 font-bold text-xs">
                              {getDoctorInitials(doc.name)}
                            </div>
                          </div>
                        ) : (
                          <div className="w-12 h-14 rounded-xl bg-gradient-to-br from-teal-50 to-teal-100/70 border border-teal-200 text-teal-800 flex flex-col items-center justify-center shrink-0 mt-0.5 shadow-sm">
                            <span className="font-black text-xs">{getDoctorInitials(doc.name)}</span>
                            <span className="text-[8px] uppercase font-bold text-teal-600">MD</span>
                          </div>
                        )}
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">{doc.name}</h3>
                          <p className="text-xs text-teal-700 font-semibold">{doc.specialization}</p>
                          <p className="text-[11px] text-slate-600">{doc.qualification || 'MBBS, MD'} • {doc.room}</p>
                          <p className="text-[10px] text-slate-600 mt-1">Shift: {doc.shift_start} - {doc.shift_end}</p>
                        </div>
                      </div>
                      {selectedDoctor?.id === doc.id && (
                        <CheckCircle2 className="w-5 h-5 text-teal-600 shrink-0" />
                      )}
                    </div>
                  ))}
                </div>
              )}
              {errors.doctor && <p className="text-xs text-rose-600 font-medium">{errors.doctor}</p>}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={nextStep}
              disabled={!selectedDoctor}
              className="px-6 py-3 bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white font-bold text-xs sm:text-sm rounded-xl transition shadow-md shadow-teal-600/30 flex items-center space-x-2 touch-target"
            >
              <span>Continue to Time Slot</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: SELECT DATE & AVAILABLE TIME SLOT */}
      {currentStep === 2 && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/90 shadow-md space-y-6 animate-fadeIn">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center space-x-2 text-slate-900 font-black text-base sm:text-lg">
              <Clock className="w-5 h-5 text-teal-600 shrink-0" />
              <span>Step 2: Choose Consultation Date & Available Slot</span>
            </div>
            <span className="self-start sm:self-auto text-xs text-teal-700 font-bold bg-teal-50 px-3 py-1 rounded-full">
              {selectedDoctor?.name} ({selectedDoctor?.room})
            </span>
          </div>

          <div className="space-y-4">
            {/* Consultation Date */}
            <div className="space-y-1.5">
              <label htmlFor="appt-consult-date" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Consultation Date <span className="text-rose-500">*</span>
              </label>
              <input
                id="appt-consult-date"
                type="date"
                value={selectedDate}
                min={formatLocalDate(new Date())}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full sm:w-64 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            {/* Slots Matrix */}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Available Slots for {selectedDate} <span className="text-rose-500">*</span>
                </label>
                <span className="text-[11px] text-slate-500">
                  {slots.filter(isSlotOpen).length} slots open
                </span>
              </div>

              {loadingSlots ? (
                <div className="py-8 text-center text-xs text-slate-500 space-y-2">
                  <div className="w-8 h-8 border-2 border-teal-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
                  <p>Retrieving doctor's actual duty schedule and bookings...</p>
                </div>
              ) : slots.length === 0 ? (
                <div className="p-6 bg-slate-50 rounded-2xl text-center text-xs text-slate-500 border border-slate-200">
                  No slots available on this date. Doctor may be off duty or slots are fully booked. Please choose another date.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
                    {slots.map((slot, idx) => {
                      const open = isSlotOpen(slot);
                      const closedLabel =
                        slot.unavailable_reason === 'past'
                          ? 'Passed'
                          : slot.unavailable_reason === 'off_duty'
                            ? 'Off Duty'
                            : slot.unavailable_reason === 'held'
                              ? 'Held'
                              : 'Booked';
                      return (
                        <button
                          type="button"
                          key={idx}
                          disabled={!open || holdingSlot}
                          onClick={() => handleSelectSlot(slot)}
                          className={`p-2.5 rounded-xl text-center text-xs font-bold transition flex flex-col items-center justify-center touch-target ${!open
                              ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed opacity-60'
                              : selectedSlot?.time === slot.time
                                ? 'bg-teal-600 text-white shadow-md shadow-teal-600/30 ring-2 ring-teal-500'
                                : 'bg-white text-slate-800 border border-slate-200 hover:border-teal-500 hover:bg-teal-50'
                            }`}
                        >
                          <span>{slot.time}</span>
                          <span className="text-[9px] font-normal mt-0.5">
                            {open ? 'Available' : closedLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {slots.filter(isSlotOpen).length === 0 && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                      <span>No open slots remain for {selectedDate}.</span>
                      <button
                        type="button"
                        onClick={() => {
                          const base = new Date(`${selectedDate}T00:00:00`);
                          base.setDate(base.getDate() + 1);
                          setSelectedDate(formatLocalDate(base));
                        }}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg transition"
                      >
                        Check Next Day&apos;s Slots
                      </button>
                    </div>
                  )}
                </div>
              )}
              {errors.slot && <p className="text-xs text-rose-600 font-medium">{errors.slot}</p>}
              {holdToken && holdSecondsLeft > 0 && (
                <div className="p-2.5 bg-teal-50 border border-teal-200 rounded-xl text-xs font-bold text-teal-800 flex items-center justify-between">
                  <span className="flex items-center space-x-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Slot held for {String(Math.floor(holdSecondsLeft / 60)).padStart(2, '0')}:{String(holdSecondsLeft % 60).padStart(2, '0')}</span>
                  </span>
                  <span className="text-[11px] font-normal text-teal-700">Auto-releases if unused</span>
                </div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
            <button
              type="button"
              onClick={prevStep}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-100 transition flex items-center space-x-1"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <button
              type="button"
              onClick={nextStep}
              disabled={!selectedSlot}
              className="px-6 py-3 bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white font-bold text-xs sm:text-sm rounded-xl transition shadow-md shadow-teal-600/30 flex items-center space-x-2 touch-target"
            >
              <span>Continue to Patient Details</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: PATIENT INFORMATION */}
      {currentStep === 3 && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/90 shadow-md space-y-6 animate-fadeIn">
          <div className="flex items-center space-x-2 text-slate-900 font-black text-lg">
            <User className="w-5 h-5 text-teal-600" />
            <span>Step 3: Enter Patient Information</span>
          </div>

          {/* Family / Dependent Selector (logged-in patients only) */}
          {isPatientLoggedIn && (
            <div className="p-4 rounded-2xl bg-[#F4F7F9] border border-[#DCE5EA] space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#072633]">
                  Who is this appointment for?
                </span>
                <Link
                  to="/patient/dashboard?tab=family"
                  className="text-[11px] font-bold text-[#0B6E87] hover:underline"
                >
                  + Manage Family Profiles
                </Link>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleSelectBookingFor(null)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${selectedFamilyMemberId === null
                      ? 'bg-[#072633] text-white border-[#072633]'
                      : 'bg-white text-slate-700 border-[#DCE5EA] hover:border-[#0B6E87]'
                    }`}
                >
                  Self ({user?.name || 'Account'})
                </button>
                {familyMembers.map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => handleSelectBookingFor(member)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${selectedFamilyMemberId === member.id
                        ? 'bg-[#072633] text-white border-[#072633]'
                        : 'bg-white text-slate-700 border-[#DCE5EA] hover:border-[#0B6E87]'
                      }`}
                  >
                    {member.name} ({member.relation})
                  </button>
                ))}
              </div>
              {selectedFamilyMemberId !== null && (
                <p className="text-[11px] text-[#0B6E87] font-medium">
                  Booking under your verified account phone. Online payment applies to primary Self bookings; please pay at hospital desk for dependent profiles.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Full Name */}
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="appt-patient-name" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Patient Full Name <span className="text-rose-500">*</span>
              </label>
              <input
                id="appt-patient-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Ramesh Rathod"
                className="w-full px-4 py-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              {errors.name && <p className="text-xs text-rose-600 font-medium">{errors.name}</p>}
            </div>

            {/* Mobile Phone */}
            <div className="space-y-1.5">
              <label htmlFor="appt-patient-phone" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                10-Digit Mobile Number <span className="text-rose-500">*</span>
              </label>
              <input
                id="appt-patient-phone"
                type="tel"
                maxLength={10}
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                placeholder="9876543210"
                className="w-full px-4 py-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              {errors.phone && <p className="text-xs text-rose-600 font-medium">{errors.phone}</p>}
            </div>

            {/* Age & Gender */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <label htmlFor="appt-patient-age" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Age <span className="text-rose-500">*</span>
                </label>
                <input
                  id="appt-patient-age"
                  type="number"
                  min="0"
                  max="120"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="e.g. 45"
                  className="w-full px-4 py-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                {errors.age && <p className="text-xs text-rose-600 font-medium">{errors.age}</p>}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="appt-patient-gender" className="text-xs font-bold text-slate-700 uppercase tracking-wider">Gender</label>
                <select
                  id="appt-patient-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="w-full px-3 py-3 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 font-medium"
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>

            {/* Medical Notes / Symptoms */}
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="appt-patient-notes" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Primary Symptoms or Clinical Concern (Optional)
              </label>
              <textarea
                id="appt-patient-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Persistent knee pain for 2 weeks, previous X-ray report available..."
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
            <button
              type="button"
              onClick={prevStep}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-100 transition flex items-center space-x-1"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <button
              type="button"
              onClick={nextStep}
              className="px-6 py-3 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs sm:text-sm rounded-xl transition shadow-md shadow-teal-600/30 flex items-center space-x-2 touch-target"
            >
              <span>Review Booking</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: REVIEW & CONFIRM */}
      {currentStep === 4 && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/90 shadow-md space-y-6 animate-fadeIn">
          <div className="flex items-center space-x-2 text-slate-900 font-black text-lg">
            <ShieldCheck className="w-5 h-5 text-teal-600" />
            <span>Step 4: Review Consultation & Confirm</span>
          </div>

          {/* Booking Summary Box */}
          <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-4 text-xs sm:text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-slate-200">
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase">Consulting Specialist</p>
                <p className="font-extrabold text-slate-900 text-base">{selectedDoctor?.name}</p>
                <p className="text-teal-700 font-semibold">{selectedDoctor?.specialization}</p>
                <p className="text-slate-500">{selectedDoctor?.room} • {selectedDeptObj?.name}</p>
              </div>

              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase">Scheduled Date & Time</p>
                <p className="font-extrabold text-teal-700 text-base">{selectedSlot?.time} ({selectedDate})</p>
                <p className="text-slate-500">Arrival check-in 15 min prior</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <p className="text-[11px] text-slate-400 font-bold uppercase">Patient Name</p>
                <p className="font-bold text-slate-800">{name}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400 font-bold uppercase">Phone Number</p>
                <p className="font-bold text-slate-800">{phone}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400 font-bold uppercase">Age / Gender</p>
                <p className="font-bold text-slate-800">{age} yrs / {gender}</p>
              </div>
            </div>

            {notes && (
              <div className="pt-2 border-t border-slate-200/80">
                <p className="text-[11px] text-slate-400 font-bold uppercase">Notes / Symptoms</p>
                <p className="text-slate-700 italic">"{notes}"</p>
              </div>
            )}
          </div>

          {/* #28 Payment Method Selection (Strictly honest, fail-closed Razorpay status) */}
          <div className="space-y-2.5">
            <p className="text-xs font-bold text-slate-700 uppercase tracking-wider">Payment Method</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <button
                type="button"
                onClick={() => setPaymentMethod('hospital')}
                className={`p-3.5 rounded-2xl border text-left transition ${paymentMethod === 'hospital'
                    ? 'border-teal-600 bg-teal-50 text-teal-900 ring-2 ring-teal-500/20'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
              >
                <p className="font-extrabold">Pay at Hospital Reception</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Reserve slot now &bull; settle fee at OPD desk</p>
              </button>
              <button
                type="button"
                disabled={!paymentConfig.enabled || selectedFamilyMemberId !== null}
                onClick={() => paymentConfig.enabled && selectedFamilyMemberId === null && setPaymentMethod('online')}
                className={`p-3.5 rounded-2xl border text-left transition ${!paymentConfig.enabled || selectedFamilyMemberId !== null
                    ? 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                    : paymentMethod === 'online'
                      ? 'border-teal-600 bg-teal-50 text-teal-900 ring-2 ring-teal-500/20'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
              >
                <p className="font-extrabold">
                  Online Payment (Razorpay {paymentConfig.enabled ? paymentConfig.mode.toUpperCase() : 'Unavailable'})
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {selectedFamilyMemberId !== null
                    ? 'Pay at hospital desk for dependent family profiles'
                    : paymentConfig.enabled
                      ? `UPI / Card / NetBanking • INR ${selectedDoctor?.consultation_fee || 500}`
                      : 'Gateway credentials not configured on server'}
                </p>
              </button>
            </div>
          </div>

          <div className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-xl text-xs text-emerald-800 flex items-start space-x-2">
            <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              By confirming, a digital appointment record will be created in the hospital management database. A confirmation SMS will be triggered to <strong>{phone}</strong>.
            </span>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
            <button
              type="button"
              onClick={prevStep}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-100 transition flex items-center space-x-1"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <button
              type="button"
              onClick={handleFinalSubmit}
              disabled={submitting}
              className="px-8 py-3.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 disabled:opacity-50 text-white font-extrabold text-sm rounded-xl transition shadow-lg shadow-teal-600/30 flex items-center space-x-2 touch-target"
            >
              {submitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Reserving Slot...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Confirm Appointment</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
