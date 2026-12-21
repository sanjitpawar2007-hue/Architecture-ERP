import { query, withTransaction } from '../db/index.js';
import { REMINDER_PRIORITIES, REMINDER_STATUSES } from '../config/constants.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { isValidUuid } from '../utils/formatters.js';
import { recordActivity } from '../services/activityService.js';
import { archiveDeletedRecord } from '../services/trashService.js';

/**
 * Generates idempotent database-backed notifications for overdue and today's reminders & milestones.
 */
export async function syncFirmNotifications(firmId) {
  const todayIso = new Date().toISOString().slice(0, 10);

  const [remindersRes, milestonesRes] = await Promise.all([
    query(
      `SELECT r.*, p.name AS project_name
       FROM project_reminders r
       LEFT JOIN projects p ON p.id = r.project_id
       WHERE r.firm_id = $1 AND (r.project_id IS NULL OR p.deleted_at IS NULL) AND r.status = 'Pending' AND r.due_date <= $2::date`,
      [firmId, todayIso]
    ),
    query(
      `SELECT m.*, p.name AS project_name
       FROM project_milestones m
       JOIN projects p ON p.id = m.project_id
       WHERE m.firm_id = $1 AND p.deleted_at IS NULL AND m.status <> 'Completed' AND m.due_date <= $2::date`,
      [firmId, todayIso]
    )
  ]);

  for (const r of remindersRes.rows) {
    const dueStr = String(r.due_date).slice(0, 10);
    const isOverdue = dueStr < todayStrCompat(todayIso);
    const notifKey = isOverdue ? `reminder_overdue_${r.id}` : `reminder_today_${r.id}_${todayIso}`;
    await query(
      `INSERT INTO notifications (firm_id, notif_key, category, title, message, severity, entity_type, entity_id, project_id)
       VALUES ($1, $2, 'reminder', $3, $4, $5, 'reminder', $6, $7)
       ON CONFLICT (firm_id, notif_key) WHERE notif_key <> '' DO NOTHING`,
      [
        firmId,
        notifKey,
        isOverdue ? `Overdue Reminder: ${r.title}` : `Reminder Due Today: ${r.title}`,
        `${r.project_name ? `${r.project_name} · ` : ''}${r.due_time || '09:00'} (${r.priority})`,
        isOverdue || r.priority === 'Urgent' ? 'urgent' : 'warning',
        r.id,
        r.project_id || null
      ]
    );
  }

  for (const m of milestonesRes.rows) {
    const dueStr = String(m.due_date).slice(0, 10);
    const isOverdue = dueStr < todayStrCompat(todayIso);
    const notifKey = isOverdue ? `milestone_overdue_${m.id}` : `milestone_today_${m.id}_${todayIso}`;
    await query(
      `INSERT INTO notifications (firm_id, notif_key, category, title, message, severity, entity_type, entity_id, project_id)
       VALUES ($1, $2, 'milestone', $3, $4, $5, 'milestone', $6, $7)
       ON CONFLICT (firm_id, notif_key) WHERE notif_key <> '' DO NOTHING`,
      [
        firmId,
        notifKey,
        isOverdue ? `Overdue Milestone: ${m.title}` : `Milestone Due Today: ${m.title}`,
        `${m.project_name} · Due ${dueStr}`,
        isOverdue ? 'urgent' : 'info',
        m.id,
        m.project_id
      ]
    );
  }
}

function todayStrCompat(iso) {
  return String(iso).slice(0, 10);
}

