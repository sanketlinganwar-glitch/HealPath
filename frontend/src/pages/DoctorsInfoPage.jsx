import React, { useState, useEffect } from 'react';
import { useLocation, Link } from 'react-router-dom';
import {
  Stethoscope,
  MapPin,
  CheckCircle,
  Clock,
  Search,
  Calendar,
  Filter,
  ShieldCheck,
  Award,
  ChevronRight,
  PhoneCall,
  Sparkles,
  Building2,
  Users,
  X,
  Info,
  UserCheck,
  AlertCircle
} from 'lucide-react';
import { getDepartments, getDoctors } from '../api/client';
import { FALLBACK_DEPARTMENTS, FALLBACK_DOCTORS } from '../data/staticHospitalData';
import { useLanguage } from '../context/LanguageContext';
import { resolveAssetUrl } from '../utils/assets';

// Helper to extract clean initials for neutral placeholder
function getDoctorInitials(name) {
  if (!name) return 'DR';
  const clean = name.replace(/^Dr\.?\s+/i, '').trim();
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

// Helper to derive live clinical duty status & registration verification
function getDoctorStatusConfig(doc, t) {
  const isVerified = Boolean(
    doc.registration_number || (doc.image_url && doc.image_url.startsWith('/images/doctors/'))
  );

  const dutyStatus = doc.duty_status || doc.status;
  if (dutyStatus === 'busy' || doc.status === 'busy') {
    return {
      statusKey: 'consulting',
      label: t ? t('filterConsulting') : 'CONSULTING',
      badgeClass: 'bg-amber-100 text-amber-800 border border-amber-200',
      dotClass: 'bg-amber-500 animate-pulse',
      isVerified
    };
  }
  if (dutyStatus === 'on_break') {
    return {
      statusKey: 'on_break',
      label: t ? t('dutyOnBreak') : 'ON BREAK',
      badgeClass: 'bg-purple-100 text-purple-800 border border-purple-200',
      dotClass: 'bg-purple-500',
      isVerified
    };
  }
  if (dutyStatus === 'off_duty' || doc.status === 'off') {
    return {
      statusKey: 'off_duty',
      label: t ? t('filterOffDuty') : 'OFF DUTY',
      badgeClass: 'bg-slate-100 text-slate-700 border border-slate-200',
      dotClass: 'bg-slate-400',
      isVerified
    };
  }
  return {
    statusKey: 'in_opd',
    label: t ? t('filterInOpd') : 'IN OPD',
    badgeClass: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
    dotClass: 'bg-emerald-500',
    isVerified
  };
}

export function DoctorsInfoPage() {
  const [departments, setDepartments] = useState(() => {
    try {
      const cached = localStorage.getItem('healpath_cached_departments');
      return cached ? JSON.parse(cached) : FALLBACK_DEPARTMENTS;
    } catch {
      return FALLBACK_DEPARTMENTS;
    }
  });
  const [doctors, setDoctors] = useState(() => {
    try {
      const cached = localStorage.getItem('healpath_cached_doctors');
      return cached ? JSON.parse(cached) : FALLBACK_DOCTORS;
    } catch {
      return FALLBACK_DOCTORS;
    }
  });
  const [selectedDept, setSelectedDept] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDoctorProfile, setSelectedDoctorProfile] = useState(null);
  const [loading, setLoading] = useState(false);
  const location = useLocation();
  const { t } = useLanguage();

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setSelectedDoctorProfile(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    // Check if URL contains query param for dept
    const params = new URLSearchParams(location.search);
    const deptParam = params.get('dept');
    if (deptParam) {
      setSelectedDept(deptParam);
    }

    Promise.all([getDepartments(), getDoctors()])
      .then(([depts, docs]) => {
        setDepartments(depts);
        setDoctors(docs);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [location.search]);

  const filteredDoctors = doctors.filter((doc) => {
    const matchesDept = selectedDept === 'all' || doc.department_id === parseInt(selectedDept, 10);
    const statusCfg = getDoctorStatusConfig(doc);

    let matchesStatus = true;
    if (selectedStatus === 'in_opd') {
      matchesStatus = statusCfg.statusKey === 'in_opd';
    } else if (selectedStatus === 'consulting') {
      matchesStatus = statusCfg.statusKey === 'consulting';
    } else if (selectedStatus === 'on_break') {
      matchesStatus = statusCfg.statusKey === 'on_break';
    } else if (selectedStatus === 'off_duty') {
      matchesStatus = statusCfg.statusKey === 'off_duty';
    } else if (selectedStatus === 'verified') {
      matchesStatus = statusCfg.isVerified;
    } else if (selectedStatus === 'not_verified') {
      matchesStatus = !statusCfg.isVerified;
    }

    const searchLower = searchTerm.toLowerCase();
    const matchesSearch =
      doc.name.toLowerCase().includes(searchLower) ||
      doc.specialization.toLowerCase().includes(searchLower) ||
      (doc.department_name && doc.department_name.toLowerCase().includes(searchLower)) ||
      (doc.qualification && doc.qualification.toLowerCase().includes(searchLower)) ||
      (doc.room && doc.room.toLowerCase().includes(searchLower));

    return matchesDept && matchesStatus && matchesSearch;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      {/* Institutional Page Header */}
      <div className="bg-[#062330] text-white rounded-3xl p-7 sm:p-10 border border-white/10 shadow-[0_20px_50px_-24px_rgba(6,35,48,0.45)] relative overflow-hidden">
        <div className="absolute inset-y-0 right-0 w-1/2 bg-[radial-gradient(circle_at_right,rgba(0,124,158,0.28),transparent_70%)] pointer-events-none" />
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-gradient-to-r from-[#006B88] via-[#47B5CE] to-transparent" aria-hidden="true" />
        <div className="relative z-10 max-w-3xl space-y-2.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.08] border border-white/15 text-[#6CE0FA] text-[11px] font-bold uppercase tracking-[0.14em]">
            <Award className="w-3.5 h-3.5" />
            <span>{t('docVerifiedFaculty')}</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-[-0.025em] leading-tight">
            {t('docDirectoryTitle')}
          </h1>
          <p className="text-sm sm:text-[15px] text-slate-300 leading-relaxed">
            {t('docDirectorySub')}
          </p>
        </div>
      </div>

      {/* Filter and Search Controller */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-sm space-y-4">
        {/* Search Input Row */}
        <div className="relative">
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
            <Search className="w-5 h-5 text-[#006B88]" />
          </div>
          <input
            type="text"
            aria-label={t('docSearchPlaceholder') || 'Search doctors'}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('docSearchPlaceholder')}
            className="w-full pl-12 pr-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#006B88] focus:bg-white transition"
          />
        </div>

        {/* Department Chips */}
        <div className="flex items-center space-x-2 overflow-x-auto pb-2 scrollbar-none">
          <button
            onClick={() => setSelectedDept('all')}
            className={`shrink-0 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition touch-target ${
              selectedDept === 'all'
                ? 'bg-[#062330] text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {t('docAllDepts')} ({doctors.length})
          </button>
          {departments.map((dept) => {
            const count = doctors.filter((d) => d.department_id === dept.id).length;
            return (
              <button
                key={dept.id}
                onClick={() => setSelectedDept(dept.id.toString())}
                className={`shrink-0 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition touch-target ${
                  selectedDept === dept.id.toString()
                    ? 'bg-[#062330] text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {dept.name} ({count})
              </button>
            );
          })}
        </div>

        {/* Status Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="font-semibold text-slate-500">{t('docDutyStatus')}</span>
            <button
              onClick={() => setSelectedStatus('all')}
              className={`px-3 py-1 rounded-lg font-bold transition ${
                selectedStatus === 'all' ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t('filterAll')}
            </button>
            <button
              onClick={() => setSelectedStatus('in_opd')}
              className={`px-3 py-1 rounded-lg font-bold transition ${
                selectedStatus === 'in_opd' ? 'bg-emerald-600 text-white' : 'text-emerald-700 hover:bg-emerald-50'
              }`}
            >
              {t('filterInOpd')}
            </button>
            <button
              type="button"
              onClick={() => setSelectedStatus('consulting')}
              className={`px-3 py-1 rounded-lg font-bold transition ${
                selectedStatus === 'consulting' ? 'bg-amber-600 text-white' : 'text-amber-700 hover:bg-amber-50'
              }`}
            >
              {t('filterConsulting')}
            </button>
            <button
              type="button"
              onClick={() => setSelectedStatus('on_break')}
              className={`px-3 py-1 rounded-lg font-bold transition ${
                selectedStatus === 'on_break' ? 'bg-purple-600 text-white' : 'text-purple-700 hover:bg-purple-50'
              }`}
            >
              {t('dutyOnBreak')}
            </button>
            <button
              type="button"
              onClick={() => setSelectedStatus('off_duty')}
              className={`px-3 py-1 rounded-lg font-bold transition ${
                selectedStatus === 'off_duty' ? 'bg-slate-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t('filterOffDuty')}
            </button>
            <button
              onClick={() => setSelectedStatus('verified')}
              className={`px-3 py-1 rounded-lg font-bold transition ${
                selectedStatus === 'verified' ? 'bg-teal-700 text-white' : 'text-teal-700 hover:bg-teal-50'
              }`}
            >
              {t('filterVerified')}
            </button>
          </div>

          <span className="text-slate-500 font-medium">
            {t('showingWord')} <strong>{filteredDoctors.length}</strong> {t('doctorsLower')}
          </span>
        </div>
      </div>

      {/* Doctors Grid */}
      <h2 className="sr-only">Verified Medical Faculty</h2>
      {loading ? (
        <div className="py-20 text-center">
          <div className="w-12 h-12 border-4 border-teal-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-sm font-semibold text-slate-600">Loading verified medical roster...</p>
        </div>
      ) : filteredDoctors.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-slate-200 space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Search className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-800">{t('docNoMatchTitle')}</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {t('docNoMatchSub')}
          </p>
          <button
            onClick={() => { setSelectedDept('all'); setSelectedStatus('all'); setSearchTerm(''); }}
            className="px-4 py-2 bg-teal-600 text-white text-xs font-bold rounded-xl"
          >
            {t('docResetFilters')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredDoctors.map((doc) => {
            const statusCfg = getDoctorStatusConfig(doc, t);

            return (
              <div
                key={doc.id}
                className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm hover:shadow-xl hover:border-teal-400 transition-all flex flex-col justify-between space-y-5 group"
              >
                <div className="space-y-4">
                  {/* Top Doctor Avatar & Status */}
                  <div className="flex items-start justify-between gap-3">
                    {doc.image_url ? (
                      <div className="relative w-20 sm:w-24 aspect-[9/10] rounded-2xl overflow-hidden shadow-md border-2 border-teal-500/20 group-hover:border-teal-500 group-hover:shadow-lg transition-all bg-slate-100 shrink-0">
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
                        <div className="w-full h-full hidden items-center justify-center bg-gradient-to-br from-teal-50 to-teal-100 text-teal-800 font-black text-xl">
                          {getDoctorInitials(doc.name)}
                        </div>
                      </div>
                    ) : (
                      <div className="w-20 h-24 sm:w-24 sm:h-28 rounded-2xl bg-gradient-to-br from-slate-100 via-slate-50 to-teal-50/60 border border-slate-200 text-slate-700 flex flex-col items-center justify-center p-2 shadow-sm group-hover:border-teal-300 transition-all shrink-0">
                        <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mb-1">
                          <Stethoscope className="w-5 h-5 text-teal-600" />
                        </div>
                        <span className="text-xs font-black tracking-wider text-slate-700">{getDoctorInitials(doc.name)}</span>
                        <span className="text-[9px] uppercase font-bold text-slate-600">Doctor</span>
                      </div>
                    )}

                    <span
                      className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center space-x-1.5 shrink-0 ${statusCfg.badgeClass}`}
                    >
                      <span className={`w-2 h-2 rounded-full ${statusCfg.dotClass}`} />
                      <span>{statusCfg.label}</span>
                    </span>
                  </div>

                  {/* Doctor Info Details */}
                  <div className="space-y-1">
                    <div className="flex items-center space-x-1.5">
                      <h3 className="text-lg font-black text-slate-900 group-hover:text-teal-700 transition-colors">
                        {doc.name}
                      </h3>
                      {statusCfg.isVerified && (
                        <ShieldCheck className="w-4 h-4 text-teal-600 shrink-0" title="Verified Sanjeevan Hospital Consultant" />
                      )}
                    </div>
                    <p className="text-xs font-bold text-teal-700">{doc.specialization}</p>
                    <p className="text-xs text-slate-500 font-medium">
                      {doc.qualification || 'MBBS, MD'} • {doc.department_name}
                    </p>
                  </div>

                  {/* Credentials Strip */}
                  <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-slate-600">
                      <span className="text-[11px] font-medium text-slate-600">{t('docRegistration')}</span>
                      <span className="font-bold text-slate-800">{doc.registration_number || (statusCfg.isVerified ? 'MMC Verified' : 'Verification Pending')}</span>
                    </div>

                    <div className="flex items-center justify-between text-slate-600 gap-2">
                      <span className="text-[11px] font-medium text-slate-600">{t('docRoom')}</span>
                      <Link
                        to={`/floor-map?room=${encodeURIComponent(doc.room || '')}`}
                        className="font-bold text-teal-700 hover:text-[#003B4D] hover:underline flex items-center space-x-1 text-right"
                        title="Open room on Hospital Floor Map"
                      >
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span>{doc.room}</span>
                      </Link>
                    </div>

                    <div className="flex items-center justify-between text-slate-600">
                      <span className="text-[11px] font-medium text-slate-600">{t('docTimings')}</span>
                      <span className="font-semibold text-slate-700 flex items-center space-x-1">
                        <Clock className="w-3.5 h-3.5 text-slate-500" />
                        <span>{doc.shift_start || '09:00'} – {doc.shift_end || '17:00'}</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Bottom Action Buttons: Book Slot, Walk-In Token, View Profile */}
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      to={`/book-appointment?doctor_id=${doc.id}&dept_id=${doc.department_id}`}
                      className="w-full py-2.5 px-2.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl text-center shadow-sm transition touch-target flex items-center justify-center space-x-1"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{t('docBookSlot')}</span>
                    </Link>

                    <Link
                      to={`/patient?dept=${doc.department_id}&doctor=${doc.id}`}
                      className="w-full py-2.5 px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl text-center transition touch-target flex items-center justify-center space-x-1"
                    >
                      <span>{t('docWalkInToken')}</span>
                    </Link>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedDoctorProfile(doc)}
                    className="w-full py-2 px-3 border border-slate-200 hover:bg-slate-50 text-slate-600 hover:text-teal-700 text-xs font-semibold rounded-xl text-center transition flex items-center justify-center space-x-1.5"
                  >
                    <Info className="w-3.5 h-3.5" />
                    <span>{t('docViewProfile')}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Doctor Profile Modal */}
      {selectedDoctorProfile && (
        <div role="dialog" aria-modal="true" aria-label="Doctor Profile" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 shadow-2xl border border-slate-100 space-y-6 relative">
            <button
              onClick={() => setSelectedDoctorProfile(null)}
              className="absolute top-5 right-5 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
              title="Close Profile"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Doctor Header */}
            <div className="flex items-start space-x-4">
              {selectedDoctorProfile.image_url ? (
                <div className="w-20 sm:w-24 aspect-[9/10] rounded-2xl overflow-hidden border-2 border-teal-500/30 shadow-md shrink-0 bg-slate-100">
                  <img
                    src={resolveAssetUrl(selectedDoctorProfile.image_url)}
                    alt={selectedDoctorProfile.name}
                    className="w-full h-full object-cover object-top"
                  />
                </div>
              ) : (
                <div className="w-20 sm:w-24 aspect-[9/10] rounded-2xl bg-teal-50 border border-teal-200 text-teal-800 flex flex-col items-center justify-center shrink-0">
                  <Stethoscope className="w-8 h-8 text-teal-600 mb-1" />
                  <span className="text-xs font-black">{getDoctorInitials(selectedDoctorProfile.name)}</span>
                </div>
              )}

              <div className="space-y-1">
                <span className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                  getDoctorStatusConfig(selectedDoctorProfile, t).badgeClass
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${getDoctorStatusConfig(selectedDoctorProfile, t).dotClass}`} />
                  <span>{getDoctorStatusConfig(selectedDoctorProfile, t).label}</span>
                </span>
                <h3 className="text-xl font-black text-slate-900">{selectedDoctorProfile.name}</h3>
                <p className="text-xs font-bold text-teal-700">{selectedDoctorProfile.specialization}</p>
                <p className="text-xs text-slate-500">{selectedDoctorProfile.qualification || 'MBBS, MD'} • {selectedDoctorProfile.department_name}</p>
              </div>
            </div>

            {/* Hospital Affiliation & Credentials Card */}
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-700">
                <span className="text-slate-400">Hospital Facility:</span>
                <span className="font-bold">Sanjeevan Multispecialty Hospital, Yavatmal</span>
              </div>
              <div className="flex items-center justify-between text-slate-700 gap-2">
                <span className="text-slate-400">Consultation Room:</span>
                <Link
                  to={`/floor-map?room=${encodeURIComponent(selectedDoctorProfile.room || '')}`}
                  onClick={() => setSelectedDoctorProfile(null)}
                  className="font-bold text-teal-700 hover:underline inline-flex items-center gap-1"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{selectedDoctorProfile.room}</span>
                </Link>
              </div>
              <div className="flex items-center justify-between text-slate-700">
                <span className="text-slate-400">OPD Shift Hours:</span>
                <span className="font-bold">{selectedDoctorProfile.shift_start || '09:00'} – {selectedDoctorProfile.shift_end || '17:00'}</span>
              </div>
              <div className="flex items-center justify-between text-slate-700">
                <span className="text-slate-400">Midday Break:</span>
                <span className="font-medium text-slate-600">{selectedDoctorProfile.break_start || '13:00'} – {selectedDoctorProfile.break_end || '14:00'}</span>
              </div>
              <div className="flex items-center justify-between text-slate-700">
                <span className="text-slate-400">Registration Number:</span>
                <span className="font-bold text-slate-800">{selectedDoctorProfile.registration_number || (getDoctorStatusConfig(selectedDoctorProfile).isVerified ? 'MMC Verified' : 'Verification Pending')}</span>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <Link
                to={`/book-appointment?doctor_id=${selectedDoctorProfile.id}&dept_id=${selectedDoctorProfile.department_id}`}
                onClick={() => setSelectedDoctorProfile(null)}
                className="py-3 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl text-center shadow-md shadow-teal-600/30 transition flex items-center justify-center space-x-1.5"
              >
                <Calendar className="w-4 h-4" />
                <span>Book Appointment</span>
              </Link>

              <Link
                to={`/patient?dept=${selectedDoctorProfile.department_id}&doctor=${selectedDoctorProfile.id}`}
                onClick={() => setSelectedDoctorProfile(null)}
                className="py-3 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl text-center transition flex items-center justify-center space-x-1.5"
              >
                <UserCheck className="w-4 h-4 text-teal-600" />
                <span>Walk-In Token</span>
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
