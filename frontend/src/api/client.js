import axios from 'axios';
import { FALLBACK_DEPARTMENTS, FALLBACK_DOCTORS, FALLBACK_DISPLAY } from '../data/staticHospitalData';

const API_BASE = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://healpath-2.onrender.com' : '');

const api = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 60000,
});

// Toast dispatch helper
export const showToast = (message, type = 'error') => {
  window.dispatchEvent(
    new CustomEvent('healpath-toast', { detail: { message, type } })
  );
};

// Request interceptor: Attach JWT bearer token from localStorage
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('healpath_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    if (config.data instanceof FormData && config.headers) {
      delete config.headers['Content-Type'];
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: Auto-retry on cold starts & Global error handling
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;
    if (config) {
      config.__retryCount = config.__retryCount || 0;
      const status = error.response?.status;
      const url = config.url || '';
      const isAuthOrWebhook = url.includes('/auth/') || url.includes('/webhook/');
      const isColdStartOrNetwork =
        !error.response ||
        error.code === 'ECONNABORTED' ||
        (!isAuthOrWebhook && [502, 503, 504].includes(status));

      if (isColdStartOrNetwork && config.__retryCount < 3) {
        config.__retryCount += 1;
        const delay = Math.min(1000 * Math.pow(2, config.__retryCount - 1), 4000);
        await new Promise((res) => setTimeout(res, delay));
        return api(config);
      }
    }

    const status = error.response ? error.response.status : null;
    const detail = error.response?.data?.detail || error.message || 'An unexpected error occurred';

    // Show toast for real user action errors, but suppress for background polling / fallback-backed public reads
    const isSilentEndpoint =
      error.config?.skipToast ||
      (status === 404 && error.config?.url?.includes('/lookup')) ||
      ['/api/departments', '/api/doctors', '/api/display', '/api/health'].some((p) => error.config?.url?.includes(p));

    if (!isSilentEndpoint) {
      if (status === 401 && error.config?.skipAuthRedirect) {
        // Unauthenticated public view handles 401 state inline
      } else if (status === 403) {
        showToast(detail || 'Access forbidden for your current role.', 'error');
      } else if (status === 429) {
        showToast(detail || 'Too many requests. Please wait before retrying.', 'warning');
      } else {
        showToast(detail, status >= 500 ? 'error' : 'warning');
      }
    }

    if (status === 401 && !error.config?.skipAuthRedirect && !error.config?.url?.includes('/auth/')) {
      localStorage.removeItem('healpath_token');
      localStorage.removeItem('healpath_user');
      if (!window.location.hash.includes('/login')) {
        window.location.hash = '#/login';
      }
    }

    return Promise.reject(error);
  }
);

// Resilient API Fetcher with exponential backoff for flaky or offline connections
export async function resilientFetch(fn, maxRetries = 2, delayMs = 1000) {
  let attempt = 0;
  while (attempt <= maxRetries) {
    try {
      return await fn();
    } catch (err) {
      attempt++;
      if (attempt > maxRetries || !navigator.onLine) {
        throw err;
      }
      await new Promise((res) => setTimeout(res, delayMs * Math.pow(2, attempt - 1)));
    }
  }
}

// --- Public Reference APIs (Resilient with SWR instant fallback) ---
export const getHealth = () => api.get('/api/health', { skipToast: true }).then(r => r.data).catch(() => ({ status: 'ok', fallback: true }));

export const getDepartments = async () => {
  try {
    const res = await api.get('/api/departments', { skipToast: true });
    if (Array.isArray(res.data) && res.data.length > 0) {
      localStorage.setItem('healpath_cached_departments', JSON.stringify(res.data));
      return res.data;
    }
  } catch (err) {
    console.warn('Backend sleeping or network error; loading cached departments:', err.message);
  }
  const cached = localStorage.getItem('healpath_cached_departments');
  if (cached) {
    try { return JSON.parse(cached); } catch {}
  }
  return FALLBACK_DEPARTMENTS;
};

