import { query, withTransaction } from '../db/index.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { isValidUuid } from '../utils/formatters.js';
import {
  getStorageProviderByName,
  getStorageStatus
} from '../services/storage/index.js';
import { recordActivity } from '../services/activityService.js';
import { persistFilesToProjectFolder, withFileUrl } from '../services/uploadService.js';

function parseTagsInput(rawTags) {
  if (rawTags === undefined) return undefined;
  if (Array.isArray(rawTags)) {
    return Array.from(new Set(rawTags.map((t) => String(t).trim()).filter(Boolean))).slice(0, 25);
  }
  const str = String(rawTags || '').trim();
  if (!str) return [];
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return Array.from(new Set(parsed.map((t) => String(t).trim()).filter(Boolean))).slice(0, 25);
      }
    } catch {
      // fall through
    }
  }
  return Array.from(
    new Set(
      str
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ).slice(0, 25);
}

export const getFileStorageStatus = asyncHandler(async (_req, res) => {
  const status = await getStorageStatus();
  res.json(status);
});

export const uploadFiles = asyncHandler(async (req, res) => {
  const { projectId, folderId } = req.params;
  const imageOnly = req.body?.upload_mode === 'image_only';

  const result = await persistFilesToProjectFolder({
    firmId: req.user.firm_id,
    userId: req.user.id,
    userName: req.user.full_name,
    projectId,
    folderId,
    uploadedList: req.files || [],
    description: String(req.body?.description || '').trim(),
    drawingType: String(req.body?.drawing_type || '').trim(),
    uploadBatchId: req.body?.upload_batch_id || req.headers['x-upload-batch-id'] || '',
    imageOnly
  });

  res.status(result.partial ? 207 : 201).json(result);
});

export const uploadGalleryImages = asyncHandler(async (req, res) => {
  const projectId = String(req.body?.project_id || '').trim();
  const folderId = String(req.body?.folder_id || '').trim();

  const result = await persistFilesToProjectFolder({
    firmId: req.user.firm_id,
    userId: req.user.id,
    userName: req.user.full_name,
    projectId,
    folderId,
    uploadedList: req.files || [],
    description: String(req.body?.description || '').trim(),
    drawingType: String(req.body?.drawing_type || '').trim(),
    uploadBatchId: req.body?.upload_batch_id || req.headers['x-upload-batch-id'] || '',
    imageOnly: true
  });

  res.status(result.partial ? 207 : 201).json(result);
});

export const listProjectFiles = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId)) throw new AppError('Invalid project ID.', 400);

  const projCheck = await query(
    'SELECT p.id FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL AND c.deleted_at IS NULL',
    [projectId, firmId]
  );
  if (projCheck.rowCount === 0) throw new AppError('Project not found.', 404);

  const folderId = String(req.query?.folder_id || '').trim();
  const search = String(req.query?.search || '').trim();
  const fileKind = String(req.query?.file_kind || '').trim();
  const drawingType = String(req.query?.drawing_type || '').trim();

  const conditions = ['f.project_id = $1', 'f.firm_id = $2', 'f.deleted_at IS NULL'];
  const params = [projectId, firmId];

  if (folderId) {
    if (!isValidUuid(folderId)) throw new AppError('Invalid folder_id.', 400);
    const folderCheck = await query(
      'SELECT id FROM project_folders WHERE id = $1 AND project_id = $2 AND firm_id = $3',
      [folderId, projectId, firmId]
    );
    if (folderCheck.rowCount === 0) {
      throw new AppError('Folder does not belong to this project.', 404);
    }
    params.push(folderId);
    conditions.push(`f.folder_id = $${params.length}`);
  }

  if (fileKind && ['image', 'pdf', 'video', 'document'].includes(fileKind)) {
    params.push(fileKind);
    conditions.push(`f.file_kind = $${params.length}`);
  }

  if (drawingType) {
    params.push(drawingType);
    conditions.push(`f.drawing_type = $${params.length}`);
  }

  if (search) {
    params.push(`%${search}%`);
    conditions.push(
      `(f.original_name ILIKE $${params.length} OR f.description ILIKE $${params.length} OR f.drawing_type ILIKE $${params.length} OR f.tags::text ILIKE $${params.length})`
    );
  }

  const result = await query(
    `SELECT
      f.*,
      pf.name AS folder_name,
      pf.category AS folder_category,
      p.name AS project_name,
      c.display_name AS client_name,
      u.full_name AS uploaded_by_name
    FROM files f
    JOIN project_folders pf ON pf.id = f.folder_id
    JOIN projects p ON p.id = f.project_id
    JOIN clients c ON c.id = f.client_id
    LEFT JOIN users u ON u.id = f.uploaded_by
    WHERE ${conditions.join(' AND ')}
    ORDER BY f.created_at DESC`,
    params
  );

  res.json({ files: result.rows.map(withFileUrl) });
});

