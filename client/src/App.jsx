import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { AppLayout } from './layouts/AppLayout.jsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.jsx';
import { pageLoaders } from './routes/pageLoaders.js';

const LoginPage = lazy(() => import('./pages/LoginPage.jsx').then((m) => ({ default: m.LoginPage })));
const ResetPasswordPage = lazy(() =>
  import('./pages/ResetPasswordPage.jsx').then((m) => ({ default: m.ResetPasswordPage }))
);
const VerifyEmailPage = lazy(() =>
  import('./pages/VerifyEmailPage.jsx').then((m) => ({ default: m.VerifyEmailPage }))
);

// Pages are lazy-loaded inside AppLayout, so the shell stays mounted during navigation.
const DashboardPage = lazy(pageLoaders.dashboard);
const ClientsPage = lazy(pageLoaders.clients);
const ClientDetailPage = lazy(pageLoaders.clientDetail);
const ProjectsPage = lazy(pageLoaders.projects);
const ProjectWorkspacePage = lazy(pageLoaders.projectWorkspace);
const GalleryPage = lazy(pageLoaders.gallery);
const PlansDesignsPage = lazy(pageLoaders.plansDesigns);
const DesignSuggestionsPage = lazy(pageLoaders.suggestions);
const PaymentsPage = lazy(pageLoaders.payments);
const ReportsPage = lazy(pageLoaders.reports);
const CalendarPage = lazy(pageLoaders.calendar);
const StorageManagerPage = lazy(pageLoaders.storage);
const RecycleBinPage = lazy(pageLoaders.recycleBin);
const SettingsPage = lazy(pageLoaders.settings);

function RouteLoader() {
  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center text-soft">
      Opening ArchitectERP...
    </div>
  );
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-vh-100 d-flex align-items-center justify-content-center text-soft">
        Verifying studio session...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function FinancialGuard({ children }) {
  const { permissions } = useAuth();
  if (!permissions?.canAccessFinancials) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
}

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<RouteLoader />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="clients" element={<ClientsPage />} />
            <Route path="clients/:id" element={<ClientDetailPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="projects/:id" element={<ProjectWorkspacePage />} />
            <Route path="gallery" element={<GalleryPage />} />
            <Route path="plans-designs" element={<PlansDesignsPage />} />
            <Route path="suggestions" element={<DesignSuggestionsPage />} />
            <Route
              path="payments"
              element={
                <FinancialGuard>
                  <PaymentsPage />
                </FinancialGuard>
              }
            />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="storage" element={<StorageManagerPage />} />
            <Route path="recycle-bin" element={<RecycleBinPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
