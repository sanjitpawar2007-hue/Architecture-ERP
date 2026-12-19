import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { AppLayout } from './layouts/AppLayout.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { ResetPasswordPage } from './pages/ResetPasswordPage.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { ClientsPage } from './pages/ClientsPage.jsx';
import { ClientDetailPage } from './pages/ClientDetailPage.jsx';
import { ProjectsPage } from './pages/ProjectsPage.jsx';
import { ProjectWorkspacePage } from './pages/ProjectWorkspacePage.jsx';
import { GalleryPage } from './pages/GalleryPage.jsx';
import { PlansDesignsPage } from './pages/PlansDesignsPage.jsx';
import { DesignSuggestionsPage } from './pages/DesignSuggestionsPage.jsx';
import { PaymentsPage } from './pages/PaymentsPage.jsx';
import { ReportsPage } from './pages/ReportsPage.jsx';
import { CalendarPage } from './pages/CalendarPage.jsx';
import { StorageManagerPage } from './pages/StorageManagerPage.jsx';
import { RecycleBinPage } from './pages/RecycleBinPage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';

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

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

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
        <Route path="payments" element={<PaymentsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="storage" element={<StorageManagerPage />} />
        <Route path="recycle-bin" element={<RecycleBinPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
