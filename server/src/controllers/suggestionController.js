import crypto from 'node:crypto';
import { query, withTransaction } from '../db/index.js';
import { DEFAULT_SUGGESTION_CATEGORIES, SUGGESTION_STATUSES } from '../config/constants.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { isValidUuid, slugifyFolderName } from '../utils/formatters.js';
import { getStorageProvider, getStorageProviderByName } from '../services/storage/index.js';
import { recordActivity } from '../services/activityService.js';
import { archiveDeletedRecord } from '../services/trashService.js';
import {
  validateAndSaveSuggestionImages,
  withSuggestionImageUrl
} from '../services/uploadService.js';

export async function ensureDefaultSuggestionCategories(firmId, dbExec = { query }) {
  for (const cat of DEFAULT_SUGGESTION_CATEGORIES) {
    await dbExec.query(
      `INSERT INTO suggestion_categories (firm_id, name, slug, sort_order, is_default)
       VALUES ($1, $2, $3, $4, TRUE)
       ON CONFLICT (firm_id, name) DO NOTHING`,
      [firmId, cat.name, cat.slug, cat.sortOrder]
    );
  }
}

function parseTagsInput(rawTags) {
  if (!rawTags) return [];
  if (Array.isArray(rawTags)) {
    return Array.from(new Set(rawTags.map((t) => String(t).trim()).filter(Boolean))).slice(0, 20);
  }
  const str = String(rawTags).trim();
  if (!str) return [];
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return Array.from(new Set(parsed.map((t) => String(t).trim()).filter(Boolean))).slice(0, 20);
      }
    } catch {
      // fall through to comma split
    }
  }
  return Array.from(
    new Set(
      str
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ).slice(0, 20);
}

async function hydrateSuggestions(rows, firmId) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);

  const [imagesRes, linksRes] = await Promise.all([
    query(
      `SELECT id, suggestion_id, original_name, file_url, mime_type, file_size, sort_order, created_at
       FROM suggestion_images
       WHERE firm_id = $1 AND suggestion_id = ANY($2::uuid[])
       ORDER BY sort_order ASC, created_at ASC`,
      [firmId, ids]
    ),
    query(
      `SELECT
        ps.id AS link_id,
        ps.suggestion_id,
        ps.project_id,
        ps.client_id,
        ps.status,
        ps.architect_notes,
        ps.updated_at,
        p.name AS project_name,
        p.project_code,
        c.display_name AS client_name
       FROM project_suggestions ps
       JOIN projects p ON p.id = ps.project_id
       JOIN clients c ON c.id = ps.client_id
       WHERE ps.firm_id = $1 AND ps.suggestion_id = ANY($2::uuid[]) AND p.deleted_at IS NULL AND c.deleted_at IS NULL
       ORDER BY ps.created_at DESC`,
      [firmId, ids]
    )
  ]);

  const imagesBySug = new Map();
  for (const img of imagesRes.rows) {
    if (!imagesBySug.has(img.suggestion_id)) imagesBySug.set(img.suggestion_id, []);
    imagesBySug.get(img.suggestion_id).push(withSuggestionImageUrl(img));
  }

  const linksBySug = new Map();
  for (const lnk of linksRes.rows) {
    if (!linksBySug.has(lnk.suggestion_id)) linksBySug.set(lnk.suggestion_id, []);
    linksBySug.get(lnk.suggestion_id).push(lnk);
  }

  return rows.map((r) => ({
    ...r,
    tags: Array.isArray(r.tags) ? r.tags : [],
    images: imagesBySug.get(r.id) || [],
    linked_projects: linksBySug.get(r.id) || []
  }));
}

export const listCategories = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  await ensureDefaultSuggestionCategories(firmId);

  const result = await query(
    `SELECT
      sc.*,
      COUNT(ds.id)::int AS suggestion_count
     FROM suggestion_categories sc
     LEFT JOIN design_suggestions ds ON ds.category_id = sc.id AND ds.firm_id = $1
     WHERE sc.firm_id = $1
     GROUP BY sc.id
     ORDER BY sc.sort_order ASC, sc.created_at ASC`,
    [firmId]
  );

  res.json({ categories: result.rows });
});

