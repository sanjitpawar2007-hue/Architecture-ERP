import crypto from 'node:crypto';
import path from 'node:path';
import { query, withTransaction } from '../db/index.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { isValidUuid } from '../utils/formatters.js';
import { getStorageProvider, getStorageProviderByName } from '../services/storage/index.js';
import { recordActivity } from '../services/activityService.js';
import { validateUploadCandidate } from '../services/uploadService.js';

function withRevUrl(row) {
  if (!row) return row;
  return {
    ...row,
    file_url: row.file_url || `/api/files/${row.file_id}/revisions/${row.id}/content`
  };
}

/**
 * Ensures an original uploaded file has a v1 record inside design_revisions
 * without modifying or overwriting the original binary storage object.
 */
async function ensureInitialRevision(dbClient, file) {
  const existing = await dbClient.query(
    `SELECT * FROM design_revisions WHERE file_id = $1 AND firm_id = $2 ORDER BY version_number ASC`,
    [file.id, file.firm_id]
  );
  if (existing.rowCount > 0) return existing.rows;

  const revId = file.active_revision_id || crypto.randomUUID();
  const revUrl = `/api/files/${file.id}/revisions/${revId}/content`;

  const inserted = await dbClient.query(
    `INSERT INTO design_revisions
     (id, firm_id, file_id, client_id, project_id, folder_id, version_number, revision_label, description, original_name, storage_key, storage_provider, storage_url, file_url, storage_meta, mime_type, file_ext, file_size, is_current, is_approved, uploaded_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, 1, 'Original Design', $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15, $16, TRUE, FALSE, $17, $18)
     RETURNING *`,
    [
      revId,
      file.firm_id,
      file.id,
      file.client_id,
      file.project_id,
      file.folder_id,
      file.description || 'Initial uploaded design',
      file.original_name,
      file.storage_key,
      file.storage_provider,
      file.storage_url || revUrl,
      revUrl,
      JSON.stringify(file.storage_meta || {}),
      file.mime_type,
      file.file_ext || '',
      Number(file.file_size || 0),
      file.uploaded_by,
      file.created_at || new Date()
    ]
  );

  await dbClient.query(
    `UPDATE files
     SET current_version = 1, revision_count = 1, active_revision_id = $1
     WHERE id = $2 AND firm_id = $3`,
    [revId, file.id, file.firm_id]
  );

  return inserted.rows;
}

export const listFileRevisions = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid file ID.', 400);

  const fileRes = await query(
    `SELECT f.*, pf.name AS folder_name, p.name AS project_name, c.display_name AS client_name
     FROM files f
     LEFT JOIN project_folders pf ON pf.id = f.folder_id
     JOIN projects p ON p.id = f.project_id
     JOIN clients c ON c.id = f.client_id
     WHERE f.id = $1 AND f.firm_id = $2 AND f.deleted_at IS NULL AND p.deleted_at IS NULL AND c.deleted_at IS NULL`,
    [id, firmId]
  );
  if (fileRes.rowCount === 0) throw new AppError('Design file not found.', 404);
  const file = fileRes.rows[0];

  await withTransaction(async (tx) => {
    await ensureInitialRevision(tx, file);
  });

  const revRes = await query(
    `SELECT dr.*, u.full_name AS uploaded_by_name, au.full_name AS approved_by_name
     FROM design_revisions dr
     LEFT JOIN users u ON u.id = dr.uploaded_by
     LEFT JOIN users au ON au.id = dr.approved_by
     WHERE dr.file_id = $1 AND dr.firm_id = $2
     ORDER BY dr.version_number DESC`,
    [id, firmId]
  );

  res.json({
    file: {
      ...file,
      file_url: file.file_url || `/api/files/${file.id}/content`
    },
    revisions: revRes.rows.map(withRevUrl)
  });
});

