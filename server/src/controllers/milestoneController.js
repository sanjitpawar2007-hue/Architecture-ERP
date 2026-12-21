import { query, withTransaction } from '../db/index.js';
import { MILESTONE_STATUSES } from '../config/constants.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { isValidUuid } from '../utils/formatters.js';
import { recordActivity } from '../services/activityService.js';
import { archiveDeletedRecord } from '../services/trashService.js';

export const getCalendarData = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;

  const [projectsRes, milestonesRes] = await Promise.all([
    query(
      `SELECT
        p.id,
        p.project_code,
        p.name,
        p.location,
        p.start_date,
        p.expected_completion_date,
        p.actual_completion_date,
        p.status,
        c.id AS client_id,
        c.display_name AS client_name
      FROM projects p
      JOIN clients c ON c.id = p.client_id
      WHERE p.firm_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL
      ORDER BY p.start_date ASC`,
      [firmId]
    ),
    query(
      `SELECT
        m.*,
        p.name AS project_name,
        p.project_code,
        p.status AS project_status,
        c.display_name AS client_name
      FROM project_milestones m
      JOIN projects p ON p.id = m.project_id
      JOIN clients c ON c.id = p.client_id
      WHERE m.firm_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL
      ORDER BY m.due_date ASC, m.sort_order ASC`,
      [firmId]
    )
  ]);

  res.json({
    projects: projectsRes.rows,
    milestones: milestonesRes.rows
  });
});

export const createMilestone = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId)) throw new AppError('Invalid project ID.', 400);

  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim();
  const dueDate = req.body?.due_date;
  const status = req.body?.status || 'Pending';

  if (!title) throw new AppError('Milestone title is required.', 400);
  if (!dueDate) throw new AppError('Milestone due date is required.', 400);
  if (!MILESTONE_STATUSES.includes(status)) throw new AppError('Invalid milestone status.', 400);

  const projRes = await query(
    'SELECT p.id, p.client_id, p.name FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL AND c.deleted_at IS NULL',
    [projectId, firmId]
  );
  if (projRes.rowCount === 0) throw new AppError('Project not found.', 404);
  const project = projRes.rows[0];

  const completedAt = status === 'Completed' ? new Date().toISOString().slice(0, 10) : null;
  const created = await query(
    `INSERT INTO project_milestones (firm_id, project_id, title, description, due_date, completed_at, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [firmId, projectId, title, description, dueDate, completedAt, status]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'create_milestone',
    entityType: 'milestone',
    entityId: created.rows[0].id,
    clientId: project.client_id,
    projectId,
    summary: `Added milestone "${title}" (${dueDate}) to ${project.name}`
  });

  res.status(201).json({ milestone: created.rows[0] });
});

export const updateMilestone = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid milestone ID.', 400);

  const existingRes = await query('SELECT * FROM project_milestones WHERE id = $1 AND firm_id = $2', [
    id,
    firmId
  ]);
  if (existingRes.rowCount === 0) throw new AppError('Milestone not found.', 404);
  const existing = existingRes.rows[0];

  const title = String(req.body?.title ?? existing.title).trim();
  const description = String(req.body?.description ?? existing.description).trim();
  const dueDate = req.body?.due_date ?? existing.due_date;
  const status = req.body?.status ?? existing.status;

  if (!title) throw new AppError('Milestone title is required.', 400);
  if (!MILESTONE_STATUSES.includes(status)) throw new AppError('Invalid milestone status.', 400);

  let completedAt = existing.completed_at;
  if (status === 'Completed' && !completedAt) {
    completedAt = new Date().toISOString().slice(0, 10);
  } else if (status !== 'Completed') {
    completedAt = null;
  }

  const updated = await query(
    `UPDATE project_milestones
     SET title = $1, description = $2, due_date = $3, status = $4, completed_at = $5, updated_at = NOW()
     WHERE id = $6 AND firm_id = $7
     RETURNING *`,
    [title, description, dueDate, status, completedAt, id, firmId]
  );

  res.json({ milestone: updated.rows[0] });
});

export const deleteMilestone = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid milestone ID.', 400);

  const existingRes = await query(
    'SELECT * FROM project_milestones WHERE id = $1 AND firm_id = $2',
    [id, firmId]
  );
  if (existingRes.rowCount === 0) throw new AppError('Milestone not found.', 404);
  const existing = existingRes.rows[0];

  await withTransaction(async (tx) => {
    await archiveDeletedRecord(
      {
        firmId,
        entityType: 'milestone',
        entityId: id,
        label: `Milestone "${existing.title}"`,
        payload: { row: existing },
        projectId: existing.project_id,
        deletedBy: req.user.id
      },
      tx
    );
    await tx.query('DELETE FROM project_milestones WHERE id = $1 AND firm_id = $2', [id, firmId]);
  });

  res.json({ ok: true, trashedMilestoneId: id, recoverable: true });
});