export const createCategory = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const name = String(req.body?.name || '').trim();
  if (!name) throw new AppError('Category name is required.', 400);
  if (name.length > 60) throw new AppError('Category name must be 60 characters or less.', 400);

  await ensureDefaultSuggestionCategories(firmId);

  const maxRes = await query(
    'SELECT COALESCE(MAX(sort_order), 10)::int AS max_order FROM suggestion_categories WHERE firm_id = $1',
    [firmId]
  );
  const nextOrder = (maxRes.rows[0]?.max_order || 10) + 1;

  const created = await query(
    `INSERT INTO suggestion_categories (firm_id, name, slug, sort_order, is_default)
     VALUES ($1, $2, $3, $4, FALSE)
     RETURNING *`,
    [firmId, name, slugifyFolderName(name), nextOrder]
  );

  res.status(201).json({ category: { ...created.rows[0], suggestion_count: 0 } });
});

export const listSuggestions = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  await ensureDefaultSuggestionCategories(firmId);

  const categoryId = String(req.query?.category_id || '').trim();
  const search = String(req.query?.search || '').trim();
  const tag = String(req.query?.tag || '').trim();

  const conditions = ['ds.firm_id = $1'];
  const params = [firmId];

  if (categoryId && isValidUuid(categoryId)) {
    params.push(categoryId);
    conditions.push(`ds.category_id = $${params.length}`);
  }

  if (tag) {
    params.push(JSON.stringify([tag]));
    conditions.push(`ds.tags @> $${params.length}::jsonb`);
  }

  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(
      ds.title ILIKE $${params.length}
      OR ds.description ILIKE $${params.length}
      OR sc.name ILIKE $${params.length}
      OR ds.tags::text ILIKE $${params.length}
    )`);
  }

  const result = await query(
    `SELECT
      ds.*,
      sc.name AS category_name,
      sc.slug AS category_slug,
      u.full_name AS created_by_name
     FROM design_suggestions ds
     JOIN suggestion_categories sc ON sc.id = ds.category_id
     LEFT JOIN users u ON u.id = ds.created_by
     WHERE ${conditions.join(' AND ')}
     ORDER BY ds.created_at DESC`,
    params
  );

  const hydrated = await hydrateSuggestions(result.rows, firmId);
  res.json({ suggestions: hydrated });
});

export const createSuggestion = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim();
  const categoryId = String(req.body?.category_id || '').trim();
  const tags = parseTagsInput(req.body?.tags);
  const cleanBatchId = String(req.body?.upload_batch_id || req.headers['x-upload-batch-id'] || '')
    .trim()
    .slice(0, 120);

  if (!title) throw new AppError('Suggestion title is required.', 400);
  if (!isValidUuid(categoryId)) throw new AppError('Valid design category is required.', 400);

  if (cleanBatchId) {
    const existingBatchRes = await query(
      `SELECT ds.*, sc.name AS category_name, sc.slug AS category_slug, u.full_name AS created_by_name
       FROM design_suggestions ds
       JOIN suggestion_categories sc ON sc.id = ds.category_id
       LEFT JOIN users u ON u.id = ds.created_by
       WHERE ds.firm_id = $1 AND ds.upload_batch_id = $2
       LIMIT 1`,
      [firmId, cleanBatchId]
    );
    if (existingBatchRes.rowCount > 0) {
      const [existingSug] = await hydrateSuggestions(existingBatchRes.rows, firmId);
      return res.status(201).json({ suggestion: existingSug, failed: [], deduplicated: true });
    }
  }

  const catRes = await query(
    'SELECT id, name FROM suggestion_categories WHERE id = $1 AND firm_id = $2',
    [categoryId, firmId]
  );
  if (catRes.rowCount === 0) throw new AppError('Selected category does not belong to your firm.', 404);

  const rawFiles = req.files || [];
  const suggestionId = crypto.randomUUID();
  const storage = getStorageProvider();
  let savedStorageArtifacts = [];
  let failedImages = [];

  try {
    await withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO design_suggestions (id, firm_id, category_id, title, description, tags, upload_batch_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
        [
          suggestionId,
          firmId,
          categoryId,
          title,
          description,
          JSON.stringify(tags),
          cleanBatchId,
          req.user.id
        ]
      );

      if (rawFiles.length > 0) {
        const resImgs = await validateAndSaveSuggestionImages(tx, {
          firmId,
          suggestionId,
          userId: req.user.id,
          rawFiles,
          startSortOrder: 0
        });
        savedStorageArtifacts = resImgs.savedArtifacts;
        failedImages = resImgs.failed;
      }

      await recordActivity(
        {
          firmId,
          userId: req.user.id,
          userName: req.user.full_name,
          action: 'create_suggestion',
          entityType: 'suggestion',
          entityId: suggestionId,
          summary: `Added design suggestion "${title}" (${catRes.rows[0].name})`
        },
        tx
      );
    });
  } catch (err) {
    for (const art of savedStorageArtifacts) {
      await storage.deleteFile(art.storageKey, { storage_meta: art.storageMeta }).catch(() => {});
    }
    throw err;
  }

  const createdRows = await query(
    `SELECT ds.*, sc.name AS category_name, sc.slug AS category_slug, u.full_name AS created_by_name
     FROM design_suggestions ds
     JOIN suggestion_categories sc ON sc.id = ds.category_id
     LEFT JOIN users u ON u.id = ds.created_by
     WHERE ds.id = $1 AND ds.firm_id = $2`,
    [suggestionId, firmId]
  );
  const [suggestion] = await hydrateSuggestions(createdRows.rows, firmId);

  res.status(failedImages.length > 0 ? 207 : 201).json({
    suggestion,
    failed: failedImages,
    partial: failedImages.length > 0
  });
});

export const updateSuggestion = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid suggestion ID.', 400);

  const existingRes = await query(
    'SELECT * FROM design_suggestions WHERE id = $1 AND firm_id = $2',
    [id, firmId]
  );
  if (existingRes.rowCount === 0) throw new AppError('Design suggestion not found.', 404);
  const existing = existingRes.rows[0];

  const title = String(req.body?.title ?? existing.title).trim();
  const description = String(req.body?.description ?? existing.description).trim();
  const categoryId = req.body?.category_id ? String(req.body.category_id).trim() : existing.category_id;
  const tags =
    req.body?.tags !== undefined ? parseTagsInput(req.body.tags) : existing.tags || [];

  if (!title) throw new AppError('Suggestion title is required.', 400);
  if (!isValidUuid(categoryId)) throw new AppError('Invalid category ID.', 400);

  const catCheck = await query(
    'SELECT id FROM suggestion_categories WHERE id = $1 AND firm_id = $2',
    [categoryId, firmId]
  );
  if (catCheck.rowCount === 0) throw new AppError('Category does not belong to your firm.', 404);

  const rawFiles = req.files || [];

  let removeIds = [];
  if (req.body?.remove_image_ids) {
    try {
      const parsed =
        typeof req.body.remove_image_ids === 'string'
          ? JSON.parse(req.body.remove_image_ids)
          : req.body.remove_image_ids;
      if (Array.isArray(parsed)) {
        removeIds = parsed.filter(isValidUuid);
      }
    } catch {
      removeIds = [];
    }
  }

  const storage = getStorageProvider();
  let savedStorageArtifacts = [];
  let failedImages = [];

  try {
    await withTransaction(async (tx) => {
      await tx.query(
        `UPDATE design_suggestions
         SET title = $1, description = $2, category_id = $3, tags = $4::jsonb, updated_at = NOW()
         WHERE id = $5 AND firm_id = $6`,
        [title, description, categoryId, JSON.stringify(tags), id, firmId]
      );

      if (removeIds.length > 0) {
        const toDelRes = await tx.query(
          `SELECT * FROM suggestion_images
           WHERE suggestion_id = $1 AND firm_id = $2 AND id = ANY($3::uuid[])`,
          [id, firmId, removeIds]
        );
        for (const img of toDelRes.rows) {
          await archiveDeletedRecord(
            {
              firmId,
              entityType: 'suggestion_image',
              entityId: img.id,
              label: `Suggestion image "${img.original_name}"`,
              payload: { row: img },
              deletedBy: req.user.id
            },
            tx
          );
        }
        await tx.query(
          `DELETE FROM suggestion_images
           WHERE suggestion_id = $1 AND firm_id = $2 AND id = ANY($3::uuid[])`,
          [id, firmId, removeIds]
        );
      }

      if (rawFiles.length > 0) {
        const maxSortRes = await tx.query(
          'SELECT COALESCE(MAX(sort_order), 0)::int AS max_sort FROM suggestion_images WHERE suggestion_id = $1',
          [id]
        );
        const sortCursor = maxSortRes.rows[0]?.max_sort || 0;

        const resImgs = await validateAndSaveSuggestionImages(tx, {
          firmId,
          suggestionId: id,
          userId: req.user.id,
          rawFiles,
          startSortOrder: sortCursor
        });
        savedStorageArtifacts = resImgs.savedArtifacts;
        failedImages = resImgs.failed;
      }

      await recordActivity(
        {
          firmId,
          userId: req.user.id,
          userName: req.user.full_name,
          action: 'update_suggestion',
          entityType: 'suggestion',
          entityId: id,
          summary: `Updated design suggestion "${title}"`
        },
        tx
      );
    });
  } catch (err) {
    for (const art of savedStorageArtifacts) {
      await storage.deleteFile(art.storageKey, { storage_meta: art.storageMeta }).catch(() => {});
    }
    throw err;
  }

  const updatedRows = await query(
    `SELECT ds.*, sc.name AS category_name, sc.slug AS category_slug, u.full_name AS created_by_name
     FROM design_suggestions ds
     JOIN suggestion_categories sc ON sc.id = ds.category_id
     LEFT JOIN users u ON u.id = ds.created_by
     WHERE ds.id = $1 AND ds.firm_id = $2`,
    [id, firmId]
  );
  const [suggestion] = await hydrateSuggestions(updatedRows.rows, firmId);

  res.status(failedImages.length > 0 ? 207 : 200).json({
    suggestion,
    failed: failedImages,
    partial: failedImages.length > 0
  });
});

export const deleteSuggestion = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid suggestion ID.', 400);

  const sugRes = await query(
    'SELECT * FROM design_suggestions WHERE id = $1 AND firm_id = $2',
    [id, firmId]
  );
  if (sugRes.rowCount === 0) throw new AppError('Design suggestion not found.', 404);
  const suggestion = sugRes.rows[0];

  const [imgsRes, linksRes] = await Promise.all([
    query(
      'SELECT * FROM suggestion_images WHERE suggestion_id = $1 AND firm_id = $2 ORDER BY sort_order ASC',
      [id, firmId]
    ),
    query(
      'SELECT * FROM project_suggestions WHERE suggestion_id = $1 AND firm_id = $2',
      [id, firmId]
    )
  ]);

  // Archive the suggestion with its images and links. Storage objects stay until permanent delete.
  await withTransaction(async (tx) => {
    await archiveDeletedRecord(
      {
        firmId,
        entityType: 'design_suggestion',
        entityId: id,
        label: `Design suggestion "${suggestion.title}"`,
        payload: { row: suggestion, images: imgsRes.rows, links: linksRes.rows },
        deletedBy: req.user.id
      },
      tx
    );
    await tx.query('DELETE FROM design_suggestions WHERE id = $1 AND firm_id = $2', [id, firmId]);
  });

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'delete_suggestion',
    entityType: 'suggestion',
    summary: `Moved design suggestion "${suggestion.title}" to Recycle Bin`
  });

  res.json({ ok: true, trashedSuggestionId: id, recoverable: true });
});

export const deleteSuggestionImage = asyncHandler(async (req, res) => {
  const { id, imageId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id) || !isValidUuid(imageId)) {
    throw new AppError('Invalid suggestion or image ID.', 400);
  }

  const imgRes = await query(
    'SELECT * FROM suggestion_images WHERE id = $1 AND suggestion_id = $2 AND firm_id = $3',
    [imageId, id, firmId]
  );
  if (imgRes.rowCount === 0) throw new AppError('Image not found.', 404);
  const img = imgRes.rows[0];

  // Archive the image. Storage object stays until permanent delete from Recycle Bin.
  await withTransaction(async (tx) => {
    await archiveDeletedRecord(
      {
        firmId,
        entityType: 'suggestion_image',
        entityId: imageId,
        label: `Suggestion image "${img.original_name}"`,
        payload: { row: img },
        deletedBy: req.user.id
      },
      tx
    );
    await tx.query('DELETE FROM suggestion_images WHERE id = $1 AND firm_id = $2', [imageId, firmId]);
  });

  res.json({ ok: true, trashedImageId: imageId, recoverable: true });
});

export const streamSuggestionImage = asyncHandler(async (req, res) => {
  const { imageId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(imageId)) throw new AppError('Invalid image ID.', 400);

  // Strictly enforce organization-level isolation on suggestion images
  const imgRes = await query(
    'SELECT * FROM suggestion_images WHERE id = $1 AND firm_id = $2',
    [imageId, firmId]
  );
  if (imgRes.rowCount === 0) throw new AppError('Suggestion image not found.', 404);
  const img = imgRes.rows[0];

  const storage = getStorageProviderByName(img.storage_provider);
  let streamInfo;
  try {
    streamInfo = await storage.getFileStream(img.storage_key, img);
  } catch {
    throw new AppError('Image content unavailable on storage.', 404);
  }

  const isDownload = req.query?.download === '1' || req.query?.download === 'true';
  const disposition = isDownload ? 'attachment' : 'inline';
  const encodedName = encodeURIComponent(img.original_name);

  res.setHeader('Content-Type', img.mime_type || 'image/jpeg');
  if (streamInfo.size) res.setHeader('Content-Length', streamInfo.size);
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${img.original_name.replace(/"/g, '')}"; filename*=UTF-8''${encodedName}`
  );
  res.setHeader('Cache-Control', 'private, max-age=300');

  streamInfo.stream.pipe(res);
});