export const listReminders = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const projectId = String(req.query?.project_id || '').trim();
  const status = String(req.query?.status || '').trim();
  const priority = String(req.query?.priority || '').trim();
  const bucket = String(req.query?.bucket || '').trim(); // 'today' | 'overdue' | 'upcoming'

  const conditions = ['r.firm_id = $1', '(r.project_id IS NULL OR p.deleted_at IS NULL)'];
  const params = [firmId];

  if (projectId && isValidUuid(projectId)) {
    params.push(projectId);
    conditions.push(`r.project_id = $${params.length}`);
  }
  if (status && REMINDER_STATUSES.includes(status)) {
    params.push(status);
    conditions.push(`r.status = $${params.length}`);
  }
  if (priority && REMINDER_PRIORITIES.includes(priority)) {
    params.push(priority);
    conditions.push(`r.priority = $${params.length}`);
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  if (bucket === 'today') {
    conditions.push(`r.status = 'Pending' AND r.due_date = '${todayIso}'::date`);
  } else if (bucket === 'overdue') {
    conditions.push(`r.status = 'Pending' AND r.due_date < '${todayIso}'::date`);
  } else if (bucket === 'upcoming') {
    conditions.push(`r.status = 'Pending' AND r.due_date > '${todayIso}'::date`);
  }

  const [listRes, summaryRes] = await Promise.all([
    query(
      `SELECT r.*, p.name AS project_name, p.project_code, c.display_name AS client_name
       FROM project_reminders r
       LEFT JOIN projects p ON p.id = r.project_id
       LEFT JOIN clients c ON c.id = p.client_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY
         CASE WHEN r.status = 'Pending' THEN 0 ELSE 1 END ASC,
         r.due_date ASC,
         r.due_time ASC`,
      params
    ),
    query(
      `SELECT
        COUNT(*) FILTER (WHERE status = 'Pending' AND due_date = $2::date)::int AS today_count,
        COUNT(*) FILTER (WHERE status = 'Pending' AND due_date < $2::date)::int AS overdue_count,
        COUNT(*) FILTER (WHERE status = 'Pending' AND due_date > $2::date)::int AS upcoming_count,
        COUNT(*) FILTER (WHERE status = 'Completed')::int AS completed_count
       FROM project_reminders
       WHERE firm_id = $1`,
      [firmId, todayIso]
    )
  ]);

  res.json({
    reminders: listRes.rows,
    summary: summaryRes.rows[0]
  });
});