export const getDoctors = async (deptId) => {
  try {
    const res = await api.get('/api/doctors', { params: { department_id: deptId }, skipToast: true });
    if (Array.isArray(res.data) && res.data.length > 0) {
      if (!deptId) {
        localStorage.setItem('healpath_cached_doctors', JSON.stringify(res.data));
      }
      return res.data;
    }
  } catch (err) {
    console.warn('Backend sleeping or network error; loading cached doctors:', err.message);
  }
  const cached = localStorage.getItem('healpath_cached_doctors');
  let docs = FALLBACK_DOCTORS;
  if (cached) {
    try { docs = JSON.parse(cached); } catch {}
  }
  if (deptId) {
    return docs.filter(d => d.department_id === Number(deptId));
  }
  return docs;
};

export const getDisplay = async (deptId) => {
  try {
    const res = await api.get('/api/display', { params: { department_id: deptId }, skipToast: true });
    if (res.data && res.data.departments) {
      return res.data;
    }
  } catch (err) {
    console.warn('Backend sleeping or network error; loading fallback display:', err.message);
  }
  return FALLBACK_DISPLAY;
};

// --- Auth APIs ---
export const login = (username, password) => api.post('/api/auth/login', { username, password }).then(r => r.data);
export const logoutStaff = (allSessions = false) =>
  api.post('/api/auth/logout', { all_sessions: allSessions }, { skipToast: true }).then(r => r.data);
export const changeStaffPassword = (currentPassword, newPassword) =>
  api.post('/api/auth/change-password', { current_password: currentPassword, new_password: newPassword }).then(r => r.data);
export const logoutPatient = (allSessions = false) =>
  api.post('/api/patient/auth/logout', { all_sessions: allSessions }, { skipToast: true }).then(r => r.data);
export const logoutAllPatientSessions = () =>
  api.post('/api/patient/auth/logout-all', {}, { skipToast: true }).then(r => r.data);

// --- Token & Patient APIs ---
export const saveTokenCapability = (tokenId, secureHash) => {
  if (!tokenId || !secureHash) return;
  try {
    sessionStorage.setItem(`healpath_token_secret_${tokenId}`, secureHash);
  } catch {
    // Ignore storage errors
  }
};

export const getStoredTokenCapability = (tokenId) => {
  if (!tokenId) return null;
  try {
    return sessionStorage.getItem(`healpath_token_secret_${tokenId}`);
  } catch {
    return null;
  }
};

export const createToken = (data) => api.post('/api/tokens', data).then(r => r.data);
export const getToken = (id, secureHash = null, config = {}) =>
  api.get(`/api/tokens/${id}`, {
    ...config,
    params: secureHash ? { ...(config.params || {}), secure: secureHash } : config.params,
  }).then(r => r.data);
export const getTokenBySecureHash = (hash) => api.get(`/api/tokens/secure/${hash}`).then(r => r.data);
export const lookupTokens = (phone) => api.get('/api/tokens/lookup', { params: { phone } }).then(r => r.data);
export const rescheduleToken = (id, delayMinutes) => api.post(`/api/tokens/${id}/reschedule`, { delay_minutes: delayMinutes }, { skipAuthRedirect: true }).then(r => r.data);
export const getTokenMessages = (id, secureHash = null) =>
  api.get(`/api/tokens/${id}/messages`, { params: secureHash ? { secure: secureHash } : {} }).then(r => r.data);

// --- Feature 1: Online Appointment Booking APIs ---
export const getAppointmentSlots = (doctorId, dateStr) => api.get('/api/appointments/slots', { params: { doctor_id: doctorId, date_str: dateStr } }).then(r => r.data);
export const holdAppointmentSlot = (data) => api.post('/api/appointments/slots/hold', data).then(r => r.data);
export const releaseAppointmentSlotHold = (holdToken) => api.post('/api/appointments/slots/release-hold', { hold_token: holdToken }, { skipToast: true }).then(r => r.data);
export const bookAppointment = (data) => api.post('/api/appointments/book', data).then(r => r.data);

