import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Ambulance,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Mic,
  PhoneCall,
  RotateCcw,
  ShieldAlert,
  Stethoscope,
} from 'lucide-react';
import { getDepartments, getDisplay, getDoctors } from '../api/client';
import { useLanguage } from '../context/LanguageContext';
import { RED_FLAG_ITEMS, SYMPTOM_CHIPS, evaluateTriage } from '../utils/triageEngine';

const UI = {
  en: {
    badge: 'STRUCTURED OPD TRIAGE',
    title: 'Smart Symptom → Right Department',
    sub: 'Safety-first 3-step guide in English, Hindi, and Marathi. Screens red-flag emergencies instantly and prefills the right OPD doctor booking.',
    disclaimer: 'Navigation aid only — not a medical diagnosis. In an emergency, dial +91 95526 25262 or 112 immediately.',
    s1: '1. Age & Safety Check',
    s2: '2. Symptoms',
    s3: '3. Recommendation',
    ageLabel: 'Patient Age Group',
    ages: [
      { key: 'child', label: 'Child (<16 yrs)' },
      { key: 'adult', label: 'Adult (16–60)' },
      { key: 'senior', label: 'Senior (60+)' },
    ],
    redFlagTitle: 'Do any of these emergency warning signs apply right now?',
    redFlagSub: 'If YES to even one, skip OPD booking and seek immediate 24/7 Emergency care.',
    noneBtn: 'None of these apply — Continue',
    symptomTitle: 'Select main symptoms or describe in EN / HI / MR',
    symptomPlaceholder: 'e.g. fever since 2 days, ghutne dard, कान दुखणे, chest tightness...',
    severityLabel: 'How severe is it?',
    severities: [
      { key: 'mild', label: 'Mild' },
      { key: 'moderate', label: 'Moderate' },
      { key: 'severe', label: 'Severe / Worsening' },
    ],
    durationLabel: 'How long?',
    durations: [
      { key: 'today', label: 'Today (<24h)' },
      { key: 'days', label: '2–5 days' },
      { key: 'chronic', label: '1+ week' },
    ],
    getResult: 'See Right Department',
    erTitle: 'EMERGENCY ALERT — Go to 24/7 Casualty Now',
    callEr: 'Call ER: +91 95526 25262',
    reqAmb: 'Request Ambulance',
    erMap: 'Ground Floor ER Map',
    recBadge: 'Recommended OPD',
    bookWith: 'Book Slot',
    walkIn: 'Walk-In Token',
    restart: 'Start New Check',
  },
  hi: {
    badge: 'संरचित OPD ट्राइएज',
    title: 'लक्षण → सही विभाग मार्गदर्शक',
    sub: 'अंग्रेज़ी, हिंदी और मराठी में 3-चरण गाइड। इमरजेंसी चेतावनी लक्षण तुरंत पहचानकर सही OPD और डॉक्टर बुकिंग प्री-फ़िल करता है।',
    disclaimer: 'केवल मार्गदर्शन के लिए — यह चिकित्सीय निदान नहीं है। आपातकाल में तुरंत +91 95526 25262 या 112 पर कॉल करें।',
    s1: '1. आयु व सुरक्षा जांच',
    s2: '2. लक्षण',
    s3: '3. सुझाव',
    ageLabel: 'मरीज़ का आयु वर्ग',
    ages: [
      { key: 'child', label: 'बच्चा (<16 वर्ष)' },
      { key: 'adult', label: 'वयस्क (16–60)' },
      { key: 'senior', label: 'वरिष्ठ (60+)' },
    ],
    redFlagTitle: 'क्या इनमें से कोई आपातकालीन लक्षण अभी मौजूद है?',
    redFlagSub: 'यदि किसी एक का उत्तर हाँ है, तो OPD का इंतज़ार न करें — तुरंत 24/7 इमरजेंसी जाएँ।',
    noneBtn: 'इनमें से कोई नहीं — आगे बढ़ें',
    symptomTitle: 'मुख्य लक्षण चुनें या EN / HI / MR में लिखें',
    symptomPlaceholder: 'जैसे: 2 दिन से बुख़ार, घुटने दर्द, छाती में दर्द...',
    severityLabel: 'तकलीफ़ कितनी तेज़ है?',
    severities: [
      { key: 'mild', label: 'हल्की' },
      { key: 'moderate', label: 'मध्यम' },
      { key: 'severe', label: 'गंभीर / बढ़ती हुई' },
    ],
    durationLabel: 'कब से है?',
    durations: [
      { key: 'today', label: 'आज से (<24 घंटे)' },
      { key: 'days', label: '2–5 दिन' },
      { key: 'chronic', label: '1+ सप्ताह' },
    ],
    getResult: 'सही विभाग देखें',
    erTitle: 'आपातकालीन अलर्ट — तुरंत 24/7 कैज़ुअल्टी जाएँ',
    callEr: 'ER कॉल करें: +91 95526 25262',
    reqAmb: 'एम्बुलेंस बुलाएँ',
    erMap: 'ग्राउंड फ्लोर ER मैप',
    recBadge: 'सुझाया गया विभाग',
    bookWith: 'स्लॉट बुक करें',
    walkIn: 'वॉक-इन टोकन',
    restart: 'नई जांच शुरू करें',
  },
  mr: {
    badge: 'संरचित OPD ट्रायएज',
    title: 'लक्षणे → योग्य विभाग मार्गदर्शक',
    sub: 'इंग्रजी, हिंदी व मराठीत ३-टप्प्यांची तपासणी. आपत्कालीन लक्षणे त्वरित ओळखून योग्य OPD व डॉक्टर बुकिंग प्री-फिल करते.',
    disclaimer: 'केवळ मार्गदर्शनासाठी — हे वैद्यकीय निदान नाही. आपत्कालीन स्थितीत त्वरित +91 95526 25262 किंवा 112 वर कॉल करा.',
    s1: '1. वय व सुरक्षा तपासणी',
    s2: '2. लक्षणे',
    s3: '3. शिफारस',
    ageLabel: 'रुग्णाचा वयोगट',
    ages: [
      { key: 'child', label: 'मूल (<16 वर्षे)' },
      { key: 'adult', label: 'प्रौढ (16–60)' },
      { key: 'senior', label: 'ज्येष्ठ (60+)' },
    ],
    redFlagTitle: 'यापैकी कोणतेही आपत्कालीन लक्षण सध्या आहे का?',
    redFlagSub: 'एखाद्याचेही उत्तर होय असल्यास OPD ची वाट न पाहता त्वरित २४/७ आपत्कालीन विभागात या.',
    noneBtn: 'यापैकी काहीही नाही — पुढे जा',
    symptomTitle: 'मुख्य लक्षणे निवडा किंवा EN / HI / MR मध्ये लिहा',
    symptomPlaceholder: 'उदा: २ दिवसांपासून ताप, गुडघेदुखी, कान दुखणे...',
    severityLabel: 'त्रास किती तीव्र आहे?',
    severities: [
      { key: 'mild', label: 'सौम्य' },
      { key: 'moderate', label: 'मध्यम' },
      { key: 'severe', label: 'तीव्र / वाढणारा' },
    ],
    durationLabel: 'किती दिवसांपासून?',
    durations: [
      { key: 'today', label: 'आजपासून (<24 तास)' },
      { key: 'days', label: '2–5 दिवस' },
      { key: 'chronic', label: '1+ आठवडा' },
    ],
    getResult: 'योग्य विभाग पहा',
    erTitle: 'आपत्कालीन अलर्ट — त्वरित २४/७ कॅज्युअल्टीमध्ये या',
    callEr: 'ER कॉल करा: +91 95526 25262',
    reqAmb: 'रुग्णवाहिका बोलवा',
    erMap: 'ग्राउंड फ्लोअर ER नकाशा',
    recBadge: 'सुचवलेला विभाग',
    bookWith: 'स्लॉट बुक करा',
    walkIn: 'वॉक-इन टोकन',
    restart: 'नवीन तपासणी सुरू करा',
  },
};

