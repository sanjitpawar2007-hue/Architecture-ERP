import { query } from '../db/index.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { csvEscape } from '../utils/formatters.js';

export const getReportsOverview = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;

  const [
    summaryRes,
    statusBreakdownRes,
    monthlyRevenueRes,
    clientFinancialsRes,
    completionStatsRes,
    folderDistributionRes
  ] = await Promise.all([
    query(
      `WITH proj_fin AS (
        SELECT
          p.id,
          p.total_amount,
          COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received'), 0) AS received
        FROM projects p
        LEFT JOIN payments pay ON pay.project_id = p.id AND pay.firm_id = $1
        WHERE p.firm_id = $1 AND p.deleted_at IS NULL
        GROUP BY p.id
      )
      SELECT
        (SELECT COUNT(*)::int FROM clients WHERE firm_id = $1 AND deleted_at IS NULL) AS total_clients,
        (SELECT COUNT(*)::int FROM projects WHERE firm_id = $1 AND deleted_at IS NULL) AS total_projects,
        (SELECT COUNT(*)::int FROM projects WHERE firm_id = $1 AND deleted_at IS NULL AND status = 'Completed') AS completed_projects,
        (SELECT COUNT(*)::int FROM projects WHERE firm_id = $1 AND deleted_at IS NULL AND status IN ('Planning', 'Designing', 'In Progress')) AS active_projects,
        (SELECT COUNT(*)::int FROM projects WHERE firm_id = $1 AND deleted_at IS NULL AND status = 'On Hold') AS on_hold_projects,
        COALESCE((SELECT SUM(total_amount) FROM projects WHERE firm_id = $1 AND deleted_at IS NULL), 0)::numeric(14,2) AS total_contracted,
        COALESCE((SELECT SUM(received) FROM proj_fin), 0)::numeric(14,2) AS total_revenue,
        COALESCE((SELECT SUM(GREATEST(total_amount - received, 0)) FROM proj_fin), 0)::numeric(14,2) AS pending_payments,
        (SELECT COUNT(*)::int FROM files WHERE firm_id = $1 AND deleted_at IS NULL) AS total_files,
        (SELECT COUNT(*)::int FROM files WHERE firm_id = $1 AND file_kind = 'image' AND deleted_at IS NULL) AS total_images`,
      [firmId]
    ),
    query(
      `SELECT status, COUNT(*)::int AS count, COALESCE(SUM(total_amount), 0)::numeric(14,2) AS value
       FROM projects
       WHERE firm_id = $1 AND deleted_at IS NULL
       GROUP BY status
       ORDER BY count DESC`,
      [firmId]
    ),
    query(
      `SELECT
        TO_CHAR(DATE_TRUNC('month', payment_date), 'YYYY-MM') AS month_key,
        TO_CHAR(DATE_TRUNC('month', payment_date), 'Mon YY') AS month_label,
        COALESCE(SUM(amount) FILTER (WHERE status = 'Received'), 0)::numeric(14,2) AS revenue,
        COUNT(*)::int AS payment_count
      FROM payments
      WHERE firm_id = $1 AND payment_date >= (CURRENT_DATE - INTERVAL '11 months')
      GROUP BY DATE_TRUNC('month', payment_date)
      ORDER BY DATE_TRUNC('month', payment_date) ASC`,
      [firmId]
    ),
    query(
      `SELECT
        c.id AS client_id,
        c.display_name AS client_name,
        c.phone,
        COUNT(DISTINCT p.id)::int AS project_count,
        COALESCE(SUM(p.total_amount), 0)::numeric(14,2) AS total_contracted,
        COALESCE((
          SELECT SUM(pay.amount) FROM payments pay
          WHERE pay.client_id = c.id AND pay.firm_id = $1 AND pay.status = 'Received'
        ), 0)::numeric(14,2) AS total_received,
        GREATEST(
          COALESCE(SUM(p.total_amount), 0) - COALESCE((
            SELECT SUM(pay.amount) FROM payments pay
            WHERE pay.client_id = c.id AND pay.firm_id = $1 AND pay.status = 'Received'
          ), 0),
          0
        )::numeric(14,2) AS pending_amount
      FROM clients c
      LEFT JOIN projects p ON p.client_id = c.id AND p.firm_id = $1 AND p.deleted_at IS NULL
      WHERE c.firm_id = $1 AND c.deleted_at IS NULL
      GROUP BY c.id
      ORDER BY total_contracted DESC`,
      [firmId]
    ),
    query(
      `SELECT
        COUNT(*) FILTER (WHERE status = 'Completed' AND (expected_completion_date IS NULL OR actual_completion_date <= expected_completion_date))::int AS completed_on_time,
        COUNT(*) FILTER (WHERE status = 'Completed' AND expected_completion_date IS NOT NULL AND actual_completion_date > expected_completion_date)::int AS completed_delayed,
        COUNT(*) FILTER (WHERE status <> 'Completed' AND expected_completion_date IS NOT NULL AND expected_completion_date < CURRENT_DATE)::int AS active_overdue,
        COUNT(*) FILTER (WHERE status <> 'Completed' AND (expected_completion_date IS NULL OR expected_completion_date >= CURRENT_DATE))::int AS active_on_track,
        COALESCE(ROUND(AVG(
          CASE WHEN expected_completion_date IS NOT NULL
          THEN (expected_completion_date - start_date)
          END
        )), 0)::int AS avg_planned_days
      FROM projects
      WHERE firm_id = $1 AND deleted_at IS NULL`,
      [firmId]
    ),
    query(
      `SELECT
        pf.name AS folder_name,
        COUNT(f.id)::int AS file_count,
        COALESCE(SUM(f.file_size), 0)::bigint AS total_bytes
      FROM project_folders pf
      LEFT JOIN files f ON f.folder_id = pf.id AND f.firm_id = $1 AND f.deleted_at IS NULL
      WHERE pf.firm_id = $1 AND pf.is_default = TRUE AND EXISTS (SELECT 1 FROM projects p WHERE p.id = pf.project_id AND p.deleted_at IS NULL)
      GROUP BY pf.name, pf.sort_order
      ORDER BY pf.sort_order ASC`,
      [firmId]
    )
  ]);

  const canFinancial = Boolean(req.user.permissions?.canAccessFinancials);
  const rawSummary = summaryRes.rows[0] || {};

  res.json({
    canAccessFinancials: canFinancial,
    summary: canFinancial
      ? rawSummary
      : {
          ...rawSummary,
          total_contracted: null,
          total_revenue: null,
          pending_payments: null
        },
    statusBreakdown: canFinancial
      ? statusBreakdownRes.rows
      : statusBreakdownRes.rows.map((s) => ({ ...s, value: null })),
    monthlyRevenue: canFinancial ? monthlyRevenueRes.rows : [],
    clientFinancials: canFinancial ? clientFinancialsRes.rows : [],
    completionStats: completionStatsRes.rows[0],
    folderDistribution: folderDistributionRes.rows
  });
});

