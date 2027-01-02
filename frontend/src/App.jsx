import React, { Suspense, lazy, useEffect, useLayoutEffect, useState } from 'react';
import { HashRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { OPDBroadcastBanner } from './components/OPDBroadcastBanner';
import { ToastContainer } from './components/Toast';
import { AIOrbLogo } from './components/AIOrbLogo';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { PWAUpdateBanner } from './components/PWAUpdateBanner';
import { MobileQuickBar } from './components/MobileQuickBar';
import { LandingPage } from './pages/LandingPage';

/** Lazily load secondary route modules from named exports to keep initial homepage JS small. */
const lazyPage = (loader, exportName) =>
  lazy(() => loader().then((mod) => ({ default: mod[exportName] })));

const AIHealthAssistant = lazyPage(() => import('./components/AIHealthAssistant'), 'AIHealthAssistant');

const LoginPage = lazyPage(() => import('./pages/LoginPage'), 'LoginPage');
const PatientRegisterPage = lazyPage(() => import('./pages/PatientRegisterPage'), 'PatientRegisterPage');
const PatientTrackPage = lazyPage(() => import('./pages/PatientTrackPage'), 'PatientTrackPage');
const PatientLookupPage = lazyPage(() => import('./pages/PatientLookupPage'), 'PatientLookupPage');
const ReceptionDashboard = lazyPage(() => import('./pages/ReceptionDashboard'), 'ReceptionDashboard');
const DoctorConsole = lazyPage(() => import('./pages/DoctorConsole'), 'DoctorConsole');
const AdminDashboard = lazyPage(() => import('./pages/AdminDashboard'), 'AdminDashboard');
const DisplayBoard = lazyPage(() => import('./pages/DisplayBoard'), 'DisplayBoard');
const NordicQueueTV = lazyPage(() => import('./pages/NordicQueueTV'), 'NordicQueueTV');
const NordicHomePage = lazyPage(() => import('./pages/NordicHomePage'), 'NordicHomePage');
const SymptomTriagePage = lazyPage(() => import('./pages/SymptomTriagePage'), 'SymptomTriagePage');
const LabAnalyzerPage = lazyPage(() => import('./pages/LabAnalyzerPage'), 'LabAnalyzerPage');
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
const AboutHospitalPage = lazyPage(() => import('./pages/AboutHospitalPage'), 'AboutHospitalPage');
const ServicesInfoPage = lazyPage(() => import('./pages/ServicesInfoPage'), 'ServicesInfoPage');
const FloorMapPage = lazyPage(() => import('./pages/FloorMapPage'), 'FloorMapPage');
const BedAvailabilityPage = lazyPage(() => import('./pages/BedAvailabilityPage'), 'BedAvailabilityPage');
const LabBookingPage = lazyPage(() => import('./pages/LabBookingPage'), 'LabBookingPage');
const PharmacyQueuePage = lazyPage(() => import('./pages/PharmacyQueuePage'), 'PharmacyQueuePage');
const InsurancePreAuthPage = lazyPage(() => import('./pages/InsurancePreAuthPage'), 'InsurancePreAuthPage');
const AmbulanceDispatchPage = lazyPage(() => import('./pages/AmbulanceDispatchPage'), 'AmbulanceDispatchPage');
const ContactPage = lazyPage(() => import('./pages/ContactPage'), 'ContactPage');
const LegalInfoPage = lazyPage(() => import('./pages/LegalInfoPage'), 'LegalInfoPage');

function RouteFallback() {
  return (
    <div className="min-h-[55vh] flex flex-col items-center justify-center px-4 text-center space-y-3">
      <div className="w-10 h-10 border-4 border-[#007C9E] border-t-transparent rounded-full animate-spin" />
      <p className="text-xs font-semibold text-slate-500 tracking-wide">Loading clinical portal...</p>
    </div>
  );
}

class RouteErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error) {
    console.error('Route rendering error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto my-14 p-6 bg-white rounded-3xl border border-rose-200 shadow-sm text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center font-black text-xl border border-rose-200">
            !
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-black text-slate-900">Unable to load this screen cleanly</h2>
            <p className="text-xs text-slate-500">
              {this.state.errorMessage || 'A temporary connection or view error occurred.'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                window.location.reload();
              }}
              className="px-4 py-2 rounded-xl bg-[#007C9E] hover:bg-[#00637E] text-white text-xs font-extrabold transition"
            >
              Reload Screen
            </button>
            <a
              href="#/"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
            >
              Back to Home
            </a>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Protected Route by Role
function ProtectedRoute({ children, allowedRoles }) {
  const { user, isAuthenticated } = useAuth();
  const location = useLocation();
  const nextUrl = encodeURIComponent(`${location.pathname}${location.search || ''}`);
  const isStaffOnly = allowedRoles && !allowedRoles.includes('patient');

  if (!isAuthenticated) {
    const loginPath = isStaffOnly
      ? `/login?tab=staff&next=${nextUrl}`
      : `/login?next=${nextUrl}`;
    return <Navigate to={loginPath} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user?.role)) {
    const required = encodeURIComponent(allowedRoles.join(','));
    const switchPath = isStaffOnly
      ? `/login?tab=staff&switch=1&required=${required}&next=${nextUrl}`
      : `/login?switch=1&required=${required}&next=${nextUrl}`;
    return <Navigate to={switchPath} replace />;
  }

