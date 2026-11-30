import React, { useLayoutEffect } from 'react';
import { HashRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { ToastContainer } from './components/Toast';
import { AIHealthAssistant } from './components/AIHealthAssistant';

import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { PatientRegisterPage } from './pages/PatientRegisterPage';
import { PatientTrackPage } from './pages/PatientTrackPage';
import { PatientLookupPage } from './pages/PatientLookupPage';
import { ReceptionDashboard } from './pages/ReceptionDashboard';
import { DoctorConsole } from './pages/DoctorConsole';
import { AdminDashboard } from './pages/AdminDashboard';
import { DisplayBoard } from './pages/DisplayBoard';
import { DoctorsInfoPage } from './pages/DoctorsInfoPage';
import { DemoControlsPage } from './pages/DemoControlsPage';
import { AppointmentBookingPage } from './pages/AppointmentBookingPage';
import { VoiceAssistantPage } from './pages/VoiceAssistantPage';
import { PatientDashboard } from './pages/PatientDashboard';
import { PrescriptionVerificationPage } from './pages/PrescriptionVerificationPage';
import { QRCheckInPage } from './pages/QRCheckInPage';

// Protected Route by Role
function ProtectedRoute({ children, allowedRoles }) {
  const { user, isAuthenticated } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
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