export const exportFinancialReportCsv = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;

  const rows = await query(
    `SELECT
      p.project_code,
      p.name AS project_name,
      c.display_name AS client_name,
      c.phone AS client_phone,
      p.location,
      p.status,
      p.start_date,
      p.expected_completion_date,
      p.total_amount,
      COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received'), 0)::numeric(14,2) AS received_amount,
      GREATEST(p.total_amount - COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received'), 0), 0)::numeric(14,2) AS pending_amount
    FROM projects p
    JOIN clients c ON c.id = p.client_id
    LEFT JOIN payments pay ON pay.project_id = p.id AND pay.firm_id = $1
    WHERE p.firm_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL
    GROUP BY p.id, c.id
    ORDER BY p.created_at DESC`,
    [firmId]
  );

  const headers = [
    'Project Code',
    'Project Name',
    'Client Name',
    'Client Phone',
    'Location',
    'Status',
    'Start Date',
    'Expected Completion',
    'Total Amount',
    'Received Amount',
    'Pending Amount'
  ];

  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.rows.map((r) =>
      [
        r.project_code,
        r.project_name,
        r.client_name,
        r.client_phone,
        r.location,
        r.status,
        r.start_date ? String(r.start_date).slice(0, 10) : '',
        r.expected_completion_date ? String(r.expected_completion_date).slice(0, 10) : '',
        r.total_amount,
        r.received_amount,
        r.pending_amount
      ]
        .map(csvEscape)
        .join(',')
    )
  ];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="ArchitectERP-Financial-Report.csv"');
  res.send(lines.join('\r\n'));
});
