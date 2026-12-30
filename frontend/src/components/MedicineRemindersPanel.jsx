import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  BellOff,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Moon,
  Pause,
  Pencil,
  Pill,
  Play,
  Plus,
  RefreshCw,
  Sun,
  Sunrise,
  Sunset,
  Trash2,
  AlertCircle,
  X,
} from 'lucide-react';
import {
  getPatientReminders,
  createMedicineReminder,
  updateMedicineReminder,
  markReminderTaken,
  deleteMedicineReminder,
  showToast,
} from '../api/client';
import { useLanguage } from '../context/LanguageContext';

const SLOT_ORDER = ['morning', 'afternoon', 'evening', 'night'];

const DEFAULT_TIMES = {
  morning: '08:00',
  afternoon: '13:00',
  evening: '18:00',
  night: '21:00',
};

const SLOT_META = {
  morning: { icon: Sunrise, bg: 'bg-amber-50', border: 'border-amber-200', text: 'text-amber-800', iconColor: 'text-amber-600' },
  afternoon: { icon: Sun, bg: 'bg-sky-50', border: 'border-sky-200', text: 'text-sky-800', iconColor: 'text-sky-600' },
  evening: { icon: Sunset, bg: 'bg-orange-50', border: 'border-orange-200', text: 'text-orange-800', iconColor: 'text-orange-600' },
  night: { icon: Moon, bg: 'bg-slate-100', border: 'border-slate-200', text: 'text-slate-800', iconColor: 'text-slate-600' },
};

