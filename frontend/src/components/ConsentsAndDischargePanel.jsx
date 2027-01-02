import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCheck2,
  FileText,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  downloadConsentPdf,
  downloadDischargeSummaryPdf,
  getConsentTemplates,
  getMyConsents,
  getMyDischargeSummaries,
  signDigitalConsent,
  showToast,
} from '../api/client';

export function ConsentsAndDischargePanel({ patientName = '' }) {
  const [templates, setTemplates] = useState([]);
  const [consents, setConsents] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [loading, setLoading] = useState(true);

  // Signing form state
  const [selectedType, setSelectedType] = useState('admission');
  const [procedureOrWard, setProcedureOrWard] = useState('');
  const [checkedKeys, setCheckedKeys] = useState({});
  const [signerName, setSignerName] = useState(patientName || '');
  const [signerRelation, setSignerRelation] = useState('self');
  const [witnessName, setWitnessName] = useState('');
  const [signatureText, setSignatureText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [tpls, myConsents, mySummaries] = await Promise.all([
        getConsentTemplates().catch(() => []),
        getMyConsents().catch(() => []),
        getMyDischargeSummaries().catch(() => []),
      ]);
      setTemplates(Array.isArray(tpls) ? tpls : []);
      setConsents(Array.isArray(myConsents) ? myConsents : []);
      setSummaries(Array.isArray(mySummaries) ? mySummaries : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (patientName && !signerName) {
      setSignerName(patientName);
    }
  }, [patientName, signerName]);

  const activeTemplate = templates.find((t) => t.consent_type === selectedType) || templates[0] || null;
  const requiredKeys = (activeTemplate?.items || []).map((i) => i.key);
  const allChecked = requiredKeys.length > 0 && requiredKeys.every((k) => Boolean(checkedKeys[k]));

  const switchTemplate = (typeKey) => {
    setSelectedType(typeKey);
    setCheckedKeys({});
  };

  const toggleItem = (key) => {
    setCheckedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSignSubmit = async (e) => {
    e.preventDefault();
    if (!activeTemplate || !allChecked) {
      showToast('Please tick every consent checklist item before signing.', 'error');
      return;
    }
    if (!signerName.trim() || !signatureText.trim()) {
      showToast('Enter signer full name and typed electronic signature.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const created = await signDigitalConsent({
        consent_type: activeTemplate.consent_type,
        procedure_or_ward: procedureOrWard.trim() || undefined,
        accepted_keys: requiredKeys,
        signer_name: signerName.trim(),
        signer_relation: signerRelation,
        witness_name: witnessName.trim() || undefined,
        signature_text: signatureText.trim(),
      });
      setConsents((prev) => [created, ...prev]);
      setCheckedKeys({});
      setProcedureOrWard('');
      setWitnessName('');
      setSignatureText('');
      showToast(`Consent signed (${created.consent_code}).`, 'success');
    } catch (err) {
      showToast(err?.response?.data?.detail || 'Could not submit digital consent.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConsentPdf = async (c) => {
    try {
      await downloadConsentPdf(c.id, c.consent_code);
      showToast('Consent certificate PDF downloaded.', 'success');
    } catch (err) {
      showToast(err?.response?.data?.detail || 'Unable to download consent PDF.', 'error');
    }
  };

  const handleSummaryPdf = async (s) => {
    try {
      await downloadDischargeSummaryPdf(s.id, s.summary_code);
      showToast('IPD Discharge Summary PDF downloaded.', 'success');
    } catch (err) {
      showToast(err?.response?.data?.detail || 'Unable to download discharge summary PDF.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm text-slate-500">
        Loading digital consents &amp; IPD discharge records...
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* === 1. IPD DISCHARGE SUMMARIES === */}
      <section className="bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-[#062330] flex items-center gap-2">
              <FileText className="w-5 h-5 text-[#006B88]" />
              <span>IPD Discharge Summaries ({summaries.length})</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Clinician-signed inpatient summaries with diagnosis, hospital course, medications, red flags, and follow-up plan.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EBF6F9] text-[#005B75] border border-[#BFDDE6] text-[11px] font-bold self-start">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>A4 PDF Ready</span>
          </span>
        </div>

        {summaries.length === 0 ? (
          <div className="rounded-2xl bg-slate-50 border border-dashed border-slate-300 p-8 text-center space-y-1.5">
            <p className="text-sm font-bold text-[#062330]">No IPD Discharge Summaries Issued Yet</p>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              Completed inpatient admissions appear here automatically with a downloadable structured PDF once signed by your attending doctor.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {summaries.map((s) => (
              <div
                key={s.id}
                className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black px-2.5 py-0.5 rounded-lg bg-[#062330] text-white">
                        {s.summary_code}
                      </span>
                      <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                        {s.discharge_status}
                      </span>
                      {s.ward_name && (
                        <span className="text-xs text-slate-600 font-semibold">{s.ward_name}</span>
                      )}
                    </div>
                    <h4 className="text-sm sm:text-base font-extrabold text-[#062330]">{s.final_diagnosis}</h4>
                    <p className="text-xs text-slate-600">
                      Admitted: <strong>{s.admission_date}</strong> &bull; Discharged: <strong>{s.discharge_date}</strong>
                      {s.doctor_name ? ` • ${s.doctor_name}` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSummaryPdf(s)}
                    className="px-4 py-2 rounded-xl bg-[#006B88] hover:bg-[#005268] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Summary PDF</span>
                  </button>
                </div>

                {s.warning_signs && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span><strong>Emergency Red Flags:</strong> {s.warning_signs}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-slate-600 pt-1">
                  <span>Medicines: <strong>{s.discharge_medicines?.length || 0}</strong></span>
                  {s.follow_up_date && (
                    <span>Follow-Up: <strong className="text-[#005B75]">{s.follow_up_date}</strong></span>
                  )}
                  <span className="font-mono text-slate-500">
                    SHA-256: {String(s.signature_hash || '').slice(0, 14)}&hellip;
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* === 2. DIGITAL ADMISSION / OT / DPDP CONSENT CHECKLIST === */}
      <section className="bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-8 shadow-sm space-y-6">
        <div className="space-y-1">
          <h3 className="text-base sm:text-lg font-extrabold text-[#062330] flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-[#006B88]" />
            <span>Digital Admission, OT &amp; DPDP Consent Forms</span>
          </h3>
          <p className="text-xs text-slate-600">
            Review and sign informed-consent checklists electronically. Stored with a SHA-256 integrity digest (not Aadhaar eSign).
          </p>
        </div>

        {/* Template Picker */}
        <div className="flex flex-wrap gap-2">
          {templates.map((tpl) => (
            <button
              key={tpl.consent_type}
              type="button"
              onClick={() => switchTemplate(tpl.consent_type)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                selectedType === tpl.consent_type
                  ? 'bg-[#062330] border-[#062330] text-white shadow-sm'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-[#EBF6F9]'
              }`}
            >
              {tpl.title.replace(' Consent', '').replace(' Informed', '')}
            </button>
          ))}
        </div>

        {activeTemplate && (
          <form onSubmit={handleSignSubmit} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 sm:p-6 space-y-5">
            <div>
              <h4 className="text-sm font-extrabold text-[#062330]">{activeTemplate.title}</h4>
              <p className="text-xs text-slate-600 mt-0.5">{activeTemplate.description}</p>
            </div>

            <div className="space-y-2.5">
              {activeTemplate.items.map((item) => (
                <label
                  key={item.key}
                  className="flex items-start gap-3 p-3 rounded-xl bg-white border border-slate-200 hover:border-[#006B88] cursor-pointer text-xs text-slate-800"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(checkedKeys[item.key])}
                    onChange={() => toggleItem(item.key)}
                    className="mt-0.5 w-4 h-4 accent-[#006B88] shrink-0"
                  />
                  <span className="leading-relaxed">{item.label}</span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="consent-procedure" className="text-xs font-bold text-slate-700">
                  Procedure / Ward (Optional)
                </label>
                <input
                  id="consent-procedure"
                  type="text"
                  value={procedureOrWard}
                  onChange={(e) => setProcedureOrWard(e.target.value)}
                  placeholder="e.g. General Ward A / OT-2 Laparoscopy"
                  className="w-full mt-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#006B88]"
                />
              </div>

              <div>
                <label htmlFor="consent-relation" className="text-xs font-bold text-slate-700">
                  Signer Relation
                </label>
                <select
                  id="consent-relation"
                  value={signerRelation}
                  onChange={(e) => setSignerRelation(e.target.value)}
                  className="w-full mt-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#006B88]"
                >
                  <option value="self">Self (Patient)</option>
                  <option value="spouse">Spouse</option>
                  <option value="parent">Parent</option>
                  <option value="child">Adult Child</option>
                  <option value="legal_guardian">Legal Guardian</option>
                </select>
              </div>

              <div>
                <label htmlFor="consent-signer" className="text-xs font-bold text-slate-700">
                  Signer Full Name <span className="text-rose-700">*</span>
                </label>
                <input
                  id="consent-signer"
                  type="text"
                  required
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Full name as per hospital ID"
                  className="w-full mt-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#006B88]"
                />
              </div>

              <div>
                <label htmlFor="consent-witness" className="text-xs font-bold text-slate-700">
                  Witness Name (Optional)
                </label>
                <input
                  id="consent-witness"
                  type="text"
                  value={witnessName}
                  onChange={(e) => setWitnessName(e.target.value)}
                  placeholder="Attending relative or staff witness"
                  className="w-full mt-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#006B88]"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="consent-signature" className="text-xs font-bold text-slate-700">
                  Typed Electronic Signature <span className="text-rose-700">*</span>
                </label>
                <input
                  id="consent-signature"
                  type="text"
                  required
                  value={signatureText}
                  onChange={(e) => setSignatureText(e.target.value)}
                  placeholder="Type your full name to electronically sign"
                  className="w-full mt-1 px-3 py-2 text-sm font-serif italic bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#006B88]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-slate-600">
                {allChecked ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    All {requiredKeys.length} checklist items acknowledged
                  </span>
                ) : (
                  `Tick all ${requiredKeys.length} items above to enable signing`
                )}
              </span>
              <button
                type="submit"
                disabled={!allChecked || submitting}
                className="px-5 py-2.5 rounded-xl bg-[#062330] hover:bg-[#0D384B] disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
              >
                <FileCheck2 className="w-4 h-4" />
                <span>{submitting ? 'Signing...' : 'Sign & Save Consent'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Signed Consents History */}
        <div className="space-y-3 pt-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Signed Consent Certificates ({consents.length})
          </h4>
          {consents.length === 0 ? (
            <p className="text-xs text-slate-500">No digital consent certificates signed yet.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {consents.map((c) => (
                <div
                  key={c.id}
                  className="rounded-2xl border border-slate-200 p-4 bg-white flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[#EBF6F9] text-[#062330]">
                        {c.consent_code}
                      </span>
                      <span className="text-[10px] font-bold uppercase text-emerald-700">Signed</span>
                    </div>
                    <p className="text-sm font-bold text-[#062330]">{c.consent_label}</p>
                    {c.procedure_or_ward && (
                      <p className="text-xs text-slate-600">{c.procedure_or_ward}</p>
                    )}
                    <p className="text-[11px] text-slate-500">
                      By {c.signer_name} ({String(c.signer_relation).replace('_', ' ')}) &bull; {String(c.signed_at).slice(0, 10)}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <span className="font-mono text-[10px] text-slate-500">
                      {String(c.content_sha256 || '').slice(0, 12)}&hellip;
                    </span>
                    <button
                      type="button"
                      onClick={() => handleConsentPdf(c)}
                      className="px-3 py-1.5 rounded-lg bg-[#006B88] hover:bg-[#005268] text-white text-[11px] font-bold inline-flex items-center gap-1 transition"
                    >
                      <Download className="w-3 h-3" />
                      <span>PDF</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
