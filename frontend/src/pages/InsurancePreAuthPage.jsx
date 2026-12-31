import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  FileCheck2,
  MapPin,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  cancelInsurancePreAuth,
  getFamilyMembers,
  getMyInsurancePreAuths,
  showToast,
  submitInsurancePreAuth,
} from '../api/client';
import { InsuranceDeskPanel } from '../components/InsuranceDeskPanel';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const COPY = {
  en: {
    badge: 'Cashless & TPA Helpdesk',
    title: 'Insurance & Pre-Authorization',
    subtitle: 'Submit PM-JAY, MJPJAY, corporate, or private cashless TPA requests to Sanjeevan Hospital’s Ground Floor Helpdesk.',
    notice: 'Internal Cashless TPA Desk tracker — final approval depends on your insurer or government scheme verification.',
    manageBtn: 'Open TPA Desk',
    floorMap: 'Find TPA Desk',
    formTitle: 'Submit Pre-Auth Request',
    schemeLabel: 'Insurance Scheme',
    insurerLabel: 'Insurer / TPA Name',
    policyLabel: 'Policy / Card Number',
    memberIdLabel: 'TPA Member ID (Optional)',
    procedureLabel: 'Planned Procedure / Admission Reason',
    amountLabel: 'Estimated Amount (₹)',
    dateLabel: 'Preferred Admission Date',
    patientFor: 'Patient',
    selfOption: 'Myself (Primary Account)',
    submitBtn: 'Submit Pre-Auth Request',
    loginPrompt: 'Sign in as Patient to submit a cashless pre-authorization request and track desk remarks.',
    loginBtn: 'Patient OTP / Google Login',
    myListTitle: 'My Pre-Auth Requests',
    cancelBtn: 'Cancel',
  },
  hi: {
    badge: 'कैशलेस व टीपीए हेल्पडेस्क',
    title: 'बीमा और प्री-ऑथोराइज़ेशन',
    subtitle: 'PM-JAY, MJPJAY, कॉर्पोरेट या प्राइवेट कैशलेस टीपीए अनुरोध संजीवन हॉस्पिटल के ग्राउंड फ्लोर हेल्पडेस्क को भेजें।',
    notice: 'यह आंतरिक टीपीए डेस्क ट्रैकर है — अंतिम स्वीकृति बीमा कंपनी या सरकारी योजना सत्यापन पर निर्भर है।',
    manageBtn: 'टीपीए डेस्क खोलें',
    floorMap: 'नक्शे पर टीपीए डेस्क',
    formTitle: 'प्री-ऑथ अनुरोध दर्ज करें',
    schemeLabel: 'बीमा योजना',
    insurerLabel: 'बीमा कंपनी / टीपीए नाम',
    policyLabel: 'पॉलिसी / कार्ड नंबर',
    memberIdLabel: 'टीपीए मेंबर आईडी (वैकल्पिक)',
    procedureLabel: 'प्रस्तावित उपचार / भर्ती कारण',
    amountLabel: 'अनुमानित राशि (₹)',
    dateLabel: 'पसंदीदा भर्ती तारीख',
    patientFor: 'रोगी',
    selfOption: 'स्वयं (मुख्य खाता)',
    submitBtn: 'प्री-ऑथ अनुरोध भेजें',
    loginPrompt: 'कैशलेस प्री-ऑथ अनुरोध भेजने और स्टेटस ट्रैक करने के लिए पेशेंट लॉगिन करें।',
    loginBtn: 'पेशेंट OTP / Google लॉगिन',
    myListTitle: 'मेरे प्री-ऑथ अनुरोध',
    cancelBtn: 'रद्द करें',
  },
  mr: {
    badge: 'कॅशलेस व टीपीए हेल्पडेस्क',
    title: 'विमा आणि प्री-ऑथोरायझेशन',
    subtitle: 'PM-JAY, MJPJAY, कॉर्पोरेट किंवा खाजगी कॅशलेस टीपीए विनंत्या संजीवन हॉस्पिटलच्या तळमजला हेल्पडेस्कवर पाठवा.',
    notice: 'हा अंतर्गत टीपीए डेस्क ट्रॅकर आहे — अंतिम मंजुरी विमा कंपनी किंवा सरकारी योजना पडताळणीवर अवलंबून असते.',
    manageBtn: 'टीपीए डेस्क उघडा',
    floorMap: 'नकाशावर टीपीए डेस्क',
    formTitle: 'प्री-ऑथ विनंती नोंदवा',
    schemeLabel: 'विमा योजना',
    insurerLabel: 'विमा कंपनी / टीपीए नाव',
    policyLabel: 'पॉलिसी / कार्ड क्रमांक',
    memberIdLabel: 'टीपीए मेंबर आयडी (ऐच्छिक)',
    procedureLabel: 'नियोजित उपचार / दाखल होण्याचे कारण',
    amountLabel: 'अंदाजे रक्कम (₹)',
    dateLabel: 'पसंतीची दाखल तारीख',
    patientFor: 'रुग्ण',
    selfOption: 'स्वतः (मुख्य खाते)',
    submitBtn: 'प्री-ऑथ विनंती पाठवा',
    loginPrompt: 'कॅशलेस प्री-ऑथ विनंती पाठवण्यासाठी आणि स्थिती पाहण्यासाठी पेशंट लॉगिन करा.',
    loginBtn: 'पेशंट OTP / Google लॉगिन',
    myListTitle: 'माझ्या प्री-ऑथ विनंत्या',
    cancelBtn: 'रद्द करा',
  },
};