const COPY = {
  en: {
    title: 'Medicine Reminders & Follow-Ups',
    subtitle: 'Track daily prescription doses and upcoming doctor follow-up dates in one place.',
    addBtn: 'Add Reminder',
    followupTitle: 'Upcoming Follow-Up Visits',
    followupEmpty: 'No upcoming follow-up dates recorded on your prescriptions.',
    bookFollowup: 'Book Follow-Up',
    dueToday: 'Due Today',
    inDays: (d) => `In ${d} ${d === 1 ? 'day' : 'days'}`,
    todayTitle: "Today's Dose Schedule",
    takenProgress: (done, total) => `${done} of ${total} doses taken today`,
    noDosesToday: 'No active doses scheduled for today.',
    markTaken: 'Mark Taken',
    taken: 'Taken',
    manageTitle: 'All Saved Reminders',
    emptyTitle: 'No medicine reminders yet',
    emptySub: 'Generate reminders automatically from a signed prescription or add a custom dose schedule.',
    goRx: 'Go to Prescriptions',
    active: 'Active',
    paused: 'Paused',
    pause: 'Pause',
    resume: 'Resume',
    edit: 'Edit',
    remove: 'Remove',
    confirmRemove: 'Remove?',
    cancel: 'Cancel',
    save: 'Save Changes',
    create: 'Create Reminder',
    addTitle: 'Add Medicine Reminder',
    editTitle: 'Edit Medicine Reminder',
    medName: 'Medicine Name',
    dosage: 'Dosage (Optional)',
    frequencyLabel: 'Prescription Timing Note (Optional)',
    slotsLabel: 'Times of Day',
    startDate: 'Start Date',
    endDate: 'End Date (Optional)',
    instructions: 'Instructions (Optional)',
    channel: 'Reminder Preference',
    channelInApp: 'In-App / Browser Alert',
    channelWa: 'WhatsApp Follow-Up Consent',
    channelWaHint: 'Uses your hospital WhatsApp opt-in consent; browser notifications work while this tab is open.',
    notifEnable: 'Enable Browser Alerts',
    notifEnabled: 'Browser Alerts On',
    notifDenied: 'Browser Alerts Blocked',
    notifUnsupported: 'Browser Alerts Unavailable',
    notifNote: 'In-tab alerts fire at your selected clock times while HealPath is open.',
    verifyNote: 'Always follow your printed prescription and doctor advice before adjusting any dose.',
    loadErr: 'Unable to load medicine reminders right now.',
    retry: 'Retry',
    slots: {
      morning: 'Morning',
      afternoon: 'Afternoon',
      evening: 'Evening',
      night: 'Night',
    },
    fromRx: 'From',
    ongoing: 'Ongoing',
  },
  hi: {
    title: 'दवा रिमाइंडर और फॉलो-अप अलर्ट',
    subtitle: 'रोज़ की दवाइयों की खुराक और आगामी डॉक्टर फॉलो-अप तारीखें एक जगह ट्रैक करें।',
    addBtn: 'रिमाइंडर जोड़ें',
    followupTitle: 'आगामी फॉलो-अप विज़िट',
    followupEmpty: 'आपकी पर्ची पर कोई आगामी फॉलो-अप तारीख दर्ज नहीं है।',
    bookFollowup: 'फॉलो-अप बुक करें',
    dueToday: 'आज है',
    inDays: (d) => `${d} दिन में`,
    todayTitle: 'आज की खुराक अनुसूची',
    takenProgress: (done, total) => `आज ${total} में से ${done} खुराक ली गई`,
    noDosesToday: 'आज के लिए कोई सक्रिय खुराक तय नहीं है।',
    markTaken: 'ली गई मार्क करें',
    taken: 'ली गई',
    manageTitle: 'सभी सेव रिमाइंडर',
    emptyTitle: 'अभी कोई दवा रिमाइंडर नहीं है',
    emptySub: 'अपनी डिजिटल पर्ची से ऑटो रिमाइंडर बनाएं या नई दवा खुद जोड़ें।',
    goRx: 'प्रिस्क्रिप्शन देखें',
    active: 'सक्रिय',
    paused: 'रुका हुआ',
    pause: 'रोकें',
    resume: 'चालू करें',
    edit: 'बदलें',
    remove: 'हटाएं',
    confirmRemove: 'हटाएं?',
    cancel: 'रद्द करें',
    save: 'सहेजें',
    create: 'रिमाइंडर बनाएं',
    addTitle: 'दवा रिमाइंडर जोड़ें',
    editTitle: 'रिमाइंडर अपडेट करें',
    medName: 'दवा का नाम',
    dosage: 'मात्रा (वैकल्पिक)',
    frequencyLabel: 'पर्ची समय नोट (वैकल्पिक)',
    slotsLabel: 'दिन का समय',
    startDate: 'शुरू तारीख',
    endDate: 'समाप्ति तारीख (वैकल्पिक)',
    instructions: 'निर्देश (वैकल्पिक)',
    channel: 'अलर्ट माध्यम',
    channelInApp: 'ऐप / ब्राउज़र अलर्ट',
    channelWa: 'व्हाट्सएप सहमति',
    channelWaHint: 'अस्पताल व्हाट्सएप सहमति उपयोग होती है; ब्राउज़र अलर्ट टैब खुला रहने पर चलते हैं।',
    notifEnable: 'ब्राउज़र अलर्ट चालू करें',
    notifEnabled: 'ब्राउज़र अलर्ट चालू',
    notifDenied: 'ब्राउज़र अलर्ट ब्लॉक',
    notifUnsupported: 'ब्राउज़र अलर्ट उपलब्ध नहीं',
    notifNote: 'HealPath टैब खुला रहने पर तय समय पर अलर्ट दिखाया जाएगा।',
    verifyNote: 'खुराक बदलने से पहले हमेशा अपनी प्रिंटेड पर्ची और डॉक्टर की सलाह देखें।',
    loadErr: 'दवा रिमाइंडर लोड नहीं हो सके।',
    retry: 'पुनः प्रयास करें',
    slots: {
      morning: 'सुबह',
      afternoon: 'दोपहर',
      evening: 'शाम',
      night: 'रात',
    },
    fromRx: 'पर्ची',
    ongoing: 'लगातार',
  },
  mr: {
    title: 'औषध स्मरणपत्रे व फॉलो-अप अलर्ट',
    subtitle: 'दररोजच्या औषधांच्या मात्रा आणि पुढील डॉक्टरांच्या भेटीच्या तारखा एकाच ठिकाणी ट्रॅक करा.',
    addBtn: 'स्मरणपत्र जोडा',
    followupTitle: 'पुढील फॉलो-अप भेटी',
    followupEmpty: 'तुमच्या प्रिस्क्रिप्शनवर पुढील फॉलो-अप तारीख नोंदवलेली नाही.',
    bookFollowup: 'फॉलो-अप बुक करा',
    dueToday: 'आज आहे',
    inDays: (d) => `${d} दिवसांत`,
    todayTitle: 'आजचे औषधांचे वेळापत्रक',
    takenProgress: (done, total) => `आज ${total} पैकी ${done} मात्रा घेतल्या`,
    noDosesToday: 'आजसाठी कोणतीही सक्रिय मात्रा नाही.',
    markTaken: 'घेतले म्हणून नोंदवा',
    taken: 'घेतले',
    manageTitle: 'सर्व जतन केलेली स्मरणपत्रे',
    emptyTitle: 'अजून कोणतेही औषध स्मरणपत्र नाही',
    emptySub: 'प्रिस्क्रिप्शनमधून आपोआप स्मरणपत्रे तयार करा किंवा नवीन औषध जोडा.',
    goRx: 'प्रिस्क्रिप्शन पहा',
    active: 'सक्रिय',
    paused: 'थांबवलेले',
    pause: 'थांबवा',
    resume: 'सुरू करा',
    edit: 'संपादित करा',
    remove: 'काढा',
    confirmRemove: 'काढायचे?',
    cancel: 'रद्द करा',
    save: 'जतन करा',
    create: 'स्मरणपत्र तयार करा',
    addTitle: 'औषध स्मरणपत्र जोडा',
    editTitle: 'स्मरणपत्र अद्ययावत करा',
    medName: 'औषधाचे नाव',
    dosage: 'मात्रा (ऐच्छिक)',
    frequencyLabel: 'प्रिस्क्रिप्शन वेळेची नोंद (ऐच्छिक)',
    slotsLabel: 'दिवसाची वेळ',
    startDate: 'सुरू दिनांक',
    endDate: 'समाप्ती दिनांक (ऐच्छिक)',
    instructions: 'सूचना (ऐच्छिक)',
    channel: 'अलर्ट पर्याय',
    channelInApp: 'अॅप / ब्राउझर अलर्ट',
    channelWa: 'व्हॉट्सअॅप संमती',
    channelWaHint: 'रुग्णालय व्हॉट्सअॅप संमती वापरली जाते; टॅब उघडा असतानाच ब्राउझर अलर्ट येतात.',
    notifEnable: 'ब्राउझर अलर्ट सुरू करा',
    notifEnabled: 'ब्राउझर अलर्ट सुरू',
    notifDenied: 'ब्राउझर अलर्ट ब्लॉक',
    notifUnsupported: 'ब्राउझर अलर्ट उपलब्ध नाहीत',
    notifNote: 'HealPath टॅब उघडा असताना ठरलेल्या वेळी अलर्ट दिसेल.',
    verifyNote: 'मात्रा बदलण्यापूर्वी नेहमी प्रिंटेड प्रिस्क्रिप्शन आणि डॉक्टरांचा सल्ला घ्या.',
    loadErr: 'औषध स्मरणपत्रे लोड करता आली नाहीत.',
    retry: 'पुन्हा प्रयत्न करा',
    slots: {
      morning: 'सकाळ',
      afternoon: 'दुपार',
      evening: 'संध्याकाळ',
      night: 'रात्र',
    },
    fromRx: 'प्रिस्क्रिप्शन',
    ongoing: 'सुरू',
  },
};

