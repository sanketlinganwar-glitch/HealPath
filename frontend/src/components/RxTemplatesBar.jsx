import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  FileStack,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  createRxTemplate,
  deleteRxTemplate,
  getRxTemplates,
  showToast,
} from '../api/client';

const MAX_TEMPLATES = 30;

const CLINICAL_MACROS = [
  { key: 'hydration', label: '+ Hydration & Rest', target: 'clinical_notes', text: 'Adequate oral hydration and rest' },
  { key: 'gargle', label: '+ Saline Gargle', target: 'clinical_notes', text: 'Warm saline gargles TDS' },
  { key: 'soft_diet', label: '+ Soft Diet', target: 'clinical_notes', text: 'Light, soft diet; avoid oily/spicy food' },
  { key: 'avoid_cold', label: '+ Avoid Cold', target: 'clinical_notes', text: 'Avoid cold drinks & iced food' },
  { key: 'steam', label: '+ Steam', target: 'clinical_notes', text: 'Steam inhalation twice daily' },
  { key: 'cbc_crp', label: '+ CBC / CRP', target: 'tests_recommended', text: 'CBC, CRP' },
  { key: 'rbs_hba1c', label: '+ RBS / HbA1c', target: 'tests_recommended', text: 'RBS, HbA1c' },
  { key: 'cxr', label: '+ Chest X-Ray', target: 'tests_recommended', text: 'Chest X-Ray PA View' },
  { key: 'fu_5', label: '+ Follow-up 5d', target: 'follow_up_days', days: 5 },
  { key: 'fu_7', label: '+ Follow-up 7d', target: 'follow_up_days', days: 7 },
];

const getHospitalTodayISO = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

const addDaysToISO = (isoDate, days) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + Number(days));
  return dt.toISOString().slice(0, 10);
};

const diffDaysFromToday = (isoDate) => {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const today = getHospitalTodayISO();
  const [ty, tm, td] = today.split('-').map(Number);
  const [y, m, d] = isoDate.split('-').map(Number);
  const diff = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000);
  if (diff >= 1 && diff <= 90) return diff;
  return null;
};

const appendUniquePhrase = (current, phrase, separator) => {
  const base = (current || '').trim();
  if (!base) return phrase;
  if (base.toLowerCase().includes(phrase.toLowerCase())) return base;
  const cleanBase = base.replace(/[;,.\s]+$/, '');
  return `${cleanBase}${separator}${phrase}`;
};

const isMeaningfulAllergy = (value) => {
  if (!value) return false;
  const cleaned = String(value).trim().toLowerCase();
  if (!cleaned) return false;
  return !['none', 'nil', 'n/a', 'na', 'no', 'no known allergies', 'nkda'].includes(cleaned);
};