  return children;
}

function AIOrbLauncher({ onClick, loading = false, offsetForMobileBar = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`fixed right-4 lg:right-5 z-40 group inline-flex items-center justify-center rounded-full focus:outline-none focus:ring-2 focus:ring-[#007C9E] focus:ring-offset-2 transition-[bottom] duration-200 ${
        offsetForMobileBar
          ? 'bottom-[78px] lg:bottom-5 [@media(max-height:680px)]:lg:bottom-2.5'
          : 'bottom-4 lg:bottom-5 [@media(max-height:680px)]:bottom-2.5 [@media(max-height:680px)]:right-3'
      }`}
      aria-label="Open AI Health Assistant"
      title="AI Health Assistant"
    >
      <span className="relative inline-flex items-center justify-center scale-[0.86] sm:scale-100 origin-bottom-right transition-transform duration-200 group-hover:scale-105 group-active:scale-95">
        <AIOrbLogo size={56} isActive={loading} />
      </span>
    </button>
  );
}

const BASE_TITLE = 'HealPath | Sanjeevan Multispecialty Hospital — Yavatmal';
const ROUTE_META = {
  '/': {
    title: 'HealPath | Sanjeevan Multispecialty Hospital — Smart OPD & Clinical Portal',
    desc: 'Book OPD appointments, track live queue tokens, verify prescriptions, and access 24/7 emergency care at Sanjeevan Multispecialty Hospital, Yavatmal.',
  },
  '/doctors-info': {
    title: `Find a Specialist Doctor | ${BASE_TITLE}`,
    desc: 'Browse verified doctors, specialties, consultation rooms, and live OPD duty status at Sanjeevan Multispecialty Hospital, Yavatmal.',
  },
  '/book-appointment': {
    title: `Book OPD Appointment | ${BASE_TITLE}`,
    desc: 'Schedule guaranteed OPD consultation slots online with instant QR arrival confirmation at Sanjeevan Multispecialty Hospital.',
  },
  '/about': {
    title: `About Hospital | ${BASE_TITLE}`,
    desc: 'Learn about Sanjeevan Multispecialty Hospital & Research Institute, Yavatmal — 24/7 emergency, ICU/NICU, diagnostics, and smart queue care.',
  },
  '/contact': {
    title: `Contact & Location | ${BASE_TITLE}`,
    desc: 'Hospital address (Ratanlal Plots, Yavatmal), OPD timings, and 24/7 critical emergency helpline +91 95526 25262.',
  },
  '/services': {
    title: `Departments & Services | ${BASE_TITLE}`,
    desc: 'Explore medical departments, ICU/NICU facilities, lab diagnostics, pharmacy, ambulance dispatch, and cashless TPA services.',
  },
  '/floor-map': {
    title: `Interactive Floor Map | ${BASE_TITLE}`,
    desc: 'Navigate all 6 floors, OPD rooms, diagnostics, pharmacy, and emergency wings at Sanjeevan Multispecialty Hospital.',
  },
  '/book-lab': {
    title: `Book Lab Tests | ${BASE_TITLE}`,
    desc: 'Book pathology, ECG, and imaging diagnostics with transparent fees, fasting alerts, and printable receipts.',
  },
  '/beds': {
    title: `Live Bed & ICU Availability | ${BASE_TITLE}`,
    desc: 'Check real-time ward, ICU, NICU, and emergency bed availability at Sanjeevan Multispecialty Hospital.',
  },
  '/pharmacy': {
    title: `Pharmacy Queue | ${BASE_TITLE}`,
    desc: 'Track live hospital pharmacy dispensing tokens with zero patient-name exposure.',
  },
  '/ambulance': {
    title: `24/7 Ambulance Dispatch | ${BASE_TITLE}`,
    desc: 'Request emergency ambulance pickup and track fleet readiness across Yavatmal.',
  },
  '/insurance': {
    title: `Insurance, MJPJAY & TPA Desk | ${BASE_TITLE}`,
    desc: 'Cashless pre-authorization and government health scheme guidance at Sanjeevan Multispecialty Hospital.',
  },
  '/patient/dashboard': {
    title: `Patient Health Wallet | ${BASE_TITLE}`,
    desc: 'Access digital prescriptions, family profiles, medicine reminders, lab reports, and booked appointments.',
  },
  '/patient/lookup': {
    title: `Track OPD Token | ${BASE_TITLE}`,
    desc: 'Check your live OPD queue token position and estimated consultation wait time.',
  },
  '/display': {
    title: `Live OPD Queue Display | ${BASE_TITLE}`,
    desc: 'Real-time hospital waiting room queue display board for Sanjeevan Multispecialty Hospital.',
  },
  '/queue-tv-nordic': {
    title: `Nordic Queue TV | ${BASE_TITLE}`,
    desc: 'Clean digital signage OPD queue display for Sanjeevan Multispecialty Hospital, Yavatmal.',
  },
  '/nordic-home': {
    title: `Nordic Civic Preview | ${BASE_TITLE}`,
    desc: 'Calm Scandinavian-style hospital utility preview with all live HealPath OPD, queue, lab, pharmacy, bed, and emergency features.',
  },
  '/triage': {
    title: `Smart Symptom Triage | ${BASE_TITLE}`,
    desc: 'EN/HI/MR structured symptom triage with instant red-flag emergency detection and direct OPD doctor slot prefill.',
  },
  '/login': {
    title: `Portal Sign In | ${BASE_TITLE}`,
    desc: 'Sign in to your Patient Health Wallet or authorized staff dashboard at Sanjeevan Multispecialty Hospital.',
  },
};