// --- #28 Razorpay Online Payment Gateway & #16 Scheduler APIs ---
export const getPaymentConfig = () => api.get('/api/payments/config', { skipToast: true }).then(r => r.data);
export const createPaymentOrder = (data) => api.post('/api/payments/create-order', data).then(r => r.data);
export const verifyPayment = (data) => api.post('/api/payments/verify', data).then(r => r.data);
export const getSchedulerStatus = () => api.get('/api/admin/scheduler/status').then(r => r.data);
export const runSchedulerNow = () => api.post('/api/admin/scheduler/run').then(r => r.data);
export const getMyAppointments = (phone = null) => api.get('/api/appointments/my', { params: phone ? { phone } : {} }).then(r => r.data);
export const getAppointmentDetails = (id) => api.get(`/api/appointments/${id}`).then(r => r.data);
export const rescheduleAppointment = (id, newSlotTime, reason) => api.post(`/api/appointments/${id}/reschedule`, { new_slot_time: newSlotTime, reason }).then(r => r.data);
export const cancelAppointment = (id, reason) => api.post(`/api/appointments/${id}/cancel`, { reason }).then(r => r.data);
export const checkInAppointment = (id) => api.post(`/api/appointments/${id}/check-in`).then(r => r.data);
export const searchAppointments = (q) => api.get('/api/appointments/search', { params: { q } }).then(r => r.data);
export const verifyQrCheckIn = (payload) => api.post('/api/checkin/verify', payload, { skipToast: true }).then(r => r.data);

// --- Feature 4: Emergency Patient Priority APIs ---
export const flagEmergency = (tokenId, reason) => api.post(`/api/tokens/${tokenId}/emergency-flag`, { reason }).then(r => r.data);
export const verifyEmergency = (tokenIdOrPayload, actionOrUndefined, clinicalNotes) => {
  if (typeof tokenIdOrPayload === 'object' && tokenIdOrPayload !== null) {
    const { token_id, verified, action, clinical_notes } = tokenIdOrPayload;
    const finalAction = action || (verified ? 'verify_emergency' : 'downgrade_normal');
    const notes = clinical_notes || 'Clinically evaluated by attending physician.';
    return api.post(`/api/tokens/${token_id}/emergency-verify`, { action: finalAction, clinical_notes: notes }).then(r => r.data);
  }
  return api.post(`/api/tokens/${tokenIdOrPayload}/emergency-verify`, { action: actionOrUndefined, clinical_notes: clinicalNotes || 'Clinically evaluated by attending physician.' }).then(r => r.data);
};
export const verifyEmergencyToken = verifyEmergency;
export const getEmergencyAudit = (tokenId) => api.get(`/api/tokens/${tokenId}/emergency-audit`).then(r => r.data);

// --- Feature 10: Digital Prescription Management APIs ---
export const createPrescription = (data) => api.post('/api/prescriptions', data).then(r => r.data);
export const getPrescriptionForToken = (tokenId) => api.get(`/api/prescriptions/token/${tokenId}`).then(r => r.data);
export const getPrescriptionByToken = getPrescriptionForToken;
export const getPrescriptionById = (id) => api.get(`/api/prescriptions/${id}`).then(r => r.data);

// --- Feature 9: Patient Feedback and Ratings APIs ---
export const submitFeedback = (data) => api.post('/api/feedback', data).then(r => r.data);
export const getFeedbackSummary = (deptId) => api.get('/api/feedback/summary', { params: { department_id: deptId } }).then(r => r.data);

// --- Feature 7: Doctor Availability and Duty Roster APIs ---
export const updateDoctorRoster = (doctorIdOrPayload, dataOrUndefined) => {
  if (typeof doctorIdOrPayload === 'object' && doctorIdOrPayload !== null) {
    const { doctor_id, ...rest } = doctorIdOrPayload;
    return api.patch(`/api/doctors/${doctor_id}/roster`, rest).then(r => r.data);
  }
  return api.patch(`/api/doctors/${doctorIdOrPayload}/roster`, dataOrUndefined).then(r => r.data);
};
export const reassignDoctorQueue = (doctorId, targetDoctorId) => api.post(`/api/doctors/${doctorId}/reassign-queue`, null, { params: { target_doctor_id: targetDoctorId } }).then(r => r.data);

