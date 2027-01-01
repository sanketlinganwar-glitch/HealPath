import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  FlaskConical,
  Home,
  MapPin,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  TestTube2,
  Trash2,
} from 'lucide-react';
import {
  cancelLabBooking,
  createLabBooking,
  fetchLabTests,
  getFamilyMembers,
  getMyLabBookings,
  showToast,
} from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { PrintableLabReceipt, usePrintSheet } from '../components/PrintLetterhead';

const COPY = {
  en: {
    badge: 'Pathology & Diagnostics',
    title: 'Book Lab Tests & Scans',
    subtitle: 'Central Pathology Lab, Imaging Suite & Cardiac ECG at Sanjeevan Multispecialty Hospital, Yavatmal.',
    notice: 'Indicative diagnostic rates — pay directly at the Pathology / Billing Desk during sample collection.',
    searchPlaceholder: 'Search CBC, Thyroid, Lipid, X-Ray...',
    catAll: 'All Tests',
    catPath: 'Pathology',
    catRad: 'Radiology',
    catCard: 'Cardiac',
    fasting: 'Fasting Required',
    selectedTitle: 'Selected Tests',
    noSelection: 'Tap any test from the catalog to add it to your booking.',
    totalLabel: 'Estimated Total (Pay at Desk)',
    patientFor: 'Booking For',
    selfOption: 'Myself (Primary Account)',
    collectionType: 'Sample Collection',
    walkIn: 'Walk-in (Ground Floor Lab)',
    homeSample: 'Home Sample Pickup',
    walkInOnly: 'Radiology & ECG tests require a walk-in visit at the hospital.',
    dateLabel: 'Preferred Date',
    slotLabel: 'Time Window',
    addressLabel: 'Home Pickup Address',
    notesLabel: 'Notes (Optional)',
    confirmBtn: 'Confirm Lab Booking',
    loginTitle: 'Sign in as Patient to book',
    loginBtn: 'Patient OTP / Google Login',
    myBookings: 'My Lab Bookings',
    cancelBtn: 'Cancel',
    aiAnalyzer: 'AI Report Analyzer',
    floorMap: 'Find Lab on Map',
    errorLoad: 'Unable to load diagnostic test catalog.',
    retry: 'Retry',
  },
  hi: {
    badge: 'पैथोलॉजी और जांच केंद्र',
    title: 'लैब टेस्ट और स्कैन बुक करें',
    subtitle: 'संजीवन मल्टीस्पेशालिटी हॉस्पिटल, यवतमाल में सेंट्रल पैथोलॉजी लैब, एक्स-रे व ईसीजी बुकिंग।',
    notice: 'सांकेतिक जांच शुल्क — भुगतान सैंपल देते समय पैथोलॉजी / बिलिंग डेस्क पर करें।',
    searchPlaceholder: 'CBC, थायरॉइड, लिपिड, एक्स-रे खोजें...',
    catAll: 'सभी टेस्ट',
    catPath: 'पैथोलॉजी',
    catRad: 'रेडियोलॉजी',
    catCard: 'कार्डियक',
    fasting: 'खाली पेट (फास्टिंग)',
    selectedTitle: 'चुने हुए टेस्ट',
    noSelection: 'बुकिंग में जोड़ने के लिए सूची से कोई भी टेस्ट चुनें।',
    totalLabel: 'अनुमानित कुल (डेस्क पर भुगतान)',
    patientFor: 'किसके लिए बुकिंग',
    selfOption: 'स्वयं (मुख्य खाता)',
    collectionType: 'सैंपल संग्रह',
    walkIn: 'वॉक-इन (भूतल लैब)',
    homeSample: 'घर से सैंपल संग्रह',
    walkInOnly: 'रेडियोलॉजी व ईसीजी के लिए अस्पताल आना अनिवार्य है।',
    dateLabel: 'पसंदीदा तारीख',
    slotLabel: 'समय स्लॉट',
    addressLabel: 'होम पिकअप पता',
    notesLabel: 'नोट्स (वैकल्पिक)',
    confirmBtn: 'लैब बुकिंग कन्फर्म करें',
    loginTitle: 'बुक करने के लिए पेशेंट लॉगिन करें',
    loginBtn: 'पेशेंट OTP / Google लॉगिन',
    myBookings: 'मेरी लैब बुकिंग',
    cancelBtn: 'रद्द करें',
    aiAnalyzer: 'AI रिपोर्ट एनालाइज़र',
    floorMap: 'नक्शे पर लैब देखें',
    errorLoad: 'जांच सूची लोड नहीं हो सकी।',
    retry: 'पुनः प्रयास करें',
  },
  mr: {
    badge: 'पॅथॉलॉजी व तपासणी केंद्र',
    title: 'लॅब टेस्ट व स्कॅन बुक करा',
    subtitle: 'संजीवन मल्टीस्पेशालिटी हॉस्पिटल, यवतमाळ येथील सेंट्रल पॅथॉलॉजी लॅब, एक्स-रे व ईसीजी बुकिंग.',
    notice: 'सूचक तपासणी दर — नमुना देताना पॅथॉलॉजी / बिलिंग डेस्कवर पैसे भरा.',
    searchPlaceholder: 'CBC, थायरॉईड, लिपिड, एक्स-रे शोधा...',
    catAll: 'सर्व चाचण्या',
    catPath: 'पॅथॉलॉजी',
    catRad: 'रेडिओलॉजी',
    catCard: 'कार्डियाक',
    fasting: 'उपाशीपोटी आवश्यक',
    selectedTitle: 'निवडलेल्या चाचण्या',
    noSelection: 'बुकिंगसाठी यादीतील कोणतीही चाचणी निवडा.',
    totalLabel: 'अंदाजे एकूण (डेस्कवर देय)',
    patientFor: 'कोणासाठी बुकिंग',
    selfOption: 'स्वतः (मुख्य खाते)',
    collectionType: 'नमुना संकलन',
    walkIn: 'वॉक-इन (तळमजला लॅब)',
    homeSample: 'घरपोच नमुना संकलन',
    walkInOnly: 'रेडिओलॉजी व ईसीजीसाठी रुग्णालयात येणे आवश्यक आहे.',
    dateLabel: 'पसंतीची तारीख',
    slotLabel: 'वेळ स्लॉट',
    addressLabel: 'पिकअप पत्ता',
    notesLabel: 'टीप (ऐच्छिक)',
    confirmBtn: 'लॅब बुकिंग निश्चित करा',
    loginTitle: 'बुक करण्यासाठी पेशंट लॉगिन करा',
    loginBtn: 'पेशंट OTP / Google लॉगिन',
    myBookings: 'माझ्या लॅब बुकिंग्ज',
    cancelBtn: 'रद्द करा',
    aiAnalyzer: 'AI रिपोर्ट अ‍ॅनालायझर',
    floorMap: 'नकाशावर लॅब पहा',
    errorLoad: 'तपासणी यादी लोड होऊ शकली नाही.',
    retry: 'पुन्हा प्रयत्न करा',
  },
};