export const assignSuggestionToProject = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  const projectId = String(req.body?.project_id || '').trim();
  const status = String(req.body?.status || 'Suggested').trim();
  const architectNotes = String(req.body?.architect_notes || '').trim();

  if (!isValidUuid(id) || !isValidUuid(projectId)) {
    throw new AppError('Valid suggestion and project IDs are required.', 400);
  }
  if (!SUGGESTION_STATUSES.includes(status)) {
    throw new AppError('Invalid suggestion status.', 400);
  }

  const [sugRes, projRes] = await Promise.all([
    query('SELECT id, title FROM design_suggestions WHERE id = $1 AND firm_id = $2', [id, firmId]),
    query('SELECT id, client_id, name FROM projects WHERE id = $1 AND firm_id = $2 AND deleted_at IS NULL', [
      projectId,
      firmId
    ])
  ]);

  if (sugRes.rowCount === 0) throw new AppError('Design suggestion not found in your firm.', 404);
  if (projRes.rowCount === 0) throw new AppError('Target project not found in your firm.', 404);

  const suggestion = sugRes.rows[0];
  const project = projRes.rows[0];

  const linkRes = await query(
    `INSERT INTO project_suggestions (firm_id, client_id, project_id, suggestion_id, status, architect_notes, assigned_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (project_id, suggestion_id)
     DO UPDATE SET status = EXCLUDED.status, architect_notes = EXCLUDED.architect_notes, updated_at = NOW()
     RETURNING *`,
    [firmId, project.client_id, projectId, id, status, architectNotes, req.user.id]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'assign_suggestion',
    entityType: 'project_suggestion',
    entityId: linkRes.rows[0].id,
    clientId: project.client_id,
    projectId,
    summary: `Linked design suggestion "${suggestion.title}" to ${project.name} (${status})`
  });

  res.status(201).json({ link: linkRes.rows[0] });
});