export const uploadNewRevision = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid file ID.', 400);
  if (!req.file) throw new AppError('Please attach a file for the new revision.', 400);

  const fileRes = await query(
    `SELECT f.*, p.name AS project_name, pf.name AS folder_name
     FROM files f
     JOIN projects p ON p.id = f.project_id
     LEFT JOIN project_folders pf ON pf.id = f.folder_id
     WHERE f.id = $1 AND f.firm_id = $2 AND f.deleted_at IS NULL AND p.deleted_at IS NULL`,
    [id, firmId]
  );
  if (fileRes.rowCount === 0) throw new AppError('Target file not found.', 404);
  const file = fileRes.rows[0];

  const check = await validateUploadCandidate(req.file, 'project_file');
  if (!check.ok) {
    throw new AppError(check.error, 400);
  }

  const storage = getStorageProvider();
  if (typeof storage.checkCapacityAndPermissions === 'function') {
    await storage.checkCapacityAndPermissions(check.size);
  }

  const revisionLabel = String(req.body?.revision_label || '').trim();
  const description = String(req.body?.description || '').trim();
  const markCurrent = req.body?.mark_as_current !== 'false';
  let storedArtifact = null;

  try {
    const outcome = await withTransaction(async (tx) => {
      await ensureInitialRevision(tx, file);

      const maxVerRes = await tx.query(
        'SELECT COALESCE(MAX(version_number), 1)::int AS max_ver FROM design_revisions WHERE file_id = $1 AND firm_id = $2',
        [id, firmId]
      );
      const nextVer = (maxVerRes.rows[0]?.max_ver || 1) + 1;
      const revId = crypto.randomUUID();
      const revUrl = `/api/files/${id}/revisions/${revId}/content`;

      storedArtifact = await storage.saveFile({
        buffer: req.file.buffer,
        tempFilePath: req.file.path || '',
        fileSize: check.size,
        originalName: req.file.originalname,
        mimeType: check.normalizedMime,
        firmId,
        scopeSegments: ['projects', file.project_id, file.folder_id || 'unassigned', 'revisions', id]
      });

      if (markCurrent) {
        await tx.query(
          'UPDATE design_revisions SET is_current = FALSE WHERE file_id = $1 AND firm_id = $2',
          [id, firmId]
        );
      }

      const finalLabel = revisionLabel || `Revision v${nextVer}`;
      const revIns = await tx.query(
        `INSERT INTO design_revisions
         (id, firm_id, file_id, client_id, project_id, folder_id, version_number, revision_label, description, original_name, storage_key, storage_provider, storage_url, file_url, storage_meta, mime_type, file_ext, file_size, is_current, is_approved, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17, $18, $19, FALSE, $20)
         RETURNING *`,
        [
          revId,
          firmId,
          id,
          file.client_id,
          file.project_id,
          file.folder_id,
          nextVer,
          finalLabel,
          description,
          req.file.originalname,
          storedArtifact.storageKey,
          storedArtifact.storageProvider,
          storedArtifact.storageUrl || revUrl,
          revUrl,
          JSON.stringify(storedArtifact.storageMeta || {}),
          check.normalizedMime,
          check.ext,
          storedArtifact.size,
          markCurrent,
          req.user.id
        ]
      );

      // Never overwrite files.storage_key (preserves original v1 key). Update active metadata cleanly.
      const countRes = await tx.query(
        'SELECT COUNT(*)::int AS cnt FROM design_revisions WHERE file_id = $1 AND firm_id = $2',
        [id, firmId]
      );
      const revCount = countRes.rows[0]?.cnt || nextVer;

      if (markCurrent) {
        await tx.query(
          `UPDATE files
           SET original_name = $1, mime_type = $2, file_ext = $3, file_kind = $4, file_size = $5,
               current_version = $6, revision_count = $7, active_revision_id = $8, updated_at = NOW()
           WHERE id = $9 AND firm_id = $10`,
          [
            req.file.originalname,
            check.normalizedMime,
            check.ext,
            check.fileKind,
            storedArtifact.size,
            nextVer,
            revCount,
            revId,
            id,
            firmId
          ]
        );
      } else {
        await tx.query(
          'UPDATE files SET revision_count = $1, updated_at = NOW() WHERE id = $2 AND firm_id = $3',
          [revCount, id, firmId]
        );
      }

      await recordActivity(
        {
          firmId,
          userId: req.user.id,
          userName: req.user.full_name,
          action: 'upload_revision',
          entityType: 'revision',
          entityId: revId,
          clientId: file.client_id,
          projectId: file.project_id,
          summary: `Uploaded Version ${nextVer} ("${finalLabel}") for "${file.original_name}"`
        },
        tx
      );

      return revIns.rows[0];
    });

    res.status(201).json({ revision: withRevUrl(outcome) });
  } catch (err) {
    if (storedArtifact) {
      await storage
        .deleteFile(storedArtifact.storageKey, { storage_meta: storedArtifact.storageMeta })
        .catch(() => {});
    }
    throw err;
  }
});