export const listGalleryImages = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const clientId = String(req.query?.client_id || '').trim();
  const projectId = String(req.query?.project_id || '').trim();
  const folderId = String(req.query?.folder_id || '').trim();
  const category = String(req.query?.category || '').trim();
  const tag = String(req.query?.tag || '').trim();
  const search = String(req.query?.search || '').trim();
  const dateFrom = String(req.query?.date_from || '').trim();
  const dateTo = String(req.query?.date_to || '').trim();
  const favoriteOnly =
    req.query?.favorite_only === '1' || req.query?.favorite_only === 'true';
  const recentOnly = req.query?.recent_only === '1' || req.query?.recent_only === 'true';
  const sort = String(req.query?.sort || 'newest').trim();

  const page = Math.max(Number(req.query?.page || 1), 1);
  const limitRaw = Number(req.query?.limit || 48);
  const limit = Math.min(Math.max(Number.isNaN(limitRaw) ? 48 : limitRaw, 1), 200);
  const offset = (page - 1) * limit;

  const conditions = [
    `f.firm_id = $1`,
    `f.file_kind = 'image'`,
    `f.deleted_at IS NULL`,
    `p.deleted_at IS NULL`,
    `c.deleted_at IS NULL`
  ];
  const params = [firmId];

  if (clientId && isValidUuid(clientId)) {
    params.push(clientId);
    conditions.push(`f.client_id = $${params.length}`);
  }

  if (projectId && isValidUuid(projectId)) {
    params.push(projectId);
    conditions.push(`f.project_id = $${params.length}`);
  }

  if (folderId && isValidUuid(folderId)) {
    params.push(folderId);
    conditions.push(`f.folder_id = $${params.length}`);
  }

  if (category) {
    params.push(category);
    conditions.push(`pf.category = $${params.length}`);
  }

  if (tag) {
    params.push(JSON.stringify([tag]));
    conditions.push(`f.tags @> $${params.length}::jsonb`);
  }

  if (favoriteOnly) {
    conditions.push(`f.is_favorite = TRUE`);
  }

  if (recentOnly) {
    conditions.push(`f.created_at >= (NOW() - INTERVAL '30 days')`);
  }

  if (dateFrom) {
    params.push(dateFrom);
    conditions.push(`f.created_at::date >= $${params.length}::date`);
  }

  if (dateTo) {
    params.push(dateTo);
    conditions.push(`f.created_at::date <= $${params.length}::date`);
  }

  if (search) {
    params.push(`%${search}%`);
    const pIdx = params.length;
    conditions.push(`(
      f.original_name ILIKE $${pIdx}
      OR f.description ILIKE $${pIdx}
      OR f.drawing_type ILIKE $${pIdx}
      OR f.tags::text ILIKE $${pIdx}
      OR p.name ILIKE $${pIdx}
      OR p.project_code ILIKE $${pIdx}
      OR c.display_name ILIKE $${pIdx}
      OR pf.name ILIKE $${pIdx}
      OR EXISTS (
        SELECT 1 FROM design_revisions dr
        WHERE dr.file_id = f.id AND dr.firm_id = $1
          AND (dr.revision_label ILIKE $${pIdx} OR dr.description ILIKE $${pIdx} OR dr.original_name ILIKE $${pIdx})
      )
    )`);
  }

  const orderMap = {
    newest: 'f.created_at DESC',
    oldest: 'f.created_at ASC',
    name_asc: 'f.original_name ASC',
    name_desc: 'f.original_name DESC',
    category: 'pf.name ASC, f.created_at DESC',
    size_desc: 'f.file_size DESC'
  };
  const orderBy = orderMap[sort] || orderMap.newest;
  const whereClause = conditions.join(' AND ');

  const [countRes, listRes, tagsRes] = await Promise.all([
    query(
      `SELECT COUNT(*)::int AS total
       FROM files f
       JOIN project_folders pf ON pf.id = f.folder_id
       JOIN projects p ON p.id = f.project_id
       JOIN clients c ON c.id = f.client_id
       WHERE ${whereClause}`,
      params
    ),
    query(
      `SELECT
        f.*,
        pf.name AS folder_name,
        pf.category AS folder_category,
        p.name AS project_name,
        p.project_code,
        c.display_name AS client_name
      FROM files f
      JOIN project_folders pf ON pf.id = f.folder_id
      JOIN projects p ON p.id = f.project_id
      JOIN clients c ON c.id = f.client_id
      WHERE ${whereClause}
      ORDER BY ${orderBy}
      LIMIT ${limit} OFFSET ${offset}`,
      params
    ),
    query(
      `SELECT DISTINCT jsonb_array_elements_text(tags) AS tag
       FROM files
       WHERE firm_id = $1 AND deleted_at IS NULL AND file_kind = 'image'
       ORDER BY tag ASC`,
      [firmId]
    ).catch(() => ({ rows: [] }))
  ]);

  const total = countRes.rows[0]?.total || 0;

  res.json({
    images: listRes.rows.map(withFileUrl),
    availableTags: tagsRes.rows.map((r) => r.tag),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(Math.ceil(total / limit), 1)
    }
  });
});