export const createReminder = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const projectId = String(req.body?.project_id || '').trim() || null;
  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim();
  const dueDate = String(req.body?.due_date || '').trim();
  const dueTime = String(req.body?.due_time || '09:00').trim() || '09:00';
  const priority = String(req.body?.priority || 'Medium').trim();
  const status = String(req.body?.status || 'Pending').trim();

  if (!title) throw new AppError('Reminder title is required.', 400);
  if (!dueDate) throw new AppError('Reminder due date is required.', 400);
  if (!REMINDER_PRIORITIES.includes(priority)) throw new AppError('Invalid reminder priority.', 400);
  if (!REMINDER_STATUSES.includes(status)) throw new AppError('Invalid reminder status.', 400);

  let project = null;
  if (projectId) {
    if (!isValidUuid(projectId)) throw new AppError('Invalid project ID.', 400);
    const pRes = await query('SELECT id, client_id, name FROM projects WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL', [
      projectId,
      firmId
    ]);
    if (pRes.rowCount === 0) throw new AppError('Project not found in your firm.', 404);
    project = pRes.rows[0];
  }

  const completedAt = status === 'Completed' ? new Date() : null;
  const inserted = await query(
    `INSERT INTO project_reminders (firm_id, project_id, title, description, due_date, due_time, priority, status, completed_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [firmId, projectId, title, description, dueDate, dueTime, priority, status, completedAt, req.user.id]
  );

  await syncFirmNotifications(firmId);

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'create_reminder',
    entityType: 'reminder',
    entityId: inserted.rows[0].id,
    clientId: project?.client_id || null,
    projectId: projectId || null,
    summary: `Scheduled ${priority} reminder "${title}" (${dueDate} ${dueTime})`
  });

  res.status(201).json({ reminder: inserted.rows[0] });
});

export const updateReminder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid reminder ID.', 400);

  const existingRes = await query('SELECT * FROM project_reminders WHERE id = $1 AND firm_id = $2', [
    id,
    firmId
  ]);
  if (existingRes.rowCount === 0) throw new AppError('Reminder not found.', 404);
  const existing = existingRes.rows[0];

  const title = String(req.body?.title ?? existing.title).trim();
  const description = String(req.body?.description ?? existing.description).trim();
  const dueDate = req.body?.due_date ?? existing.due_date;
  const dueTime = String(req.body?.due_time ?? existing.due_time).trim();
  const priority = String(req.body?.priority ?? existing.priority).trim();
  const status = String(req.body?.status ?? existing.status).trim();

  if (!title) throw new AppError('Reminder title is required.', 400);
  if (!REMINDER_PRIORITIES.includes(priority)) throw new AppError('Invalid reminder priority.', 400);
  if (!REMINDER_STATUSES.includes(status)) throw new AppError('Invalid reminder status.', 400);

  let completedAt = existing.completed_at;
  if (status === 'Completed' && !completedAt) completedAt = new Date();
  else if (status !== 'Completed') completedAt = null;

  const updated = await query(
    `UPDATE project_reminders
     SET title = $1, description = $2, due_date = $3, due_time = $4,
         priority = $5, status = $6, completed_at = $7, updated_at = NOW()
     WHERE id = $8 AND firm_id = $9
     RETURNING *`,
    [title, description, dueDate, dueTime, priority, status, completedAt, id, firmId]
  );

  await syncFirmNotifications(firmId);

  res.json({ reminder: updated.rows[0] });
});

export const deleteReminder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid reminder ID.', 400);

  const existingRes = await query(
    'SELECT * FROM project_reminders WHERE id = $1 AND firm_id = $2',
    [id, firmId]
  );
  if (existingRes.rowCount === 0) throw new AppError('Reminder not found.', 404);
  const existing = existingRes.rows[0];

  await withTransaction(async (tx) => {
    await archiveDeletedRecord(
      {
        firmId,
        entityType: 'reminder',
        entityId: id,
        label: `Reminder "${existing.title}"`,
        payload: { row: existing },
        projectId: existing.project_id || null,
        deletedBy: req.user.id
      },
      tx
    );
    await tx.query('DELETE FROM project_reminders WHERE id = $1 AND firm_id = $2', [id, firmId]);
    await tx.query(
      `DELETE FROM notifications WHERE firm_id = $1 AND entity_type = 'reminder' AND entity_id = $2`,
      [firmId, id]
    );
  });

  res.json({ ok: true, trashedReminderId: id, recoverable: true });
});

export const listNotifications = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  await syncFirmNotifications(firmId);

  const [listRes, unreadRes] = await Promise.all([
    query(
      `SELECT *
       FROM notifications
       WHERE firm_id = $1
       ORDER BY is_read ASC, created_at DESC
       LIMIT 35`,
      [firmId]
    ),
    query(
      'SELECT COUNT(*)::int AS unread_count FROM notifications WHERE firm_id = $1 AND is_read = FALSE',
      [firmId]
    )
  ]);

  res.json({
    notifications: listRes.rows,
    unreadCount: unreadRes.rows[0]?.unread_count || 0
  });
});

export const markNotificationRead = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid notification ID.', 400);

  const updated = await query(
    `UPDATE notifications
     SET is_read = TRUE, read_at = NOW()
     WHERE id = $1 AND firm_id = $2
     RETURNING *`,
    [id, firmId]
  );
  if (updated.rowCount === 0) throw new AppError('Notification not found.', 404);

  res.json({ notification: updated.rows[0] });
});

export const markAllNotificationsRead = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  await query(
    `UPDATE notifications
     SET is_read = TRUE, read_at = NOW()
     WHERE firm_id = $1 AND is_read = FALSE`,
    [firmId]
  );

  res.json({ ok: true });
});
