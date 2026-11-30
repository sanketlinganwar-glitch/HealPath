import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Ticket,
  Search,
  Monitor,
  Clock,
  Sparkles,
  Stethoscope,
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  PhoneCall,
  Calendar,
  HeartPulse,
  MapPin,
  QrCode,
  Building2,
  Activity,
  Heart,
  Baby,
  Bone,
  Eye,
  AlertTriangle,
  ChevronRight,
  Award,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { getDepartments, getDoctors } from '../api/client';
import { FALLBACK_DEPARTMENTS, FALLBACK_DOCTORS } from '../data/staticHospitalData';
import { resolveAssetUrl } from '../utils/assets';
import { AIOrbLogo } from '../components/AIOrbLogo';

const DEPARTMENT_ICONS = {
  'General Medicine': Activity,
  Cardiology: Heart,
  Orthopedics: Bone,
  Pediatrics: Baby,
  ENT: Eye,
  Gynecology: HeartPulse,
  Gynaecology: HeartPulse,
  Ophthalmology: Eye,
  Dermatology: Sparkles,
  Neurology: Activity,
  Dentistry: Stethoscope,
  'General Surgery': Stethoscope,
};

const DEPARTMENT_DESCRIPTIONS = {
  'General Medicine':
    'Primary diagnosis, chronic disease management, fever, infections, and 24/7 intensive critical care.',
  Cardiology:
    'Comprehensive non-invasive cardiac evaluation, ECG, 2D Echo, hypertension, and ischemic heart conditions.',
  Orthopedics:
    'Fracture management, joint replacement, arthroscopy, spine health, and digital sonography diagnostics.',
  Pediatrics:
    'Comprehensive child health, pediatric acute care, neonatology, immunization, and growth monitoring.',
  ENT: 'Advanced diagnostic microscopy, sinus treatment, hearing evaluations, and head-and-neck surgical care.',
  Gynecology:
    'Antenatal care, maternity services, laparoscopic gynecological care, and women’s wellness clinics.',
  Gynaecology:
    'Antenatal care, maternity services, laparoscopic gynecological care, and women’s wellness clinics.',
  Ophthalmology:
    'Comprehensive vision screening, cataract microsurgery, glaucoma clinics, and retinal diagnostics.',
  Dermatology:
    'Clinical skin, hair, and nail care, allergy evaluation, and evidence-based dermatological procedures.',
  Neurology: 'Stroke triage, headache & migraine clinics, epilepsy care, and neuro-rehabilitation.',
  Dentistry: 'Preventive dental care, restorative endodontics, and oral maxillofacial procedures.',
  'General Surgery':
    'Minimally invasive laparoscopic surgery, trauma procedures, and post-operative surgical care.',
};

function getDutyMeta(doc) {
  const duty = doc.duty_status || doc.status;
  if (duty === 'busy') {
    return {
      label: 'In Consultation',
      pill: 'bg-amber-50 text-amber-800 border-amber-200',
      dot: 'bg-amber-500',
    };
  }
  if (duty === 'on_break') {
    return {
      label: 'On Break',
      pill: 'bg-slate-100 text-slate-700 border-slate-200',
      dot: 'bg-slate-400',
    };
  }
  if (duty === 'off_duty' || duty === 'off') {
    return {
      label: 'By Slot',
      pill: 'bg-sky-50 text-sky-800 border-sky-200',
      dot: 'bg-sky-500',
    };
  }
  return {
    label: 'OPD Available',
    pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dot: 'bg-emerald-500',
  };
}