export const listPlansAndDesigns = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const clientId = String(req.query?.client_id || '').trim();
  const projectId = String(req.query?.project_id || '').trim();
  const drawingType = String(req.query?.drawing_type || '').trim();
  const fileKind = String(req.query?.file_kind || '').trim();
  const search = String(req.query?.search || '').trim();

  const conditions = [
    `f.firm_id = $1`,
    `f.deleted_at IS NULL`,
    `p.deleted_at IS NULL`,
    `c.deleted_at IS NULL`,
    `(pf.category IN ('plans_drawings', 'exterior_designs', 'interior_designs', 'electrical_designs', 'plumbing_designs') OR f.drawing_type <> '')`
  ];
  const params = [firmId];

  if (clientId && isValidUuid(clientId)) {
    params.push(clientId);
    conditions.push(`f.client_id = $${params.length}`);
  }

  if (projectId && isValidUuid(projectId)) {
    params.push(projectId);
    conditions.push(`f.project_id = $${params.length}`);
  }

  if (drawingType) {
    params.push(drawingType);
    conditions.push(`f.drawing_type = $${params.length}`);
  }

  if (fileKind && ['image', 'pdf', 'document', 'video'].includes(fileKind)) {
    params.push(fileKind);
    conditions.push(`f.file_kind = $${params.length}`);
  }

  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(
      f.original_name ILIKE $${params.length}
      OR f.description ILIKE $${params.length}
      OR f.drawing_type ILIKE $${params.length}
      OR p.name ILIKE $${params.length}
      OR c.display_name ILIKE $${params.length}
    )`);
  }

  const result = await query(
    `SELECT
      f.*,
      pf.name AS folder_name,
      pf.category AS folder_category,
      p.name AS project_name,
      p.project_code,
      p.status AS project_status,
      c.display_name AS client_name
    FROM files f
    JOIN project_folders pf ON pf.id = f.folder_id
    JOIN projects p ON p.id = f.project_id
    JOIN clients c ON c.id = f.client_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY p.name ASC, f.created_at DESC`,
    params
  );

  res.json({ files: result.rows.map(withFileUrl) });
});

export const getFileSignedUrl = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid file ID.', 400);

  const fileRes = await query(
    `SELECT f.* FROM files f
     JOIN projects p ON p.id = f.project_id
     JOIN clients c ON c.id = f.client_id
     WHERE f.id = $1 AND f.firm_id = $2 AND f.deleted_at IS NULL AND p.deleted_at IS NULL AND c.deleted_at IS NULL`,
    [id, firmId]
  );
  if (fileRes.rowCount === 0) throw new AppError('File not found.', 404);
  const file = fileRes.rows[0];

  let target = file;
  if (file.active_revision_id) {
    const revRes = await query(
      'SELECT * FROM design_revisions WHERE id = $1 AND file_id = $2 AND firm_id = $3',
      [file.active_revision_id, id, firmId]
    );
    if (revRes.rowCount > 0) {
      target = revRes.rows[0];
    }
  }

  const expiresInSeconds = 120;
  if (target.storage_provider === 'supabase') {
    const storage = getStorageProviderByName('supabase');
    const signedUrl = await storage.createSignedUrl(target.storage_key, expiresInSeconds);
    return res.json({
      signedUrl,
      expiresInSeconds,
      provider: 'supabase'
    });
  }

  return res.json({
    signedUrl: `/api/files/${id}/content`,
    expiresInSeconds,
    provider: target.storage_provider || 'local'
  });
});

export const streamFileContent = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid file ID.', 400);

  // Enforce firm isolation and exclude deleted Recycle Bin items from normal file URLs
  const fileRes = await query(
    `SELECT f.* FROM files f
     JOIN projects p ON p.id = f.project_id
     JOIN clients c ON c.id = f.client_id
     WHERE f.id = $1 AND f.firm_id = $2 AND f.deleted_at IS NULL AND p.deleted_at IS NULL AND c.deleted_at IS NULL`,
    [id, firmId]
  );
  if (fileRes.rowCount === 0) throw new AppError('File not found.', 404);
  const file = fileRes.rows[0];

  let target = file;
  if (file.active_revision_id) {
    const revRes = await query(
      'SELECT * FROM design_revisions WHERE id = $1 AND file_id = $2 AND firm_id = $3',
      [file.active_revision_id, id, firmId]
    );
    if (revRes.rowCount > 0) {
      target = revRes.rows[0];
    }
  }

  const storage = getStorageProviderByName(target.storage_provider);
  let streamInfo;
  try {
    streamInfo = await storage.getFileStream(target.storage_key, target);
  } catch {
    throw new AppError('File content is unavailable on storage.', 404);
  }

  const isDownload = req.query?.download === '1' || req.query?.download === 'true';
  const disposition = isDownload ? 'attachment' : 'inline';
  const encodedName = encodeURIComponent(target.original_name);

  res.setHeader('Content-Type', target.mime_type || 'application/octet-stream');
  if (streamInfo.size) {
    res.setHeader('Content-Length', streamInfo.size);
  }
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${target.original_name.replace(/"/g, '')}"; filename*=UTF-8''${encodedName}`
  );
  res.setHeader('Cache-Control', 'private, max-age=300');

  streamInfo.stream.pipe(res);
});

