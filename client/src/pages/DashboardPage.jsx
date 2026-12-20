import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  FolderKanban,
  Images,
  IndianRupee,
  Layers,
  Users,
  Wallet
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { StatCard } from '../components/common/StatCard.jsx';
import { MonthlyRevenueChart, ProjectStatusDonut } from '../components/common/LuxuryCharts.jsx';
import { formatCurrency } from '../utils/format.js';

export function DashboardPage() {
  const { currencySymbol, permissions } = useAuth();
  const canAccessFinancials = Boolean(permissions?.canAccessFinancials);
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
  const monthlyRevenue = data?.monthlyRevenue || [];
  const statusBreakdown = data?.statusBreakdown || [];

  return (
    <div className="d-flex flex-column gap-4">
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

      {canAccessFinancials && (
        <div className="row g-3">
          <div className="col-12 col-md-4">
            <StatCard
              label="Total Project Value"
              value={formatCurrency(stats.total_project_value, currencySymbol)}
              icon={Building2}
              accent="gold"
              onClick={() => navigate('/payments')}
            />
          </div>
          <div className="col-12 col-md-4">
            <StatCard
              label="Amount Received"
              value={formatCurrency(stats.total_amount_received, currencySymbol)}
              icon={IndianRupee}
              accent="green"
              onClick={() => navigate('/payments')}
            />
          </div>
          <div className="col-12 col-md-4">
            <StatCard
              label="Pending Amount"
              value={formatCurrency(stats.total_pending_amount, currencySymbol)}
              icon={Wallet}
              accent="amber"
              onClick={() => navigate('/payments')}
            />
          </div>
        </div>
      )}

      <div className="row g-4">
        {canAccessFinancials && (
          <div className={canAccessFinancials && statusBreakdown.length ? 'col-12 col-lg-7' : 'col-12'}>
            <div className="lux-card p-3 p-md-4 h-100">
              <h6 className="fw-semibold mb-3">Monthly Revenue</h6>
              <MonthlyRevenueChart data={monthlyRevenue} currencySymbol={currencySymbol} />
            </div>
          </div>
        )}
        <div className={canAccessFinancials ? 'col-12 col-lg-5' : 'col-12'}>
          <div className="lux-card p-3 p-md-4 h-100">
            <h6 className="fw-semibold mb-3">Projects by Status</h6>
            <ProjectStatusDonut breakdown={statusBreakdown} currencySymbol={currencySymbol} />
          </div>
        </div>
      </div>
    </div>
  );
}
