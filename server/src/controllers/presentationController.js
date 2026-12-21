import { query, withTransaction } from '../db/index.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { isValidUuid } from '../utils/formatters.js';
import { recordActivity } from '../services/activityService.js';
import { archiveDeletedRecord } from '../services/trashService.js';

/**
 * Returns ONLY approved/presentable visual slides strictly scoped to a single project & firm.
 * Intentionally excludes payments, private financial totals, internal client emails/phones, and other firms.
 */
export const getPresentationCandidates = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId)) throw new AppError('Invalid project ID.', 400);

  const projRes = await query(
    `SELECT p.id, p.name, p.project_code, p.location, p.status,
            c.display_name AS client_name, f.firm_name, f.tagline
     FROM projects p
     JOIN clients c ON c.id = p.client_id
     JOIN firms f ON f.id = p.firm_id
     WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL AND c.deleted_at IS NULL`,
    [projectId, firmId]
  );
  if (projRes.rowCount === 0) throw new AppError('Project not found.', 404);
  const project = projRes.rows[0];

  const [filesRes, suggestionsRes] = await Promise.all([
    query(
      `SELECT
        f.id,
        f.original_name,
        f.description,
        f.drawing_type,
        f.tags,
        f.current_version,
        f.file_url,
        f.created_at,
        pf.id AS folder_id,
        pf.name AS folder_name,
        pf.category AS folder_category
       FROM files f
       JOIN project_folders pf ON pf.id = f.folder_id
       WHERE f.project_id = $1
         AND f.firm_id = $2
         AND f.deleted_at IS NULL
         AND f.file_kind = 'image'
       ORDER BY pf.sort_order ASC, f.created_at DESC`,
      [projectId, firmId]
    ),
    query(
      `SELECT
        si.id AS image_id,
        si.original_name,
        si.file_url,
        ds.id AS suggestion_id,
        ds.title AS suggestion_title,
        ds.description AS suggestion_description,
        sc.name AS category_name,
        ps.status AS link_status,
        ps.architect_notes,
        si.created_at
       FROM project_suggestions ps
       JOIN design_suggestions ds ON ds.id = ps.suggestion_id
       JOIN suggestion_categories sc ON sc.id = ds.category_id
       JOIN suggestion_images si ON si.suggestion_id = ds.id
       WHERE ps.project_id = $1 AND ps.firm_id = $2 AND si.firm_id = $2
       ORDER BY ps.created_at DESC, si.sort_order ASC`,
      [projectId, firmId]
    )
  ]);

  const slides = [
    ...filesRes.rows.map((f) => ({
      slide_key: `file:${f.id}`,
      kind: 'file',
      id: f.id,
      title: f.original_name,
      caption: f.description || f.drawing_type || '',
      category: f.folder_name,
      folder_category: f.folder_category,
      folder_id: f.folder_id,
      version_number: f.current_version || 1,
      content_url: f.file_url || `/api/files/${f.id}/content`,
      created_at: f.created_at
    })),
    ...suggestionsRes.rows.map((s) => ({
      slide_key: `suggestion:${s.image_id}`,
      kind: 'suggestion_image',
      id: s.image_id,
      title: s.suggestion_title,
      caption: s.architect_notes || s.suggestion_description || '',
      category: `Design Suggestion · ${s.category_name}`,
      folder_category: 'design_suggestions',
      folder_id: 'suggestions',
      version_number: null,
      link_status: s.link_status,
      content_url: s.file_url || `/api/suggestions/images/${s.image_id}/content`,
      created_at: s.created_at
    }))
  ];

  res.json({ project, slides });
});

export const listPresentations = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId)) throw new AppError('Invalid project ID.', 400);

  const projCheck = await query(
    'SELECT p.id FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL AND c.deleted_at IS NULL',
    [projectId, firmId]
  );
  if (projCheck.rowCount === 0) throw new AppError('Project not found.', 404);

  const result = await query(
    `SELECT pr.*, u.full_name AS created_by_name
     FROM presentations pr
     LEFT JOIN users u ON u.id = pr.created_by
     WHERE pr.project_id = $1 AND pr.firm_id = $2
     ORDER BY pr.updated_at DESC`,
    [projectId, firmId]
  );

  res.json({ presentations: result.rows });
});

