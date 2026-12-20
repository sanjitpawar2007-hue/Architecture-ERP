import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { AppLayout } from './layouts/AppLayout.jsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.jsx';

const LoginPage = lazy(() => import('./pages/LoginPage.jsx').then((m) => ({ default: m.LoginPage })));
const ResetPasswordPage = lazy(() =>
  import('./pages/ResetPasswordPage.jsx').then((m) => ({ default: m.ResetPasswordPage }))
);
const VerifyEmailPage = lazy(() =>
  import('./pages/VerifyEmailPage.jsx').then((m) => ({ default: m.VerifyEmailPage }))
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage.jsx').then((m) => ({ default: m.DashboardPage }))
);
const ClientsPage = lazy(() =>
  import('./pages/ClientsPage.jsx').then((m) => ({ default: m.ClientsPage }))
);
const ClientDetailPage = lazy(() =>
  import('./pages/ClientDetailPage.jsx').then((m) => ({ default: m.ClientDetailPage }))
);
const ProjectsPage = lazy(() =>
  import('./pages/ProjectsPage.jsx').then((m) => ({ default: m.ProjectsPage }))
);
const ProjectWorkspacePage = lazy(() =>
  import('./pages/ProjectWorkspacePage.jsx').then((m) => ({ default: m.ProjectWorkspacePage }))
);
const GalleryPage = lazy(() =>
  import('./pages/GalleryPage.jsx').then((m) => ({ default: m.GalleryPage }))
);
const PlansDesignsPage = lazy(() =>
  import('./pages/PlansDesignsPage.jsx').then((m) => ({ default: m.PlansDesignsPage }))
);
const DesignSuggestionsPage = lazy(() =>
  import('./pages/DesignSuggestionsPage.jsx').then((m) => ({ default: m.DesignSuggestionsPage }))
);
const PaymentsPage = lazy(() =>
  import('./pages/PaymentsPage.jsx').then((m) => ({ default: m.PaymentsPage }))
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage.jsx').then((m) => ({ default: m.ReportsPage }))
);
const CalendarPage = lazy(() =>
  import('./pages/CalendarPage.jsx').then((m) => ({ default: m.CalendarPage }))
);
const StorageManagerPage = lazy(() =>
  import('./pages/StorageManagerPage.jsx').then((m) => ({ default: m.StorageManagerPage }))
);
const RecycleBinPage = lazy(() =>
  import('./pages/RecycleBinPage.jsx').then((m) => ({ default: m.RecycleBinPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage.jsx').then((m) => ({ default: m.SettingsPage }))
);

function RouteLoader() {
  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center text-soft">
      Loading studio workspace...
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
