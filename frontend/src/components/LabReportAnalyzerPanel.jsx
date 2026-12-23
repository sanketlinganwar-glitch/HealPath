import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  FileUp,
  FlaskConical,
  AlertTriangle,
  CheckCircle2,
  Stethoscope,
  Sparkles,
  Trash2,
  Languages,
  FileText,
  Clock,
  ShieldAlert,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  analyzeLabReport,
  getMyLabReports,
  deleteLabReport,
  showToast,
} from '../api/client';
import { useLanguage } from '../context/LanguageContext';
import { SAMPLE_LAB_PRESETS } from '../data/labPreviewPresets';

const MAX_SAFE_IMAGE_BYTES = 1.2 * 1024 * 1024; // Compress large camera images under 1.2 MB (backend cap 1.8 MB)

/**
 * Downscale large camera photos via an offscreen canvas so mobile uploads stay fast and under API limits.
 */
async function compressImageIfNeeded(file) {
  if (!file || !file.type?.startsWith('image/') || file.size <= MAX_SAFE_IMAGE_BYTES) {
    return file;
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = objectUrl;
    });
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85)
    );
    if (!blob) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function getStatusBadgeProps(status, t) {
  switch (status) {
    case 'critical':
      return {
        label: t('labCriticalBadge'),
        cls: 'bg-rose-600 text-white border-rose-700',
        rowCls: 'bg-rose-50/80',
      };
    case 'high':
      return {
        label: t('labHighBadge'),
        cls: 'bg-amber-100 text-amber-800 border-amber-300',
        rowCls: 'bg-amber-50/60',
      };
    case 'low':
      return {
        label: t('labLowBadge'),
        cls: 'bg-sky-100 text-sky-800 border-sky-300',
        rowCls: 'bg-sky-50/60',
      };
    default:
      return {
        label: t('labNormalBadge'),
        cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        rowCls: 'bg-white',
      };
  }
}