// Layout wrapper to conditionally show/hide Navbar and Footer (e.g. for TV Display Board)
function AppLayout() {
  const location = useLocation();
  const [aiMounted, setAiMounted] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const meta = ROUTE_META[location.pathname] || ROUTE_META['/'];
    document.title = meta.title;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) descEl.setAttribute('content', meta.desc);
  }, [location.pathname]);

  const isDisplayBoard =
    location.pathname.startsWith('/display') ||
    location.pathname.startsWith('/queue-tv-nordic');
  const isNordicHome = location.pathname === '/nordic-home';
  const isPatientTrack = location.pathname.startsWith('/patient/track');
  const isVoicePage = location.pathname.startsWith('/voice');
  const isWorkspaceOrAuth =
    location.pathname.startsWith('/reception') ||
    location.pathname === '/doctor' ||
    location.pathname.startsWith('/doctor/') ||
    location.pathname.startsWith('/admin') ||
    location.pathname.startsWith('/demo') ||
    location.pathname.startsWith('/patient/dashboard') ||
    location.pathname.startsWith('/login');
  const showMobileQuickBar = !isDisplayBoard && !isVoicePage && !isWorkspaceOrAuth && !mobileMenuOpen;

  return (
    <div className={`min-h-screen flex flex-col ${isNordicHome ? 'bg-[#F7F8F3] text-[#182620]' : 'bg-[#F7FAFC] text-[#1E2B2E]'} ${showMobileQuickBar ? 'pb-[72px] lg:pb-0' : ''}`}>
      <a
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          const mainEl = document.getElementById('main-content');
          if (mainEl) {
            mainEl.focus();
            mainEl.scrollIntoView({ behavior: 'smooth' });
          }
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[120] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-[#062330] focus:text-white focus:text-sm focus:font-bold focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-[#6CE0FA]"
      >
        Skip to main content
      </a>
      {!isDisplayBoard && !isVoicePage && !isNordicHome && <Navbar onMobileMenuChange={setMobileMenuOpen} />}
      {!isDisplayBoard && !isVoicePage && <OPDBroadcastBanner />}
      
      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        <RouteErrorBoundary>
        <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* Public Pages */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/nordic-home" element={<NordicHomePage />} />
          <Route path="/triage" element={<SymptomTriagePage />} />
          <Route path="/voice" element={<VoiceAssistantPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/patient" element={<PatientRegisterPage />} />
          <Route path="/lab-analyzer" element={<LabAnalyzerPage />} />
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
          <Route path="/queue-tv-nordic" element={<NordicQueueTV />} />
          <Route path="/doctors-info" element={<DoctorsInfoPage />} />
          <Route path="/about" element={<AboutHospitalPage />} />
          <Route path="/services" element={<ServicesInfoPage />} />
          <Route path="/floor-map" element={<FloorMapPage />} />
          <Route path="/beds" element={<BedAvailabilityPage />} />
          <Route path="/book-lab" element={<LabBookingPage />} />
          <Route path="/pharmacy" element={<PharmacyQueuePage />} />
          <Route path="/insurance" element={<InsurancePreAuthPage />} />
          <Route path="/ambulance" element={<AmbulanceDispatchPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/privacy" element={<LegalInfoPage mode="privacy" />} />
          <Route path="/terms" element={<LegalInfoPage mode="terms" />} />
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
        </RouteErrorBoundary>
      </main>

      {!isDisplayBoard && !isVoicePage && !isNordicHome && <Footer />}
      {!isDisplayBoard && !isPatientTrack && !isVoicePage && !mobileMenuOpen && (
        aiMounted ? (
          <Suspense fallback={<AIOrbLauncher loading={true} offsetForMobileBar={showMobileQuickBar} />}>
            <AIHealthAssistant initialOpen={true} offsetForMobileBar={showMobileQuickBar} />
          </Suspense>
        ) : (
          <AIOrbLauncher onClick={() => setAiMounted(true)} offsetForMobileBar={showMobileQuickBar} />
        )
      )}
      {showMobileQuickBar && <MobileQuickBar />}
      <GlobalSearchModal />
      <PWAUpdateBanner offsetForMobileBar={showMobileQuickBar} />
      <ToastContainer offsetForMobileBar={showMobileQuickBar} />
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
