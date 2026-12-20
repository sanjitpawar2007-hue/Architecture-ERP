import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderKanban,
  IndianRupee,
  Layers,
  Printer,
  Users,
  Wallet
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { formatCurrency, formatFileSize } from '../utils/format.js';
import { StatCard } from '../components/common/StatCard.jsx';
import { MonthlyRevenueChart, ProjectStatusDonut } from '../components/common/LuxuryCharts.jsx';

export function ReportsPage() {
  const { currencySymbol, permissions } = useAuth();
  const canFinancial = Boolean(permissions?.canAccessFinancials);
  const toast = useToast();

  const [report, setReport] = useState(() => api.peek.reports() || null);
  const [loading, setLoading] = useState(() => api.peek.reports() === undefined);

  const loadReports = useCallback(async () => {
    try {
      const res = await api.reports.overview();
      setReport(res);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  if (loading || !report) {
    return <div className="py-5 text-center text-soft">Generating practice analytics...</div>;
  }

  const { summary, statusBreakdown, monthlyRevenue, clientFinancials, completionStats, folderDistribution } =
    report;

  const maxFolderFiles = Math.max(...folderDistribution.map((f) => Number(f.file_count || 0)), 1);

  return (
    <div className="d-flex flex-column gap-4 print-sheet">
      {/* Header Actions */}
      <div className="lux-card marble-section-header p-3 p-md-4 d-flex flex-wrap align-items-center justify-content-between gap-3 no-print">
        <div>
          <h5 className="fw-semibold mb-0">Practice Analytics & Financial Reports</h5>
          <div className="text-muted-custom small">
            Live SQL metrics across client contracts, fee collections, and completion velocity
          </div>
        </div>
        <div className="d-flex gap-2">
          <button
            type="button"
            className="btn btn-graphite d-inline-flex align-items-center gap-2"
            onClick={() => window.print()}
          >
            <Printer size={15} /> Print Report
          </button>
          {canFinancial && (
            <button
              type="button"
              className="btn btn-gold d-inline-flex align-items-center gap-2"
              onClick={async () => {
                try {
                  const blob = await api.reports.downloadCsv();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'ArchitectERP-Financial-Report.csv';
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  URL.revokeObjectURL(url);
                } catch (err) {
                  toast.error(err.message);
                }
              }}
            >
              <Download size={15} /> Export CSV
            </button>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="row g-3">
        <div className="col-6 col-md-4 col-xl-2">
          <StatCard label="Total Clients" value={summary.total_clients} icon={Users} accent="gold" />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <StatCard
            label="Total Projects"
            value={summary.total_projects}
            icon={FolderKanban}
            accent="gold"
          />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <StatCard
            label="Completed"
            value={summary.completed_projects}
            icon={CheckCircle2}
            accent="green"
          />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <StatCard
            label="Active Projects"
            value={summary.active_projects}
            icon={Layers}
            accent="blue"
          />
        </div>
        {canFinancial && (
          <>
            <div className="col-6 col-md-4 col-xl-2">
              <StatCard
                label="Total Revenue"
                value={formatCurrency(summary.total_revenue, currencySymbol)}
                icon={IndianRupee}
                accent="green"
              />
            </div>
            <div className="col-6 col-md-4 col-xl-2">
              <StatCard
                label="Pending Payments"
                value={formatCurrency(summary.pending_payments, currencySymbol)}
                icon={Wallet}
                accent="amber"
              />
            </div>
          </>
        )}
      </div>

      {/* Charts Row */}
      <div className="row g-4">
        {canFinancial && (
          <div className="col-12 col-xl-7">
            <div className="lux-card p-4 h-100">
              <div className="d-flex justify-content-between align-items-center mb-3">
                <div>
                  <h6 className="fw-semibold mb-0">Monthly Revenue Collected</h6>
                  <div className="text-muted-custom small">Received architectural fees by month</div>
                </div>
                <div className="text-gold fw-semibold tabular-nums">
                  {formatCurrency(summary.total_revenue, currencySymbol)}
                </div>
              </div>
              <MonthlyRevenueChart data={monthlyRevenue} currencySymbol={currencySymbol} />
            </div>
          </div>
        )}

        <div className="col-12 col-xl-5">
          <div className="lux-card p-4 h-100">
            <h6 className="fw-semibold mb-1">Project Portfolio Status</h6>
            <div className="text-muted-custom small mb-4">Distribution by stage & contracted fee</div>
            <ProjectStatusDonut breakdown={statusBreakdown} currencySymbol={currencySymbol} />
          </div>
        </div>
      </div>

      {/* Completion Velocity & Archive Distribution */}
      <div className="row g-4">
        <div className="col-12 col-lg-5">
          <div className="lux-card p-4 h-100">
            <h6 className="fw-semibold mb-3">Project Completion Statistics</h6>
            <div className="row g-3">
              <div className="col-6">
                <div className="lux-surface p-3">
                  <div className="text-muted-custom small">Completed On Time</div>
                  <div className="fs-4 fw-bold tabular-nums" style={{ color: '#30b879' }}>
                    {completionStats.completed_on_time}
                  </div>
                </div>
              </div>
              <div className="col-6">
                <div className="lux-surface p-3">
                  <div className="text-muted-custom small">Completed After Due</div>
                  <div className="fs-4 fw-bold tabular-nums" style={{ color: '#e09f3e' }}>
                    {completionStats.completed_delayed}
                  </div>
                </div>
              </div>
              <div className="col-6">
                <div className="lux-surface p-3">
                  <div className="text-muted-custom small">Active & On Schedule</div>
                  <div className="fs-4 fw-bold tabular-nums text-gold">
                    {completionStats.active_on_track}
                  </div>
                </div>
              </div>
              <div className="col-6">
                <div className="lux-surface p-3">
                  <div className="text-muted-custom small">Active Overdue</div>
                  <div className="fs-4 fw-bold tabular-nums" style={{ color: '#d15b5b' }}>
                    {completionStats.active_overdue}
                  </div>
                </div>
              </div>
            </div>
            <div className="lux-surface p-3 mt-3 d-flex justify-content-between align-items-center small">
              <span className="text-soft">Average Planned Project Duration</span>
              <span className="fw-bold text-beige tabular-nums">
                {completionStats.avg_planned_days} days
              </span>
            </div>
          </div>
        </div>

        <div className="col-12 col-lg-7">
          <div className="lux-card p-4 h-100">
            <h6 className="fw-semibold mb-1">Digital Archive by Default Folder Category</h6>
            <div className="text-muted-custom small mb-3">
              {summary.total_files} total archived files ({summary.total_images} images)
            </div>
            <div className="d-flex flex-column gap-2">
              {folderDistribution.map((fd) => {
                const pct = Math.round((Number(fd.file_count || 0) / maxFolderFiles) * 100);
                return (
                  <div key={fd.folder_name}>
                    <div className="d-flex justify-content-between small mb-1">
                      <span className="text-white">{fd.folder_name}</span>
                      <span className="text-soft tabular-nums">
                        {fd.file_count} file(s) · {formatFileSize(fd.total_bytes)}
                      </span>
                    </div>
                    <div
                      className="w-100 rounded-pill overflow-hidden"
                      style={{ height: 6, background: 'rgba(150,120,75,0.16)' }}
                    >
                      <div style={{ width: `${pct}%`, height: '100%', background: '#c9a96e' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Client Financial Table (Owner & Admin Only) */}
      {canFinancial && (
        <div className="lux-card overflow-hidden">
          <div className="p-4 border-bottom" style={{ borderColor: 'rgba(150,120,75,0.16)' }}>
            <h6 className="fw-semibold mb-0">Client-Wise Revenue & Pending Balance Summary</h6>
          </div>
          <div className="table-responsive">
            <table className="lux-table">
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Phone</th>
                  <th className="text-center">Projects</th>
                  <th className="text-end">Total Contracted</th>
                  <th className="text-end">Total Received</th>
                  <th className="text-end">Pending Payment</th>
                </tr>
              </thead>
              <tbody>
                {clientFinancials.map((row) => (
                  <tr key={row.client_id}>
                    <td className="fw-medium text-white">{row.client_name}</td>
                    <td className="text-soft">{row.phone}</td>
                    <td className="text-center tabular-nums">{row.project_count}</td>
                    <td className="text-end tabular-nums">
                      {formatCurrency(row.total_contracted, currencySymbol)}
                    </td>
                    <td className="text-end tabular-nums" style={{ color: '#30b879' }}>
                      {formatCurrency(row.total_received, currencySymbol)}
                    </td>
                    <td className="text-end fw-semibold tabular-nums text-gold">
                      {formatCurrency(row.pending_amount, currencySymbol)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
