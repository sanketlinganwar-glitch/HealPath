import React, { Suspense, lazy, useLayoutEffect } from 'react';
import { HashRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { ToastContainer } from './components/Toast';
import { AIHealthAssistant } from './components/AIHealthAssistant';
import { LandingPage } from './pages/LandingPage';

/** Lazily load secondary route modules from named exports to keep initial homepage JS small. */
const lazyPage = (loader, exportName) =>
  lazy(() => loader().then((mod) => ({ default: mod[exportName] })));

const LoginPage = lazyPage(() => import('./pages/LoginPage'), 'LoginPage');
const PatientRegisterPage = lazyPage(() => import('./pages/PatientRegisterPage'), 'PatientRegisterPage');
const PatientTrackPage = lazyPage(() => import('./pages/PatientTrackPage'), 'PatientTrackPage');
const PatientLookupPage = lazyPage(() => import('./pages/PatientLookupPage'), 'PatientLookupPage');
const ReceptionDashboard = lazyPage(() => import('./pages/ReceptionDashboard'), 'ReceptionDashboard');
const DoctorConsole = lazyPage(() => import('./pages/DoctorConsole'), 'DoctorConsole');
const AdminDashboard = lazyPage(() => import('./pages/AdminDashboard'), 'AdminDashboard');
const DisplayBoard = lazyPage(() => import('./pages/DisplayBoard'), 'DisplayBoard');
const DoctorsInfoPage = lazyPage(() => import('./pages/DoctorsInfoPage'), 'DoctorsInfoPage');
const DemoControlsPage = lazyPage(() => import('./pages/DemoControlsPage'), 'DemoControlsPage');
const AppointmentBookingPage = lazyPage(() => import('./pages/AppointmentBookingPage'), 'AppointmentBookingPage');
const VoiceAssistantPage = lazyPage(() => import('./pages/VoiceAssistantPage'), 'VoiceAssistantPage');
const PatientDashboard = lazyPage(() => import('./pages/PatientDashboard'), 'PatientDashboard');
const PrescriptionVerificationPage = lazyPage(
  () => import('./pages/PrescriptionVerificationPage'),
  'PrescriptionVerificationPage'
);
const QRCheckInPage = lazyPage(() => import('./pages/QRCheckInPage'), 'QRCheckInPage');

function RouteFallback() {
  return (
    <div className="min-h-[55vh] flex flex-col items-center justify-center px-4 text-center space-y-3">
      <div className="w-10 h-10 border-4 border-[#007C9E] border-t-transparent rounded-full animate-spin" />
      <p className="text-xs font-semibold text-slate-500 tracking-wide">Loading clinical portal...</p>
    </div>
  );
}

// Protected Route by Role
function ProtectedRoute({ children, allowedRoles }) {
  const { user, isAuthenticated } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    const nextUrl = encodeURIComponent(`${location.pathname}${location.search || ''}`);
    const isStaffOnly = allowedRoles && !allowedRoles.includes('patient');
    const loginPath = isStaffOnly
      ? `/login?tab=staff&next=${nextUrl}`
      : `/login?next=${nextUrl}`;
    return <Navigate to={loginPath} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user?.role)) {
    if (user?.role === 'doctor') return <Navigate to="/doctor" replace />;
    if (user?.role === 'receptionist') return <Navigate to="/reception" replace />;
    if (user?.role === 'admin') return <Navigate to="/admin" replace />;
    if (user?.role === 'patient') return <Navigate to="/patient/dashboard" replace />;
    return <Navigate to="/" replace />;
  }

  return children;
}

// Layout wrapper to conditionally show/hide Navbar and Footer (e.g. for TV Display Board)
function AppLayout() {
  const location = useLocation();
  const isDisplayBoard = location.pathname.startsWith('/display');
  const isPatientTrack = location.pathname.startsWith('/patient/track');
  const isVoicePage = location.pathname.startsWith('/voice');

  return (
    <div className="min-h-screen flex flex-col bg-[#F7FAFC] text-[#1E2B2E]">
      {!isDisplayBoard && <Navbar />}
      
      <main className="flex-1">
        <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* Public Pages */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/voice" element={<VoiceAssistantPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/patient" element={<PatientRegisterPage />} />
          <Route
            path="/patient/dashboard"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <PatientDashboard />
              </ProtectedRoute>
            }
          />
          <Route path="/verify-rx/:token" element={<PrescriptionVerificationPage />} />
          <Route path="/book-appointment" element={<AppointmentBookingPage />} />
          <Route path="/checkin" element={<QRCheckInPage />} />
          <Route path="/patient/track/:id" element={<PatientTrackPage />} />
          <Route path="/patient/lookup" element={<PatientLookupPage />} />
          <Route path="/display" element={<DisplayBoard />} />
          <Route path="/doctors-info" element={<DoctorsInfoPage />} />
          <Route
            path="/demo"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <DemoControlsPage />
              </ProtectedRoute>
            }
          />

          {/* Protected Staff Pages */}
          <Route
            path="/reception"
            element={
              <ProtectedRoute allowedRoles={['receptionist', 'admin']}>
                <ReceptionDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/doctor"
            element={
              <ProtectedRoute allowedRoles={['doctor', 'admin']}>
                <DoctorConsole />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminDashboard />
              </ProtectedRoute>
            }
          />

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </main>

      {!isDisplayBoard && <Footer />}
      {!isDisplayBoard && !isPatientTrack && !isVoicePage && <AIHealthAssistant />}
      <ToastContainer />
    </div>
  );
}

function ScrollToTop() {
  const { pathname, search } = useLocation();

  useLayoutEffect(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    } catch {
      window.scrollTo(0, 0);
    }
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [pathname, search]);

  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <LanguageProvider>
        <HashRouter>
          <ScrollToTop />
          <AppLayout />
        </HashRouter>
      </LanguageProvider>
    </AuthProvider>
  );
}
