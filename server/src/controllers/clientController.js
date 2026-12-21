import { query, withTransaction } from '../db/index.js';
import { DEFAULT_PROJECT_FOLDERS, PROJECT_STATUSES } from '../config/constants.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { buildProjectCode, isValidUuid } from '../utils/formatters.js';
import { recordActivity } from '../services/activityService.js';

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

export const listClients = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const search = String(req.query?.search || '').trim();
  const status = String(req.query?.status || '').trim();

  const conditions = ['c.firm_id = $1', 'c.deleted_at IS NULL'];
  const params = [firmId];

  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(
      c.display_name ILIKE $${params.length}
      OR c.phone ILIKE $${params.length}
      OR c.email ILIKE $${params.length}
      OR c.address ILIKE $${params.length}
      OR EXISTS (
        SELECT 1 FROM projects p2
        WHERE p2.client_id = c.id AND p2.firm_id = $1 AND p2.deleted_at IS NULL
          AND (p2.name ILIKE $${params.length} OR p2.location ILIKE $${params.length})
      )
    )`);
  }

  if (status && PROJECT_STATUSES.includes(status)) {
    params.push(status);
    conditions.push(
      `EXISTS (SELECT 1 FROM projects p3 WHERE p3.client_id = c.id AND p3.firm_id = $1 AND p3.deleted_at IS NULL AND p3.status = $${params.length})`
    );
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const result = await query(
    `SELECT
      c.*,
      COALESCE(proj_agg.project_count, 0)::int AS project_count,
      COALESCE(proj_agg.total_contracted, 0)::numeric(14,2) AS total_contracted,
      COALESCE(pay_agg.total_received, 0)::numeric(14,2) AS total_received,
      GREATEST(COALESCE(proj_agg.total_contracted, 0) - COALESCE(pay_agg.total_received, 0), 0)::numeric(14,2) AS pending_amount,
      primary_proj.id AS primary_project_id,
      primary_proj.name AS primary_project_name,
      primary_proj.location AS primary_project_location,
      primary_proj.status AS primary_project_status,
      primary_proj.start_date AS primary_start_date,
      primary_proj.expected_completion_date AS primary_expected_completion_date,
      primary_proj.total_amount AS primary_total_amount,
      primary_proj.cover_image_file_id AS primary_cover_image_file_id
    FROM clients c
    LEFT JOIN (
      SELECT client_id, COUNT(*)::int AS project_count, COALESCE(SUM(total_amount), 0) AS total_contracted
      FROM projects
      WHERE firm_id = $1 AND deleted_at IS NULL
      GROUP BY client_id
    ) proj_agg ON proj_agg.client_id = c.id
    LEFT JOIN (
      SELECT client_id, COALESCE(SUM(amount) FILTER (WHERE status = 'Received'), 0) AS total_received
      FROM payments
      WHERE firm_id = $1
      GROUP BY client_id
    ) pay_agg ON pay_agg.client_id = c.id
    LEFT JOIN LATERAL (
      SELECT id, name, location, status, start_date, expected_completion_date, total_amount, cover_image_file_id
      FROM projects
      WHERE client_id = c.id AND firm_id = $1 AND deleted_at IS NULL
      ORDER BY created_at ASC
      LIMIT 1
    ) primary_proj ON TRUE
    ${whereClause}
    ORDER BY c.created_at DESC`,
    params
  );

  const canFinancial = Boolean(req.user.permissions?.canAccessFinancials);
  res.json({
    clients: canFinancial
      ? result.rows
      : result.rows.map((c) => ({
          ...c,
          total_contracted: null,
          total_received: null,
          pending_amount: null,
          primary_total_amount: null
        }))
  });
});

export const getClient = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid client ID.', 400);

  const clientRes = await query('SELECT * FROM clients WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL', [id, firmId]);
  const client = clientRes.rows[0];
  if (!client) throw new AppError('Client not found.', 404);

  const [projectsRes, paymentsRes, filesCountRes] = await Promise.all([
    query(
      `SELECT
        p.*,
        COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received'), 0)::numeric(14,2) AS received_amount,
        GREATEST(p.total_amount - COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received'), 0), 0)::numeric(14,2) AS pending_amount,
        (SELECT COUNT(*)::int FROM project_folders pf WHERE pf.project_id = p.id AND pf.firm_id = $2) AS folder_count,
        (SELECT COUNT(*)::int FROM files f WHERE f.project_id = p.id AND f.firm_id = $2 AND f.deleted_at IS NULL) AS file_count,
        (SELECT COUNT(*)::int FROM files f WHERE f.project_id = p.id AND f.firm_id = $2 AND f.file_kind = 'image' AND f.deleted_at IS NULL) AS image_count
      FROM projects p
      LEFT JOIN payments pay ON pay.project_id = p.id AND pay.firm_id = $2
      WHERE p.client_id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL
      GROUP BY p.id
      ORDER BY p.created_at DESC`,
      [id, firmId]
    ),
    query(
      `SELECT pay.*, p.name AS project_name, p.project_code
       FROM payments pay
       JOIN projects p ON p.id = pay.project_id AND p.deleted_at IS NULL
       WHERE pay.client_id = $1 AND pay.firm_id = $2
       ORDER BY pay.payment_date DESC, pay.created_at DESC`,
      [id, firmId]
    ),
    query(
      `SELECT COUNT(*)::int AS total_files
       FROM files f
       JOIN projects p ON p.id = f.project_id AND p.deleted_at IS NULL
       WHERE f.client_id = $1 AND f.firm_id = $2 AND f.deleted_at IS NULL`,
      [id, firmId]
    )
  ]);

  const canFinancial = Boolean(req.user.permissions?.canAccessFinancials);
  const totalContracted = projectsRes.rows.reduce((sum, p) => sum + Number(p.total_amount || 0), 0);
  const totalReceived = projectsRes.rows.reduce((sum, p) => sum + Number(p.received_amount || 0), 0);

  res.json({
    client,
    projects: canFinancial
      ? projectsRes.rows
      : projectsRes.rows.map((p) => ({
          ...p,
          total_amount: null,
          received_amount: null,
          pending_amount: null
        })),
    payments: canFinancial ? paymentsRes.rows : [],
    canAccessFinancials: canFinancial,
    summary: {
      projectCount: projectsRes.rows.length,
      totalFiles: filesCountRes.rows[0]?.total_files || 0,
      totalContracted: canFinancial ? totalContracted : null,
      totalReceived: canFinancial ? totalReceived : null,
      pendingAmount: canFinancial ? Math.max(totalContracted - totalReceived, 0) : null
    }
  });
});

export const createClient = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const fullName = String(req.body?.full_name || '').trim();
  const namePrefix = String(req.body?.name_prefix || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const address = String(req.body?.address || '').trim();
  const company = String(req.body?.company || '').trim();
  const notes = String(req.body?.notes || '').trim();

  const projectName = String(req.body?.project_name || '').trim();
  const projectLocation = String(req.body?.project_location || address || '').trim();
  const startDate = req.body?.start_date || new Date().toISOString().slice(0, 10);
  const expectedCompletionDate = req.body?.expected_completion_date || null;
  const projectStatus = req.body?.project_status || 'Planning';
  const totalAmount = Number(req.body?.total_amount ?? 0);

  if (!fullName) throw new AppError('Client full name is required.', 400);
  if (!phone) throw new AppError('Client phone number is required.', 400);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Please provide a valid email address.', 400);
  }
  if (projectName) {
    if (!PROJECT_STATUSES.includes(projectStatus)) {
      throw new AppError('Invalid project status.', 400);
    }
    if (Number.isNaN(totalAmount) || totalAmount < 0) {
      throw new AppError('Total project amount must be a valid non-negative number.', 400);
    }
    if (expectedCompletionDate && new Date(expectedCompletionDate) < new Date(startDate)) {
      throw new AppError('Expected completion date cannot be earlier than start date.', 400);
    }
  }

  const created = await withTransaction(async (tx) => {
    const clientRes = await tx.query(
      `INSERT INTO clients (firm_id, full_name, name_prefix, phone, email, address, company, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [firmId, fullName, namePrefix, phone, email, address, company, notes, req.user.id]
    );
    const client = clientRes.rows[0];

    let project = null;
    if (projectName) {
      const projectCode = await generateUniqueProjectCode(tx, firmId);
      const projectRes = await tx.query(
        `INSERT INTO projects
         (firm_id, client_id, project_code, name, location, start_date, expected_completion_date, status, total_amount, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          firmId,
          client.id,
          projectCode,
          projectName,
          projectLocation,
          startDate,
          expectedCompletionDate || null,
          projectStatus,
          totalAmount,
          notes,
          req.user.id
        ]
      );
      project = projectRes.rows[0];

      for (const folder of DEFAULT_PROJECT_FOLDERS) {
        await tx.query(
          `INSERT INTO project_folders (firm_id, project_id, name, slug, category, sort_order, is_default)
           VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
          [firmId, project.id, folder.name, folder.slug, folder.category, folder.sortOrder]
        );
      }
    }

    await recordActivity(
      {
        firmId,
        userId: req.user.id,
        userName: req.user.full_name,
        action: 'create_client',
        entityType: 'client',
        entityId: client.id,
        clientId: client.id,
        projectId: project?.id || null,
        summary: project
          ? `Added client ${client.display_name || client.full_name} and initialized workspace "${project.name}" with 10 default folders`
          : `Added client ${client.display_name || client.full_name}`
      },
      tx
    );

    return { client, project };
  });

  res.status(201).json(created);
});