// --- Feature 5 & 2: Advanced Hospital Analytics & Notification Logs ---
export const getAdminAnalytics = (range = 'today') => api.get('/api/admin/analytics', { params: { range } }).then(r => r.data);
export const getNotificationLogs = () => api.get('/api/admin/notifications').then(r => r.data);
export const getAdminUsers = () => api.get('/api/admin/users').then(r => r.data);
export const deactivateStaffUser = (userId) => api.post(`/api/staff/users/${userId}/deactivate`).then(r => r.data);
export const activateStaffUser = (userId) => api.post(`/api/staff/users/${userId}/activate`).then(r => r.data);
export const revokeStaffSessions = (userId) => api.post(`/api/staff/users/${userId}/revoke-sessions`).then(r => r.data);

// --- Staff Core APIs ---
export const getQueue = (deptId) => api.get('/api/queue', { params: { department_id: deptId } }).then(r => r.data);
export const getStats = (deptId) => api.get('/api/stats', { params: { department_id: deptId } }).then(r => r.data);
export const getDoctorCurrent = (doctorId) => api.get(`/api/doctors/${doctorId}/current`).then(r => r.data);
export const callNext = (doctorId) => api.post(`/api/doctors/${doctorId}/call-next`).then(r => r.data);
export const completeToken = (id) => api.post(`/api/tokens/${id}/complete`).then(r => r.data);
export const skipToken = (id) => api.post(`/api/tokens/${id}/skip`).then(r => r.data);
export const requeueToken = (id) => api.post(`/api/tokens/${id}/requeue`).then(r => r.data);
export const updateTokenPriority = (id, priority) => api.patch(`/api/tokens/${id}/priority`, { priority }).then(r => r.data);
export const sendMessage = (tokenId, text) => api.post('/api/messages', { token_id: tokenId, text }).then(r => r.data);
export const getAppointments = (deptId) => api.get('/api/appointments', { params: { department_id: deptId } }).then(r => r.data);
export const getOTSchedule = () => api.get('/api/ot-schedule').then(r => r.data);
export const updateDoctorStatus = (doctorId, status) => api.patch(`/api/doctors/${doctorId}/status`, { status }).then(r => r.data);

// --- AI & Chat APIs ---
export const suggestDepartment = (symptoms) => api.post('/api/ai/suggest-department', { symptoms }).then(r => r.data);
export const triageSymptoms = (data) => api.post('/api/ai/triage', data).then(r => r.data);
export const resetConversation = (conversationId) => api.post('/api/ai/conversation/reset', { conversation_id: conversationId }).then(r => r.data);
export const chat = (message, language = 'en', tokenId = null, conversationId = null, secureHash = null) =>
  api.post('/api/chat', {
    message,
    language,
    token_id: tokenId,
    conversation_id: conversationId,
    ...(secureHash ? { secure_hash: secureHash } : {}),
  }).then(r => r.data);

// --- Stage 6: Predictive Queue Waiting Time APIs ---
export const getQueuePrediction = (tokenId, phone = null, secureHash = null) =>
  api.get(`/api/queue/prediction/${tokenId}`, { params: { phone, secure_hash: secureHash } }).then(r => r.data);
export const getDoctorPredictions = (doctorId) =>
  api.get(`/api/queue/doctor-predictions/${doctorId}`).then(r => r.data);
export const getDepartmentPredictions = (deptId) =>
  api.get(`/api/queue/department-predictions/${deptId}`).then(r => r.data);

// --- Demo APIs ---
export const demoReset = () => api.post('/api/demo/reset').then(r => r.data);
export const demoSimulate = (count = 5) => api.post('/api/demo/simulate', { count }).then(r => r.data);

// --- Stage 8: Patient Digital Health Wallet, OTP Auth & Prescription PDF APIs ---
export const requestPatientOtp = (phone, email = null) =>
  api.post('/api/patient/auth/otp/request', { phone, ...(email ? { email } : {}) }).then(r => r.data);
export const getPatientAuthConfig = () => api.get('/api/patient/auth/config').then(r => r.data);
export const patientGoogleLogin = (credential, phone = null) =>
  api.post('/api/patient/auth/google', { credential, ...(phone ? { phone } : {}) }).then(r => r.data);
