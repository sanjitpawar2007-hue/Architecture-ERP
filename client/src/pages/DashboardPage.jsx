import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BellRing,
  Building2,
  CalendarClock,
  CheckCircle2,
  Circle,
  CreditCard,
  FileText,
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
import { FilePreviewModal } from '../components/files/FilePreviewModal.jsx';
import {
  daysUntil,
  formatCurrency,
  formatDate,
  formatDateTime,
  getFileContentUrl
} from '../utils/format.js';

export function DashboardPage() {
  const { currencySymbol, permissions } = useAuth();
  const canAccessFinancials = Boolean(permissions?.canAccessFinancials);
  const toast = useToast();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [previewFile, setPreviewFile] = useState(null);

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
    return (
      <div className="py-5 text-center text-soft">
        Loading studio workspace metrics...
      </div>
    );
  }

  const stats = data?.stats || {};
  const recentUploads = data?.recentUploads || [];

  return (
    <div className="d-flex flex-column gap-4">
      {/* Row 1: 4 Practice Volume KPI Cards */}
      <div className="row g-3">
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Total Clients"
            value={stats.total_clients ?? 0}
            subtitle="Private firm client directory"
            icon={Users}
            accent="gold"
            onClick={() => navigate('/clients')}
          />
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Total Projects"
            value={stats.total_projects ?? 0}
            subtitle={`${stats.completed_projects ?? 0} completed commissions`}
            icon={FolderKanban}
            accent="gold"
            onClick={() => navigate('/projects')}
          />
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Active Projects"
            value={stats.active_projects ?? 0}
            subtitle="Planning, Designing & In Progress"
            icon={Layers}
            accent="blue"
            onClick={() => navigate('/projects')}
          />
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Total Images"
            value={stats.total_images ?? 0}
            subtitle={`${stats.total_files ?? 0} total archived files`}
            icon={Images}
            accent="gold"
            onClick={() => navigate('/gallery')}
          />
        </div>
      </div>

      {/* Row 2: 3 Financial Portfolio KPI Cards (Owner & Admin Only) */}
      {canAccessFinancials && (
        <div className="row g-3">
          <div className="col-12 col-md-4">
            <StatCard
              label="Total Project Value"
              value={formatCurrency(stats.total_project_value, currencySymbol)}
              subtitle="Total contracted studio fees"
              icon={Building2}
              accent="gold"
              onClick={() => navigate('/payments')}
            />
          </div>
          <div className="col-12 col-md-4">
            <StatCard
              label="Total Amount Received"
              value={formatCurrency(stats.total_amount_received, currencySymbol)}
              subtitle="Verified advance & installment collections"
              icon={IndianRupee}
              accent="green"
              onClick={() => navigate('/payments')}
            />
          </div>
          <div className="col-12 col-md-4">
            <StatCard
              label="Total Pending Amount"
              value={formatCurrency(stats.total_pending_amount, currencySymbol)}
              subtitle="Remaining balance across all projects"
              icon={Wallet}
              accent="amber"
              onClick={() => navigate('/payments')}
            />
          </div>
        </div>
      )}

      {/* Reminders, Overdue Tasks & Upcoming Milestones Widgets */}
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
            {(data?.todayReminders || []).length === 0 ? (
              <div className="text-soft small py-3 text-center">No reminders scheduled for today.</div>
            ) : (
              <div className="d-flex flex-column gap-2">
                {data.todayReminders.map((rem) => (
                  <div
                    key={rem.id}
                    className="lux-surface p-2 px-3 d-flex align-items-center justify-content-between gap-2"
                    style={{ cursor: rem.project_id ? 'pointer' : 'default' }}
                    onClick={() => rem.project_id && navigate(`/projects/${rem.project_id}`)}
                  >
                    <div className="min-w-0">
                      <div className="small fw-semibold text-white text-truncate">{rem.title}</div>
                      <div className="text-muted-custom text-truncate" style={{ fontSize: 11 }}>
                        {rem.project_name || 'Studio Reminder'} · {rem.due_time || '09:00'}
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
                style={{ color: (data?.overdueTasks || []).length ? '#f29f9f' : '#A8A29A' }}
              >
                {(data?.overdueTasks || []).length}
              </span>
            </div>
            {(data?.overdueTasks || []).length === 0 ? (
              <div className="text-soft small py-3 text-center">All milestones and reminders are on schedule.</div>
            ) : (
              <div className="d-flex flex-column gap-2">
                {data.overdueTasks.slice(0, 5).map((task) => (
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
                        {task.project_name || 'Studio Task'} · {formatDate(task.due_date)}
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
                <h6 className="fw-semibold mb-0">Upcoming Project Milestones</h6>
              </div>
              <Link to="/calendar" className="small text-gold text-decoration-none">
                Timeline
              </Link>
            </div>
            {(data?.upcomingMilestones || []).length === 0 ? (
              <div className="text-soft small py-3 text-center">No pending project milestones.</div>
            ) : (
              <div className="d-flex flex-column gap-2">
                {data.upcomingMilestones.slice(0, 5).map((ms) => (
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

      {/* Recent Projects & Upcoming Deadlines */}
      <div className="row g-4">
        <div className="col-12 col-xl-8">
          <div className="lux-card p-3 p-md-4 h-100">
            <div className="d-flex align-items-center justify-content-between mb-3">
              <div>
                <h6 className="fw-semibold mb-0">Recent Projects</h6>
                <div className="text-muted-custom small">
                  Isolated client workspaces with folder organization
                </div>
              </div>
              <Link to="/projects" className="btn btn-graphite btn-sm d-inline-flex align-items-center gap-1">
                All Projects <ArrowRight size={14} />
              </Link>
            </div>

            <div className="row g-3">
              {(data?.recentProjects || []).map((proj) => {
                const total = Number(proj.total_amount || 0);
                const received = Number(proj.received_amount || 0);
                const pct = total > 0 ? Math.min(Math.round((received / total) * 100), 100) : 0;

                return (
                  <div key={proj.id} className="col-12 col-md-6">
                    <div
                      className="lux-surface p-3 h-100 d-flex flex-column gap-3"
                      style={{ cursor: 'pointer' }}
                      onClick={() => navigate(`/projects/${proj.id}`)}
                    >
                      <div className="project-thumb-wrap">
                        {proj.cover_image_file_id ? (
                          <img
                            src={getFileContentUrl(proj.cover_image_file_id)}
                            alt={proj.name}
                          />
                        ) : (
                          <div className="w-100 h-100 d-flex align-items-center justify-content-center text-muted-custom small">
                            No Cover Image Yet
                          </div>
                        )}
                        <div className="position-absolute top-0 end-0 m-2">
                          <StatusBadge status={proj.status} />
                        </div>
                      </div>

                      <div>
                        <div className="d-flex align-items-center justify-content-between gap-2">
                          <span className="text-gold small fw-semibold">{proj.project_code}</span>
                          <span className="text-muted-custom small">{proj.file_count} files</span>
                        </div>
                        <h6 className="fw-semibold text-white mb-1 mt-1 text-truncate">{proj.name}</h6>
                        <div className="text-soft small text-truncate">
                          {proj.client_name} · {proj.location || 'Location TBD'}
                        </div>
                      </div>

                      {canAccessFinancials && (
                        <div className="mt-auto">
                          <div className="d-flex justify-content-between small mb-1 tabular-nums">
                            <span className="text-soft">
                              Fee Paid: {formatCurrency(received, currencySymbol)}
                            </span>
                            <span className="text-gold">{pct}%</span>
                          </div>
                          <div
                            className="w-100 rounded-pill overflow-hidden"
                            style={{ height: 5, background: 'rgba(255,255,255,0.08)' }}
                          >
                            <div
                              style={{
                                width: `${pct}%`,
                                height: '100%',
                                background: '#c9a96e'
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Upcoming Project Deadlines */}
        <div className="col-12 col-xl-4">
          <div className="lux-card p-3 p-md-4 h-100 d-flex flex-column">
            <div className="d-flex align-items-center justify-content-between mb-3">
              <div className="d-flex align-items-center gap-2">
                <CalendarClock size={18} className="text-gold" />
                <h6 className="fw-semibold mb-0">Upcoming Project Deadlines</h6>
              </div>
              <Link to="/calendar" className="btn btn-graphite btn-sm">
                Calendar
              </Link>
            </div>

            <div className="d-flex flex-column gap-2 flex-grow-1">
              {!(data?.upcomingDeadlines || []).length ? (
                <div className="text-soft small py-4 text-center">No upcoming deadlines scheduled.</div>
              ) : (
                data.upcomingDeadlines.map((item) => {
                  const diff = daysUntil(item.due_date);
                  const isOverdue = diff !== null && diff < 0;
                  const targetProjectId = item.project_id || item.id;
                  return (
                    <div
                      key={`${item.deadline_type}-${item.id}`}
                      className="lux-surface p-3 d-flex align-items-center justify-content-between gap-2"
                      style={{ cursor: 'pointer' }}
                      onClick={() => navigate(`/projects/${targetProjectId}`)}
                    >
                      <div className="min-w-0">
                        <div className="small fw-semibold text-white text-truncate">{item.title}</div>
                        <div className="text-muted-custom text-truncate" style={{ fontSize: 11.5 }}>
                          {item.project_name ? `${item.project_name} · ` : ''}
                          {item.client_name}
                        </div>
                      </div>
                      <div className="text-end flex-shrink-0">
                        <div className="small tabular-nums text-white">{formatDate(item.due_date)}</div>
                        <div
                          style={{
                            fontSize: 11,
                            color: isOverdue ? '#d15b5b' : diff <= 7 ? '#e09f3e' : '#9ea4b0'
                          }}
                        >
                          {isOverdue
                            ? `${Math.abs(diff)}d overdue`
                            : diff === 0
                              ? 'Due today'
                              : `In ${diff}d`}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Uploads */}
      <div className="lux-card p-3 p-md-4">
        <div className="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h6 className="fw-semibold mb-0">Recent Uploads</h6>
            <div className="text-muted-custom small">
              Latest persistent exterior renders, interior designs, 2D plans & PDF working drawings
            </div>
          </div>
          <Link to="/gallery" className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1">
            Open Gallery <ArrowRight size={14} />
          </Link>
        </div>

        <div className="row g-3">
          {recentUploads.map((file) => (
            <div key={file.id} className="col-6 col-md-4 col-lg-3">
              <div
                className="lux-surface lux-surface-interactive overflow-hidden h-100"
                style={{ cursor: 'pointer' }}
                onClick={() => setPreviewFile(file)}
              >
                <div className="gold-frame-thumb rounded-0 border-0 border-bottom" style={{ borderColor: 'rgba(140,107,61,0.3)' }}>
                  {file.file_kind === 'image' ? (
                    <img
                      src={getFileContentUrl(file.id)}
                      alt={file.original_name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <div className="w-100 h-100 d-flex flex-column align-items-center justify-content-center gap-1">
                      <FileText size={28} className="text-gold" />
                      <span className="small text-beige text-uppercase">
                        {file.file_ext?.replace('.', '') || file.file_kind}
                      </span>
                    </div>
                  )}
                </div>
                <div className="p-2 px-3">
                  <div className="small fw-medium text-white text-truncate">{file.original_name}</div>
                  <div className="text-gold text-truncate" style={{ fontSize: 11.5 }}>
                    {file.project_name}
                  </div>
                  <div className="text-muted-custom text-truncate" style={{ fontSize: 11 }}>
                    {file.folder_name}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Clients, Recent Payments, and Project Activity */}
      <div className="row g-4">
        <div className={canAccessFinancials ? 'col-12 col-lg-4' : 'col-12 col-lg-6'}>
          <div className="lux-card p-3 p-md-4 h-100">
            <div className="d-flex align-items-center justify-content-between mb-3">
              <h6 className="fw-semibold mb-0">Recent Clients</h6>
              <Link to="/clients" className="small text-gold text-decoration-none">
                View All
              </Link>
            </div>
            <div className="d-flex flex-column gap-2">
              {(data?.recentClients || []).map((c) => (
                <div
                  key={c.id}
                  className="lux-surface p-3 d-flex align-items-center justify-content-between gap-2"
                  style={{ cursor: 'pointer' }}
                  onClick={() => navigate(`/clients/${c.id}`)}
                >
                  <div className="min-w-0">
                    <div className="small fw-semibold text-white text-truncate">{c.full_name}</div>
                    <div className="text-muted-custom text-truncate" style={{ fontSize: 11.5 }}>
                      {c.phone} · {c.project_count} project(s)
                    </div>
                  </div>
                  {canAccessFinancials && (
                    <div className="small fw-semibold text-gold tabular-nums flex-shrink-0">
                      {formatCurrency(c.total_project_value, currencySymbol)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {canAccessFinancials && (
          <div className="col-12 col-lg-4">
            <div className="lux-card p-3 p-md-4 h-100">
              <div className="d-flex align-items-center justify-content-between mb-3">
                <div className="d-flex align-items-center gap-2">
                  <CreditCard size={17} className="text-gold" />
                  <h6 className="fw-semibold mb-0">Recent Payment Records</h6>
                </div>
                <Link to="/payments" className="small text-gold text-decoration-none">
                  Ledger
                </Link>
              </div>
              <div className="d-flex flex-column gap-2">
                {(data?.recentPayments || []).map((pay) => (
                  <div
                    key={pay.id}
                    className="lux-surface p-3 d-flex align-items-center justify-content-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="small fw-semibold text-white text-truncate">{pay.client_name}</div>
                      <div className="text-muted-custom text-truncate" style={{ fontSize: 11.5 }}>
                        {pay.project_name} · {formatDate(pay.payment_date)}
                      </div>
                    </div>
                    <div className="text-end flex-shrink-0">
                      <div className="small fw-bold tabular-nums" style={{ color: '#30b879' }}>
                        +{formatCurrency(pay.amount, currencySymbol)}
                      </div>
                      <div className="text-muted-custom" style={{ fontSize: 11 }}>
                        {pay.payment_type}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className={canAccessFinancials ? 'col-12 col-lg-4' : 'col-12 col-lg-6'}>
          <div className="lux-card p-3 p-md-4 h-100">
            <div className="d-flex align-items-center gap-2 mb-3">
              <Activity size={17} className="text-gold" />
              <h6 className="fw-semibold mb-0">Project Activity</h6>
            </div>
            <div className="d-flex flex-column gap-2">
              {(data?.recentActivity || []).slice(0, 6).map((act) => (
                <div key={act.id} className="lux-surface p-2 px-3">
                  <div className="small text-white">{act.summary}</div>
                  <div className="text-muted-custom mt-1" style={{ fontSize: 11 }}>
                    {act.user_name} · {formatDateTime(act.created_at)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <FilePreviewModal
        file={previewFile}
        files={recentUploads}
        onSelectFile={setPreviewFile}
        onClose={() => setPreviewFile(null)}
        onUpdated={() => loadOverview()}
        onDeleted={() => loadOverview()}
      />
    </div>
  );
}