const SLOTS = ['07:00-09:00', '09:00-11:00', '11:00-13:00', '14:00-16:00', '16:00-18:00'];
const STEPS = ['booked', 'sample_collected', 'processing', 'report_ready'];
const STEP_LABEL = {
  booked: 'Booked',
  sample_collected: 'Sample Collected',
  processing: 'Processing',
  report_ready: 'Report Ready',
  cancelled: 'Cancelled',
};

const getTodayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const addDaysISO = (iso, days) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
};

export function LabBookingPage() {
  const { lang } = useLanguage();
  const { isAuthenticated, user } = useAuth();
  const copy = COPY[lang] || COPY.en;
  const isPatient = isAuthenticated && user?.role === 'patient';

  const todayISO = getTodayIST();
  const maxDateISO = addDaysISO(todayISO, 30);

  const [catalog, setCatalog] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');

  const [selectedCodes, setSelectedCodes] = useState([]);
  const [familyMembers, setFamilyMembers] = useState([]);
  const [familyMemberId, setFamilyMemberId] = useState('');
  const [collectionType, setCollectionType] = useState('walk_in');
  const [preferredDate, setPreferredDate] = useState(todayISO);
  const [slotWindow, setSlotWindow] = useState('07:00-09:00');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState(null);

  const [myBookings, setMyBookings] = useState([]);
  const [cancellingId, setCancellingId] = useState(null);
  const { triggerPrint, printPortal } = usePrintSheet();

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError('');
    const res = await fetchLabTests();
    if (res.ok) {
      setCatalog(res.data);
    } else {
      setCatalogError(res.error || copy.errorLoad);
    }
    setLoadingCatalog(false);
  }, [copy.errorLoad]);

  const loadPatientData = useCallback(async () => {
    if (!isPatient) return;
    try {
      const [bookings, family] = await Promise.all([
        getMyLabBookings(),
        getFamilyMembers().catch(() => []),
      ]);
      setMyBookings(Array.isArray(bookings) ? bookings : []);
      setFamilyMembers(Array.isArray(family) ? family : []);
    } catch {
      // ignore initial quiet error
    }
  }, [isPatient]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    loadPatientData();
  }, [loadPatientData]);

  const selectedTests = selectedCodes
    .map((code) => catalog.find((t) => t.test_code === code))
    .filter(Boolean);
  const totalFee = selectedTests.reduce((acc, t) => acc + Number(t.fee || 0), 0);
  const requiresFasting = selectedTests.some((t) => t.fasting_required);
  const hasNonPathology = selectedTests.some((t) => t.category !== 'pathology');

  useEffect(() => {
    if (hasNonPathology && collectionType === 'home_sample') {
      setCollectionType('walk_in');
    }
  }, [hasNonPathology, collectionType]);

  const toggleTest = (code) => {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  };

  const filteredCatalog = catalog.filter((t) => {
    if (category !== 'all' && t.category !== category) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return t.name.toLowerCase().includes(q) || t.test_code.toLowerCase().includes(q);
    }
    return true;
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (selectedCodes.length === 0) {
      showToast('Select at least one test to book.', 'error');
      return;
    }
    if (collectionType === 'home_sample' && address.trim().length < 8) {
      showToast('Enter a pickup address (at least 8 characters).', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const created = await createLabBooking({
        test_codes: selectedCodes,
        family_member_id: familyMemberId ? Number(familyMemberId) : null,
        collection_type: collectionType,
        preferred_date: preferredDate,
        slot_window: slotWindow,
        contact_address: collectionType === 'home_sample' ? address.trim() : null,
        notes: notes.trim() || null,
      });
      setConfirmedBooking(created);
      setSelectedCodes([]);
      setNotes('');
      showToast(`Booked ${created.booking_code}!`, 'success');
      await loadPatientData();
    } catch {
      // global interceptor displays API error
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id) => {
    setCancellingId(id);
    try {
      await cancelLabBooking(id);
      showToast('Lab booking cancelled.', 'success');
      await loadPatientData();
    } catch {
      // global interceptor displays API error
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <span className="inline-flex items-center space-x-1.5 text-xs font-extrabold uppercase tracking-wider text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1 rounded-full">
            <FlaskConical className="w-3.5 h-3.5" />
            <span>{copy.badge}</span>
          </span>
          <h1 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">{copy.title}</h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">{copy.subtitle}</p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <Link
            to="/lab-analyzer"
            className="inline-flex items-center space-x-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-teal-50 border border-teal-300 text-teal-800 text-xs font-bold transition"
          >
            <Sparkles className="w-4 h-4" />
            <span>{copy.aiAnalyzer}</span>
          </Link>
          <Link
            to="/floor-map"
            className="inline-flex items-center space-x-1.5 px-3.5 py-2.5 rounded-xl bg-[#003B4D] hover:bg-[#002633] text-white text-xs font-bold transition"
          >
            <MapPin className="w-4 h-4 text-[#FDB931]" />
            <span>{copy.floorMap}</span>
          </Link>
        </div>
      </div>

      {/* Pricing Transparency Notice */}
      <div className="rounded-2xl bg-sky-50 border border-sky-200 px-4 py-3 text-xs text-sky-950 font-medium flex items-center space-x-2.5">
        <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0" />
        <span>{copy.notice}</span>
      </div>

      {/* Confirmation Banner */}
      {confirmedBooking && (
        <div role="status" className="rounded-2xl bg-emerald-50 border-2 border-emerald-300 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center space-x-2 text-emerald-900 font-black text-base">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <span>Lab Booking Confirmed: <span className="font-mono">{confirmedBooking.booking_code}</span></span>
            </div>
            <p className="text-xs text-emerald-800">
              {confirmedBooking.preferred_date} &bull; {confirmedBooking.slot_window} &bull; ₹{Number(confirmedBooking.total_amount).toLocaleString('en-IN')} ({confirmedBooking.collection_type === 'home_sample' ? 'Home Pickup' : 'Walk-in Ground Floor Lab'})
            </p>
            {confirmedBooking.fasting_required && (
              <p className="text-xs font-bold text-amber-900">
                Reminder: Please fast 8–12 hours (water allowed) before sample collection.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
            <button
              type="button"
              onClick={() => triggerPrint(<PrintableLabReceipt booking={confirmedBooking} />)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#062330] hover:bg-[#0B3D52] text-white text-xs font-bold shrink-0 transition"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Receipt</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmedBooking(null)}
              className="px-3.5 py-1.5 rounded-xl bg-white border border-emerald-300 text-emerald-900 text-xs font-bold shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Catalog Column (2 cols) */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white rounded-2xl p-3 border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap gap-1.5">
              {[
                ['all', copy.catAll],
                ['pathology', copy.catPath],
                ['radiology', copy.catRad],
                ['cardiac', copy.catCard],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategory(key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
                    category === key
                      ? 'bg-[#007C9E] text-white border-[#007C9E]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-60">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="lab-search"
                name="lab_search"
                type="text"
                aria-label={copy.searchPlaceholder || 'Search lab tests'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={copy.searchPlaceholder}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-[#007C9E] focus:outline-none"
              />
            </div>
          </div>

          {catalogError ? (
            <div role="alert" className="p-6 rounded-2xl bg-rose-50 border border-rose-200 text-center space-y-3">
              <p className="text-sm font-bold text-rose-900">{catalogError}</p>
              <button type="button" onClick={loadCatalog} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold">
                {copy.retry}
              </button>
            </div>
          ) : loadingCatalog ? (
            <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin text-teal-600" />
              <span>Loading diagnostic catalog…</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredCatalog.map((test) => {
                const selected = selectedCodes.includes(test.test_code);
                return (
                  <button
                    key={test.test_code}
                    type="button"
                    onClick={() => toggleTest(test.test_code)}
                    className={`text-left p-4 rounded-2xl border-2 transition flex flex-col justify-between space-y-3 ${
                      selected
                        ? 'bg-teal-50 border-teal-600 shadow-sm'
                        : 'bg-white border-slate-200 hover:border-teal-300'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-600 uppercase">
                          {test.test_code} &bull; {test.category}
                        </span>
                        <span className="text-base font-black text-slate-900 shrink-0">
                          ₹{Number(test.fee).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <h2 className="text-sm font-extrabold text-slate-900 leading-snug">{test.name}</h2>
                      <p className="text-[11px] text-slate-500">{test.sample_type}</p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                      <span className="inline-flex items-center space-x-1 text-slate-600 font-semibold">
                        <Clock className="w-3.5 h-3.5 text-teal-600" />
                        <span>{test.turnaround_label}</span>
                      </span>
                      {test.fasting_required && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-bold">
                          {copy.fasting}
                        </span>
                      )}
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                        selected ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {selected ? 'Added ✓' : '+ Select'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Cart & Booking Form (1 col) */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-sm font-black text-slate-900 flex items-center space-x-2">
              <TestTube2 className="w-4 h-4 text-teal-700" />
              <span>{copy.selectedTitle} ({selectedTests.length})</span>
            </h3>
            {selectedTests.length > 0 && (
              <button type="button" onClick={() => setSelectedCodes([])} className="text-[11px] font-bold text-rose-600 hover:underline">
                Clear
              </button>
            )}
          </div>

          {selectedTests.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">{copy.noSelection}</p>
          ) : (
            <div className="space-y-2">
              {selectedTests.map((t) => (
                <div key={t.test_code} className="flex items-center justify-between gap-2 text-xs bg-slate-50 rounded-xl px-3 py-2 border border-slate-200">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{t.name}</p>
                    <p className="text-[10px] text-slate-500">₹{Number(t.fee).toLocaleString('en-IN')}</p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${t.name}`}
                    onClick={() => toggleTest(t.test_code)}
                    className="p-1 text-slate-400 hover:text-rose-600 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-sm">
                <span className="font-bold text-slate-700">{copy.totalLabel}</span>
                <span className="font-black text-teal-900 text-base">₹{totalFee.toLocaleString('en-IN')}</span>
              </div>
              {requiresFasting && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[11px] font-semibold flex items-start space-x-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>Fasting required (8–12 hrs, plain water allowed). Prefer the 07:00–09:00 slot.</span>
                </div>
              )}
            </div>
          )}

          {isPatient ? (
            <form onSubmit={handleSubmit} className="space-y-3 pt-2 border-t border-slate-100">
              {familyMembers.length > 0 && (
                <div>
                  <label htmlFor="lab-family" className="block text-[11px] font-bold text-slate-700 mb-1">{copy.patientFor}</label>
                  <select
                    id="lab-family"
                    name="lab_family"
                    value={familyMemberId}
                    onChange={(e) => setFamilyMemberId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                  >
                    <option value="">{copy.selfOption}</option>
                    {familyMembers.map((fm) => (
                      <option key={fm.id} value={fm.id}>
                        {fm.name} ({fm.relation}, {fm.age}y)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <span className="block text-[11px] font-bold text-slate-700 mb-1">{copy.collectionType}</span>
                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCollectionType('walk_in')}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold text-left transition ${
                      collectionType === 'walk_in'
                        ? 'bg-teal-50 border-teal-600 text-teal-900'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {copy.walkIn}
                  </button>
                  <button
                    type="button"
                    disabled={hasNonPathology}
                    onClick={() => setCollectionType('home_sample')}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold text-left flex items-center space-x-1.5 disabled:opacity-40 transition ${
                      collectionType === 'home_sample'
                        ? 'bg-purple-50 border-purple-600 text-purple-900'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <Home className="w-3.5 h-3.5 shrink-0" />
                    <span>{copy.homeSample}</span>
                  </button>
                </div>
                {hasNonPathology && (
                  <p className="text-[10px] text-amber-800 font-semibold mt-1">{copy.walkInOnly}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="lab-date" className="block text-[11px] font-bold text-slate-700 mb-1">{copy.dateLabel}</label>
                  <input
                    id="lab-date"
                    name="lab_date"
                    type="date"
                    min={todayISO}
                    max={maxDateISO}
                    required
                    value={preferredDate}
                    onChange={(e) => setPreferredDate(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="lab-slot" className="block text-[11px] font-bold text-slate-700 mb-1">{copy.slotLabel}</label>
                  <select
                    id="lab-slot"
                    name="lab_slot"
                    value={slotWindow}
                    onChange={(e) => setSlotWindow(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {SLOTS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              {collectionType === 'home_sample' && (
                <div>
                  <label htmlFor="lab-address" className="block text-[11px] font-bold text-slate-700 mb-1">{copy.addressLabel}</label>
                  <textarea
                    id="lab-address"
                    name="lab_address"
                    rows={2}
                    required
                    maxLength={240}
                    placeholder="House / Street / Landmark, Yavatmal"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              )}

              <div>
                <label htmlFor="lab-notes" className="block text-[11px] font-bold text-slate-700 mb-1">{copy.notesLabel}</label>
                <input
                  id="lab-notes"
                  name="lab_notes"
                  type="text"
                  maxLength={240}
                  placeholder="Optional doctor ref or instructions"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || selectedCodes.length === 0}
                className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-40 text-white font-extrabold text-xs sm:text-sm shadow-sm transition flex items-center justify-center space-x-2"
              >
                <Calendar className="w-4 h-4" />
                <span>{submitting ? 'Booking…' : copy.confirmBtn}</span>
              </button>
            </form>
          ) : (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-3">
              <p className="text-xs font-bold text-slate-700">{copy.loginTitle}</p>
              <Link
                to={`/login?${isAuthenticated ? 'switch=1&required=patient&' : ''}next=${encodeURIComponent('/book-lab')}`}
                className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs transition"
              >
                {copy.loginBtn}
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Patient My Lab Bookings Section */}
      {isPatient && myBookings.length > 0 && (
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
          <h2 className="text-base font-black text-slate-900">{copy.myBookings}</h2>
          <div className="space-y-3">
            {myBookings.map((b) => {
              const stepIdx = STEPS.indexOf(b.status);
              return (
                <div key={b.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-black text-sm text-slate-900">{b.booking_code}</span>
                        <span className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-[10px] font-bold uppercase text-slate-700">
                          {STEP_LABEL[b.status] || b.status}
                        </span>
                        {b.family_member_name && (
                          <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[10px] font-bold">
                            {b.family_member_name}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {b.preferred_date} &bull; {b.slot_window} &bull; ₹{Number(b.total_amount).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => triggerPrint(<PrintableLabReceipt booking={b} />)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-[#062330] text-xs font-bold transition"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print Receipt</span>
                      </button>
                      {b.status === 'booked' && (
                        <button
                          type="button"
                          disabled={cancellingId === b.id}
                          onClick={() => handleCancel(b.id)}
                          className="px-3 py-1 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-bold"
                        >
                          {copy.cancelBtn}
                        </button>
                      )}
                    </div>
                  </div>

                  {b.status !== 'cancelled' && (
                    <div className="grid grid-cols-4 gap-1.5">
                      {STEPS.map((st, idx) => (
                        <div key={st} className="space-y-1">
                          <div className={`h-1.5 rounded-full ${idx <= stepIdx ? 'bg-teal-600' : 'bg-slate-200'}`} />
                          <span className={`block text-[10px] font-bold ${idx <= stepIdx ? 'text-teal-800' : 'text-slate-400'}`}>
                            {STEP_LABEL[st]}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {printPortal}
    </div>
  );
}