export const updateClient = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid client ID.', 400);

  const existing = await query('SELECT * FROM clients WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL', [id, firmId]);
  if (existing.rowCount === 0) throw new AppError('Client not found.', 404);

  const fullName = String(req.body?.full_name ?? existing.rows[0].full_name).trim();
  const namePrefix = String(req.body?.name_prefix ?? existing.rows[0].name_prefix ?? '').trim();
  const phone = String(req.body?.phone ?? existing.rows[0].phone).trim();
  const email = String(req.body?.email ?? existing.rows[0].email).trim().toLowerCase();
  const address = String(req.body?.address ?? existing.rows[0].address).trim();
  const company = String(req.body?.company ?? existing.rows[0].company).trim();
  const notes = String(req.body?.notes ?? existing.rows[0].notes).trim();

  if (!fullName) throw new AppError('Client full name is required.', 400);
  if (!phone) throw new AppError('Client phone number is required.', 400);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Please provide a valid email address.', 400);
  }

  const updated = await query(
    `UPDATE clients
     SET full_name = $1, name_prefix = $2, phone = $3, email = $4, address = $5, company = $6, notes = $7, updated_at = NOW()
     WHERE id = $8 AND firm_id = $9 AND deleted_at IS NULL
     RETURNING *`,
    [fullName, namePrefix, phone, email, address, company, notes, id, firmId]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'update_client',
    entityType: 'client',
    entityId: id,
    clientId: id,
    summary: `Updated client profile for ${existing.rows[0].display_name || fullName}`
  });

  res.json({ client: updated.rows[0] });
});