export function RxTemplatesBar({
  doctorId,
  userRole = 'doctor',
  prescriptionForm,
  setPrescriptionForm,
  patientAllergies = null,
}) {
  const isAdmin = userRole === 'admin';
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [followUpDaysInput, setFollowUpDaysInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await getRxTemplates(isAdmin ? doctorId : null);
      setTemplates(Array.isArray(data) ? data : []);
    } catch (err) {
      setLoadError(err?.response?.data?.detail || 'Could not load saved Rx templates.');
    } finally {
      setLoading(false);
    }
  }, [doctorId, isAdmin]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const handleToggleSaveForm = () => {
    if (!showSaveForm) {
      const suggestedDays = diffDaysFromToday(prescriptionForm?.follow_up_date);
      setFollowUpDaysInput(suggestedDays ? String(suggestedDays) : '');
    }
    setShowSaveForm((prev) => !prev);
  };

  const handleApplyTemplate = (tpl) => {
    const clonedMeds =
      Array.isArray(tpl.medicines) && tpl.medicines.length > 0
        ? tpl.medicines.map((m) => ({
            name: m.name || '',
            dosage: m.dosage || '1 tab',
            frequency: m.frequency || '1-0-1',
            duration: m.duration || '5 days',
            instructions: m.instructions || 'After food',
          }))
        : [{ name: '', dosage: '', frequency: '1-0-1', duration: '5 days', instructions: 'After food' }];

    const computedFollowUp =
      tpl.follow_up_days && tpl.follow_up_days >= 1
        ? addDaysToISO(getHospitalTodayISO(), tpl.follow_up_days)
        : '';

    setPrescriptionForm({
      diagnosis: tpl.diagnosis || '',
      medicines: clonedMeds,
      tests_recommended: tpl.tests_recommended || '',
      clinical_notes: tpl.clinical_notes || '',
      follow_up_date: computedFollowUp,
    });
    setConfirmDeleteId(null);
    showToast('Template loaded — review doses & allergies before signing.', 'info');
  };

  const handleApplyMacro = (macro) => {
    if (macro.target === 'follow_up_days') {
      const targetDate = addDaysToISO(getHospitalTodayISO(), macro.days);
      setPrescriptionForm((prev) => ({ ...prev, follow_up_date: targetDate }));
      showToast(`Follow-up set to ${targetDate} (+${macro.days}d).`, 'info');
      return;
    }

    const separator = macro.target === 'tests_recommended' ? ', ' : '; ';
    setPrescriptionForm((prev) => ({
      ...prev,
      [macro.target]: appendUniquePhrase(prev[macro.target], macro.text, separator),
    }));
  };

  const handleSaveTemplate = async () => {
    const cleanName = templateName.trim();
    const cleanDiagnosis = (prescriptionForm?.diagnosis || '').trim();
    if (cleanName.length < 2) {
      showToast('Enter a template name (at least 2 characters).', 'error');
      return;
    }
    if (cleanDiagnosis.length < 2) {
      showToast('Enter a diagnosis before saving as a template.', 'error');
      return;
    }

    let followUpDays = null;
    if (followUpDaysInput.trim() !== '') {
      const parsed = Number(followUpDaysInput.trim());
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 90) {
        showToast('Follow-up days must be a whole number between 1 and 90.', 'error');
        return;
      }
      followUpDays = parsed;
    }

    const meds = (prescriptionForm?.medicines || [])
      .filter((m) => m.name && m.name.trim())
      .slice(0, 20)
      .map((m) => ({
        name: m.name.trim().slice(0, 100),
        dosage: (m.dosage?.trim() || '1 tab').slice(0, 50),
        frequency: (m.frequency?.trim() || '1-0-1').slice(0, 50),
        duration: (m.duration?.trim() || '5 days').slice(0, 50),
        instructions: (m.instructions?.trim() || 'After food').slice(0, 200),
      }));

    const payload = {
      name: cleanName.slice(0, 100),
      diagnosis: cleanDiagnosis.slice(0, 200),
      medicines: meds,
      tests_recommended: prescriptionForm?.tests_recommended?.trim()
        ? prescriptionForm.tests_recommended.trim().slice(0, 300)
        : null,
      clinical_notes: prescriptionForm?.clinical_notes?.trim()
        ? prescriptionForm.clinical_notes.trim().slice(0, 2000)
        : null,
      follow_up_days: followUpDays,
      ...(isAdmin && doctorId ? { doctor_id: Number(doctorId) } : {}),
    };

    setSaving(true);
    try {
      const created = await createRxTemplate(payload);
      setTemplates((prev) => [created, ...prev]);
      setTemplateName('');
      setFollowUpDaysInput('');
      setShowSaveForm(false);
      showToast(`Saved Rx template "${created.name}".`, 'success');
    } catch {
      // global interceptor surfaces API error toast
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async (id) => {
    setDeletingId(id);
    try {
      await deleteRxTemplate(id);
      setTemplates((prev) => prev.filter((item) => item.id !== id));
      setConfirmDeleteId(null);
      showToast('Rx template removed.', 'success');
    } catch {
      // global interceptor surfaces API error toast
    } finally {
      setDeletingId(null);
    }
  };

  const showAllergyAlert = isMeaningfulAllergy(patientAllergies);

  return (
    <div className="bg-teal-50/60 border border-teal-200 rounded-2xl p-3.5 space-y-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center space-x-2 min-w-0">
          <FileStack className="w-4 h-4 text-teal-700 shrink-0" />
          <span className="text-xs font-extrabold text-teal-950">
            Rx Templates &amp; Quick Macros
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-teal-200 text-teal-800 whitespace-nowrap shrink-0">
            {loading ? 'Loading…' : `${templates.length}/${MAX_TEMPLATES}`}
          </span>
        </div>

        <button
          type="button"
          onClick={handleToggleSaveForm}
          className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-teal-100 border border-teal-300 text-teal-800 font-bold text-[11px] flex items-center space-x-1 transition whitespace-nowrap shrink-0"
        >
          <BookmarkPlus className="w-3.5 h-3.5" />
          <span>{showSaveForm ? 'Close' : 'Save as Template'}</span>
        </button>
      </div>

      {/* Inline Save Template Form */}
      {showSaveForm && (
        <div className="bg-white rounded-xl border border-teal-200 p-3 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            <div className="sm:col-span-7">
              <label htmlFor="rx-template-name" className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Template Name
              </label>
              <input
                id="rx-template-name"
                name="rx_template_name"
                type="text"
                maxLength={100}
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSaveTemplate();
                  }
                }}
                placeholder="e.g. Viral URTI (Adult)"
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="rx-template-followup-days" className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Follow-up (days)
              </label>
              <input
                id="rx-template-followup-days"
                name="rx_template_followup_days"
                type="number"
                min={1}
                max={90}
                value={followUpDaysInput}
                onChange={(e) => setFollowUpDaysInput(e.target.value)}
                placeholder="Optional"
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2 flex">
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveTemplate}
                className="w-full px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-bold text-xs transition whitespace-nowrap"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Saves current diagnosis, named medicines, tests, notes, and relative follow-up days as a reusable draft.
          </p>
        </div>
      )}

      {/* Saved Templates List */}
      <div className="space-y-1.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-teal-800">
          Saved Templates
        </div>

        {loadError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={loadTemplates}
              className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10px] transition shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          </div>
        ) : loading ? (
          <p className="text-[11px] text-slate-500">Loading your saved templates…</p>
        ) : templates.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            No saved templates yet. Fill a draft below and click <strong>Save as Template</strong>.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="inline-flex items-center max-w-full rounded-xl bg-white border border-teal-200 shadow-sm overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => handleApplyTemplate(tpl)}
                  title={`Load draft: ${tpl.diagnosis}`}
                  className="px-2.5 py-1.5 text-left hover:bg-teal-50 transition flex items-center space-x-1.5 min-w-0"
                >
                  <span className="text-xs font-bold text-slate-800 truncate max-w-[180px]">
                    {tpl.name}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-md bg-teal-50 text-teal-800 text-[10px] font-bold whitespace-nowrap shrink-0">
                    {Array.isArray(tpl.medicines) ? tpl.medicines.length : 0} meds
                  </span>
                  {tpl.follow_up_days ? (
                    <span className="text-[10px] font-semibold text-slate-500 whitespace-nowrap shrink-0">
                      +{tpl.follow_up_days}d
                    </span>
                  ) : null}
                </button>

                {confirmDeleteId === tpl.id ? (
                  <div className="flex items-center space-x-1 px-1.5 py-1 bg-rose-50 border-l border-rose-200 text-[10px] font-bold shrink-0">
                    <span className="text-rose-800">Delete?</span>
                    <button
                      type="button"
                      disabled={deletingId === tpl.id}
                      onClick={() => handleConfirmDelete(tpl.id)}
                      className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-slate-600 hover:text-slate-900"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label={`Delete template ${tpl.name}`}
                    onClick={() => setConfirmDeleteId(tpl.id)}
                    className="px-1.5 py-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border-l border-slate-100 transition shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Quick Clinical Macros (additive only) */}
      <div className="space-y-1.5 pt-2 border-t border-teal-200/70">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800">
            Quick Clinical Macros
          </span>
          <span className="text-[10px] text-slate-500">
            Appends without overwriting notes
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CLINICAL_MACROS.map((macro) => (
            <button
              key={macro.key}
              type="button"
              onClick={() => handleApplyMacro(macro)}
              className="inline-flex items-center px-2 py-0.5 rounded-lg bg-white hover:bg-teal-100 border border-slate-200 hover:border-teal-300 text-slate-700 hover:text-teal-900 text-[11px] font-semibold transition whitespace-nowrap"
            >
              <span>{macro.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Patient Allergy Alert (only if recorded) + Safety Reminder */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-teal-200/70">
        <div className="flex items-center space-x-1.5 text-[11px] text-slate-600">
          <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
          <span>Always verify drug doses &amp; patient allergies before signing.</span>
        </div>
        {showAllergyAlert && (
          <div className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-bold shrink-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Allergies: {patientAllergies}</span>
          </div>
        )}
      </div>
    </div>
  );
}