export function LandingPage() {
  const [lookupPhone, setLookupPhone] = useState('');
  const [departments, setDepartments] = useState(FALLBACK_DEPARTMENTS);
  const [doctors, setDoctors] = useState(FALLBACK_DOCTORS);
  const [loading, setLoading] = useState(true);
  const [videoFailed, setVideoFailed] = useState(false);
  const { t } = useLanguage();
  const navigate = useNavigate();

  useEffect(() => {
    Promise.all([getDepartments(), getDoctors()])
      .then(([depts, docs]) => {
        if (Array.isArray(depts) && depts.length > 0) setDepartments(depts);
        if (Array.isArray(docs) && docs.length > 0) setDoctors(docs);
      })
      .catch((err) => console.error('Error fetching departments/doctors', err))
      .finally(() => setLoading(false));
  }, []);

  const featuredConsultants = useMemo(() => {
    const withPhotos = doctors.filter((d) => d.image_url && d.image_url.startsWith('/images/doctors/'));
    if (withPhotos.length >= 4) return withPhotos.slice(0, 6);
    const fallbackWithPhotos = FALLBACK_DOCTORS.filter((d) => d.image_url);
    return (withPhotos.length > 0 ? withPhotos : fallbackWithPhotos).slice(0, 6);
  }, [doctors]);

  const handlePhoneLookup = (e) => {
    e.preventDefault();
    if (lookupPhone.trim().length === 10) {
      navigate(`/patient/lookup?phone=${lookupPhone.trim()}`);
    }
  };

  const getDoctorCount = (deptId) => doctors.filter((doc) => doc.department_id === deptId).length;

  return (
    <div className="space-y-14 sm:space-y-20 pb-20">
      {/* SECTION A & B: OFFICIAL HOSPITAL HERO + CLINICAL TRUST PILLARS */}
      <div>
      <section className="relative flex items-center overflow-hidden bg-[#00222E] text-white pt-14 pb-20 sm:pt-20 sm:pb-24 px-4 sm:px-6 lg:px-8 border-b border-[#004D66]">
        {/* Background Hospital Building Photography & Video */}
        <div className="absolute inset-0 overflow-hidden z-0 pointer-events-none">
          {!videoFailed && (
            <video
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              poster={resolveAssetUrl('/images/hospital-hero-poster.jpg')}
              onError={() => setVideoFailed(true)}
              className="w-full h-full object-cover object-center scale-105 motion-reduce:hidden transition-opacity duration-1000"
            >
              <source src={resolveAssetUrl('/videos/hospital-hero.mp4')} type="video/mp4" />
            </video>
          )}
          <img
            src={resolveAssetUrl('/images/hospital-hero-poster.jpg')}
            alt="Sanjeevan Multispecialty Hospital Building, Yavatmal"
            className={`w-full h-full object-cover object-center ${
              videoFailed ? 'block' : 'hidden motion-reduce:block'
            }`}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#00222E]/95 via-[#003344]/82 to-[#004D66]/55 z-10" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#00222E]/90 via-transparent to-[#00222E]/40 z-10" />
        </div>

        <div className="max-w-7xl mx-auto relative z-20 w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Hero Left Narrative */}
          <div className="lg:col-span-7 space-y-5 text-center lg:text-left">
            <div className="inline-flex items-center space-x-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/25 text-[#FEF6DF] text-xs font-bold tracking-wide uppercase backdrop-blur-md">
              <Building2 className="w-3.5 h-3.5 text-[#FDB931]" />
              <span>HealPath &bull; Sanjeevan Multispecialty Hospital</span>
            </div>

            <h1 className="text-3xl sm:text-5xl lg:text-[52px] font-black tracking-tight leading-[1.12]">
              Compassionate Care.{' '}
              <span className="text-[#7AC3D9]">Clinical Excellence.</span>
            </h1>

            <p className="text-sm sm:text-lg text-slate-100/95 max-w-2xl mx-auto lg:mx-0 leading-relaxed">
              Official HealPath digital OPD &amp; clinical care portal of Sanjeevan Hospital, Yavatmal — with 24/7 Emergency &amp; Trauma ICU, senior consultants across Medicine, Cardiology, Orthopedics &amp; Pediatrics, and smart online scheduling.
            </p>

            {/* Primary Hospital CTAs */}
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 pt-1">
              <Link
                to="/book-appointment"
                className="px-6 py-3.5 bg-[#FDB931] hover:bg-[#F5A60A] text-[#0F2A33] font-extrabold text-sm rounded-xl shadow-lg shadow-black/25 flex items-center space-x-2 transition transform hover:-translate-y-0.5 touch-target"
              >
                <Calendar className="w-4 h-4" />
                <span>Book OPD Appointment</span>
              </Link>

              <Link
                to="/doctors-info"
                className="px-5 py-3.5 bg-white/15 hover:bg-white/25 text-white font-bold text-sm rounded-xl border border-white/30 backdrop-blur-md flex items-center space-x-2 transition touch-target"
              >
                <Stethoscope className="w-4 h-4 text-[#FDB931]" />
                <span>Find a Doctor</span>
              </Link>

              <a
                href="tel:+919552625262"
                className="px-5 py-3.5 bg-rose-600/90 hover:bg-rose-600 text-white font-bold text-sm rounded-xl border border-rose-400/50 shadow-md flex items-center space-x-2 transition touch-target"
              >
                <PhoneCall className="w-4 h-4" />
                <span>24/7 Emergency</span>
              </a>
            </div>

            {/* Quick OPD Queue Lookup Bar */}
            <div className="pt-2 max-w-xl mx-auto lg:mx-0">
              <form
                onSubmit={handlePhoneLookup}
                className="flex items-center bg-white p-1.5 rounded-2xl shadow-xl border border-white/40 text-slate-900"
              >
                <div className="pl-3 text-[#007C9E]">
                  <Search className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <input
                  type="tel"
                  pattern="[0-9]{10}"
                  maxLength={10}
                  value={lookupPhone}
                  onChange={(e) => setLookupPhone(e.target.value.replace(/\D/g, ''))}
                  placeholder="Already registered? Enter 10-digit mobile to track OPD token..."
                  className="flex-1 px-3 py-2 text-xs sm:text-sm bg-transparent focus:outline-none font-medium"
                />
                <button
                  type="submit"
                  disabled={lookupPhone.length !== 10}
                  className="px-4 sm:px-5 py-2.5 bg-[#007C9E] hover:bg-[#00617D] disabled:opacity-40 text-white font-bold text-xs sm:text-sm rounded-xl transition cursor-pointer"
                >
                  {t('trackToken') || 'Track OPD'}
                </button>
              </form>
            </div>
          </div>

          {/* Hero Right Card: Crisp White Patient Helpdesk Card */}
          <div className="lg:col-span-5">
            <div className="bg-white/95 backdrop-blur-xl rounded-3xl p-6 sm:p-7 shadow-2xl border border-white text-slate-900 space-y-5">
              <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
                <div className="flex items-center space-x-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                    OPD Services Active Today
                  </span>
                </div>
                <span className="text-xs font-semibold text-slate-500">Yavatmal Campus</span>
              </div>

              {/* Hospital Statistics Row */}
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-3 rounded-2xl bg-[#F2F8FA] border border-[#D5E7ED]">
                  <p className="text-xl font-black text-[#003344]">
                    {loading && doctors.length === 0 ? '—' : `${doctors.length}+`}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-600">Consultants</p>
                </div>
                <div className="p-3 rounded-2xl bg-[#F2F8FA] border border-[#D5E7ED]">
                  <p className="text-xl font-black text-[#007C9E]">
                    {loading && departments.length === 0 ? '—' : departments.length}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-600">Specialities</p>
                </div>
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200/80">
                  <p className="text-xl font-black text-rose-600">24/7</p>
                  <p className="text-[11px] font-semibold text-rose-700">Trauma &amp; ICU</p>
                </div>
              </div>

              {/* Direct Patient Portals */}
              <div className="space-y-2.5">
                <Link
                  to="/book-appointment"
                  className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 hover:bg-[#E8F6FA] border border-slate-200/80 hover:border-[#7AC3D9] transition group"
                >
                  <div className="flex items-center space-x-3">
                    <div className="w-9 h-9 rounded-xl bg-[#007C9E] text-white flex items-center justify-center shrink-0">
                      <Calendar className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900">Book Consultation Slot</p>
                      <p className="text-[11px] text-slate-500">Instant slot confirmation &amp; QR pass</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#007C9E] group-hover:translate-x-0.5 transition" />
                </Link>

                <Link
                  to="/patient/dashboard"
                  className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 hover:bg-[#E8F6FA] border border-slate-200/80 hover:border-[#7AC3D9] transition group"
                >
                  <div className="flex items-center space-x-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <HeartPulse className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900">Patient Health Records</p>
                      <p className="text-[11px] text-slate-500">Digital prescriptions, UHID &amp; history</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 group-hover:translate-x-0.5 transition" />
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    const target = document.getElementById('services');
                    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-2xl bg-slate-50 hover:bg-[#E8F6FA] border border-slate-200/80 hover:border-[#7AC3D9] transition group text-left cursor-pointer"
                >
                  <div className="flex items-center space-x-3">
                    <div className="w-9 h-9 rounded-xl bg-[#003344] text-[#FDB931] flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900">Explore Hospital Services</p>
                      <p className="text-[11px] text-slate-500">Diagnostics, ICU, TPA Cashless &amp; OPD Desk</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#003344] group-hover:translate-x-0.5 transition" />
                </button>
              </div>

              {/* Cashless & OPD Footer Note */}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                <span className="flex items-center space-x-1 font-semibold text-[#003344]">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Cashless TPA / MJPJAY Desk</span>
                </span>
                <span>Mon–Sat: 9 AM – 6 PM</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION B: CLINICAL TRUST & INFRASTRUCTURE RIBBON */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-10 sm:-mt-14 relative z-20">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              icon: AlertTriangle,
              color: 'bg-rose-50 text-rose-600 border-rose-200',
              title: '24/7 Emergency & Trauma',
              sub: 'Rapid trauma stabilization, ICU ventilators & on-call ambulance (+91 95526 25262).',
            },
            {
              icon: ShieldCheck,
              color: 'bg-emerald-50 text-emerald-700 border-emerald-200',
              title: 'Cashless Insurance & TPA',
              sub: 'Empanelled under MJPJAY, PM-JAY Ayushman Bharat & leading health insurers.',
            },
            {
              icon: Activity,
              color: 'bg-sky-50 text-[#007C9E] border-sky-200',
              title: 'Diagnostics & Heart Lab',
              sub: 'In-house 2D Echo, ECG, Digital X-Ray, Ultrasonography & 24/7 Pathology.',
            },
            {
              icon: Clock,
              color: 'bg-amber-50 text-amber-700 border-amber-200',
              title: 'Zero-Wait Digital OPD',
              sub: 'Scheduled slots, live cabin display screens & instant QR entrance check-in.',
            },
          ].map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div
                key={pillar.title}
                className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-lg flex items-start space-x-3.5"
              >
                <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${pillar.color}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">{pillar.title}</h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">{pillar.sub}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      </div>

      {/* SECTION C: QUICK HOSPITAL SERVICES GRID */}
      <section id="services" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 scroll-mt-24 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#007C9E]">Online Patient Portal</p>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              Everything You Need For Your Hospital Visit
            </h2>
          </div>
          <Link to="/display" className="text-xs font-bold text-[#007C9E] hover:underline flex items-center space-x-1">
            <Monitor className="w-4 h-4" />
            <span>Open Lobby Queue Display</span>
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <Link
            to="/book-appointment"
            className="card-healthcare p-5 flex flex-col justify-between group"
          >
            <div>
              <div className="w-11 h-11 rounded-xl bg-teal-50 text-[#007C9E] flex items-center justify-center mb-3 group-hover:bg-[#007C9E] group-hover:text-white transition-colors">
                <Calendar className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900 group-hover:text-[#007C9E] transition-colors">
                Book Appointment
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Select your specialist, pick an OPD slot, and get an instant booking pass.
              </p>
            </div>
            <div className="mt-4 flex items-center text-xs font-bold text-[#007C9E] group-hover:translate-x-1 transition-transform">
              <span>Schedule Visit</span>
              <ChevronRight className="w-4 h-4 ml-1" />
            </div>
          </Link>

          <Link
            to="/doctors-info"
            className="card-healthcare p-5 flex flex-col justify-between group"
          >
            <div>
              <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mb-3 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                <Stethoscope className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900 group-hover:text-emerald-700 transition-colors">
                Find a Doctor
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                View qualifications, MMC registrations, OPD room numbers, and shift timings.
              </p>
            </div>
            <div className="mt-4 flex items-center text-xs font-bold text-emerald-700 group-hover:translate-x-1 transition-transform">
              <span>View Specialists</span>
              <ChevronRight className="w-4 h-4 ml-1" />
            </div>
          </Link>

          <Link
            to="/patient/lookup"
            className="card-healthcare p-5 flex flex-col justify-between group"
          >
            <div>
              <div className="w-11 h-11 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center mb-3 group-hover:bg-sky-600 group-hover:text-white transition-colors">
                <Ticket className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900 group-hover:text-sky-700 transition-colors">
                Track Live Queue
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Check patients ahead, active serving number, and estimated OPD wait time.
              </p>
            </div>
            <div className="mt-4 flex items-center text-xs font-bold text-sky-700 group-hover:translate-x-1 transition-transform">
              <span>Track Token</span>
              <ChevronRight className="w-4 h-4 ml-1" />
            </div>
          </Link>

          <Link
            to="/checkin"
            className="card-healthcare p-5 flex flex-col justify-between group"
          >
            <div>
              <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center mb-3 group-hover:bg-amber-500 group-hover:text-white transition-colors">
                <QrCode className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900 group-hover:text-amber-700 transition-colors">
                QR Self Check-In
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Scan your appointment QR at hospital reception to confirm arrival quickly.
              </p>
            </div>
            <div className="mt-4 flex items-center text-xs font-bold text-amber-700 group-hover:translate-x-1 transition-transform">
              <span>Open Scanner</span>
              <ChevronRight className="w-4 h-4 ml-1" />
            </div>
          </Link>

          <Link
            to="/voice"
            className="card-healthcare p-5 flex flex-col justify-between group border-[#7AC3D9]"
          >
            <div>
              <div className="mb-3">
                <AIOrbLogo size={44} className="group-hover:scale-105 transition-transform" />
              </div>
              <h3 className="text-base font-bold text-[#003344] group-hover:text-[#007C9E] transition-colors">
                Symptom Help Desk
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Speak or type symptoms in Marathi, Hindi, or English to find the right OPD department.
              </p>
            </div>
            <div className="mt-4 flex items-center text-xs font-bold text-[#007C9E] group-hover:translate-x-1 transition-transform">
              <span>Ask Assistant</span>
              <ChevronRight className="w-4 h-4 ml-1" />
            </div>
          </Link>
        </div>
      </section>

      {/* SECTION D: MEET OUR SENIOR CONSULTANTS (Real Doctor Portraits) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center space-x-1.5 text-xs font-bold uppercase tracking-wider text-[#007C9E] bg-[#E8F6FA] px-3 py-1 rounded-full mb-2">
              <Stethoscope className="w-3.5 h-3.5" />
              <span>Experienced Clinical Team</span>
            </div>
            <h2 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
              Meet Our Senior Consultants
            </h2>
            <p className="text-slate-600 text-xs sm:text-sm mt-1 max-w-2xl">
              Dedicated full-time and visiting specialists committed to ethical, evidence-based medical and surgical care.
            </p>
          </div>

          <Link
            to="/doctors-info"
            className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-[#007C9E] text-xs sm:text-sm font-bold text-[#003344] shadow-xs transition shrink-0"
          >
            <span>View All {doctors.length} Doctors</span>
            <ArrowRight className="w-4 h-4 text-[#007C9E]" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {featuredConsultants.map((doc) => {
            const duty = getDutyMeta(doc);
            const initials = (doc.name || 'Dr')
              .replace(/^Dr\.?\s+/i, '')
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((part) => part[0])
              .join('')
              .toUpperCase();
            return (
              <div
                key={doc.id}
                className="bg-white rounded-3xl border border-slate-200/90 shadow-xs hover:shadow-xl hover:border-[#7AC3D9] transition-all overflow-hidden flex flex-col justify-between group"
              >
                <div>
                  <div className="px-5 pt-4 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#007C9E] bg-[#E8F6FA] px-2.5 py-1 rounded-full truncate">
                      {doc.department_name || 'Specialist Care'}
                    </span>
                    <span
                      className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border shrink-0 ${duty.pill}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${duty.dot}`} />
                      <span>{duty.label}</span>
                    </span>
                  </div>

                  <div className="mt-3 bg-gradient-to-b from-[#EAF5F8] via-[#F2F9FB] to-white px-5 pt-3 pb-2 flex justify-center border-y border-slate-100/80">
                    <div className="relative w-48 sm:w-52 aspect-[9/10] rounded-2xl overflow-hidden border border-[#CBE4ED] bg-[#E8F4F8] shadow-xs">
                      {doc.image_url ? (
                        <>
                          <img
                            src={resolveAssetUrl(doc.image_url)}
                            alt={doc.name}
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                              if (e.currentTarget.nextElementSibling) {
                                e.currentTarget.nextElementSibling.style.display = 'flex';
                              }
                            }}
                            className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                          />
                          <div className="w-full h-full hidden items-center justify-center bg-gradient-to-b from-[#E8F4F8] to-[#D8EEF5] text-2xl font-extrabold text-[#005C78] select-none">
                            {initials || 'DR'}
                          </div>
                        </>
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-gradient-to-b from-[#E8F4F8] to-[#D8EEF5] text-2xl font-extrabold text-[#005C78] select-none">
                          {initials || 'DR'}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="p-5 space-y-2">
                    <h3 className="text-lg font-extrabold text-slate-900">{doc.name}</h3>
                    <p className="text-xs font-semibold text-slate-700">{doc.qualification}</p>
                    <p className="text-xs text-slate-500">{doc.specialization}</p>
                    {doc.registration_number && (
                      <div className="pt-0.5">
                        <span className="inline-block px-2.5 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[10px] font-bold text-[#003344]">
                          {doc.registration_number}
                        </span>
                      </div>
                    )}

                    <div className="pt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500 border-t border-slate-100">
                      <span className="font-medium truncate">{doc.room || 'OPD Wing'}</span>
                      <span className="font-semibold text-slate-700 shrink-0">
                        {doc.shift_start || '09:00'} – {doc.shift_end || '17:00'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="px-5 pb-5">
                  <Link
                    to={`/book-appointment?dept_id=${doc.department_id}&doctor_id=${doc.id}`}
                    className="w-full py-2.5 rounded-xl bg-[#E8F6FA] hover:bg-[#007C9E] text-[#003344] hover:text-white font-bold text-xs flex items-center justify-center space-x-1.5 transition"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Book Consultation</span>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION E: CENTRES OF EXCELLENCE & SPECIALITIES */}
      <section id="specialities" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center space-x-1.5 text-xs font-bold uppercase tracking-wider text-teal-700 bg-teal-50 px-3 py-1 rounded-full mb-2">
              <Award className="w-3.5 h-3.5 text-teal-600" />
              <span>Centres of Clinical Excellence</span>
            </div>
            <h2 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
              Medical Specialities &amp; Departments
            </h2>
            <p className="text-slate-600 text-xs sm:text-sm mt-1 max-w-2xl">
              Specialized consultation suites, diagnostic support, and multi-disciplinary inpatient care under one roof.
            </p>
          </div>

          <Link
            to="/doctors-info"
            className="inline-flex items-center space-x-2 text-xs sm:text-sm font-bold text-[#007C9E] hover:text-[#003344] transition"
          >
            <span>Explore Full Clinical Directory</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {departments.map((dept) => {
            const Icon = DEPARTMENT_ICONS[dept.name] || Activity;
            const docCount = getDoctorCount(dept.id);

            return (
              <div
                key={dept.id}
                className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs hover:shadow-xl hover:border-[#7AC3D9] hover:-translate-y-0.5 transition-all flex flex-col justify-between group space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-teal-50 to-cyan-100/70 text-[#007C9E] border border-[#B8DFEB]/70 flex items-center justify-center group-hover:scale-110 transition-transform">
                      <Icon className="w-6 h-6 stroke-[2.2]" />
                    </div>
                    <span className="text-[11px] font-bold text-[#003344] bg-[#E8F6FA] border border-[#B8DFEB] px-2.5 py-1 rounded-full">
                      OPD Block {dept.code}
                    </span>
                  </div>

                  <h3 className="text-lg font-bold text-slate-900 group-hover:text-[#007C9E] transition-colors">
                    {dept.name}
                  </h3>

                  <p className="text-xs text-slate-500 leading-relaxed">
                    {DEPARTMENT_DESCRIPTIONS[dept.name] ||
                      'Dedicated specialist OPD consultations, digital diagnostics, and streamlined inpatient care.'}
                  </p>

                  <div className="flex items-center space-x-2 text-xs text-slate-600 font-medium">
                    <Stethoscope className="w-4 h-4 text-[#007C9E]" />
                    <span>{docCount} Consultant{docCount !== 1 ? 's' : ''} Available</span>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                  <Link
                    to={`/doctors-info?dept=${dept.id}`}
                    className="text-xs font-bold text-[#007C9E] hover:text-[#003344] transition flex items-center space-x-1"
                  >
                    <span>View Doctors</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>

                  <Link
                    to={`/book-appointment?dept_id=${dept.id}`}
                    className="px-3.5 py-1.5 rounded-xl bg-[#E8F6FA] hover:bg-[#007C9E] text-[#003344] hover:text-white font-bold text-xs transition"
                  >
                    Book OPD
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION F: HOSPITAL FACILITIES & PATIENT CARE FLOW */}
      <section className="bg-white py-16 px-4 sm:px-6 lg:px-8 border-y border-slate-200">
        <div className="max-w-7xl mx-auto space-y-12">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[#007C9E]">How Your Visit Works</p>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              Seamless Outpatient &amp; Inpatient Care
            </h2>
            <p className="text-slate-600 text-xs sm:text-sm">
              Structured admission, cashless insurance desks, and streamlined OPD waiting rooms designed for patient comfort.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            {[
              {
                step: 1,
                title: 'Choose Your Specialist',
                desc: 'Browse verified department consultants or ask our care assistant in your preferred language.',
              },
              {
                step: 2,
                title: 'Reserve Consultation Slot',
                desc: 'Pick a convenient morning or afternoon slot and receive an instant digital appointment pass.',
              },
              {
                step: 3,
                title: 'Express Entrance Check-In',
                desc: 'Verify your appointment QR pass at reception to enter your doctor’s live OPD queue cleanly.',
              },
              {
                step: 4,
                title: 'Consultation & Records',
                desc: 'Access digitally signed prescriptions, test advice, and follow-up schedules in your Health Wallet.',
              },
            ].map((item) => (
              <div
                key={item.step}
                className="bg-slate-50/70 p-6 rounded-2xl border border-slate-200/80 hover:border-[#7AC3D9] hover:bg-white hover:shadow-lg transition-all space-y-3"
              >
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#007C9E] to-[#003344] text-white flex items-center justify-center font-black text-sm shadow-sm">
                  {item.step}
                </div>
                <h3 className="text-base font-bold text-slate-900">{item.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>

          {/* Hospital Departments & Services Summary Card */}
          <div className="bg-[#F7FAFC] p-6 sm:p-8 rounded-3xl border border-[#D5E7ED] grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
            <div className="flex items-center space-x-4">
              <div className="w-12 h-12 rounded-2xl bg-teal-100/70 text-[#007C9E] flex items-center justify-center shrink-0">
                <Clock className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">OPD Consultation Hours</h4>
                <p className="text-xs text-slate-600">Monday to Saturday: 9:00 AM – 6:00 PM</p>
                <p className="text-[11px] text-[#007C9E] font-semibold">Sunday emergency &amp; scheduled clinics</p>
              </div>
            </div>

            <div className="flex items-center space-x-4">
              <div className="w-12 h-12 rounded-2xl bg-rose-100/70 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">24/7 Casualty &amp; ICU</h4>
                <p className="text-xs text-slate-600">Round-the-clock Emergency &amp; Trauma Physicians</p>
                <a href="tel:+919552625262" className="text-[11px] text-rose-600 font-bold hover:underline">
                  Helpline: +91 95526 25262
                </a>
              </div>
            </div>

            <div className="flex items-center space-x-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100/70 text-emerald-700 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">Pharmacy &amp; Diagnostics</h4>
                <p className="text-xs text-slate-600">In-house 24/7 Pharmacy &amp; Pathology Lab</p>
                <p className="text-[11px] text-emerald-700 font-semibold">Digital X-Ray, 2D Echo &amp; Sonography</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION G: VISIT SANJEEVAN HOSPITAL (Real Campus Building Photo + Directions) */}
      <section id="contact" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white rounded-3xl border border-[#D5E7ED] shadow-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Contact Details */}
          <div className="lg:col-span-5 p-8 sm:p-10 bg-gradient-to-br from-[#00222E] via-[#003344] to-[#005A75] text-white flex flex-col justify-between space-y-8">
            <div className="space-y-6">
              <div className="inline-flex items-center space-x-2 text-xs font-bold uppercase tracking-wider text-[#FDB931] bg-white/10 px-3 py-1 rounded-full border border-[#FDB931]/30">
                <MapPin className="w-3.5 h-3.5" />
                <span>Campus &amp; Directions</span>
              </div>

              <h3 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                Sanjeevan Multispecialty Hospital &amp; Research Institute
              </h3>

              <div className="space-y-4 text-xs sm:text-sm text-slate-200">
                <div className="flex items-start space-x-3">
                  <MapPin className="w-5 h-5 text-[#7AC3D9] shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-white">Address:</strong>
                    <p className="text-slate-300 mt-0.5 leading-relaxed">
                      Mahadev Mandir Road, Ratanlal Plots, Yavatmal, Maharashtra – 445001
                    </p>
                  </div>
                </div>

                <div className="flex items-start space-x-3">
                  <PhoneCall className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-white">24/7 Emergency &amp; Ambulance:</strong>
                    <p className="mt-0.5">
                      <a href="tel:+919552625262" className="text-[#FDB931] font-bold text-base hover:underline">
                        +91 95526 25262
                      </a>
                    </p>
                  </div>
                </div>

                <div className="flex items-start space-x-3">
                  <Clock className="w-5 h-5 text-[#7AC3D9] shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-white">OPD Hours:</strong>
                    <p className="text-slate-300 mt-0.5">Mon to Sat: 9:00 AM – 6:00 PM</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-6 border-t border-white/15 flex flex-wrap gap-3 text-xs text-slate-300">
              <span>Dedicated Ambulance Bay</span>
              <span>•</span>
              <span>Wheelchair Accessible</span>
              <span>•</span>
              <span>Patient Parking</span>
            </div>
          </div>

          {/* Right: Real Hospital Building Showcase + Google Maps Action */}
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between space-y-6 bg-slate-50">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-lg font-bold text-slate-900">Hospital Campus &amp; Location</h4>
                  <p className="text-xs text-slate-600">
                    Approx. 1.8 km from Yavatmal Bus Stand via Darwha Road toward Mahadev Mandir, Ratanlal Plots.
                  </p>
                </div>
                <a
                  href="https://maps.google.com/?q=Sanjeevan+Hospital+Yavatmal"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center space-x-1.5 px-4 py-2 bg-[#007C9E] hover:bg-[#00617D] text-white font-bold text-xs rounded-xl shadow-xs transition shrink-0"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Open in Google Maps</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="w-full h-64 sm:h-72 rounded-2xl overflow-hidden border border-[#B8DFEB] relative shadow-md group">
                <img
                  src={resolveAssetUrl('/images/hospital-hero-poster.jpg')}
                  alt="Sanjeevan Multispecialty Hospital Building, Ratanlal Plots, Yavatmal"
                  loading="lazy"
                  className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-700"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#00222E]/80 via-transparent to-transparent" />
                <div className="absolute bottom-4 left-4 right-4 flex flex-wrap items-end justify-between gap-2 text-white">
                  <div>
                    <p className="text-sm font-extrabold">Sanjeevan Multispecialty Hospital</p>
                    <p className="text-xs text-slate-200">Ratanlal Plots, Yavatmal, Maharashtra 445001</p>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-emerald-500/90 text-white text-[11px] font-bold shadow-sm">
                    Open 24 Hours (Emergency)
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
              <div className="p-3.5 bg-white rounded-xl border border-slate-200">
                <p className="text-xs font-bold text-slate-900">Car &amp; Ambulance Parking</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Dedicated drop-off bay at main entrance</p>
              </div>
              <div className="p-3.5 bg-white rounded-xl border border-slate-200">
                <p className="text-xs font-bold text-slate-900">Ground Floor Accessibility</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Wheelchair assistance, pharmacy &amp; TPA helpdesk</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