export const setCurrentRevision = asyncHandler(async (req, res) => {
  const { id, revId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id) || !isValidUuid(revId)) {
    throw new AppError('Invalid file or revision ID.', 400);
  }

  const revRes = await query(
    `SELECT dr.*, f.folder_id AS parent_folder_id
     FROM design_revisions dr
     JOIN files f ON f.id = dr.file_id
     WHERE dr.id = $1 AND dr.file_id = $2 AND dr.firm_id = $3 AND f.deleted_at IS NULL`,
    [revId, id, firmId]
  );
  if (revRes.rowCount === 0) throw new AppError('Revision not found.', 404);
  const rev = revRes.rows[0];

  await withTransaction(async (tx) => {
    await tx.query(
      'UPDATE design_revisions SET is_current = FALSE WHERE file_id = $1 AND firm_id = $2',
      [id, firmId]
    );
    await tx.query(
      'UPDATE design_revisions SET is_current = TRUE WHERE id = $1 AND firm_id = $2',
      [revId, firmId]
    );

    await tx.query(
      `UPDATE files
       SET original_name = $1, mime_type = $2, file_ext = $3, file_size = $4,
           current_version = $5, active_revision_id = $6, updated_at = NOW()
       WHERE id = $7 AND firm_id = $8`,
      [
        rev.original_name,
        rev.mime_type,
        rev.file_ext,
        Number(rev.file_size || 0),
        rev.version_number,
        revId,
        id,
        firmId
      ]
    );

    await recordActivity(
      {
        firmId,
        userId: req.user.id,
        userName: req.user.full_name,
        action: 'restore_revision',
        entityType: 'revision',
        entityId: revId,
        clientId: rev.client_id,
        projectId: rev.project_id,
        summary: `Restored Version ${rev.version_number} ("${rev.revision_label}") as active working design`
      },
      tx
    );
  });

  res.json({ ok: true, activeRevisionId: revId, versionNumber: rev.version_number });
});

export const toggleApproveRevision = asyncHandler(async (req, res) => {
  const { id, revId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id) || !isValidUuid(revId)) {
    throw new AppError('Invalid file or revision ID.', 400);
  }

  const revRes = await query(
    `SELECT dr.*
     FROM design_revisions dr
     JOIN files f ON f.id = dr.file_id
     WHERE dr.id = $1 AND dr.file_id = $2 AND dr.firm_id = $3 AND f.deleted_at IS NULL`,
    [revId, id, firmId]
  );
  if (revRes.rowCount === 0) throw new AppError('Revision not found.', 404);
  const current = revRes.rows[0];
  const nextApproved =
    req.body?.is_approved !== undefined ? Boolean(req.body.is_approved) : !current.is_approved;

  const updated = await query(
    `UPDATE design_revisions
     SET is_approved = $1,
         approved_by = $2,
         approved_at = $3
     WHERE id = $4 AND firm_id = $5
     RETURNING *`,
    [
      nextApproved,
      nextApproved ? req.user.id : null,
      nextApproved ? new Date() : null,
      revId,
      firmId
    ]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: nextApproved ? 'approve_revision' : 'unapprove_revision',
    entityType: 'revision',
    entityId: revId,
    clientId: current.client_id,
    projectId: current.project_id,
    summary: `${nextApproved ? 'Approved' : 'Removed approval from'} Version ${current.version_number} ("${current.revision_label}")`
  });

  res.json({ revision: withRevUrl(updated.rows[0]) });
});

export const streamRevisionContent = asyncHandler(async (req, res) => {
  const { id, revId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id) || !isValidUuid(revId)) {
    throw new AppError('Invalid file or revision ID.', 400);
  }

  const revRes = await query(
    `SELECT dr.*
     FROM design_revisions dr
     JOIN files f ON f.id = dr.file_id
     WHERE dr.id = $1 AND dr.file_id = $2 AND dr.firm_id = $3 AND f.deleted_at IS NULL`,
    [revId, id, firmId]
  );
  if (revRes.rowCount === 0) throw new AppError('Revision not found.', 404);
  const rev = revRes.rows[0];

  const storage = getStorageProviderByName(rev.storage_provider);
  let streamInfo;
  try {
    streamInfo = await storage.getFileStream(rev.storage_key, rev);
  } catch {
    throw new AppError('Revision file content is unavailable on storage.', 404);
  }

  const isDownload = req.query?.download === '1' || req.query?.download === 'true';
  const disposition = isDownload ? 'attachment' : 'inline';
  const encodedName = encodeURIComponent(rev.original_name);

  res.setHeader('Content-Type', rev.mime_type || 'application/octet-stream');
  if (streamInfo.size) res.setHeader('Content-Length', streamInfo.size);
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${rev.original_name.replace(/"/g, '')}"; filename*=UTF-8''${encodedName}`
  );
  res.setHeader('Cache-Control', 'private, max-age=300');

  streamInfo.stream.pipe(res);
});