export function LabReportAnalyzerPanel({
  activeTokenId = null,
  onReportsUpdated = null,
  guestMode = false,
}) {
  const { lang: appLang, t } = useLanguage();
  const [summaryLang, setSummaryLang] = useState(
    appLang === 'hi' || appLang === 'mr' ? appLang : 'en'
  );
  const [reports, setReports] = useState(() =>
    guestMode ? SAMPLE_LAB_PRESETS.map((p) => p.previewReport) : []
  );
  const [selectedReportId, setSelectedReportId] = useState(() =>
    guestMode ? SAMPLE_LAB_PRESETS[0]?.previewReport?.id || null : null
  );
  const [loadingList, setLoadingList] = useState(!guestMode);
  const [loadError, setLoadError] = useState(null);

  const [reportTitle, setReportTitle] = useState(
    guestMode ? SAMPLE_LAB_PRESETS[0].title : ''
  );
  const [reportText, setReportText] = useState(
    guestMode ? SAMPLE_LAB_PRESETS[0].text : ''
  );
  const [selectedFile, setSelectedFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const fileInputRef = useRef(null);
  const onReportsUpdatedRef = useRef(onReportsUpdated);
  onReportsUpdatedRef.current = onReportsUpdated;

  useEffect(() => {
    if (!guestMode && !loadingList && onReportsUpdatedRef.current) {
      onReportsUpdatedRef.current(reports);
    }
  }, [reports, guestMode, loadingList]);

  useEffect(() => {
    if (appLang === 'hi' || appLang === 'mr' || appLang === 'en') {
      setSummaryLang(appLang);
    }
  }, [appLang]);

  const loadReports = async (preferNewest = false) => {
    if (guestMode) {
      const demos = SAMPLE_LAB_PRESETS.map((p) => p.previewReport);
      setReports(demos);
      setSelectedReportId((prev) => prev || demos[0]?.id || null);
      setLoadingList(false);
      setLoadError(null);
      return;
    }
    setLoadingList(true);
    setLoadError(null);
    try {
      const data = await getMyLabReports();
      const list = Array.isArray(data) ? data : [];
      setReports(list);
      if (list.length > 0 && (preferNewest || !selectedReportId || !list.some((r) => r.id === selectedReportId))) {
        setSelectedReportId(list[0].id);
      }
    } catch (err) {
      setLoadError(
        err?.response?.data?.detail ||
          'Unable to load your saved reports right now (server may be waking up).'
      );
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, [guestMode]);

  const runReportAnalysis = async ({ fileToUpload = selectedFile, text = reportText, title = reportTitle } = {}) => {
    if (guestMode) {
      const matched = SAMPLE_LAB_PRESETS.find((p) => p.title === title || p.text === text);
      if (matched && !fileToUpload) {
        setSelectedReportId(matched.previewReport.id);
        return;
      }
      showToast(
        'Sign in as a Patient (Google or Hospital Mobile OTP) to OCR-scan uploaded photos/PDFs & save reports to your Health Wallet.',
        'warning'
      );
      return;
    }
    if (!fileToUpload && (!text || text.trim().length < 5)) {
      showToast('Please upload a lab report file (JPG/PNG/PDF/TXT) or paste report values.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      if (title?.trim()) fd.append('report_title', title.trim());
      if (text?.trim()) fd.append('report_text', text.trim());
      fd.append('language', summaryLang);
      if (activeTokenId) fd.append('token_id', String(activeTokenId));

      if (fileToUpload) {
        const prepared = await compressImageIfNeeded(fileToUpload);
        fd.append('file', prepared);
      }

      const created = await analyzeLabReport(fd);
      setReports((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
      setSelectedReportId(created.id);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      showToast(
        created.flagged_for_doctor
          ? `Report analyzed: ${created.abnormal_count} out-of-range value(s) flagged for doctor review.`
          : 'Report analyzed: All extracted parameters are within normal reference limits!',
        created.flagged_for_doctor ? 'error' : 'success'
      );
    } catch (err) {
      // Handled globally by axios interceptor
    } finally {
      setSubmitting(false);
    }
  };

  const handleSampleClick = async (preset) => {
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setReportTitle(preset.title);
    setReportText(preset.text);
    if (guestMode) {
      setSelectedReportId(preset.previewReport.id);
      return;
    }
    await runReportAnalysis({
      fileToUpload: null,
      text: preset.text,
      title: preset.title,
    });
  };

  const handleDelete = async (reportId) => {
    if (guestMode) return;
    setDeletingId(reportId);
    try {
      await deleteLabReport(reportId);
      setReports((prev) => {
        const next = prev.filter((r) => r.id !== reportId);
        if (selectedReportId === reportId) {
          setSelectedReportId(next[0]?.id || null);
        }
        return next;
      });
      showToast('Lab report removed from your Health Wallet.', 'success');
    } catch (err) {
      // Global handler shows toast
    } finally {
      setDeletingId(null);
    }
  };

  const activeReport = reports.find((r) => r.id === selectedReportId) || reports[0] || null;

  const getLocalizedSummary = (rep) => {
    if (!rep) return '';
    if (summaryLang === 'hi') return rep.summary_hi || rep.summary_en;
    if (summaryLang === 'mr') return rep.summary_mr || rep.summary_en;
    return rep.summary_en;
  };

  const getLocalizedParamExplanation = (param) => {
    if (summaryLang === 'hi') return param.explanation_hi || param.explanation_en;
    if (summaryLang === 'mr') return param.explanation_mr || param.explanation_en;
    return param.explanation_en;
  };

  return (
    <div className="space-y-6">
      {/* Header + Upload & OCR Form */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start space-x-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-teal-600 to-cyan-700 text-white flex items-center justify-center shrink-0 shadow-sm">
              <FlaskConical className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 flex flex-wrap items-center gap-2">
                <span>{t('labAnalyzerTitle')}</span>
                <span className="whitespace-nowrap shrink-0 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                  OCR + EN / हिं / म
                </span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
                {t('labAnalyzerSubtitle')}
              </p>
            </div>
          </div>

          {/* Independent Language Toggle for Report Explanations */}
          <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-xl shrink-0 self-start sm:self-center">
            <Languages className="w-3.5 h-3.5 text-slate-500 ml-2 mr-1" />
            {[
              { code: 'en', label: 'EN' },
              { code: 'hi', label: 'हिंदी' },
              { code: 'mr', label: 'मराठी' },
            ].map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => setSummaryLang(item.code)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  summaryLang === item.code
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* One-Click Demo Presets */}
        <div className="flex flex-wrap items-center gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200/70">
          <span className="text-xs font-bold text-slate-600 flex items-center gap-1 mr-1">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            {t('labSampleHeading')}
          </span>
          {SAMPLE_LAB_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={submitting}
              onClick={() => handleSampleClick(preset)}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-teal-50 border border-slate-200 hover:border-teal-300 text-xs font-bold text-teal-800 transition shadow-sm disabled:opacity-50"
            >
              {summaryLang === 'hi' ? preset.labelHi : summaryLang === 'mr' ? preset.labelMr : preset.labelEn}
            </button>
          ))}
        </div>

        {/* Upload + Paste Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-3">
            <div>
              <label htmlFor="lab-report-title-input" className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1">
                {t('labReportTitleLabel')}
              </label>
              <input
                id="lab-report-title-input"
                type="text"
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                placeholder={t('labReportTitlePlaceholder')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-sm font-medium"
              />
            </div>

            <div>
              <span className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1">
                {t('labUploadLabel')}
              </span>
              <label htmlFor="lab-report-file-input" className="flex flex-col items-center justify-center border-2 border-dashed border-teal-300 hover:border-teal-500 bg-teal-50/40 hover:bg-teal-50/80 rounded-2xl p-5 cursor-pointer transition text-center">
                <FileUp className="w-7 h-7 text-teal-600 mb-2" />
                <span className="text-xs font-extrabold text-teal-900">
                  {selectedFile ? selectedFile.name : 'Click to select Photo / PDF / TXT report'}
                </span>
                <span className="text-[11px] text-slate-500 mt-1">
                  {t('labUploadHint')}
                </span>
                <input
                  id="lab-report-file-input"
                  ref={fileInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,image/*,application/pdf,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setSelectedFile(file);
                    if (file && !reportTitle) {
                      setReportTitle(file.name.replace(/\.[^.]+$/, ''));
                    }
                  }}
                />
              </label>

              {selectedFile && (
                <div className="mt-2 flex items-center justify-between px-3 py-2 bg-teal-50 border border-teal-200 rounded-xl text-xs">
                  <span className="font-semibold text-teal-900 truncate">
                    {selectedFile.name} ({Math.round(selectedFile.size / 1024)} KB)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="text-slate-500 hover:text-rose-600 p-0.5"
                    aria-label="Clear selected file"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col justify-between space-y-3">
            <div>
              <label htmlFor="lab-report-text-input" className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1">
                {t('labOrPasteLabel')}
              </label>
              <textarea
                id="lab-report-text-input"
                rows={5}
                value={reportText}
                onChange={(e) => setReportText(e.target.value)}
                placeholder={t('labPastePlaceholder')}
                className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-xs sm:text-sm font-mono bg-slate-50/70"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500 leading-snug">
                Supports Hemoglobin, WBC, Platelets, FBS/PPBS/HbA1c, Lipid Profile, Creatinine, Uric Acid, SGPT, Bilirubin & TSH.
              </p>
              {guestMode ? (
                <Link
                  to={`/login?next=${encodeURIComponent('/patient/dashboard?tab=reports')}`}
                  className="px-5 py-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-sm shadow-sm flex items-center justify-center space-x-2 transition shrink-0 touch-target"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>Sign In as Patient for Custom OCR</span>
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => runReportAnalysis()}
                  className="px-6 py-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-sm shadow-sm flex items-center justify-center space-x-2 transition shrink-0 disabled:opacity-60 touch-target"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t('labAnalyzingBtn')}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-amber-300" />
                      <span>{t('labAnalyzeBtn')}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Results & Report History */}
      {loadingList ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-slate-500 text-sm flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
          <span>Loading analyzed lab reports...</span>
        </div>
      ) : loadError ? (
        <div className="bg-amber-50 rounded-3xl border border-amber-200 p-6 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto" />
          <div className="space-y-1">
            <h3 className="font-bold text-amber-950 text-sm">Unable to load lab reports</h3>
            <p className="text-xs text-amber-800 max-w-md mx-auto">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => loadReports()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Loading Reports</span>
          </button>
        </div>
      ) : reports.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-2">
          <FlaskConical className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="font-bold text-slate-800">{t('labNoReportsTitle')}</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">{t('labNoReportsSub')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Rail: Saved Reports */}
          <div className="lg:col-span-4 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 px-1">
              {t('labHistoryHeading')} ({reports.length})
            </h3>
            <div className="space-y-2.5">
              {reports.map((rep) => {
                const isSelected = activeReport?.id === rep.id;
                return (
                  <div
                    key={rep.id}
                    onClick={() => setSelectedReportId(rep.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setSelectedReportId(rep.id);
                    }}
                    className={`p-4 rounded-2xl border cursor-pointer transition space-y-2 ${
                      isSelected
                        ? 'bg-teal-50/70 border-teal-500 shadow-sm'
                        : 'bg-white border-slate-200 hover:border-teal-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-extrabold text-sm text-slate-900 truncate">
                          {rep.report_title}
                        </p>
                        <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3" />
                          <span>{new Date(rep.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
                        </p>
                      </div>
                      {!guestMode && (
                        <button
                          type="button"
                          disabled={deletingId === rep.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(rep.id);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                          title={t('labDeleteBtn')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                      {rep.flagged_for_doctor ? (
                        <span className={`px-2 py-0.5 rounded-full flex items-center gap-1 ${
                          rep.overall_urgency === 'priority'
                            ? 'bg-rose-100 text-rose-800 border border-rose-200'
                            : 'bg-amber-100 text-amber-800 border border-amber-200'
                        }`}>
                          <AlertTriangle className="w-3 h-3" />
                          {rep.abnormal_count} Flagged
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          Normal
                        </span>
                      )}

                      {rep.reviewed_by_doctor_name && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
                          ✓ {rep.reviewed_by_doctor_name}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Panel: Selected Report Breakdown */}
          {activeReport && (
            <div className="lg:col-span-8 bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-sm space-y-5">
              {/* Top Meta & Review Status */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700">
                      {activeReport.report_type?.replace('_', ' ') || 'Lab Panel'}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      Engine: {activeReport.extraction_engine}
                    </span>
                  </div>
                  <h3 className="text-lg font-black text-slate-900 mt-1">
                    {activeReport.report_title}
                  </h3>
                </div>

                <div className="shrink-0">
                  {activeReport.reviewed_by_doctor_name ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      {t('labReviewedBadge')}: {activeReport.reviewed_by_doctor_name}
                    </span>
                  ) : activeReport.flagged_for_doctor ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-extrabold">
                      <ShieldAlert className="w-4 h-4 text-rose-600" />
                      {t('labPendingReviewBadge')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-extrabold">
                      <CheckCircle2 className="w-4 h-4 text-teal-600" />
                      {t('labNormalBadge')}
                    </span>
                  )}
                </div>
              </div>

              {/* Out-of-Range Doctor Alert Banner */}
              {activeReport.flagged_for_doctor && (
                <div className={`p-4 rounded-2xl border flex items-start gap-3 ${
                  activeReport.overall_urgency === 'priority'
                    ? 'bg-rose-50 border-rose-300 text-rose-950'
                    : 'bg-amber-50 border-amber-300 text-amber-950'
                }`}>
                  <AlertTriangle className={`w-5 h-5 shrink-0 mt-0.5 ${
                    activeReport.overall_urgency === 'priority' ? 'text-rose-600' : 'text-amber-600'
                  }`} />
                  <div className="text-xs space-y-1">
                    <p className="font-extrabold text-sm">
                      {t('labFlaggedBannerTitle')} ({activeReport.abnormal_count})
                    </p>
                    <p className="opacity-90">
                      <strong>{activeReport.abnormal_count}</strong> {t('labFlaggedBannerSub')}
                    </p>
                  </div>
                </div>
              )}

              {/* Doctor Clinical Note (when reviewed) */}
              {activeReport.doctor_notes && (
                <div className="p-4 rounded-2xl bg-blue-50/80 border border-blue-200 flex items-start gap-3">
                  <Stethoscope className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-blue-900">
                      {t('labDoctorNoteHeading')} • {activeReport.reviewed_by_doctor_name}
                    </p>
                    <p className="text-sm text-slate-800 font-medium">
                      {activeReport.doctor_notes}
                    </p>
                  </div>
                </div>
              )}

              {/* Simple Multilingual AI Summary */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-teal-50/80 to-cyan-50/50 border border-teal-200/80 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-teal-600" />
                    {t('labSimpleMeaningHeading')}
                  </span>
                  <span className="text-[11px] font-bold text-teal-700">
                    {summaryLang === 'hi' ? 'सरल हिंदी' : summaryLang === 'mr' ? 'सोपी मराठी' : 'Simple English'}
                  </span>
                </div>
                <p className="text-sm text-slate-800 leading-relaxed font-medium">
                  {getLocalizedSummary(activeReport)}
                </p>
              </div>

              {/* Extracted Parameter Table */}
              {activeReport.parameters?.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                        <th className="py-3 px-4">{t('labColTest')}</th>
                        <th className="py-3 px-4">{t('labColResult')}</th>
                        <th className="py-3 px-4">{t('labColRefRange')}</th>
                        <th className="py-3 px-4">{t('labColStatus')}</th>
                        <th className="py-3 px-4 min-w-[220px]">{t('labColSimpleMeaning')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                      {activeReport.parameters.map((param) => {
                        const badge = getStatusBadgeProps(param.status, t);
                        return (
                          <tr key={param.code} className={badge.rowCls}>
                            <td className="py-3 px-4 font-bold text-slate-900">
                              {param.name}
                            </td>
                            <td className="py-3 px-4 font-mono font-extrabold text-slate-900 whitespace-nowrap">
                              {param.display_value}{' '}
                              <span className="text-[11px] font-sans font-normal text-slate-500">
                                {param.unit}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                              {param.reference_range}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${badge.cls}`}>
                                {badge.label}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-700 leading-snug">
                              {getLocalizedParamExplanation(param)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Clinical Disclaimer */}
              <p className="text-[11px] text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200/70">
                {activeReport.disclaimer}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