export const verifyPatientOtp = (phone, otp, name = null) =>
  api.post('/api/patient/auth/otp/verify', { phone, otp, ...(name ? { name } : {}) }).then(r => r.data);
export const patientLogin = (phone, otp) => api.post('/api/patient/auth/login', { phone, otp }).then(r => r.data);
export const getPatientProfile = () => api.get('/api/patient/profile').then(r => r.data);
export const updatePatientProfile = (data) => api.put('/api/patient/profile', data).then(r => r.data);
export const getFamilyMembers = () => api.get('/api/patient/family').then(r => r.data);
export const createFamilyMember = (data) => api.post('/api/patient/family', data).then(r => r.data);
export const updateFamilyMember = (id, data) => api.put(`/api/patient/family/${id}`, data).then(r => r.data);
export const deleteFamilyMember = (id) => api.delete(`/api/patient/family/${id}`).then(r => r.data);
export const getPatientReminders = (includeInactive = true) =>
  api.get('/api/patient/reminders', { params: { include_inactive: includeInactive } }).then(r => r.data);
export const createMedicineReminder = (data) =>
  api.post('/api/patient/reminders', data).then(r => r.data);
export const createRemindersFromPrescription = (rxId) =>
  api.post(`/api/patient/reminders/from-prescription/${rxId}`).then(r => r.data);
export const updateMedicineReminder = (id, data) =>
  api.put(`/api/patient/reminders/${id}`, data).then(r => r.data);
export const markReminderTaken = (id, slot, date = null, taken = true) =>
  api.patch(`/api/patient/reminders/${id}/taken`, { slot, ...(date ? { date } : {}), taken }).then(r => r.data);
export const deleteMedicineReminder = (id) =>
  api.delete(`/api/patient/reminders/${id}`).then(r => r.data);
export const getPatientWallet = () => api.get('/api/patient/wallet').then(r => r.data);
export const getPatientTokens = () => api.get('/api/patient/tokens').then(r => r.data);
export const getPatientAppointments = () => api.get('/api/patient/appointments').then(r => r.data);
export const getMyPrescriptions = (phone = null) =>
  api.get('/api/prescriptions/patient/my', { params: phone ? { phone } : {} }).then(r => r.data);
export const getRxTemplates = (doctorId = null) =>
  api.get('/api/prescriptions/templates', { params: doctorId ? { doctor_id: doctorId } : {} }).then(r => r.data);
export const createRxTemplate = (data) =>
  api.post('/api/prescriptions/templates', data).then(r => r.data);
export const deleteRxTemplate = (id) =>
  api.delete(`/api/prescriptions/templates/${id}`).then(r => r.data);
export const downloadPrescriptionPdf = async (id, rxNumber = null) => {
  const response = await api.get(`/api/prescriptions/${id}/pdf`, { responseType: 'blob' });
  const blob = new Blob([response.data], { type: 'application/pdf' });
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = `HealPath_Prescription_${rxNumber || id}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => window.URL.revokeObjectURL(blobUrl), 15000);
};
export const downloadPrescriptionFhir = async (id, rxNumber = null) => {
  const response = await api.get(`/api/prescriptions/${id}/fhir`, { responseType: 'blob' });
  const blob = new Blob([response.data], { type: 'application/fhir+json' });
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = `HealPath_FHIR_Prescription_${rxNumber || id}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => window.URL.revokeObjectURL(blobUrl), 15000);
};
export const verifyPrescriptionToken = (token) => api.get(`/api/prescriptions/verify/${token}`).then(r => r.data);