const SCHEMES = [
  ['mjpjay', 'MJPJAY (Maharashtra)', 'State government cashless cover'],
  ['pmjay', 'PM-JAY Ayushman Bharat', 'Central health assurance card'],
  ['private_tpa', 'Private Health Insurance', 'Star, HDFC ERGO, ICICI, MediAssist, etc.'],
  ['corporate', 'Corporate / PSU Tie-Up', 'Employer-sponsored cashless desk'],
];

const STATUS_BADGE = {
  submitted: 'bg-sky-50 text-sky-800 border-sky-200',
  under_review: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  query_raised: 'bg-amber-50 text-amber-800 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

const getTodayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

export function InsurancePreAuthPage() {
  const { lang } = useLanguage();
  const { isAuthenticated, user } = useAuth();
  const copy = COPY[lang] || COPY.en;
  const isPatient = isAuthenticated && user?.role === 'patient';
  const canManage = isAuthenticated && ['receptionist', 'admin'].includes(user?.role);

  const todayISO = getTodayIST();
  const [familyMembers, setFamilyMembers] = useState([]);
  const [myRequests, setMyRequests] = useState([]);
  const [confirmed, setConfirmed] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [showDeskModal, setShowDeskModal] = useState(false);
  const [form, setForm] = useState({
    family_member_id: '',
    scheme_type: 'mjpjay',
    insurer_name: '',
    policy_number: '',
    tpa_member_id: '',
    planned_procedure: '',
    estimated_amount: '',
    preferred_admission_date: todayISO,
  });

  const loadPatientData = useCallback(async () => {
    if (!isPatient) return;
    try {
      const [reqs, fams] = await Promise.all([
        getMyInsurancePreAuths(),
        getFamilyMembers().catch(() => []),
      ]);
      setMyRequests(Array.isArray(reqs) ? reqs : []);
      setFamilyMembers(Array.isArray(fams) ? fams : []);
    } catch {
      // quiet initial load
    }
  }, [isPatient]);

  useEffect(() => { loadPatientData(); }, [loadPatientData]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const est = Number(form.estimated_amount);
    if (Number.isNaN(est) || est <= 0) {
      showToast('Enter a valid estimated amount.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const created = await submitInsurancePreAuth({
        family_member_id: form.family_member_id ? Number(form.family_member_id) : null,
        scheme_type: form.scheme_type,
        insurer_name: form.insurer_name.trim(),
        policy_number: form.policy_number.trim(),
        tpa_member_id: form.tpa_member_id.trim() || null,
        planned_procedure: form.planned_procedure.trim(),
        estimated_amount: est,
        preferred_admission_date: form.preferred_admission_date,
      });
      setConfirmed(created);
      setForm((prev) => ({
        ...prev,
        insurer_name: '',
        policy_number: '',
        tpa_member_id: '',
        planned_procedure: '',
        estimated_amount: '',
      }));
      showToast(`Submitted ${created.request_code}!`, 'success');
      await loadPatientData();
    } catch {
      // global interceptor surfaces error
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id) => {
    try {
      await cancelInsurancePreAuth(id);
      showToast('Pre-authorization request cancelled.', 'success');
      await loadPatientData();
    } catch {
      // global interceptor surfaces error
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <span className="inline-flex items-center space-x-1.5 text-xs font-extrabold uppercase tracking-wider text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{copy.badge}</span>
          </span>
          <h1 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">{copy.title}</h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">{copy.subtitle}</p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <Link
            to="/floor-map"
            className="inline-flex items-center space-x-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold text-xs shadow-sm transition"
          >
            <MapPin className="w-4 h-4 text-teal-700" />
            <span>{copy.floorMap}</span>
          </Link>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowDeskModal(true)}
              className="inline-flex items-center space-x-1.5 px-4 py-2.5 rounded-xl bg-[#003B4D] hover:bg-[#002633] text-white font-bold text-xs shadow-sm transition"
            >
              <Settings2 className="w-3.5 h-3.5 text-[#FDB931]" />
              <span>{copy.manageBtn}</span>
            </button>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-sky-50 border border-sky-200 px-4 py-3 text-xs text-sky-950 font-medium flex items-center space-x-2.5">
        <FileCheck2 className="w-4 h-4 text-sky-700 shrink-0" />
        <span>{copy.notice}</span>
      </div>

      {/* Supported Schemes Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {SCHEMES.map(([key, title, desc]) => (
          <div key={key} className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-1">
            <h2 className="text-sm font-extrabold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500">{desc}</p>
          </div>
        ))}
      </div>

      {confirmed && (
        <div role="status" className="rounded-2xl bg-emerald-50 border-2 border-emerald-300 p-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2 text-emerald-950 text-xs sm:text-sm font-extrabold">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>Request Submitted: <span className="font-mono">{confirmed.request_code}</span> ({confirmed.policy_number_masked})</span>
          </div>
          <button type="button" onClick={() => setConfirmed(null)} className="px-3 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-900 text-xs font-bold">
            Dismiss
          </button>
        </div>
      )}

      {/* Submission Form */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
        <h2 className="text-base font-black text-slate-900">{copy.formTitle}</h2>
        {isPatient ? (
          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
            {familyMembers.length > 0 && (
              <div>
                <label htmlFor="ins-family" className="block font-bold text-slate-700 mb-1">{copy.patientFor}</label>
                <select
                  id="ins-family"
                  name="ins_family"
                  value={form.family_member_id}
                  onChange={(e) => setForm((prev) => ({ ...prev, family_member_id: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  <option value="">{copy.selfOption}</option>
                  {familyMembers.map((fm) => (
                    <option key={fm.id} value={fm.id}>{fm.name} ({fm.relation}, {fm.age}y)</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="ins-scheme" className="block font-bold text-slate-700 mb-1">{copy.schemeLabel}</label>
              <select
                id="ins-scheme"
                name="ins_scheme"
                value={form.scheme_type}
                onChange={(e) => setForm((prev) => ({ ...prev, scheme_type: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
              >
                <option value="mjpjay">MJPJAY (Maharashtra)</option>
                <option value="pmjay">PM-JAY Ayushman Bharat</option>
                <option value="private_tpa">Private TPA Insurance</option>
                <option value="corporate">Corporate / PSU</option>
              </select>
            </div>

            <div>
              <label htmlFor="ins-name" className="block font-bold text-slate-700 mb-1">{copy.insurerLabel}</label>
              <input
                id="ins-name"
                name="ins_name"
                type="text"
                required
                minLength={2}
                maxLength={100}
                placeholder="e.g. Star Health / MJPJAY"
                value={form.insurer_name}
                onChange={(e) => setForm((prev) => ({ ...prev, insurer_name: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <label htmlFor="ins-policy" className="block font-bold text-slate-700 mb-1">{copy.policyLabel}</label>
              <input
                id="ins-policy"
                name="ins_policy"
                type="text"
                required
                minLength={4}
                maxLength={64}
                placeholder="Policy or card number"
                value={form.policy_number}
                onChange={(e) => setForm((prev) => ({ ...prev, policy_number: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
              />
            </div>

            <div>
              <label htmlFor="ins-member" className="block font-bold text-slate-700 mb-1">{copy.memberIdLabel}</label>
              <input
                id="ins-member"
                name="ins_member"
                type="text"
                maxLength={64}
                placeholder="Optional TPA member ID"
                value={form.tpa_member_id}
                onChange={(e) => setForm((prev) => ({ ...prev, tpa_member_id: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
              />
            </div>

            <div>
              <label htmlFor="ins-date" className="block font-bold text-slate-700 mb-1">{copy.dateLabel}</label>
              <input
                id="ins-date"
                name="ins_date"
                type="date"
                min={todayISO}
                required
                value={form.preferred_admission_date}
                onChange={(e) => setForm((prev) => ({ ...prev, preferred_admission_date: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="ins-procedure" className="block font-bold text-slate-700 mb-1">{copy.procedureLabel}</label>
              <input
                id="ins-procedure"
                name="ins_procedure"
                type="text"
                required
                minLength={3}
                maxLength={160}
                placeholder="e.g. Laparoscopic Cholecystectomy / Knee Replacement"
                value={form.planned_procedure}
                onChange={(e) => setForm((prev) => ({ ...prev, planned_procedure: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <label htmlFor="ins-amount" className="block font-bold text-slate-700 mb-1">{copy.amountLabel}</label>
              <input
                id="ins-amount"
                name="ins_amount"
                type="number"
                min={1}
                max={5000000}
                required
                placeholder="45000"
                value={form.estimated_amount}
                onChange={(e) => setForm((prev) => ({ ...prev, estimated_amount: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-extrabold text-xs sm:text-sm shadow-sm transition"
              >
                {submitting ? 'Submitting…' : copy.submitBtn}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <p className="text-xs font-semibold text-slate-700">{copy.loginPrompt}</p>
            <Link
              to={`/login?${isAuthenticated ? 'switch=1&required=patient&' : ''}next=${encodeURIComponent('/insurance')}`}
              className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              {copy.loginBtn}
            </Link>
          </div>
        )}
      </div>

      {/* Patient Requests History */}
      {isPatient && myRequests.length > 0 && (
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-3">
          <h2 className="text-base font-black text-slate-900">{copy.myListTitle}</h2>
          <div className="space-y-2.5">
            {myRequests.map((r) => (
              <div key={r.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-black text-sm text-slate-900">{r.request_code}</span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${STATUS_BADGE[r.status] || STATUS_BADGE.submitted}`}>
                        {r.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-800 mt-0.5">{r.insurer_name} • Policy {r.policy_number_masked}</p>
                    <p className="text-[11px] text-slate-600">{r.planned_procedure} &bull; Est: ₹{Number(r.estimated_amount).toLocaleString('en-IN')}{r.approved_amount != null ? ` • Approved: ₹${Number(r.approved_amount).toLocaleString('en-IN')}` : ''}</p>
                  </div>
                  {['submitted', 'query_raised'].includes(r.status) && (
                    <button
                      type="button"
                      onClick={() => handleCancel(r.id)}
                      className="px-3 py-1 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-bold"
                    >
                      {copy.cancelBtn}
                    </button>
                  )}
                </div>
                {r.desk_remarks && (
                  <p className="text-[11px] bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 text-amber-950">
                    Desk: {r.desk_remarks}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {canManage && showDeskModal && (
        <div role="dialog" aria-modal="true" aria-label="TPA Pre-Auth Desk" className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-slate-50 rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <h2 className="text-base font-black text-slate-900">{copy.manageBtn}</h2>
              <button
                type="button"
                aria-label="Close TPA desk modal"
                onClick={() => setShowDeskModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <InsuranceDeskPanel />
          </div>
        </div>
      )}
    </div>
  );
}