export const createPresentation = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId)) throw new AppError('Invalid project ID.', 400);

  const title = String(req.body?.title || '').trim();
  const notes = String(req.body?.notes || '').trim();
  const rawItems = Array.isArray(req.body?.selected_items) ? req.body.selected_items : [];

  if (!title) throw new AppError('Presentation title is required.', 400);
  if (!rawItems.length) throw new AppError('Select at least one image slide for the presentation.', 400);

  const projRes = await query(
    'SELECT p.id, p.name, p.client_id FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL AND c.deleted_at IS NULL',
    [projectId, firmId]
  );
  if (projRes.rowCount === 0) throw new AppError('Project not found.', 404);
  const proj = projRes.rows[0];

  // Validate every selected item belongs to this firm and project (no cross-project or cross-firm leakage)
  const fileIds = rawItems
    .filter((i) => i.kind === 'file' && isValidUuid(i.id))
    .map((i) => i.id);
  const sugImgIds = rawItems
    .filter((i) => i.kind === 'suggestion_image' && isValidUuid(i.id))
    .map((i) => i.id);

  const validFileSet = new Set();
  if (fileIds.length) {
    const fRes = await query(
      `SELECT id FROM files
       WHERE firm_id = $1 AND project_id = $2 AND deleted_at IS NULL AND file_kind = 'image' AND id = ANY($3::uuid[])`,
      [firmId, projectId, fileIds]
    );
    fRes.rows.forEach((r) => validFileSet.add(r.id));
  }

  const validSugImgSet = new Set();
  if (sugImgIds.length) {
    const sRes = await query(
      `SELECT si.id
       FROM suggestion_images si
       JOIN project_suggestions ps ON ps.suggestion_id = si.suggestion_id
       WHERE si.firm_id = $1 AND ps.firm_id = $1 AND ps.project_id = $2 AND si.id = ANY($3::uuid[])`,
      [firmId, projectId, sugImgIds]
    );
    sRes.rows.forEach((r) => validSugImgSet.add(r.id));
  }

  const sanitizedItems = rawItems
    .filter(
      (i) =>
        (i.kind === 'file' && validFileSet.has(i.id)) ||
        (i.kind === 'suggestion_image' && validSugImgSet.has(i.id))
    )
    .map((i) => ({
      kind: i.kind,
      id: i.id,
      caption: String(i.caption || '').trim().slice(0, 300)
    }));

  if (!sanitizedItems.length) {
    throw new AppError('No valid project-scoped image slides were selected.', 400);
  }

  const inserted = await query(
    `INSERT INTO presentations (firm_id, project_id, title, notes, selected_items, created_by)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)
     RETURNING *`,
    [firmId, projectId, title, notes, JSON.stringify(sanitizedItems), req.user.id]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'create_presentation',
    entityType: 'presentation',
    entityId: inserted.rows[0].id,
    clientId: proj.client_id,
    projectId,
    summary: `Prepared Client Presentation "${title}" (${sanitizedItems.length} slides)`
  });

  res.status(201).json({ presentation: inserted.rows[0] });
});

export const deletePresentation = asyncHandler(async (req, res) => {
  const { projectId, presId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId) || !isValidUuid(presId)) {
    throw new AppError('Invalid project or presentation ID.', 400);
  }

  const existingRes = await query(
    'SELECT * FROM presentations WHERE id = $1 AND project_id = $2 AND firm_id = $3',
    [presId, projectId, firmId]
  );
  if (existingRes.rowCount === 0) throw new AppError('Presentation deck not found.', 404);
  const existing = existingRes.rows[0];

  await withTransaction(async (tx) => {
    await archiveDeletedRecord(
      {
        firmId,
        entityType: 'presentation',
        entityId: presId,
        label: `Presentation "${existing.title}"`,
        payload: { row: existing },
        projectId,
        deletedBy: req.user.id
      },
      tx
    );
    await tx.query('DELETE FROM presentations WHERE id = $1 AND project_id = $2 AND firm_id = $3', [presId, projectId, firmId]);
  });

  res.json({ ok: true, trashedPresentationId: presId, recoverable: true });
});