export const updateFile = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid file ID.', 400);

  const existingRes = await query(
    'SELECT * FROM files WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL',
    [id, firmId]
  );
  if (existingRes.rowCount === 0) throw new AppError('File not found.', 404);
  const existing = existingRes.rows[0];

  const originalName = String(req.body?.original_name ?? existing.original_name).trim();
  const description = String(req.body?.description ?? existing.description).trim();
  const drawingType = String(req.body?.drawing_type ?? existing.drawing_type).trim();
  const parsedTags =
    req.body?.tags !== undefined ? parseTagsInput(req.body.tags) : existing.tags || [];
  const isFavorite =
    req.body?.is_favorite !== undefined
      ? Boolean(req.body.is_favorite)
      : Boolean(existing.is_favorite);

  if (!originalName) throw new AppError('File name cannot be empty.', 400);

  const updated = await query(
    `UPDATE files
     SET original_name = $1, description = $2, drawing_type = $3,
         tags = $4::jsonb, is_favorite = $5, updated_at = NOW()
     WHERE id = $6 AND firm_id = $7
     RETURNING *`,
    [originalName, description, drawingType, JSON.stringify(parsedTags), isFavorite, id, firmId]
  );

  if (req.body?.set_as_cover === true && existing.file_kind === 'image') {
    await query(
      'UPDATE projects SET cover_image_file_id = $1, updated_at = NOW() WHERE id = $2 AND firm_id = $3',
      [id, existing.project_id, firmId]
    );
  }

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'update_file',
    entityType: 'file',
    entityId: id,
    clientId: existing.client_id,
    projectId: existing.project_id,
    summary: `Updated file "${originalName}"`
  });

  res.json({ file: withFileUrl(updated.rows[0]) });
});

export const deleteFile = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid file ID.', 400);

  const fileRes = await query(
    `SELECT f.*, pf.name AS current_folder_name
     FROM files f
     LEFT JOIN project_folders pf ON pf.id = f.folder_id
     WHERE f.id = $1 AND f.firm_id = $2 AND f.deleted_at IS NULL`,
    [id, firmId]
  );
  if (fileRes.rowCount === 0) throw new AppError('File not found.', 404);
  const file = fileRes.rows[0];

  await withTransaction(async (tx) => {
    await tx.query(
      'UPDATE projects SET cover_image_file_id = NULL WHERE id = $1 AND firm_id = $2 AND cover_image_file_id = $3',
      [file.project_id, firmId, id]
    );

    await tx.query(
      `UPDATE files
       SET deleted_at = NOW(),
           deleted_by = $1,
           original_folder_name = COALESCE(NULLIF($2, ''), original_folder_name),
           updated_at = NOW()
       WHERE id = $3 AND firm_id = $4`,
      [req.user.id, file.current_folder_name || '', id, firmId]
    );

    const nextImg = await tx.query(
      `SELECT id FROM files
       WHERE project_id = $1 AND firm_id = $2 AND file_kind = 'image' AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [file.project_id, firmId]
    );
    if (nextImg.rowCount > 0) {
      await tx.query(
        'UPDATE projects SET cover_image_file_id = COALESCE(cover_image_file_id, $1) WHERE id = $2 AND firm_id = $3',
        [nextImg.rows[0].id, file.project_id, firmId]
      );
    }
  });

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'soft_delete_file',
    entityType: 'file',
    entityId: id,
    clientId: file.client_id,
    projectId: file.project_id,
    summary: `Moved "${file.original_name}" to Recycle Bin`
  });

  res.json({ ok: true, softDeleted: true, deletedFileId: id });
});