// --- Digital Consent Forms & IPD Discharge Summary APIs ---
export const getConsentTemplates = () => api.get('/api/ipd-docs/consent-templates').then(r => r.data);
export const getMyConsents = () => api.get('/api/ipd-docs/consents/my').then(r => r.data);
export const signDigitalConsent = (data) => api.post('/api/ipd-docs/consents', data).then(r => r.data);
export const downloadConsentPdf = async (id, code = null) => {
  const response = await api.get(`/api/ipd-docs/consents/${id}/pdf`, { responseType: 'blob' });
  const blob = new Blob([response.data], { type: 'application/pdf' });
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = `HealPath_Consent_${code || id}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => window.URL.revokeObjectURL(blobUrl), 15000);
};
export const getMyDischargeSummaries = () => api.get('/api/ipd-docs/discharge-summaries/my').then(r => r.data);
export const downloadDischargeSummaryPdf = async (id, code = null) => {
  const response = await api.get(`/api/ipd-docs/discharge-summaries/${id}/pdf`, { responseType: 'blob' });
  const blob = new Blob([response.data], { type: 'application/pdf' });
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = `HealPath_Discharge_${code || id}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => window.URL.revokeObjectURL(blobUrl), 15000);
};

// --- Stage 9: Advanced Analytics & Omnichannel WhatsApp / Hardware Calling APIs ---
export const getDepartmentHeatmap = (params = {}) => api.get('/api/analytics/department-heatmap', { params }).then(r => r.data);
export const getConsultationVelocity = (params = {}) => api.get('/api/analytics/consultation-velocity', { params }).then(r => r.data);
export const getAnalyticsSummary = (range = 'today') => api.get('/api/analytics/summary', { params: { range } }).then(r => r.data);
export const getQueueSLADashboard = (params = {}) => api.get('/api/analytics/sla-dashboard', { params }).then(r => r.data);
export const downloadSLACsv = async (range = 'today', targetSlaMin = 15) => {
  const response = await api.get('/api/analytics/sla-export/csv', {
    params: { range, target_sla_min: targetSlaMin },
    responseType: 'blob',
  });
  const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `HealPath_SLA_Summary_${range}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => window.URL.revokeObjectURL(url), 15000);
};
export const downloadSLAPdf = async (range = 'today', targetSlaMin = 15) => {
  const response = await api.get('/api/analytics/sla-export/pdf', {
    params: { range, target_sla_min: targetSlaMin },
    responseType: 'blob',
  });
  const blob = new Blob([response.data], { type: 'application/pdf' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `HealPath_SLA_Summary_${range}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => window.URL.revokeObjectURL(url), 15000);
};
export const getNotificationStatus = () => api.get('/api/notifications/status').then(r => r.data);
export const optOutNotification = (phone, reason) => api.post('/api/notifications/opt-out', { phone, reason }).then(r => r.data);
export const optInNotification = (phone) => api.post('/api/notifications/opt-in', { phone }).then(r => r.data);
export const retryNotification = (id) => api.post(`/api/notifications/${id}/retry`).then(r => r.data);
export const getHardwareDevices = () => api.get('/api/hardware/devices').then(r => r.data);
export const getHardwareHistory = () => api.get('/api/hardware/events/history').then(r => r.data);
export const simulateHardwareCall = (data) => api.post('/api/hardware/simulate-call', data).then(r => r.data);
export const registerHardwareDevice = (data) => api.post('/api/hardware/devices/register', data).then(r => r.data);

// --- AI Medical Report Analyzer APIs ---
export const analyzeLabReport = (formData) =>
  api.post('/api/lab-reports/analyze', formData).then(r => r.data);
export const getMyLabReports = () =>
  api.get('/api/lab-reports/my').then(r => r.data);
export const getPatientLabReports = (patientId) =>
  api.get(`/api/lab-reports/patient/${patientId}`).then(r => r.data);
export const getFlaggedLabReports = (unreviewedOnly = true) =>
  api.get('/api/lab-reports/flagged', { params: { unreviewed_only: unreviewedOnly } }).then(r => r.data);
export const reviewLabReport = (reportId, doctorNotes) =>
  api.patch(`/api/lab-reports/${reportId}/review`, { doctor_notes: doctorNotes }).then(r => r.data);
export const deleteLabReport = (reportId) =>
  api.delete(`/api/lab-reports/${reportId}`).then(r => r.data);

// --- Revenue & Expenses (Hospital Billing, Fee Collection & Expenditure) APIs ---
export const getFinanceSummary = (params = {}) =>
  api.get('/api/finance/summary', { params }).then(r => r.data);