function formatClock(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return hhmm || '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${mStr} ${ampm}`;
}

function getHospitalTodayISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

const buildEmptyForm = () => ({
  medicine_name: '',
  dosage: '',
  frequency_label: '',
  times_of_day: ['morning', 'night'],
  custom_times: { ...DEFAULT_TIMES },
  start_date: getHospitalTodayISO(),
  end_date: '',
  instructions: '',
  channel: 'in_app',
});

export function MedicineRemindersPanel({ refreshKey = 0, onBundleChange, onOpenPrescriptions }) {
  const { lang } = useLanguage();
  const c = COPY[lang] || COPY.en;

  const [bundle, setBundle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(buildEmptyForm);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
  const [notifPerm, setNotifPerm] = useState(() => (notifSupported ? window.Notification.permission : 'unsupported'));
  const firedRef = useRef(new Set());

  const loadBundle = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await getPatientReminders(true);
      setBundle(data);
      onBundleChange?.(data);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || c.loadErr);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBundle();
  }, [refreshKey]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Optional in-tab browser notifications when explicitly granted by the patient
  useEffect(() => {
    if (!notifSupported || notifPerm !== 'granted' || !bundle?.reminders?.length) return undefined;
    const checkDue = () => {
      const now = new Date();
      const istParts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(now);
      const todayKey = bundle.today_date || getHospitalTodayISO();
      for (const rem of bundle.reminders) {
        if (!rem.is_due_today) continue;
        for (const slot of rem.times_of_day || []) {
          if ((rem.taken_today_slots || []).includes(slot)) continue;
          const scheduled = rem.custom_times?.[slot] || DEFAULT_TIMES[slot];
          const dedupeKey = `${todayKey}:${rem.id}:${slot}:${scheduled}`;
          if (scheduled === istParts && !firedRef.current.has(dedupeKey)) {
            firedRef.current.add(dedupeKey);
            try {
              new window.Notification(`HealPath Reminder: ${rem.medicine_name}`, {
                body: `${c.slots[slot] || slot}${rem.dosage ? ` • ${rem.dosage}` : ''}${rem.instructions ? ` — ${rem.instructions}` : ''}`,
              });
            } catch {
              // Browser notification context unavailable
            }
          }
        }
      }
    };
    const timer = setInterval(checkDue, 30000);
    return () => clearInterval(timer);
  }, [notifSupported, notifPerm, bundle, c.slots]);

  const handleRequestNotif = async () => {
    if (!notifSupported) return;
    try {
      const res = await window.Notification.requestPermission();
      setNotifPerm(res);
      if (res === 'granted') {
        showToast(c.notifEnabled, 'success');
      }
    } catch {
      setNotifPerm('denied');
    }
  };

  const openAdd = () => {
    setEditing(null);
    setForm(buildEmptyForm());
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (rem) => {
    setEditing(rem);
    setForm({
      medicine_name: rem.medicine_name || '',
      dosage: rem.dosage || '',
      frequency_label: rem.frequency_label || '',
      times_of_day: Array.isArray(rem.times_of_day) && rem.times_of_day.length ? rem.times_of_day : ['morning'],
      custom_times: { ...DEFAULT_TIMES, ...(rem.custom_times || {}) },
      start_date: rem.start_date || getHospitalTodayISO(),
      end_date: rem.end_date || '',
      instructions: rem.instructions || '',
      channel: rem.channel || 'in_app',
    });
    setFormError('');
    setModalOpen(true);
  };

  const toggleFormSlot = (slot) => {
    setForm((prev) => {
      const exists = prev.times_of_day.includes(slot);
      const next = exists
        ? prev.times_of_day.filter((s) => s !== slot)
        : SLOT_ORDER.filter((s) => s === slot || prev.times_of_day.includes(s));
      return { ...prev, times_of_day: next };
    });
  };

  const handleSaveForm = async (e) => {
    e.preventDefault();
    setFormError('');
    const name = form.medicine_name.trim();
    if (name.length < 2) {
      setFormError('Enter a medicine name (at least 2 characters).');
      return;
    }
    if (!form.times_of_day.length) {
      setFormError('Select at least one time of day.');
      return;
    }
    if (form.end_date && form.end_date < form.start_date) {
      setFormError('End date cannot be before start date.');
      return;
    }

    const customTimesPayload = {};
    for (const slot of form.times_of_day) {
      customTimesPayload[slot] = form.custom_times[slot] || DEFAULT_TIMES[slot];
    }

    const payload = {
      medicine_name: name,
      dosage: form.dosage.trim() || null,
      frequency_label: form.frequency_label.trim() || null,
      times_of_day: form.times_of_day,
      custom_times: customTimesPayload,
      start_date: form.start_date,
      end_date: form.end_date || null,
      instructions: form.instructions.trim() || null,
      channel: form.channel,
    };

    setSaving(true);
    try {
      if (editing) {
        await updateMedicineReminder(editing.id, payload);
        showToast('Medicine reminder updated.', 'success');
      } else {
        await createMedicineReminder(payload);
        showToast('Medicine reminder added.', 'success');
      }
      setModalOpen(false);
      await loadBundle();
    } catch (err) {
      setFormError(err?.response?.data?.detail || 'Could not save medicine reminder.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTaken = async (rem, slot, currentlyTaken) => {
    const key = `${rem.id}:${slot}`;
    setBusyKey(key);
    try {
      await markReminderTaken(rem.id, slot, bundle?.today_date || null, !currentlyTaken);
      await loadBundle();
    } catch (err) {
      showToast(err?.response?.data?.detail || 'Could not update dose status.', 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handleToggleActive = async (rem) => {
    setBusyKey(`toggle:${rem.id}`);
    try {
      await updateMedicineReminder(rem.id, { is_active: !rem.is_active });
      await loadBundle();
      showToast(rem.is_active ? 'Reminder paused.' : 'Reminder resumed.', 'info');
    } catch (err) {
      showToast(err?.response?.data?.detail || 'Could not update reminder.', 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handleDelete = async (id) => {
    setBusyKey(`del:${id}`);
    try {
      await deleteMedicineReminder(id);
      setConfirmDeleteId(null);
      await loadBundle();
      showToast('Reminder removed.', 'info');
    } catch (err) {
      showToast(err?.response?.data?.detail || 'Could not remove reminder.', 'error');
    } finally {
      setBusyKey('');
    }
  };

  const groupedToday = useMemo(() => {
    const map = { morning: [], afternoon: [], evening: [], night: [] };
    for (const rem of bundle?.reminders || []) {
      if (!rem.is_due_today) continue;
      for (const slot of rem.times_of_day || []) {
        if (map[slot]) {
          map[slot].push({
            rem,
            slot,
            time: rem.custom_times?.[slot] || DEFAULT_TIMES[slot],
            taken: (rem.taken_today_slots || []).includes(slot),
          });
        }
      }
    }
    for (const slot of SLOT_ORDER) {
      map[slot].sort((a, b) => a.time.localeCompare(b.time));
    }
    return map;
  }, [bundle]);

  if (loading && !bundle) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
        <div className="w-8 h-8 border-4 border-[#0B6E87] border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs font-semibold text-slate-600">Loading medicine reminders...</p>
      </div>
    );
  }

  if (errorMsg && !bundle) {
    return (
      <div className="bg-white rounded-3xl border border-rose-200 p-8 text-center space-y-3">
        <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
        <p className="text-sm font-bold text-slate-800">{errorMsg}</p>
        <button
          type="button"
          onClick={loadBundle}
          className="px-4 py-2 rounded-xl bg-[#003B4D] text-white text-xs font-bold inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{c.retry}</span>
        </button>
      </div>
    );
  }

  const reminders = bundle?.reminders || [];
  const followUps = bundle?.follow_ups || [];
  const stats = bundle?.stats || {};
  const dueCount = stats.due_today_doses || 0;
  const takenCount = stats.taken_today_doses || 0;
  const pct = dueCount > 0 ? Math.min(100, Math.round((takenCount / dueCount) * 100)) : 0;

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#003B4D] text-white flex items-center justify-center shrink-0">
            <Pill className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-lg font-extrabold text-[#002633]">{c.title}</h3>
            <p className="text-xs text-slate-600 mt-0.5">{c.subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {notifSupported ? (
            <button
              type="button"
              disabled={notifPerm === 'granted' || notifPerm === 'denied'}
              onClick={handleRequestNotif}
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition ${
                notifPerm === 'granted'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 cursor-default'
                  : notifPerm === 'denied'
                    ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {notifPerm === 'granted' ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              <span>
                {notifPerm === 'granted'
                  ? c.notifEnabled
                  : notifPerm === 'denied'
                    ? c.notifDenied
                    : c.notifEnable}
              </span>
            </button>
          ) : (
            <span className="px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-500">
              {c.notifUnsupported}
            </span>
          )}

          <button
            type="button"
            onClick={openAdd}
            className="px-4 py-2 rounded-xl bg-[#0B6E87] hover:bg-[#003B4D] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition touch-target"
          >
            <Plus className="w-4 h-4" />
            <span>{c.addBtn}</span>
          </button>
        </div>
      </div>

      {/* Upcoming Follow-Up Visits */}
      <section className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-[#0B6E87]" />
            <h4 className="text-sm sm:text-base font-extrabold text-[#002633]">{c.followupTitle}</h4>
          </div>
          {followUps.length > 0 && (
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-[#EEF5F8] text-[#0B6E87] border border-[#CFE1E8]">
              {followUps.length}
            </span>
          )}
        </div>

        {followUps.length === 0 ? (
          <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
            {c.followupEmpty}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {followUps.map((fu) => (
              <div
                key={fu.prescription_id}
                className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                  fu.urgency === 'today'
                    ? 'bg-rose-50 border-rose-200'
                    : fu.urgency === 'soon'
                      ? 'bg-amber-50 border-amber-200'
                      : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                      {fu.prescription_number}
                    </span>
                    <span
                      className={`text-[10px] uppercase font-extrabold px-2 py-0.5 rounded-full ${
                        fu.urgency === 'today'
                          ? 'bg-rose-600 text-white'
                          : fu.urgency === 'soon'
                            ? 'bg-amber-600 text-white'
                            : 'bg-[#0B6E87] text-white'
                      }`}
                    >
                      {fu.days_remaining === 0 ? c.dueToday : c.inDays(fu.days_remaining)}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-slate-900">{fu.doctor_name}</p>
                  <p className="text-xs text-slate-600">
                    {fu.department_name} &bull; {fu.diagnosis}
                  </p>
                  <p className="text-xs font-bold text-[#003B4D]">
                    {new Date(`${fu.follow_up_date}T00:00:00`).toLocaleDateString([], { dateStyle: 'medium' })}
                  </p>
                </div>
                <Link
                  to="/book-appointment"
                  className="w-full sm:w-auto self-start px-3.5 py-2 rounded-xl bg-[#003B4D] hover:bg-[#002633] text-white text-xs font-bold transition"
                >
                  {c.bookFollowup}
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Today's Dose Schedule */}
      <section className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-sm sm:text-base font-extrabold text-[#002633]">{c.todayTitle}</h4>
            <p className="text-xs text-slate-500 mt-0.5">
              {dueCount > 0 ? c.takenProgress(takenCount, dueCount) : c.noDosesToday}
            </p>
          </div>
          {dueCount > 0 && (
            <div className="flex items-center gap-2.5 min-w-[180px]">
              <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                <div
                  className="h-full bg-emerald-600 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="text-xs font-extrabold text-emerald-700 tabular-nums">{pct}%</span>
            </div>
          )}
        </div>

        {dueCount === 0 ? (
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-6 text-center space-y-3">
            <Pill className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-slate-800">{c.emptyTitle}</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">{c.emptySub}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {onOpenPrescriptions && (
                <button
                  type="button"
                  onClick={onOpenPrescriptions}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{c.goRx}</span>
                </button>
              )}
              <button
                type="button"
                onClick={openAdd}
                className="px-4 py-2 rounded-xl bg-[#0B6E87] hover:bg-[#003B4D] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{c.addBtn}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {SLOT_ORDER.filter((slot) => groupedToday[slot].length > 0).map((slot) => {
              const meta = SLOT_META[slot];
              const SlotIcon = meta.icon;
              return (
                <div key={slot} className={`rounded-2xl border p-4 space-y-3 ${meta.bg} ${meta.border}`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <SlotIcon className={`w-4 h-4 ${meta.iconColor}`} />
                      <h5 className={`text-xs font-extrabold uppercase tracking-wider ${meta.text}`}>
                        {c.slots[slot]}
                      </h5>
                    </div>
                    <span className="text-[11px] font-bold text-slate-600 tabular-nums">
                      {groupedToday[slot].filter((i) => i.taken).length}/{groupedToday[slot].length}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {groupedToday[slot].map(({ rem, time, taken }) => {
                      const isBusy = busyKey === `${rem.id}:${slot}`;
                      return (
                        <div
                          key={`${rem.id}-${slot}`}
                          className={`p-3 rounded-xl border bg-white flex items-center justify-between gap-3 transition ${
                            taken ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`text-xs font-extrabold ${taken ? 'text-emerald-800 line-through' : 'text-slate-900'}`}>
                                {rem.medicine_name}
                              </span>
                              {rem.dosage && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                                  {rem.dosage}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-x-1.5 gap-y-0.5 flex-wrap text-[11px] text-slate-500 mt-0.5">
                              <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 font-semibold tabular-nums">
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>{formatClock(time)}</span>
                              </span>
                              {rem.instructions && (
                                <span className="min-w-0 truncate">&bull; {rem.instructions}</span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            aria-pressed={taken}
                            onClick={() => handleToggleTaken(rem, slot, taken)}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 inline-flex items-center gap-1 border transition disabled:opacity-50 ${
                              taken
                                ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                                : 'bg-white border-slate-300 text-slate-800 hover:border-[#0B6E87] hover:text-[#0B6E87]'
                            }`}
                          >
                            {taken ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                            <span>{taken ? c.taken : c.markTaken}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="text-[11px] text-slate-500">{c.notifNote} {c.verifyNote}</p>
      </section>

      {/* Saved Reminders Management List */}
      {reminders.length > 0 && (
        <section className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm sm:text-base font-extrabold text-[#002633]">
              {c.manageTitle} ({reminders.length})
            </h4>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {reminders.map((rem) => (
              <div
                key={rem.id}
                className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                  rem.is_active ? 'bg-slate-50 border-slate-200' : 'bg-slate-50/50 border-slate-200/70 opacity-75'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h5 className="text-sm font-bold text-slate-900 truncate">{rem.medicine_name}</h5>
                      <p className="text-[11px] text-slate-500">
                        {[rem.dosage, rem.frequency_label].filter(Boolean).join(' • ') || 'Custom schedule'}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                        rem.is_active
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {rem.is_active ? c.active : c.paused}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(rem.times_of_day || []).map((slot) => (
                      <span
                        key={slot}
                        className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-bold text-slate-700"
                      >
                        {c.slots[slot] || slot} &bull; {formatClock(rem.custom_times?.[slot] || DEFAULT_TIMES[slot])}
                      </span>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 pt-0.5">
                    <span>
                      {rem.start_date} &rarr; {rem.end_date || c.ongoing}
                    </span>
                    {rem.prescription_number && (
                      <span className="font-mono font-bold text-[#0B6E87]">
                        {c.fromRx}: {rem.prescription_number}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80">
                  <button
                    type="button"
                    disabled={busyKey === `toggle:${rem.id}`}
                    onClick={() => handleToggleActive(rem)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    {rem.is_active ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    <span>{rem.is_active ? c.pause : c.resume}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(rem)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>{c.edit}</span>
                  </button>
                  {confirmDeleteId === rem.id ? (
                    <div className="inline-flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        disabled={busyKey === `del:${rem.id}`}
                        onClick={() => handleDelete(rem.id)}
                        className="px-2.5 py-1.5 rounded-xl bg-rose-600 text-white text-[11px] font-bold"
                      >
                        {c.confirmRemove}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-200 text-slate-700 text-[11px] font-bold"
                      >
                        {c.cancel}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(rem.id)}
                      className="ml-auto px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{c.remove}</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Add / Edit Reminder Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editing ? c.editTitle : c.addTitle}
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-extrabold text-[#002633]">
                {editing ? c.editTitle : c.addTitle}
              </h3>
              <button
                type="button"
                aria-label="Close reminder dialog"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="space-y-4 text-xs">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                  {formError}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">{c.medName}</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={form.medicine_name}
                  onChange={(e) => setForm((p) => ({ ...p, medicine_name: e.target.value }))}
                  placeholder="e.g. Paracetamol 500mg"
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-[#0B6E87]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{c.dosage}</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={form.dosage}
                    onChange={(e) => setForm((p) => ({ ...p, dosage: e.target.value }))}
                    placeholder="e.g. 1 tablet"
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-[#0B6E87]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{c.frequencyLabel}</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={form.frequency_label}
                    onChange={(e) => setForm((p) => ({ ...p, frequency_label: e.target.value }))}
                    placeholder="e.g. 1-0-1 / BD"
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-[#0B6E87]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">{c.slotsLabel}</label>
                <div className="grid grid-cols-2 gap-2">
                  {SLOT_ORDER.map((slot) => {
                    const checked = form.times_of_day.includes(slot);
                    return (
                      <div
                        key={slot}
                        className={`p-2.5 rounded-xl border transition ${
                          checked ? 'bg-[#EEF5F8] border-[#0B6E87]' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleFormSlot(slot)}
                            className="rounded border-slate-300 text-[#0B6E87]"
                          />
                          <span>{c.slots[slot]}</span>
                        </label>
                        {checked && (
                          <input
                            type="time"
                            value={form.custom_times[slot] || DEFAULT_TIMES[slot]}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                custom_times: { ...p.custom_times, [slot]: e.target.value },
                              }))
                            }
                            className="mt-2 w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold tabular-nums"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{c.startDate}</label>
                  <input
                    type="date"
                    required
                    value={form.start_date}
                    onChange={(e) => setForm((p) => ({ ...p, start_date: e.target.value }))}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-[#0B6E87]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{c.endDate}</label>
                  <input
                    type="date"
                    min={form.start_date}
                    value={form.end_date}
                    onChange={(e) => setForm((p) => ({ ...p, end_date: e.target.value }))}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-[#0B6E87]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">{c.instructions}</label>
                <input
                  type="text"
                  maxLength={240}
                  value={form.instructions}
                  onChange={(e) => setForm((p) => ({ ...p, instructions: e.target.value }))}
                  placeholder="e.g. After food with warm water"
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-[#0B6E87]"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">{c.channel}</label>
                <select
                  value={form.channel}
                  onChange={(e) => setForm((p) => ({ ...p, channel: e.target.value }))}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-[#0B6E87]"
                >
                  <option value="in_app">{c.channelInApp}</option>
                  <option value="whatsapp">{c.channelWa}</option>
                </select>
                <p className="text-[11px] text-slate-500 mt-1">{c.channelWaHint}</p>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                >
                  {c.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#0B6E87] hover:bg-[#003B4D] text-white font-bold disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editing ? c.save : c.create}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