export function SymptomTriagePage() {
  const { lang } = useLanguage();
  const copy = UI[lang] || UI.en;

  const [step, setStep] = useState(1);
  const [ageGroup, setAgeGroup] = useState('adult');
  const [checkedRedFlags, setCheckedRedFlags] = useState([]);
  const [selectedChipIds, setSelectedChipIds] = useState([]);
  const [freeText, setFreeText] = useState('');
  const [severity, setSeverity] = useState('moderate');
  const [duration, setDuration] = useState('days');

  const [departments, setDepartments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [displayDepts, setDisplayDepts] = useState([]);

  useEffect(() => {
    Promise.all([getDepartments(), getDoctors(), getDisplay()]).then(([depts, docs, disp]) => {
      if (Array.isArray(depts)) setDepartments(depts);
      if (Array.isArray(docs)) setDoctors(docs);
      if (Array.isArray(disp?.departments)) setDisplayDepts(disp.departments);
    });
  }, []);

  const triageResult = useMemo(
    () =>
      evaluateTriage({
        ageGroup,
        checkedRedFlags,
        selectedChipIds,
        freeText,
        duration,
        severity,
      }),
    [ageGroup, checkedRedFlags, selectedChipIds, freeText, duration, severity]
  );

  const liveEmergency = checkedRedFlags.length > 0 || triageResult.isEmergency;

  const matchedDept = useMemo(() => {
    if (triageResult.isEmergency) return null;
    const target = triageResult.departmentName.toLowerCase();
    return departments.find((d) => String(d.name || '').toLowerCase() === target) || departments[0] || null;
  }, [departments, triageResult]);

  const matchedDisplay = useMemo(() => {
    if (!matchedDept) return null;
    return displayDepts.find((d) => Number(d.department_id) === Number(matchedDept.id)) || null;
  }, [displayDepts, matchedDept]);

  const recommendedDoctors = useMemo(() => {
    if (!matchedDept) return [];
    return doctors.filter((d) => Number(d.department_id) === Number(matchedDept.id)).slice(0, 4);
  }, [doctors, matchedDept]);

  const symptomNote = useMemo(() => {
    const labels = SYMPTOM_CHIPS.filter((c) => selectedChipIds.includes(c.id)).map((c) => c.label.en);
    const parts = [...labels];
    if (freeText.trim()) parts.push(freeText.trim());
    return parts.length ? `Triage (${severity}, ${duration}): ${parts.join(', ')}` : '';
  }, [selectedChipIds, freeText, severity, duration]);

  const toggleRedFlag = (id) => {
    setCheckedRedFlags((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleChip = (id) => {
    setSelectedChipIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const resetAll = () => {
    setStep(1);
    setAgeGroup('adult');
    setCheckedRedFlags([]);
    setSelectedChipIds([]);
    setFreeText('');
    setSeverity('moderate');
    setDuration('days');
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      {/* Harmonized #062330 Hero Header */}
      <div className="bg-[#062330] text-white rounded-3xl p-7 sm:p-9 border border-white/10 shadow-[0_20px_50px_-24px_rgba(6,35,48,0.45)] relative overflow-hidden">
        <div className="absolute inset-y-0 right-0 w-1/2 bg-[radial-gradient(circle_at_right,rgba(0,124,158,0.28),transparent_70%)] pointer-events-none" />
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-gradient-to-r from-[#006B88] via-[#47B5CE] to-transparent" aria-hidden="true" />
        <div className="relative z-10 space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.08] border border-white/15 text-[#6CE0FA] text-[11px] font-bold uppercase tracking-[0.14em]">
            <Activity className="w-3.5 h-3.5" />
            <span>{copy.badge}</span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-[-0.025em] leading-tight">
            {copy.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{copy.sub}</p>
        </div>
      </div>

      {/* Safety Notice */}
      <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-950 flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <span>{copy.disclaimer}</span>
      </div>

      {/* Stepper */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200/90 shadow-sm grid grid-cols-3 gap-2 text-center text-xs">
        {[
          { num: 1, label: copy.s1 },
          { num: 2, label: copy.s2 },
          { num: 3, label: copy.s3 },
        ].map((s) => (
          <button
            key={s.num}
            type="button"
            onClick={() => setStep(s.num)}
            className={`p-2.5 rounded-xl font-bold transition ${
              step === s.num
                ? 'bg-[#062330] text-white'
                : step > s.num
                ? 'bg-[#EBF6F9] text-[#005B75] border border-[#CCE6EE]'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* INSTANT EMERGENCY RED-FLAG ALERT (Overrides OPD flow immediately!) */}
      {liveEmergency && (
        <section
          role="alert"
          className="rounded-3xl bg-rose-950 text-white border-2 border-rose-500 p-6 sm:p-8 shadow-xl space-y-5"
        >
          <div className="flex items-start gap-3">
            <span className="w-11 h-11 rounded-2xl bg-rose-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-6 h-6 text-white" />
            </span>
            <div className="space-y-1">
              <span className="text-[11px] font-black uppercase tracking-[0.14em] text-rose-200">
                Priority Red-Flag Escalation
              </span>
              <h2 className="text-xl sm:text-2xl font-extrabold leading-tight">{copy.erTitle}</h2>
              <p className="text-xs sm:text-sm text-rose-100">{triageResult.urgentNote}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <a
              href="tel:+919552625262"
              className="px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-black inline-flex items-center gap-2 shadow-md"
            >
              <PhoneCall className="w-4 h-4" />
              <span>{copy.callEr}</span>
            </a>
            <a
              href="tel:112"
              className="px-4 py-3 rounded-xl bg-white text-rose-950 hover:bg-rose-50 text-sm font-extrabold inline-flex items-center gap-2"
            >
              <span>Call 112</span>
            </a>
            <Link
              to="/ambulance"
              className="px-4 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-white text-sm font-bold inline-flex items-center gap-2"
            >
              <Ambulance className="w-4 h-4" />
              <span>{copy.reqAmb}</span>
            </Link>
            <Link
              to="/floor-map"
              className="px-4 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-white text-sm font-bold inline-flex items-center gap-2"
            >
              <MapPin className="w-4 h-4" />
              <span>{copy.erMap}</span>
            </Link>
          </div>

          <button
            type="button"
            onClick={resetAll}
            className="text-xs font-semibold text-rose-200 hover:text-white inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{copy.restart}</span>
          </button>
        </section>
      )}

      {/* STEP 1: AGE & RED-FLAG CHECK */}
      {step === 1 && (
        <section className="bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-8 shadow-sm space-y-6">
          <div className="space-y-2.5">
            <h2 className="text-sm font-extrabold text-[#062330] uppercase tracking-wider">{copy.ageLabel}</h2>
            <div className="grid grid-cols-3 gap-2.5">
              {copy.ages.map((a) => (
                <button
                  key={a.key}
                  type="button"
                  onClick={() => setAgeGroup(a.key)}
                  className={`p-3 rounded-xl text-xs sm:text-sm font-bold border transition ${
                    ageGroup === a.key
                      ? 'bg-[#062330] border-[#062330] text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-[#EBF6F9]'
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div>
              <h2 className="text-base font-extrabold text-[#062330]">{copy.redFlagTitle}</h2>
              <p className="text-xs text-slate-600 mt-0.5">{copy.redFlagSub}</p>
            </div>
            <div className="space-y-2">
              {RED_FLAG_ITEMS.map((item) => {
                const checked = checkedRedFlags.includes(item.id);
                return (
                  <label
                    key={item.id}
                    className={`flex items-start gap-3 p-3.5 rounded-2xl border cursor-pointer text-xs sm:text-sm transition ${
                      checked
                        ? 'bg-rose-50 border-rose-400 text-rose-950 font-semibold'
                        : 'bg-slate-50/70 border-slate-200 text-slate-800 hover:border-rose-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleRedFlag(item.id)}
                      className="mt-0.5 w-4 h-4 accent-rose-600 shrink-0"
                    />
                    <span>{item.label[lang] || item.label.en}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {!liveEmergency && (
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-6 py-3 rounded-xl bg-[#006B88] hover:bg-[#005268] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm transition"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{copy.noneBtn}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </section>
      )}

      {/* STEP 2: SYMPTOMS, SEVERITY & DURATION */}
      {step === 2 && !liveEmergency && (
        <section className="bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-8 shadow-sm space-y-6">
          <div className="space-y-3">
            <h2 className="text-base sm:text-lg font-extrabold text-[#062330]">{copy.symptomTitle}</h2>
            <div className="flex flex-wrap gap-2">
              {SYMPTOM_CHIPS.map((chip) => {
                const active = selectedChipIds.includes(chip.id);
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => toggleChip(chip.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                      active
                        ? 'bg-[#062330] border-[#062330] text-white shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-[#EBF6F9]'
                    }`}
                  >
                    {chip.label[lang] || chip.label.en}
                  </button>
                );
              })}
            </div>

            <div>
              <label htmlFor="triage-free-text" className="sr-only">
                {copy.symptomTitle}
              </label>
              <input
                id="triage-free-text"
                type="text"
                value={freeText}
                onChange={(e) => setFreeText(e.target.value)}
                placeholder={copy.symptomPlaceholder}
                className="w-full px-4 py-3 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#006B88] focus:bg-white transition"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2 border-t border-slate-100">
            <div className="space-y-2">
              <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider">{copy.severityLabel}</span>
              <div className="grid grid-cols-3 gap-2">
                {copy.severities.map((sv) => (
                  <button
                    key={sv.key}
                    type="button"
                    onClick={() => setSeverity(sv.key)}
                    className={`p-2.5 rounded-xl text-xs font-bold border transition ${
                      severity === sv.key
                        ? sv.key === 'severe'
                          ? 'bg-amber-600 border-amber-600 text-white'
                          : 'bg-[#062330] border-[#062330] text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    {sv.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-bold text-slate-700 uppercase tracking-wider">{copy.durationLabel}</span>
              <div className="grid grid-cols-3 gap-2">
                {copy.durations.map((du) => (
                  <button
                    key={du.key}
                    type="button"
                    onClick={() => setDuration(du.key)}
                    className={`p-2.5 rounded-xl text-xs font-bold border transition ${
                      duration === du.key
                        ? 'bg-[#062330] border-[#062330] text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    {du.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              &larr; Back
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="px-6 py-3 rounded-xl bg-[#006B88] hover:bg-[#005268] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm transition"
            >
              <span>{copy.getResult}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 3: ACTIONABLE RECOMMENDATION + AUTO-PREFILL */}
      {step === 3 && !liveEmergency && (
        <section className="space-y-5">
          <div className="bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-8 shadow-sm space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#EBF6F9] text-[#005B75] border border-[#BFDDE6]">
                    {copy.recBadge}
                  </span>
                  <span
                    className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
                      triageResult.priority === 'urgent'
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    }`}
                  >
                    {triageResult.priority === 'urgent' ? 'Urgent Same-Day OPD' : 'Routine OPD'}
                  </span>
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-[#062330]">
                  {matchedDept?.name || triageResult.departmentName}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600">{triageResult.reason}</p>
                <p className="text-xs text-[#005B75] font-semibold">{triageResult.urgentNote}</p>
              </div>

              {matchedDisplay && (
                <div className="grid grid-cols-2 gap-2.5 text-center shrink-0">
                  <div className="px-4 py-2.5 rounded-2xl bg-[#EBF6F9] border border-[#CCE6EE]">
                    <span className="block text-[10px] font-bold uppercase text-[#005B75]">Waiting</span>
                    <span className="block text-xl font-black text-[#062330] tabular-nums">
                      {matchedDisplay.waiting_count ?? 0}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 rounded-2xl bg-slate-50 border border-slate-200">
                    <span className="block text-[10px] font-bold uppercase text-slate-600">Est. Wait</span>
                    <span className="block text-xl font-black text-[#062330] tabular-nums">
                      {matchedDisplay.est_wait_min > 0 ? `${matchedDisplay.est_wait_min}m` : 'Open'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {recommendedDoctors.length > 0 && (
              <div className="space-y-3 pt-4 border-t border-slate-100">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  Available Specialists in {matchedDept?.name}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {recommendedDoctors.map((doc) => {
                    const prefillQuery = new URLSearchParams({
                      dept_id: String(matchedDept.id),
                      doctor_id: String(doc.id),
                      ...(symptomNote ? { symptom: symptomNote.slice(0, 180) } : {}),
                    }).toString();
                    return (
                      <div
                        key={doc.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <Stethoscope className="w-4 h-4 text-[#006B88] shrink-0" />
                            <h4 className="text-sm font-bold text-[#062330]">{doc.name}</h4>
                          </div>
                          <p className="text-xs text-[#005B75] font-semibold">{doc.specialization}</p>
                          <div className="flex flex-wrap items-center gap-x-3 text-[11px] text-slate-600">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3" />
                              {doc.room || 'OPD'}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {doc.shift_start || '09:00'}–{doc.shift_end || '17:00'}
                            </span>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <Link
                            to={`/book-appointment?${prefillQuery}`}
                            className="py-2 px-3 rounded-xl bg-[#006B88] hover:bg-[#005268] text-white text-xs font-bold text-center inline-flex items-center justify-center gap-1 transition"
                          >
                            <Calendar className="w-3.5 h-3.5" />
                            <span>{copy.bookWith}</span>
                          </Link>
                          <Link
                            to={`/patient?dept_id=${matchedDept.id}&doctor_id=${doc.id}`}
                            className="py-2 px-3 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-[#062330] text-xs font-bold text-center transition"
                          >
                            {copy.walkIn}
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={resetAll}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{copy.restart}</span>
                </button>
                <Link
                  to="/voice"
                  className="px-4 py-2 rounded-xl bg-[#EBF6F9] border border-[#BFDDE6] text-[#062330] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#D8EDF3]"
                >
                  <Mic className="w-3.5 h-3.5 text-[#006B88]" />
                  <span>Ask AI Voice</span>
                </Link>
              </div>
              {matchedDept && (
                <Link
                  to={`/book-appointment?dept_id=${matchedDept.id}${symptomNote ? `&symptom=${encodeURIComponent(symptomNote.slice(0, 180))}` : ''}`}
                  className="text-xs font-bold text-[#006B88] hover:underline"
                >
                  Open {matchedDept.name} Booking &rarr;
                </Link>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
