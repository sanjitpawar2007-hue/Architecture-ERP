import { query, withTransaction } from '../db/index.js';
import { DEFAULT_PROJECT_FOLDERS, PROJECT_STATUSES } from '../config/constants.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { buildProjectCode, isValidUuid } from '../utils/formatters.js';
import { recordActivity } from '../services/activityService.js';
import { buildProjectReportPdf } from '../services/reportPdfService.js';
import { sendStudioNotificationEmail } from '../services/emailService.js';

async function generateUniqueProjectCode(dbClient, firmId) {
  const countRes = await dbClient.query(
    'SELECT COUNT(*)::int AS cnt FROM projects WHERE firm_id = $1',
    [firmId]
  );
  let seq = (countRes.rows[0]?.cnt || 0) + 1;
  while (seq < 99999) {
    const candidate = buildProjectCode(seq);
    const exists = await dbClient.query(
      'SELECT 1 FROM projects WHERE firm_id = $1 AND project_code = $2',
      [firmId, candidate]
    );
    if (exists.rowCount === 0) return candidate;
    seq += 1;
  }
  return `ARC-${Date.now()}`;
}

export const listProjects = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const search = String(req.query?.search || '').trim();
  const status = String(req.query?.status || '').trim();
  const clientId = String(req.query?.client_id || '').trim();

  const conditions = ['p.firm_id = $1', 'p.deleted_at IS NULL', 'c.deleted_at IS NULL'];
  const params = [firmId];

  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(
      p.name ILIKE $${params.length}
      OR p.project_code ILIKE $${params.length}
      OR p.location ILIKE $${params.length}
      OR c.display_name ILIKE $${params.length}
    )`);
  }

  if (status && PROJECT_STATUSES.includes(status)) {
    params.push(status);
    conditions.push(`p.status = $${params.length}`);
  }

  if (clientId && isValidUuid(clientId)) {
    params.push(clientId);
    conditions.push(`p.client_id = $${params.length}`);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const result = await query(
    `SELECT
      p.*,
      c.display_name AS client_name,
      c.phone AS client_phone,
      c.email AS client_email,
      COALESCE(pay_agg.received_amount, 0)::numeric(14,2) AS received_amount,
      GREATEST(p.total_amount - COALESCE(pay_agg.received_amount, 0), 0)::numeric(14,2) AS pending_amount,
      COALESCE(folder_agg.folder_count, 0)::int AS folder_count,
      COALESCE(file_agg.file_count, 0)::int AS file_count,
      COALESCE(file_agg.image_count, 0)::int AS image_count,
      COALESCE(ms_agg.total_milestones, 0)::int AS total_milestones,
      COALESCE(ms_agg.completed_milestones, 0)::int AS completed_milestones
    FROM projects p
    JOIN clients c ON c.id = p.client_id AND c.deleted_at IS NULL
    LEFT JOIN (
      SELECT project_id, COALESCE(SUM(amount) FILTER (WHERE status = 'Received'), 0) AS received_amount
      FROM payments
      WHERE firm_id = $1
      GROUP BY project_id
    ) pay_agg ON pay_agg.project_id = p.id
    LEFT JOIN (
      SELECT project_id, COUNT(*)::int AS folder_count
      FROM project_folders
      WHERE firm_id = $1
      GROUP BY project_id
    ) folder_agg ON folder_agg.project_id = p.id
    LEFT JOIN (
      SELECT
        project_id,
        COUNT(*)::int AS file_count,
        COUNT(*) FILTER (WHERE file_kind = 'image')::int AS image_count
      FROM files
      WHERE firm_id = $1 AND deleted_at IS NULL
      GROUP BY project_id
    ) file_agg ON file_agg.project_id = p.id
    LEFT JOIN (
      SELECT
        project_id,
        COUNT(*)::int AS total_milestones,
        COUNT(*) FILTER (WHERE status = 'Completed')::int AS completed_milestones
      FROM project_milestones
      WHERE firm_id = $1
      GROUP BY project_id
    ) ms_agg ON ms_agg.project_id = p.id
    ${whereClause}
    ORDER BY p.created_at DESC`,
    params
  );

  const canFinancial = Boolean(req.user.permissions?.canAccessFinancials);
  res.json({
    projects: canFinancial
      ? result.rows
      : result.rows.map((p) => ({
          ...p,
          total_amount: null,
          received_amount: null,
          pending_amount: null
        }))
  });
});

export const getProject = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid project ID.', 400);

  const projRes = await query(
    `SELECT
      p.*,
      c.display_name AS client_name,
      c.phone AS client_phone,
      c.email AS client_email,
      c.address AS client_address,
      c.company AS client_company
    FROM projects p
    JOIN clients c ON c.id = p.client_id AND c.deleted_at IS NULL
    WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL`,
    [id, firmId]
  );
  const project = projRes.rows[0];
  if (!project) throw new AppError('Project not found.', 404);

  const [foldersRes, milestonesRes, remindersRes, paymentsRes, activityRes, sugCountRes] = await Promise.all([
    query(
      `SELECT
        pf.*,
        COUNT(f.id)::int AS file_count,
        COUNT(f.id) FILTER (WHERE f.file_kind = 'image')::int AS image_count
      FROM project_folders pf
      LEFT JOIN files f ON f.folder_id = pf.id AND f.project_id = $1 AND f.firm_id = $2 AND f.deleted_at IS NULL
      WHERE pf.project_id = $1 AND pf.firm_id = $2
      GROUP BY pf.id
      ORDER BY pf.sort_order ASC, pf.created_at ASC`,
      [id, firmId]
    ),
    query(
      `SELECT * FROM project_milestones
       WHERE project_id = $1 AND firm_id = $2
       ORDER BY due_date ASC, sort_order ASC`,
      [id, firmId]
    ),
    query(
      `SELECT * FROM project_reminders
       WHERE project_id = $1 AND firm_id = $2
       ORDER BY
         CASE WHEN status = 'Pending' THEN 0 ELSE 1 END ASC,
         due_date ASC,
         due_time ASC`,
      [id, firmId]
    ),
    query(
      `SELECT pay.*, f.original_name AS receipt_file_name
       FROM payments pay
       LEFT JOIN files f ON f.id = pay.receipt_file_id
       WHERE pay.project_id = $1 AND pay.firm_id = $2
       ORDER BY pay.payment_date DESC, pay.created_at DESC`,
      [id, firmId]
    ),
    query(
      `SELECT * FROM activity_logs
       WHERE project_id = $1 AND firm_id = $2
       ORDER BY created_at DESC
       LIMIT 15`,
      [id, firmId]
    ),
    query(
      'SELECT COUNT(*)::int AS cnt FROM project_suggestions WHERE project_id = $1 AND firm_id = $2',
      [id, firmId]
    )
  ]);

  const receivedRows = paymentsRes.rows.filter((p) => p.status === 'Received');
  const receivedAmount = receivedRows.reduce((acc, p) => acc + Number(p.amount), 0);
  const advanceAmount = receivedRows
    .filter((p) => p.payment_type === 'Advance')
    .reduce((acc, p) => acc + Number(p.amount), 0);
  const installmentAmount = receivedRows
    .filter((p) => p.payment_type !== 'Advance')
    .reduce((acc, p) => acc + Number(p.amount), 0);
  const totalAmount = Number(project.total_amount || 0);
  const pendingAmount = Math.max(totalAmount - receivedAmount, 0);

  const canFinancial = Boolean(req.user.permissions?.canAccessFinancials);

  res.json({
    project: {
      ...project,
      total_amount: canFinancial ? project.total_amount : null,
      received_amount: canFinancial ? receivedAmount : null,
      advance_amount: canFinancial ? advanceAmount : null,
      installment_amount: canFinancial ? installmentAmount : null,
      pending_amount: canFinancial ? pendingAmount : null,
      suggestion_count: sugCountRes.rows[0]?.cnt || 0
    },
    folders: foldersRes.rows,
    milestones: milestonesRes.rows,
    reminders: remindersRes.rows,
    payments: canFinancial ? paymentsRes.rows : [],
    activity: activityRes.rows,
    canAccessFinancials: canFinancial
  });
});

export const createProject = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const clientId = String(req.body?.client_id || '').trim();
  const name = String(req.body?.name || '').trim();
  const location = String(req.body?.location || '').trim();
  const startDate = req.body?.start_date || new Date().toISOString().slice(0, 10);
  const expectedCompletionDate = req.body?.expected_completion_date || null;
  const actualCompletionDate = req.body?.actual_completion_date || null;
  const status = req.body?.status || 'Planning';
  const totalAmount = Number(req.body?.total_amount ?? 0);
  const notes = String(req.body?.notes || '').trim();

  if (!isValidUuid(clientId)) throw new AppError('Valid client_id is required.', 400);
  if (!name) throw new AppError('Project name is required.', 400);
  if (!PROJECT_STATUSES.includes(status)) throw new AppError('Invalid project status.', 400);
  if (Number.isNaN(totalAmount) || totalAmount < 0) {
    throw new AppError('Total project amount must be a valid non-negative number.', 400);
  }
  if (expectedCompletionDate && new Date(expectedCompletionDate) < new Date(startDate)) {
    throw new AppError('Expected completion date cannot be earlier than starting date.', 400);
  }

  const clientRes = await query(
    'SELECT id, full_name FROM clients WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL',
    [clientId, firmId]
  );
  if (clientRes.rowCount === 0) throw new AppError('Selected client does not exist in your firm.', 404);
  const client = clientRes.rows[0];

  const project = await withTransaction(async (tx) => {
    const projectCode = await generateUniqueProjectCode(tx, firmId);
    const projRes = await tx.query(
      `INSERT INTO projects
       (firm_id, client_id, project_code, name, location, start_date, expected_completion_date, actual_completion_date, status, total_amount, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        firmId,
        clientId,
        projectCode,
        name,
        location,
        startDate,
        expectedCompletionDate || null,
        actualCompletionDate || null,
        status,
        totalAmount,
        notes,
        req.user.id
      ]
    );
    const createdProj = projRes.rows[0];

    for (const folder of DEFAULT_PROJECT_FOLDERS) {
      await tx.query(
        `INSERT INTO project_folders (firm_id, project_id, name, slug, category, sort_order, is_default)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [firmId, createdProj.id, folder.name, folder.slug, folder.category, folder.sortOrder]
      );
    }

    await recordActivity(
      {
        firmId,
        userId: req.user.id,
        userName: req.user.full_name,
        action: 'create_project',
        entityType: 'project',
        entityId: createdProj.id,
        clientId,
        projectId: createdProj.id,
        summary: `Created project "${createdProj.name}" (${createdProj.project_code}) for ${client.full_name}`
      },
      tx
    );

    return createdProj;
  });

  if (req.body?.notify_studio_email === true || req.body?.notify_studio_email === 'true') {
    const firmRes = await query('SELECT email, firm_name FROM firms WHERE id = $1', [firmId]);
    const studioEmail = firmRes.rows[0]?.email;
    if (studioEmail) {
      await sendStudioNotificationEmail({
        firmId,
        userId: req.user.id,
        to: studioEmail,
        recipientName: firmRes.rows[0]?.firm_name || 'Studio Owner',
        category: 'NEW PROJECT',
        subject: `Project Created: ${project.name} (${project.project_code})`,
        headline: `${project.name} Workspace Initialized`,
        summary: `${req.user.full_name} created a new architectural workspace with 10 default isolated project folders.`,
        detailRows: [
          { label: 'Client', value: client.full_name },
          { label: 'Project Code', value: project.project_code },
          { label: 'Status', value: project.status },
          { label: 'Location', value: project.location || 'Not specified' }
        ],
        actionPath: `/projects/${project.id}`,
        actionLabel: 'Open Project Workspace'
      });
    }
  }

  res.status(201).json({ project });
});

export const updateProject = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid project ID.', 400);

  const existingRes = await query(
    'SELECT * FROM projects WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL',
    [id, firmId]
  );
  if (existingRes.rowCount === 0) throw new AppError('Project not found.', 404);
  const existing = existingRes.rows[0];

  const clientId = req.body?.client_id ? String(req.body.client_id).trim() : existing.client_id;
  if (!isValidUuid(clientId)) throw new AppError('Invalid client_id.', 400);

  const clientCheck = await query(
    'SELECT id FROM clients WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL',
    [clientId, firmId]
  );
  if (clientCheck.rowCount === 0) throw new AppError('Client not found in your firm.', 404);

  if (clientId !== existing.client_id) {
    const depCheck = await query(
      `SELECT
        (SELECT COUNT(*)::int FROM files WHERE project_id = $1 AND firm_id = $2) AS file_cnt,
        (SELECT COUNT(*)::int FROM payments WHERE project_id = $1 AND firm_id = $2) AS pay_cnt`,
      [id, firmId]
    );
    const { file_cnt, pay_cnt } = depCheck.rows[0];
    if (file_cnt > 0 || pay_cnt > 0) {
      throw new AppError(
        'Cannot reassign a project that already contains files or payments to another client.',
        400
      );
    }
  }

  const name = String(req.body?.name ?? existing.name).trim();
  const location = String(req.body?.location ?? existing.location).trim();
  const startDate = req.body?.start_date ?? existing.start_date;
  const expectedCompletionDate =
    req.body?.expected_completion_date !== undefined
      ? req.body.expected_completion_date || null
      : existing.expected_completion_date;
  let actualCompletionDate =
    req.body?.actual_completion_date !== undefined
      ? req.body.actual_completion_date || null
      : existing.actual_completion_date;
  const status = req.body?.status ?? existing.status;
  const totalAmount =
    req.body?.total_amount !== undefined ? Number(req.body.total_amount) : Number(existing.total_amount);
  const notes = String(req.body?.notes ?? existing.notes).trim();

  if (!name) throw new AppError('Project name is required.', 400);
  if (!PROJECT_STATUSES.includes(status)) throw new AppError('Invalid project status.', 400);
  if (Number.isNaN(totalAmount) || totalAmount < 0) {
    throw new AppError('Total project amount must be a valid non-negative number.', 400);
  }
  if (expectedCompletionDate && new Date(expectedCompletionDate) < new Date(startDate)) {
    throw new AppError('Expected completion date cannot be earlier than start date.', 400);
  }

  if (status === 'Completed' && !actualCompletionDate) {
    actualCompletionDate = new Date().toISOString().slice(0, 10);
  }

  let coverImageFileId = existing.cover_image_file_id;
  if (req.body?.cover_image_file_id !== undefined) {
    if (!req.body.cover_image_file_id) {
      coverImageFileId = null;
    } else {
      if (!isValidUuid(req.body.cover_image_file_id)) {
        throw new AppError('Invalid cover_image_file_id.', 400);
      }
      const fileCheck = await query(
        `SELECT id FROM files WHERE id = $1 AND project_id = $2 AND firm_id = $3 AND file_kind = 'image' AND deleted_at IS NULL`,
        [req.body.cover_image_file_id, id, firmId]
      );
      if (fileCheck.rowCount === 0) {
        throw new AppError('Cover image must belong to this project.', 400);
      }
      coverImageFileId = req.body.cover_image_file_id;
    }
  }

  const updated = await query(
    `UPDATE projects
     SET client_id = $1, name = $2, location = $3, start_date = $4, expected_completion_date = $5,
         actual_completion_date = $6, status = $7, total_amount = $8, notes = $9, cover_image_file_id = $10,
         updated_at = NOW()
     WHERE id = $11 AND firm_id = $12 AND deleted_at IS NULL
     RETURNING *`,
    [
      clientId,
      name,
      location,
      startDate,
      expectedCompletionDate,
      actualCompletionDate,
      status,
      totalAmount,
      notes,
      coverImageFileId,
      id,
      firmId
    ]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'update_project',
    entityType: 'project',
    entityId: id,
    clientId,
    projectId: id,
    summary: `Updated project "${name}" (${status})`
  });

  res.json({ project: updated.rows[0] });
});

export const getProjectDeleteImpact = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid project ID.', 400);

  const projRes = await query(
    'SELECT id, name, project_code FROM projects WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL',
    [id, firmId]
  );
  if (projRes.rowCount === 0) throw new AppError('Project not found.', 404);

  const impactRes = await query(
    `SELECT
      (SELECT COUNT(*)::int FROM project_folders WHERE project_id = $1 AND firm_id = $2) AS folders,
      (SELECT COUNT(*)::int FROM files WHERE project_id = $1 AND firm_id = $2 AND deleted_at IS NULL) AS files,
      (SELECT COALESCE(SUM(file_size), 0)::bigint FROM files WHERE project_id = $1 AND firm_id = $2 AND deleted_at IS NULL) AS file_bytes,
      (SELECT COUNT(*)::int FROM design_revisions dr JOIN files f ON f.id = dr.file_id
         WHERE f.project_id = $1 AND f.firm_id = $2) AS revisions,
      (SELECT COUNT(*)::int FROM payments WHERE project_id = $1 AND firm_id = $2) AS payments,
      (SELECT COUNT(*)::int FROM project_milestones WHERE project_id = $1 AND firm_id = $2) AS milestones,
      (SELECT COUNT(*)::int FROM project_reminders WHERE project_id = $1 AND firm_id = $2) AS reminders,
      (SELECT COUNT(*)::int FROM project_suggestions WHERE project_id = $1 AND firm_id = $2) AS suggestions,
      (SELECT COUNT(*)::int FROM presentations WHERE project_id = $1 AND firm_id = $2) AS presentations`,
    [id, firmId]
  );

  res.json({ project: projRes.rows[0], impact: impactRes.rows[0] });
});

export const deleteProject = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid project ID.', 400);

  const projRes = await query(
    'SELECT * FROM projects WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL',
    [id, firmId]
  );
  if (projRes.rowCount === 0) throw new AppError('Project not found.', 404);
  const proj = projRes.rows[0];

  // Soft delete only. Storage objects and relational data stay intact until an authorised
  // user permanently deletes the project from Recycle Bin.
  await query(
    'UPDATE projects SET deleted_at = NOW(), deleted_by = $1, updated_at = NOW() WHERE id = $2 AND firm_id = $3 AND deleted_at IS NULL',
    [req.user.id, id, firmId]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'delete_project',
    entityType: 'project',
    entityId: id,
    clientId: proj.client_id,
    projectId: id,
    summary: `Moved project workspace "${proj.name}" (${proj.project_code}) to Recycle Bin`
  });

  res.json({ ok: true, trashedProjectId: id, recoverable: true });
});

export const generateProjectReport = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid project ID.', 400);

  const canFinancial = Boolean(req.user.permissions?.canAccessFinancials);
  const safeOptions = {
    ...(req.body || {}),
    ...(canFinancial ? {} : { includePayments: false })
  };

  const report = await buildProjectReportPdf({
    firmId,
    projectId: id,
    options: safeOptions
  });
  if (!report) throw new AppError('Project not found.', 404);

  const safeSlug = `${report.project.project_code}-${report.project.name}`
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .slice(0, 80);

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'generate_project_report',
    entityType: 'project',
    entityId: id,
    clientId: report.project.client_id,
    projectId: id,
    summary: `Generated executive PDF project report for ${report.project.name}`
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', report.buffer.length);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${safeSlug}-Report.pdf"`
  );
  res.send(report.buffer);
});