export const getClientDeleteImpact = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid client ID.', 400);

  const clientRes = await query(
    'SELECT id, full_name, name_prefix, display_name FROM clients WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL',
    [id, firmId]
  );
  if (clientRes.rowCount === 0) throw new AppError('Client not found.', 404);

  const impactRes = await query(
    `SELECT
      (SELECT COUNT(*)::int FROM projects WHERE client_id = $1 AND firm_id = $2 AND deleted_at IS NULL) AS projects,
      (SELECT COUNT(*)::int FROM project_folders pf JOIN projects p ON p.id = pf.project_id
         WHERE p.client_id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL) AS folders,
      (SELECT COUNT(*)::int FROM files f JOIN projects p ON p.id = f.project_id
         WHERE f.client_id = $1 AND f.firm_id = $2 AND p.deleted_at IS NULL AND f.deleted_at IS NULL) AS files,
      (SELECT COALESCE(SUM(f.file_size), 0)::bigint FROM files f JOIN projects p ON p.id = f.project_id
         WHERE f.client_id = $1 AND f.firm_id = $2 AND p.deleted_at IS NULL AND f.deleted_at IS NULL) AS file_bytes,
      (SELECT COUNT(*)::int FROM payments pay JOIN projects p ON p.id = pay.project_id
         WHERE pay.client_id = $1 AND pay.firm_id = $2 AND p.deleted_at IS NULL) AS payments,
      (SELECT COUNT(*)::int FROM project_milestones m JOIN projects p ON p.id = m.project_id
         WHERE p.client_id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL) AS milestones,
      (SELECT COUNT(*)::int FROM project_suggestions ps JOIN projects p ON p.id = ps.project_id
         WHERE ps.client_id = $1 AND ps.firm_id = $2 AND p.deleted_at IS NULL) AS suggestions,
      (SELECT COUNT(*)::int FROM presentations pr JOIN projects p ON p.id = pr.project_id
         WHERE p.client_id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL) AS presentations`,
    [id, firmId]
  );

  res.json({ client: clientRes.rows[0], impact: impactRes.rows[0] });
});

export const deleteClient = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid client ID.', 400);

  const clientRes = await query(
    'SELECT * FROM clients WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL',
    [id, firmId]
  );
  if (clientRes.rowCount === 0) throw new AppError('Client not found.', 404);
  const client = clientRes.rows[0];

  const projectsRes = await query(
    'SELECT COUNT(*)::int AS cnt FROM projects WHERE client_id = $1 AND firm_id = $2 AND deleted_at IS NULL',
    [id, firmId]
  );

  // Soft delete only. Projects, files, folders, payments and storage objects stay untouched
  // and recoverable until an authorised user permanently deletes the client from Recycle Bin.
  await query(
    'UPDATE clients SET deleted_at = NOW(), deleted_by = $1, updated_at = NOW() WHERE id = $2 AND firm_id = $3 AND deleted_at IS NULL',
    [req.user.id, id, firmId]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'delete_client',
    entityType: 'client',
    entityId: id,
    clientId: id,
    summary: `Moved client ${client.display_name || client.full_name} (${projectsRes.rows[0]?.cnt || 0} project workspace(s)) to Recycle Bin`
  });

  res.json({ ok: true, trashedClientId: id, recoverable: true });
});