export const listProjectSuggestions = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId)) throw new AppError('Invalid project ID.', 400);

  const projCheck = await query(
    'SELECT p.id FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL AND c.deleted_at IS NULL',
    [projectId, firmId]
  );
  if (projCheck.rowCount === 0) throw new AppError('Project not found.', 404);

  const rowsRes = await query(
    `SELECT
      ps.id AS link_id,
      ps.status AS link_status,
      ps.architect_notes,
      ps.created_at AS linked_at,
      ps.updated_at AS link_updated_at,
      ds.*,
      sc.name AS category_name,
      sc.slug AS category_slug,
      u.full_name AS created_by_name
     FROM project_suggestions ps
     JOIN design_suggestions ds ON ds.id = ps.suggestion_id
     JOIN suggestion_categories sc ON sc.id = ds.category_id
     LEFT JOIN users u ON u.id = ds.created_by
     WHERE ps.project_id = $1 AND ps.firm_id = $2
     ORDER BY ps.created_at DESC`,
    [projectId, firmId]
  );

  const hydrated = await hydrateSuggestions(rowsRes.rows, firmId);
  res.json({ suggestions: hydrated });
});

export const updateProjectSuggestion = asyncHandler(async (req, res) => {
  const { projectId, linkId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId) || !isValidUuid(linkId)) {
    throw new AppError('Invalid project or suggestion link ID.', 400);
  }

  const existingRes = await query(
    'SELECT * FROM project_suggestions WHERE id = $1 AND project_id = $2 AND firm_id = $3',
    [linkId, projectId, firmId]
  );
  if (existingRes.rowCount === 0) throw new AppError('Project suggestion link not found.', 404);
  const existing = existingRes.rows[0];

  const status = String(req.body?.status ?? existing.status).trim();
  const architectNotes = String(req.body?.architect_notes ?? existing.architect_notes).trim();

  if (!SUGGESTION_STATUSES.includes(status)) {
    throw new AppError('Invalid suggestion status.', 400);
  }

  const updated = await query(
    `UPDATE project_suggestions
     SET status = $1, architect_notes = $2, updated_at = NOW()
     WHERE id = $3 AND project_id = $4 AND firm_id = $5
     RETURNING *`,
    [status, architectNotes, linkId, projectId, firmId]
  );

  res.json({ link: updated.rows[0] });
});

export const unlinkProjectSuggestion = asyncHandler(async (req, res) => {
  const { projectId, linkId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId) || !isValidUuid(linkId)) {
    throw new AppError('Invalid project or suggestion link ID.', 400);
  }

  const existingRes = await query(
    'SELECT * FROM project_suggestions WHERE id = $1 AND project_id = $2 AND firm_id = $3',
    [linkId, projectId, firmId]
  );
  if (existingRes.rowCount === 0) throw new AppError('Project suggestion link not found.', 404);
  const existing = existingRes.rows[0];

  await withTransaction(async (tx) => {
    await archiveDeletedRecord(
      {
        firmId,
        entityType: 'project_suggestion',
        entityId: linkId,
        label: 'Project suggestion link',
        payload: { row: existing },
        clientId: existing.client_id,
        projectId,
        deletedBy: req.user.id
      },
      tx
    );
    await tx.query('DELETE FROM project_suggestions WHERE id = $1 AND project_id = $2 AND firm_id = $3', [linkId, projectId, firmId]);
  });

  res.json({ ok: true, trashedLinkId: linkId, recoverable: true });
});
