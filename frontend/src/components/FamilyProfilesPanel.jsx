import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  UserPlus,
  Calendar,
  Pencil,
  Trash2,
  X,
  ShieldCheck,
  HeartPulse,
  AlertCircle,
  Check,
  RefreshCw,
} from 'lucide-react';
import {
  getFamilyMembers,
  createFamilyMember,
  updateFamilyMember,
  deleteFamilyMember,
  showToast,
} from '../api/client';
import { useLanguage } from '../context/LanguageContext';

const COPY = {
  en: {
    title: 'Family & Dependent Profiles',
    subtitle: 'Manage OPD bookings for your parents, spouse, and children under one verified login.',
    addBtn: 'Add Family Member',
    primaryBadge: 'Primary Account (Self)',
    emptyTitle: 'No family members added yet',
    emptySub: 'Add a parent, spouse, or child to book OPD appointments quickly without separate logins.',
    bookOpd: 'Book OPD',
    edit: 'Edit',
    remove: 'Remove',
    confirmRemove: 'Remove?',
    cancel: 'Cancel',
    save: 'Save Profile',
    create: 'Add Member',
    addTitle: 'Add Family Member',
    editTitle: 'Edit Family Profile',
    name: 'Full Name',
    relation: 'Relationship',
    age: 'Age (Years)',
    gender: 'Gender',
    bloodGroup: 'Blood Group (Optional)',
    allergies: 'Known Allergies (Optional)',
    history: 'Medical Notes (Optional)',
    maxNote: 'Up to 10 dependent profiles per account.',
    loadErr: 'Unable to load family profiles right now.',
    retry: 'Retry',
    relations: {
      spouse: 'Spouse',
      child: 'Child',
      parent: 'Parent',
      sibling: 'Sibling',
      other: 'Other',
    },
    genders: {
      male: 'Male',
      female: 'Female',
      other: 'Other',
    },
  },
  hi: {
    title: 'परिवार के सदस्यों की प्रोफ़ाइल',
    subtitle: 'एक ही लॉगिन से माता-पिता, जीवनसाथी और बच्चों की ओपीडी बुकिंग मैनेज करें।',
    addBtn: 'सदस्य जोड़ें',
    primaryBadge: 'मुख्य खाता (स्वयं)',
    emptyTitle: 'अभी कोई सदस्य जोड़ा नहीं गया है',
    emptySub: 'बिना अलग मोबाइल/ओटीपी के बुकिंग करने के लिए परिवार का सदस्य जोड़ें।',
    bookOpd: 'ओपीडी बुक करें',
    edit: 'बदलें',
    remove: 'हटाएं',
    confirmRemove: 'हटाएं?',
    cancel: 'रद्द करें',
    save: 'सहेजें',
    create: 'जोड़ें',
    addTitle: 'परिवार का सदस्य जोड़ें',
    editTitle: 'प्रोफ़ाइल अपडेट करें',
    name: 'पूरा नाम',
    relation: 'रिश्ता',
    age: 'उम्र (वर्ष)',
    gender: 'लिंग',
    bloodGroup: 'ब्लड ग्रुप (वैकल्पिक)',
    allergies: 'एलर्जी (वैकल्पिक)',
    history: 'चिकित्सा जानकारी (वैकल्पिक)',
    maxNote: 'एक खाते में अधिकतम 10 सदस्य जोड़े जा सकते हैं।',
    loadErr: 'परिवार की प्रोफ़ाइल लोड नहीं हो सकी।',
    retry: 'पुनः प्रयास करें',
    relations: {
      spouse: 'जीवनसाथी',
      child: 'बच्चा',
      parent: 'माता/पिता',
      sibling: 'भाई/बहन',
      other: 'अन्य',
    },
    genders: {
      male: 'पुरुष',
      female: 'महिला',
      other: 'अन्य',
    },
  },
  mr: {
    title: 'कुटुंबातील सदस्यांची प्रोफाइल',
    subtitle: 'एकाच लॉगिनमधून आई-वडील, जोडीदार आणि मुलांची ओपीडी बुकिंग व्यवस्थापित करा.',
    addBtn: 'सदस्य जोडा',
    primaryBadge: 'मुख्य खाते (स्वतः)',
    emptyTitle: 'अजून कोणताही सदस्य जोडलेला नाही',
    emptySub: 'वेगळ्या ओटीपीशिवाय ओपीडी बुक करण्यासाठी कुटुंबातील सदस्य जोडा.',
    bookOpd: 'ओपीडी बुक करा',
    edit: 'संपादित करा',
    remove: 'काढा',
    confirmRemove: 'काढायचे?',
    cancel: 'रद्द करा',
    save: 'जतन करा',
    create: 'जोडा',
    addTitle: 'कुटुंबातील सदस्य जोडा',
    editTitle: 'प्रोफाइल अद्ययावत करा',
    name: 'पूर्ण नाव',
    relation: 'नाते',
    age: 'वय (वर्षे)',
    gender: 'लिंग',
    bloodGroup: 'रक्तगट (ऐच्छिक)',
    allergies: 'अॅलर्जी (ऐच्छिक)',
    history: 'वैद्यकीय माहिती (ऐच्छिक)',
    maxNote: 'एका खात्यात जास्तीत जास्त 10 सदस्य जोडता येतात.',
    loadErr: 'कुटुंब प्रोफाइल लोड करता आली नाही.',
    retry: 'पुन्हा प्रयत्न करा',
    relations: {
      spouse: 'जोडीदार',
      child: 'मूल',
      parent: 'आई/वडील',
      sibling: 'भाऊ/बहीण',
      other: 'इतर',
    },
    genders: {
      male: 'पुरुष',
      female: 'महिला',
      other: 'इतर',
    },
  },
};