export const getBillingDeskSummary = () =>
  api.get('/api/finance/desk-summary').then(r => r.data);
export const getBillingInvoices = (params = {}) =>
  api.get('/api/finance/invoices', { params }).then(r => r.data);
export const createBillingInvoice = (data) =>
  api.post('/api/finance/invoices', data).then(r => r.data);
export const collectInvoicePayment = (invoiceId, data) =>
  api.patch(`/api/finance/invoices/${invoiceId}/pay`, data).then(r => r.data);
export const deleteBillingInvoice = (invoiceId) =>
  api.delete(`/api/finance/invoices/${invoiceId}`).then(r => r.data);
export const getMyBillingInvoices = () =>
  api.get('/api/finance/my-invoices').then(r => r.data);

export const getHospitalExpenses = (params = {}) =>
  api.get('/api/finance/expenses', { params }).then(r => r.data);
export const createHospitalExpense = (data) =>
  api.post('/api/finance/expenses', data).then(r => r.data);
export const updateHospitalExpenseStatus = (expenseId, status) =>
  api.patch(`/api/finance/expenses/${expenseId}/status`, { status }).then(r => r.data);
export const deleteHospitalExpense = (expenseId) =>
  api.delete(`/api/finance/expenses/${expenseId}`).then(r => r.data);
export const exportFinanceCsvBlob = (params = {}) =>
  api.get('/api/finance/export-csv', { params, responseType: 'blob' }).then(r => r.data);

// --- Unified Command Center Critical Alerts APIs ---
export const getCriticalAlerts = (params = {}) =>
  api.get('/api/alerts/critical', { params }).then(r => r.data);
export const acknowledgeCriticalAlert = (alertKey, note = '') =>
  api.post('/api/alerts/acknowledge', { alert_key: alertKey, note: note || undefined }).then(r => r.data);
export const resolveCriticalAlert = (alertKey, note = '') =>
  api.post('/api/alerts/resolve', { alert_key: alertKey, note: note || undefined }).then(r => r.data);
export const createCustomAlert = (data) =>
  api.post('/api/alerts/custom', data).then(r => r.data);

// --- Live Doctor Delay & OPD Status Broadcast APIs ---
export const fetchActiveBroadcasts = async ({ departmentId = null, doctorId = null, timeoutMs = 8000 } = {}) => {
  const qs = new URLSearchParams();
  if (departmentId) qs.set('department_id', String(departmentId));
  if (doctorId) qs.set('doctor_id', String(doctorId));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/api/broadcasts/active${suffix}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
};
export const getAllBroadcasts = (activeOnly = false) =>
  api.get('/api/broadcasts', { params: { active_only: activeOnly } }).then(r => r.data);
export const createBroadcast = (data) =>
  api.post('/api/broadcasts', data).then(r => r.data);
export const clearBroadcast = (id) =>
  api.patch(`/api/broadcasts/${id}/clear`).then(r => r.data);
export const deleteBroadcast = (id) =>
  api.delete(`/api/broadcasts/${id}`).then(r => r.data);

