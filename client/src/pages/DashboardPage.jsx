import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FolderKanban,
  Images,
  Layers,
  Users
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { StatCard } from '../components/common/StatCard.jsx';
import { ProjectStatusDonut } from '../components/common/LuxuryCharts.jsx';

export function DashboardPage() {
  const { currencySymbol } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [data, setData] = useState(() => api.peek.dashboard() || null);
  const [loading, setLoading] = useState(() => api.peek.dashboard() === undefined);

  const loadOverview = useCallback(async () => {
    try {
      const res = await api.dashboard.overview();
      setData(res);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  if (loading) {
    return <div className="py-5 text-center text-soft">Loading...</div>;
  }

  const stats = data?.stats || {};
  const statusBreakdown = data?.statusBreakdown || [];

  return (
    <div className="d-flex flex-column gap-4">
      <h4 className="fw-semibold mb-0">Welcome Mr Prajwal</h4>
      <div className="row g-3">
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Total Clients"
            value={stats.total_clients ?? 0}
            icon={Users}
            accent="gold"
            onClick={() => navigate('/clients')}
          />
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Total Projects"
            value={stats.total_projects ?? 0}
            icon={FolderKanban}
            accent="gold"
            onClick={() => navigate('/projects')}
          />
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Active Projects"
            value={stats.active_projects ?? 0}
            icon={Layers}
            accent="blue"
            onClick={() => navigate('/projects')}
          />
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Total Images"
            value={stats.total_images ?? 0}
            icon={Images}
            accent="gold"
            onClick={() => navigate('/gallery')}
          />
        </div>
      </div>

      <div className="row g-4">
        <div className="col-12">
          <div className="lux-card p-3 p-md-4 h-100">
            <h6 className="fw-semibold mb-3">Projects by Status</h6>
            <ProjectStatusDonut breakdown={statusBreakdown} currencySymbol={currencySymbol} />
          </div>
        </div>
      </div>
    </div>
  );
}