const EMPTY_FORM = {
  name: '',
  relation: 'parent',
  age: '',
  gender: 'male',
  blood_group: '',
  allergies: '',
  medical_history: '',
};

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export function FamilyProfilesPanel({ primaryPatient, onCountChange }) {
  const { lang } = useLanguage();
  const c = COPY[lang] || COPY.en;

  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const loadMembers = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const list = await getFamilyMembers();
      const safeList = Array.isArray(list) ? list : [];
      setMembers(safeList);
      onCountChange?.(safeList.length);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || c.loadErr);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMembers();
  }, []);

  const openAdd = () => {
    setEditingMember(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (member) => {
    setEditingMember(member);
    setForm({
      name: member.name || '',
      relation: member.relation || 'other',
      age: member.age != null ? String(member.age) : '',
      gender: member.gender || 'other',
      blood_group: member.blood_group || '',
      allergies: member.allergies || '',
      medical_history: member.medical_history || '',
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    const trimmedName = form.name.trim();
    const numericAge = Number(form.age);
    if (trimmedName.length < 2 || trimmedName.length > 60) {
      setFormError('Please enter a valid name (2–60 characters).');
      return;
    }
    if (form.age === '' || Number.isNaN(numericAge) || numericAge < 0 || numericAge > 120) {
      setFormError('Please enter a valid age between 0 and 120.');
      return;
    }

    const payload = {
      name: trimmedName,
      relation: form.relation,
      age: Math.round(numericAge),
      gender: form.gender,
      ...(form.blood_group ? { blood_group: form.blood_group } : {}),
      ...(form.allergies.trim() ? { allergies: form.allergies.trim() } : {}),
      ...(form.medical_history.trim() ? { medical_history: form.medical_history.trim() } : {}),
    };

    setSaving(true);
    try {
      if (editingMember) {
        await updateFamilyMember(editingMember.id, payload);
        showToast('Family profile updated.', 'success');
      } else {
        await createFamilyMember(payload);
        showToast('Family member added to your account.', 'success');
      }
      setModalOpen(false);
      await loadMembers();
    } catch (err) {
      setFormError(err?.response?.data?.detail || 'Could not save family profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async (id) => {
    setDeletingId(id);
    try {
      await deleteFamilyMember(id);
      setConfirmDeleteId(null);
      showToast('Family profile removed.', 'success');
      await loadMembers();
    } catch (err) {
      showToast(err?.response?.data?.detail || 'Failed to remove profile.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-extrabold text-[#072633] flex items-center gap-2">
            <Users className="w-5 h-5 text-[#0B6E87]" />
            <span>{c.title}</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">{c.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          disabled={members.length >= 10}
          className="px-4 py-2.5 rounded-xl bg-[#072633] hover:bg-[#0B6E87] disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          <span>{c.addBtn}</span>
        </button>
      </div>

      {/* Primary Self Profile Card */}
      {primaryPatient && (
        <div className="bg-white rounded-2xl border border-[#DCE5EA] border-l-4 border-l-[#0B6E87] p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#EEF5F8] border border-[#CFE1E8] text-[#0B6E87] text-[10px] font-bold uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{c.primaryBadge}</span>
            </span>
            <h4 className="text-base font-extrabold text-[#072633]">{primaryPatient.name}</h4>
            <p className="text-xs text-slate-500">
              {primaryPatient.age} yrs &middot; {c.genders[primaryPatient.gender] || primaryPatient.gender}
              {primaryPatient.uhid ? ` · UHID: ${primaryPatient.uhid}` : ''}
              {primaryPatient.blood_group ? ` · ${primaryPatient.blood_group}` : ''}
            </p>
          </div>
          <Link
            to="/book-appointment"
            className="px-4 py-2 rounded-xl bg-[#F4F7F9] hover:bg-[#072633] text-[#072633] hover:text-white border border-[#DCE5EA] hover:border-[#072633] font-bold text-xs inline-flex items-center justify-center gap-1.5 transition shrink-0"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>{c.bookOpd}</span>
          </Link>
        </div>
      )}

      {/* Loading / Error / Empty / Member Grid */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-[#DCE5EA] p-10 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
          <RefreshCw className="w-5 h-5 animate-spin text-[#0B6E87]" />
          <span>Loading family profiles…</span>
        </div>
      ) : errorMsg ? (
        <div className="bg-rose-50 rounded-2xl border border-rose-200 p-6 text-center space-y-3">
          <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
          <p className="text-xs font-semibold text-rose-800">{errorMsg}</p>
          <button
            type="button"
            onClick={loadMembers}
            className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer"
          >
            {c.retry}
          </button>
        </div>
      ) : members.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-[#BFD4DE] p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-[#EEF5F8] text-[#0B6E87] flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-[#072633]">{c.emptyTitle}</h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">{c.emptySub}</p>
          <button
            type="button"
            onClick={openAdd}
            className="px-4 py-2.5 rounded-xl bg-[#072633] hover:bg-[#0B6E87] text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>{c.addBtn}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {members.map((member) => {
            const relLabel = c.relations[member.relation] || member.relation;
            const isConfirming = confirmDeleteId === member.id;
            return (
              <div
                key={member.id}
                className="bg-white rounded-2xl border border-[#DCE5EA] p-5 shadow-sm hover:border-[#9CC3D1] transition flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-block px-2 py-0.5 rounded bg-[#EEF5F8] border border-[#CFE1E8] text-[#0B6E87] text-[10px] font-bold uppercase tracking-wider">
                        {relLabel}
                      </span>
                      <h4 className="text-base font-extrabold text-[#072633] mt-1.5 truncate">
                        {member.name}
                      </h4>
                    </div>
                    {member.uhid && (
                      <span className="px-2 py-0.5 rounded bg-[#F4F7F9] border border-[#DCE5EA] text-[10px] font-mono font-bold text-[#072633] shrink-0">
                        {member.uhid}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 font-medium">
                    {member.age} yrs &middot; {c.genders[member.gender] || member.gender}
                    {member.blood_group ? ` · Blood Group: ${member.blood_group}` : ''}
                  </p>

                  {member.allergies && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                      <HeartPulse className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                      <span>Allergies: {member.allergies}</span>
                    </p>
                  )}

                  {member.medical_history && (
                    <p className="text-[11px] text-slate-500 leading-relaxed line-clamp-2">
                      {member.medical_history}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-[#EEF2F5] flex flex-wrap items-center justify-between gap-2">
                  <Link
                    to={`/book-appointment?family_member_id=${member.id}`}
                    className="px-3.5 py-2 rounded-xl bg-[#072633] hover:bg-[#0B6E87] text-white font-bold text-xs inline-flex items-center gap-1.5 transition"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>{c.bookOpd}</span>
                  </Link>

                  <div className="flex items-center gap-1.5">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleConfirmDelete(member.id)}
                          disabled={deletingId === member.id}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          <span>{c.confirmRemove}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] cursor-pointer"
                        >
                          {c.cancel}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openEdit(member)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#F4F7F9] hover:bg-[#EEF5F8] text-[#072633] border border-[#DCE5EA] font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>{c.edit}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(member.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{c.remove}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-slate-400">{c.maxNote}</p>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#072633]/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="family-modal-title"
        >
          <div className="bg-white rounded-2xl border border-[#DCE5EA] shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 bg-[#F8FAFB] border-b border-[#E6EDF0] flex items-center justify-between">
              <h4 id="family-modal-title" className="text-base font-extrabold text-[#072633]">
                {editingMember ? c.editTitle : c.addTitle}
              </h4>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="fam-name" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  {c.name} <span className="text-rose-500">*</span>
                </label>
                <input
                  id="fam-name"
                  type="text"
                  required
                  maxLength={60}
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Sunita Deshmukh"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0B6E87]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="fam-rel" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    {c.relation}
                  </label>
                  <select
                    id="fam-rel"
                    value={form.relation}
                    onChange={(e) => setForm((f) => ({ ...f, relation: e.target.value }))}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0B6E87]"
                  >
                    {Object.entries(c.relations).map(([val, label]) => (
                      <option key={val} value={val}>{label}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="fam-age" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    {c.age} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="fam-age"
                    type="number"
                    required
                    min={0}
                    max={120}
                    value={form.age}
                    onChange={(e) => setForm((f) => ({ ...f, age: e.target.value }))}
                    placeholder="e.g. 62"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0B6E87]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="fam-gender" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    {c.gender}
                  </label>
                  <select
                    id="fam-gender"
                    value={form.gender}
                    onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value }))}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0B6E87]"
                  >
                    {Object.entries(c.genders).map(([val, label]) => (
                      <option key={val} value={val}>{label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="fam-bg" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    {c.bloodGroup}
                  </label>
                  <select
                    id="fam-bg"
                    value={form.blood_group}
                    onChange={(e) => setForm((f) => ({ ...f, blood_group: e.target.value }))}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0B6E87]"
                  >
                    <option value="">Not specified</option>
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>{bg}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="fam-allergy" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    {c.allergies}
                  </label>
                  <input
                    id="fam-allergy"
                    type="text"
                    maxLength={200}
                    value={form.allergies}
                    onChange={(e) => setForm((f) => ({ ...f, allergies: e.target.value }))}
                    placeholder="e.g. Penicillin, Dust"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0B6E87]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="fam-history" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  {c.history}
                </label>
                <textarea
                  id="fam-history"
                  rows={2}
                  maxLength={500}
                  value={form.medical_history}
                  onChange={(e) => setForm((f) => ({ ...f, medical_history: e.target.value }))}
                  placeholder="e.g. Hypertension, Diabetes"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0B6E87]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  {c.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-[#072633] hover:bg-[#0B6E87] disabled:opacity-50 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingMember ? c.save : c.create}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
