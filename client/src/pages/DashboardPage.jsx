import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BellRing,
  Building2,
  CheckCircle2,
  Circle,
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
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { formatCurrency, formatDate } from '../utils/format.js';

export function DashboardPage() {
  const { currencySymbol, permissions } = useAuth();
  const canAccessFinancials = Boolean(permissions?.canAccessFinancials);
  const toast = useToast();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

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
  const todayReminders = data?.todayReminders || [];
  const overdueTasks = data?.overdueTasks || [];
  const upcomingMilestones = data?.upcomingMilestones || [];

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
        <div className="col-12 col-lg-4">
          <div className="lux-card p-3 p-md-4 h-100">
            <div className="d-flex align-items-center justify-content-between mb-3">
              <div className="d-flex align-items-center gap-2">
                <BellRing size={17} className="text-gold" />
                <h6 className="fw-semibold mb-0">Today&apos;s Reminders</h6>
              </div>
              <Link to="/calendar" className="small text-gold text-decoration-none">
                All
              </Link>
            </div>
            {todayReminders.length === 0 ? (
              <div className="text-soft small py-3 text-center">No reminders today.</div>
            ) : (
              <div className="d-flex flex-column gap-2">
                {todayReminders.map((rem) => (
                  <div
                    key={rem.id}
                    className="lux-surface p-2 px-3 d-flex align-items-center justify-content-between gap-2"
                    style={{ cursor: rem.project_id ? 'pointer' : 'default' }}
                    onClick={() => rem.project_id && navigate(`/projects/${rem.project_id}`)}
                  >
                    <div className="min-w-0">
                      <div className="small fw-semibold text-white text-truncate">{rem.title}</div>
                      <div className="text-muted-custom text-truncate" style={{ fontSize: 11 }}>
                        {rem.project_name || 'Reminder'} · {rem.due_time || '09:00'}
                      </div>
                    </div>
                    <StatusBadge status={rem.priority} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="col-12 col-lg-4">
          <div className="lux-card p-3 p-md-4 h-100">
            <div className="d-flex align-items-center justify-content-between mb-3">
              <div className="d-flex align-items-center gap-2">
                <AlertTriangle size={17} style={{ color: '#d46262' }} />
                <h6 className="fw-semibold mb-0">Overdue Tasks</h6>
              </div>
              <span
                className="small fw-semibold tabular-nums"
                style={{ color: overdueTasks.length ? '#f29f9f' : '#A8A29A' }}
              >
                {overdueTasks.length}
              </span>
            </div>
            {overdueTasks.length === 0 ? (
              <div className="text-soft small py-3 text-center">Nothing is overdue.</div>
            ) : (
              <div className="d-flex flex-column gap-2">
                {overdueTasks.slice(0, 5).map((task) => (
                  <div
                    key={`${task.kind}-${task.id}`}
                    className="lux-surface p-2 px-3 d-flex align-items-center justify-content-between gap-2"
                    style={{
                      cursor: task.project_id ? 'pointer' : 'default',
                      borderColor: 'rgba(212, 98, 98, 0.35)'
                    }}
                    onClick={() => task.project_id && navigate(`/projects/${task.project_id}`)}
                  >
                    <div className="min-w-0">
                      <div className="small fw-semibold text-white text-truncate">{task.title}</div>
                      <div className="text-muted-custom text-truncate" style={{ fontSize: 11 }}>
                        {task.project_name || 'Task'} · {formatDate(task.due_date)}
                      </div>
                    </div>
                    <span
                      className="small text-uppercase fw-semibold flex-shrink-0"
                      style={{ color: '#f29f9f', fontSize: 10.5 }}
                    >
                      {task.kind}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="col-12 col-lg-4">
          <div className="lux-card p-3 p-md-4 h-100">
            <div className="d-flex align-items-center justify-content-between mb-3">
              <div className="d-flex align-items-center gap-2">
                <CheckCircle2 size={17} className="text-gold" />
                <h6 className="fw-semibold mb-0">Upcoming Milestones</h6>
              </div>
              <Link to="/calendar" className="small text-gold text-decoration-none">
                Timeline
              </Link>
            </div>
            {upcomingMilestones.length === 0 ? (
              <div className="text-soft small py-3 text-center">No upcoming milestones.</div>
            ) : (
              <div className="d-flex flex-column gap-2">
                {upcomingMilestones.slice(0, 5).map((ms) => (
                  <div
                    key={ms.id}
                    className="lux-surface p-2 px-3 d-flex align-items-center justify-content-between gap-2"
                    style={{ cursor: 'pointer' }}
                    onClick={() => navigate(`/projects/${ms.project_id}`)}
                  >
                    <div className="d-flex align-items-center gap-2 min-w-0">
                      <Circle size={13} className="text-gold flex-shrink-0" />
                      <div className="min-w-0">
                        <div className="small fw-semibold text-white text-truncate">{ms.title}</div>
                        <div className="text-muted-custom text-truncate" style={{ fontSize: 11 }}>
                          {ms.project_name}
                        </div>
                      </div>
                    </div>
                    <span className="small text-gold tabular-nums flex-shrink-0">
                      {formatDate(ms.due_date)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