// --- IPD Bed & ICU Availability Tracker APIs ---
export const fetchHospitalBeds = async ({ wardType = null, floorLevel = null, timeoutMs = 8000 } = {}) => {
  const qs = new URLSearchParams();
  if (wardType) qs.set('ward_type', String(wardType));
  if (floorLevel !== null && floorLevel !== undefined && floorLevel !== '') {
    qs.set('floor_level', String(floorLevel));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/api/beds${suffix}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}`, status: res.status };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Request timed out' : 'Network unavailable' };
  } finally {
    clearTimeout(timer);
  }
};
export const updateHospitalWard = (wardId, data) =>
  api.patch(`/api/beds/${wardId}`, data).then(r => r.data);
export const performWardBedAction = (wardId, action, note = null) =>
  api.post(`/api/beds/${wardId}/action`, { action, ...(note !== null ? { note } : {}) }).then(r => r.data);

// --- Diagnostic Lab Test Booking APIs ---
export const fetchLabTests = async ({ category = null, q = null, timeoutMs = 8000 } = {}) => {
  const qs = new URLSearchParams();
  if (category) qs.set('category', String(category));
  if (q && q.trim()) qs.set('q', q.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/api/labs/tests${suffix}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    return { ok: true, data: Array.isArray(data) ? data : [] };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Request timed out' : 'Network unavailable' };
  } finally {
    clearTimeout(timer);
  }
};
export const createLabBooking = (data) =>
  api.post('/api/labs/bookings', data).then(r => r.data);
export const getMyLabBookings = () =>
  api.get('/api/labs/bookings/my').then(r => r.data);
export const cancelLabBooking = (id) =>
  api.patch(`/api/labs/bookings/${id}/cancel`).then(r => r.data);
export const getAllLabBookings = (params = {}) =>
  api.get('/api/labs/bookings', { params }).then(r => r.data);
export const updateLabBookingStatus = (id, status, notes = undefined) =>
  api.patch(`/api/labs/bookings/${id}/status`, { status, ...(notes !== undefined ? { notes } : {}) }).then(r => r.data);

// --- In-House Pharmacy Queue APIs ---
export const fetchPharmacyDisplay = async ({ timeoutMs = 8000 } = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/api/pharmacy/display`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return { ok: true, data: await res.json() };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Request timed out' : 'Network unavailable' };
  } finally {
    clearTimeout(timer);
  }
};
export const createPharmacyToken = (data) =>
  api.post('/api/pharmacy/tokens', data).then(r => r.data);
export const getMyPharmacyTokens = () =>
  api.get('/api/pharmacy/tokens/my').then(r => r.data);
export const getAllPharmacyTokens = (params = {}) =>
  api.get('/api/pharmacy/tokens', { params }).then(r => r.data);
export const updatePharmacyTokenStatus = (id, data) =>
  api.patch(`/api/pharmacy/tokens/${id}/status`, data).then(r => r.data);
export const cancelPharmacyToken = (id) =>
  api.patch(`/api/pharmacy/tokens/${id}/cancel`).then(r => r.data);

// --- Insurance / TPA Pre-Authorization APIs ---
export const submitInsurancePreAuth = (data) =>
  api.post('/api/insurance/preauth', data).then(r => r.data);
export const getMyInsurancePreAuths = () =>
  api.get('/api/insurance/preauth/my').then(r => r.data);
export const getAllInsurancePreAuths = (params = {}) =>
  api.get('/api/insurance/preauth', { params }).then(r => r.data);
export const reviewInsurancePreAuth = (id, data) =>
  api.patch(`/api/insurance/preauth/${id}/review`, data).then(r => r.data);
export const cancelInsurancePreAuth = (id) =>
  api.patch(`/api/insurance/preauth/${id}/cancel`).then(r => r.data);

// --- Smart Ambulance Dispatch APIs ---
export const fetchAmbulanceFleet = async ({ timeoutMs = 8000 } = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/api/ambulance/fleet`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    return { ok: true, data: Array.isArray(data) ? data : [] };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Request timed out' : 'Network unavailable' };
  } finally {
    clearTimeout(timer);
  }
};
export const requestAmbulanceDispatch = (data) =>
  api.post('/api/ambulance/requests', data).then(r => r.data);
export const trackAmbulanceDispatch = async (dispatchCode, token, timeoutMs = 8000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const qs = new URLSearchParams({ token: String(token || '') });
    const res = await fetch(`${API_BASE}/api/ambulance/track/${encodeURIComponent(dispatchCode)}?${qs}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, error: res.status === 404 ? 'Invalid dispatch code or tracking token.' : `HTTP ${res.status}` };
    return { ok: true, data: await res.json() };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Request timed out' : 'Network unavailable' };
  } finally {
    clearTimeout(timer);
  }
};
export const getAllAmbulanceRequests = (params = {}) =>
  api.get('/api/ambulance/requests', { params }).then(r => r.data);
export const updateAmbulanceDispatch = (id, data) =>
  api.patch(`/api/ambulance/requests/${id}/dispatch`, data).then(r => r.data);
export const updateAmbulanceUnitStatus = (id, status) =>
  api.patch(`/api/ambulance/fleet/${id}`, { status }).then(r => r.data);

export default api;
