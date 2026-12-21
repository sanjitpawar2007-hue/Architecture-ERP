import { query } from '../db/index.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { syncFirmNotifications } from './reminderController.js';

export const getDashboardOverview = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  await syncFirmNotifications(firmId);
  const todayIso = new Date().toISOString().slice(0, 10);

  const [
    countsRes,
    recentClientsRes,
    recentProjectsRes,
    recentUploadsRes,
    recentPaymentsRes,
    upcomingProjectsRes,
    upcomingMilestonesRes,
    todayRemindersRes,
    overdueRemindersRes,
    unreadNotifsRes,
    activityRes,
    statusBreakdownRes,
    monthlyRevenueRes
  ] = await Promise.all([
    query(
      `WITH project_fin AS (
        SELECT
          p.id,
          p.status,
          p.total_amount,
          COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received'), 0) AS received_amount
        FROM projects p
        LEFT JOIN payments pay ON pay.project_id = p.id AND pay.firm_id = $1
        WHERE p.firm_id = $1 AND p.deleted_at IS NULL
        GROUP BY p.id
      )
      SELECT
        (SELECT COUNT(*)::int FROM clients WHERE firm_id = $1 AND deleted_at IS NULL) AS total_clients,
        (SELECT COUNT(*)::int FROM projects WHERE firm_id = $1 AND deleted_at IS NULL) AS total_projects,
        (SELECT COUNT(*)::int FROM files WHERE firm_id = $1 AND file_kind = 'image' AND deleted_at IS NULL) AS total_images,
        (SELECT COUNT(*)::int FROM files WHERE firm_id = $1 AND deleted_at IS NULL) AS total_files,
        (SELECT COUNT(*)::int FROM files WHERE firm_id = $1 AND deleted_at IS NOT NULL) AS recycle_bin_count,
        (SELECT COUNT(*)::int FROM projects WHERE firm_id = $1 AND deleted_at IS NULL AND status IN ('Planning', 'Designing', 'In Progress')) AS active_projects,
        (SELECT COUNT(*)::int FROM projects WHERE firm_id = $1 AND deleted_at IS NULL AND status = 'Completed') AS completed_projects,
        COALESCE((SELECT SUM(total_amount) FROM projects WHERE firm_id = $1 AND deleted_at IS NULL), 0)::numeric(14,2) AS total_project_value,
        COALESCE((SELECT SUM(amount) FROM payments pay JOIN projects pp ON pp.id = pay.project_id WHERE pay.firm_id = $1 AND pay.status = 'Received' AND pp.deleted_at IS NULL), 0)::numeric(14,2) AS total_amount_received,
        COALESCE((SELECT SUM(GREATEST(total_amount - received_amount, 0)) FROM project_fin), 0)::numeric(14,2) AS total_pending_amount`,
      [firmId]
    ),
    query(
      `SELECT
        c.*,
        COUNT(DISTINCT p.id)::int AS project_count,
        COALESCE(SUM(p.total_amount), 0)::numeric(14,2) AS total_project_value
      FROM clients c
      LEFT JOIN projects p ON p.client_id = c.id AND p.firm_id = $1 AND p.deleted_at IS NULL
      WHERE c.firm_id = $1 AND c.deleted_at IS NULL
      GROUP BY c.id
      ORDER BY c.created_at DESC
      LIMIT 5`,
      [firmId]
    ),
    query(
      `SELECT
        p.*,
        c.display_name AS client_name,
        c.phone AS client_phone,
        COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received'), 0)::numeric(14,2) AS received_amount,
        GREATEST(p.total_amount - COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received'), 0), 0)::numeric(14,2) AS pending_amount,
        (SELECT COUNT(*)::int FROM files f WHERE f.project_id = p.id AND f.firm_id = $1 AND f.deleted_at IS NULL) AS file_count
      FROM projects p
      JOIN clients c ON c.id = p.client_id
      LEFT JOIN payments pay ON pay.project_id = p.id AND pay.firm_id = $1
      WHERE p.firm_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL
      GROUP BY p.id, c.id
      ORDER BY p.created_at DESC
      LIMIT 6`,
      [firmId]
    ),
    query(
      `SELECT
        f.*,
        c.display_name AS client_name,
        p.name AS project_name,
        pf.name AS folder_name
      FROM files f
      JOIN clients c ON c.id = f.client_id
      JOIN projects p ON p.id = f.project_id
      JOIN project_folders pf ON pf.id = f.folder_id
      WHERE f.firm_id = $1 AND f.deleted_at IS NULL AND p.deleted_at IS NULL AND c.deleted_at IS NULL
      ORDER BY f.created_at DESC
      LIMIT 8`,
      [firmId]
    ),
    query(
      `SELECT
        pay.*,
        c.display_name AS client_name,
        p.name AS project_name,
        p.project_code
      FROM payments pay
      JOIN clients c ON c.id = pay.client_id
      JOIN projects p ON p.id = pay.project_id
      WHERE pay.firm_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL
      ORDER BY pay.payment_date DESC, pay.created_at DESC
      LIMIT 6`,
      [firmId]
    ),
    query(
      `SELECT
        p.id,
        p.name AS title,
        p.project_code,
        p.status,
        p.expected_completion_date AS due_date,
        c.display_name AS client_name,
        'project_completion' AS deadline_type
      FROM projects p
      JOIN clients c ON c.id = p.client_id
      WHERE p.firm_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL AND p.status <> 'Completed' AND p.expected_completion_date IS NOT NULL
      ORDER BY p.expected_completion_date ASC
      LIMIT 6`,
      [firmId]
    ),
    query(
      `SELECT
        m.id,
        m.project_id,
        m.title,
        m.status,
        m.due_date,
        p.name AS project_name,
        c.display_name AS client_name,
        'milestone' AS deadline_type
      FROM project_milestones m
      JOIN projects p ON p.id = m.project_id
      JOIN clients c ON c.id = p.client_id
      WHERE m.firm_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL AND m.status <> 'Completed'
      ORDER BY m.due_date ASC
      LIMIT 10`,
      [firmId]
    ),
    query(
      `SELECT r.*, p.name AS project_name, c.display_name AS client_name
       FROM project_reminders r
       LEFT JOIN projects p ON p.id = r.project_id
       LEFT JOIN clients c ON c.id = p.client_id
       WHERE r.firm_id = $1 AND (r.project_id IS NULL OR (p.deleted_at IS NULL AND c.deleted_at IS NULL)) AND r.status = 'Pending' AND r.due_date = $2::date
       ORDER BY r.due_time ASC`,
      [firmId, todayIso]
    ),
    query(
      `SELECT r.*, p.name AS project_name, c.display_name AS client_name
       FROM project_reminders r
       LEFT JOIN projects p ON p.id = r.project_id
       LEFT JOIN clients c ON c.id = p.client_id
       WHERE r.firm_id = $1 AND (r.project_id IS NULL OR (p.deleted_at IS NULL AND c.deleted_at IS NULL)) AND r.status = 'Pending' AND r.due_date < $2::date
       ORDER BY r.due_date ASC`,
      [firmId, todayIso]
    ),
    query(
      'SELECT COUNT(*)::int AS cnt FROM notifications WHERE firm_id = $1 AND is_read = FALSE',
      [firmId]
    ),
    query(
      `SELECT *
      FROM activity_logs
      WHERE firm_id = $1
      ORDER BY created_at DESC
      LIMIT 12`,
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
      WHERE firm_id = $1 AND status = 'Received' AND payment_date >= (CURRENT_DATE - INTERVAL '11 months')
      GROUP BY DATE_TRUNC('month', payment_date)
      ORDER BY DATE_TRUNC('month', payment_date) ASC`,
      [firmId]
    )
  ]);

  const upcomingDeadlines = [...upcomingMilestonesRes.rows, ...upcomingProjectsRes.rows]
    .sort((a, b) => new Date(a.due_date) - new Date(b.due_date))
    .slice(0, 8);

  const overdueMilestones = upcomingMilestonesRes.rows
    .filter((m) => String(m.due_date).slice(0, 10) < todayIso)
    .map((m) => ({
      id: m.id,
      kind: 'milestone',
      title: m.title,
      due_date: m.due_date,
      priority: 'High',
      project_id: m.project_id,
      project_name: m.project_name,
      client_name: m.client_name
    }));

  const overdueTasks = [
    ...overdueRemindersRes.rows.map((r) => ({
      id: r.id,
      kind: 'reminder',
      title: r.title,
      due_date: r.due_date,
      due_time: r.due_time,
      priority: r.priority,
      project_id: r.project_id,
      project_name: r.project_name,
      client_name: r.client_name
    })),
    ...overdueMilestones
  ].sort((a, b) => new Date(a.due_date) - new Date(b.due_date));

  const recentUploads = recentUploadsRes.rows;
  const recentImages = recentUploads.filter((f) => f.file_kind === 'image');
  const canFinancial = Boolean(req.user.permissions?.canAccessFinancials);
  const rawStats = countsRes.rows[0] || {};

  res.json({
    stats: canFinancial
      ? rawStats
      : {
          ...rawStats,
          total_project_value: null,
          total_amount_received: null,
          total_pending_amount: null
        },
    recentClients: canFinancial
      ? recentClientsRes.rows
      : recentClientsRes.rows.map((c) => ({ ...c, total_project_value: null })),
    recentProjects: canFinancial
      ? recentProjectsRes.rows
      : recentProjectsRes.rows.map((p) => ({
          ...p,
          total_amount: null,
          received_amount: null,
          pending_amount: null
        })),
    recentUploads,
    recentImages,
    recentPayments: canFinancial ? recentPaymentsRes.rows : [],
    upcomingDeadlines,
    upcomingMilestones: upcomingMilestonesRes.rows,
    todayReminders: todayRemindersRes.rows,
    overdueTasks,
    unreadNotificationsCount: unreadNotifsRes.rows[0]?.cnt || 0,
    recentActivity: activityRes.rows,
    statusBreakdown: canFinancial
      ? statusBreakdownRes.rows
      : statusBreakdownRes.rows.map((s) => ({ ...s, value: null })),
    monthlyRevenue: canFinancial ? monthlyRevenueRes.rows : [],
    canAccessFinancials: canFinancial
  });
});

export const globalSearch = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const q = String(req.query?.q || '').trim();
  if (q.length < 2) {
    return res.json({ clients: [], projects: [], files: [] });
  }
  const like = `%${q}%`;

  const [clientsRes, projectsRes, filesRes] = await Promise.all([
    query(
      `SELECT id, full_name, name_prefix, display_name, phone, email
       FROM clients
       WHERE firm_id = $1 AND deleted_at IS NULL AND (display_name ILIKE $2 OR email ILIKE $2 OR phone ILIKE $2)
       ORDER BY created_at DESC
       LIMIT 5`,
      [firmId, like]
    ),
    query(
      `SELECT p.id, p.name, p.project_code, p.status, p.location, c.display_name AS client_name
       FROM projects p
       JOIN clients c ON c.id = p.client_id
       WHERE p.firm_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL AND (p.name ILIKE $2 OR p.project_code ILIKE $2 OR p.location ILIKE $2 OR c.display_name ILIKE $2)
       ORDER BY p.created_at DESC
       LIMIT 5`,
      [firmId, like]
    ),
    query(
      `SELECT f.id, f.original_name, f.file_kind, f.project_id, f.folder_id, p.name AS project_name, pf.name AS folder_name
       FROM files f
       JOIN projects p ON p.id = f.project_id
       JOIN project_folders pf ON pf.id = f.folder_id
       WHERE f.firm_id = $1 AND f.deleted_at IS NULL AND p.deleted_at IS NULL AND (f.original_name ILIKE $2 OR f.description ILIKE $2 OR f.drawing_type ILIKE $2 OR f.tags::text ILIKE $2)
       ORDER BY f.created_at DESC
       LIMIT 6`,
      [firmId, like]
    )
  ]);

  res.json({
    clients: clientsRes.rows,
    projects: projectsRes.rows,
    files: filesRes.rows
  });
});
