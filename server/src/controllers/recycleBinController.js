import { query, withTransaction } from '../db/index.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { isValidUuid } from '../utils/formatters.js';
import { getStorageProviderByName } from '../services/storage/index.js';
import { recordActivity } from '../services/activityService.js';

/**
 * Deletes physical binaries for a file and all its saved revisions after DB cleanup.
 */
async function purgePhysicalFileArtifacts(fileRow, revisionsRows = []) {
  const artifacts = new Map();
  if (fileRow?.storage_key) {
    artifacts.set(fileRow.storage_key, {
      provider: fileRow.storage_provider,
      record: fileRow
    });
  }
  for (const rev of revisionsRows) {
    if (rev?.storage_key) {
      artifacts.set(rev.storage_key, {
        provider: rev.storage_provider,
        record: rev
      });
    }
  }

  for (const [key, info] of artifacts.entries()) {
    const prov = getStorageProviderByName(info.provider);
    await prov.deleteFile(key, info.record).catch(() => {});
  }
}

export const listRecycleBin = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const search = String(req.query?.search || '').trim();
  const projectId = String(req.query?.project_id || '').trim();
  const fileKind = String(req.query?.file_kind || '').trim();

  const conditions = ['f.firm_id = $1', 'f.deleted_at IS NOT NULL'];
  const params = [firmId];

  if (projectId && isValidUuid(projectId)) {
    params.push(projectId);
    conditions.push(`f.project_id = $${params.length}`);
  }

  if (fileKind && ['image', 'pdf', 'video', 'document'].includes(fileKind)) {
    params.push(fileKind);
    conditions.push(`f.file_kind = $${params.length}`);
  }

  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(
      f.original_name ILIKE $${params.length}
      OR COALESCE(f.original_folder_name, '') ILIKE $${params.length}
      OR p.name ILIKE $${params.length}
      OR c.full_name ILIKE $${params.length}
    )`);
  }

  const result = await query(
    `SELECT
      f.*,
      pf.id AS existing_folder_id,
      COALESCE(pf.name, NULLIF(f.original_folder_name, ''), 'Deleted Folder') AS folder_name,
      p.name AS project_name,
      p.project_code,
      c.full_name AS client_name,
      u.full_name AS deleted_by_name
     FROM files f
     LEFT JOIN project_folders pf ON pf.id = f.folder_id AND pf.project_id = f.project_id
     JOIN projects p ON p.id = f.project_id
     JOIN clients c ON c.id = f.client_id
     LEFT JOIN users u ON u.id = f.deleted_by
     WHERE ${conditions.join(' AND ')}
     ORDER BY f.deleted_at DESC`,
    params
  );

  const items = result.rows.map((row) => ({
    ...row,
    original_folder_exists: Boolean(row.existing_folder_id),
    preview_url: `/api/recycle-bin/${row.id}/content`
  }));

  res.json({ items });
});

export const streamDeletedFileContent = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid recycle bin file ID.', 400);

  const fileRes = await query(
    'SELECT * FROM files WHERE id = $1 AND firm_id = $2 AND deleted_at IS NOT NULL',
    [id, firmId]
  );
  if (fileRes.rowCount === 0) throw new AppError('Deleted file not found in Recycle Bin.', 404);
  const file = fileRes.rows[0];

  let target = file;
  if (file.active_revision_id) {
    const revRes = await query(
      'SELECT * FROM design_revisions WHERE id = $1 AND file_id = $2 AND firm_id = $3',
      [file.active_revision_id, id, firmId]
    );
    if (revRes.rowCount > 0) target = revRes.rows[0];
  }

  const storage = getStorageProviderByName(target.storage_provider);
  let streamInfo;
  try {
    streamInfo = await storage.getFileStream(target.storage_key, target);
  } catch {
    throw new AppError('Deleted file binary is missing from storage.', 404);
  }

  res.setHeader('Content-Type', target.mime_type || 'application/octet-stream');
  if (streamInfo.size) res.setHeader('Content-Length', streamInfo.size);
  res.setHeader('Content-Disposition', `inline; filename="${target.original_name.replace(/"/g, '')}"`);
  streamInfo.stream.pipe(res);
});

async function restoreSingleFileRecord(file, targetFolderId, firmId, userId, userName, tx) {
  let destinationFolderId = targetFolderId || file.folder_id;

  if (destinationFolderId) {
    const folderCheck = await tx.query(
      'SELECT id, name FROM project_folders WHERE id = $1 AND project_id = $2 AND firm_id = $3',
      [destinationFolderId, file.project_id, firmId]
    );
    if (folderCheck.rowCount === 0) {
      destinationFolderId = null;
    }
  }

  if (!destinationFolderId) {
    const err = new AppError(
      `Original folder "${file.original_folder_name || 'Removed Folder'}" no longer exists. Please select a valid destination folder in "${file.project_name || 'Project'}".`,
      409,
      {
        requiresTargetFolder: true,
        fileId: file.id,
        projectId: file.project_id,
        projectName: file.project_name
      }
    );
    throw err;
  }

  const restoredRes = await tx.query(
    `UPDATE files
     SET deleted_at = NULL, deleted_by = NULL, folder_id = $1, updated_at = NOW()
     WHERE id = $2 AND firm_id = $3
     RETURNING *`,
    [destinationFolderId, file.id, firmId]
  );

  if (file.file_kind === 'image') {
    await tx.query(
      'UPDATE projects SET cover_image_file_id = COALESCE(cover_image_file_id, $1) WHERE id = $2 AND firm_id = $3',
      [file.id, file.project_id, firmId]
    );
  }

  await recordActivity(
    {
      firmId,
      userId,
      userName,
      action: 'restore_file',
      entityType: 'file',
      entityId: file.id,
      clientId: file.client_id,
      projectId: file.project_id,
      summary: `Restored "${file.original_name}" from Recycle Bin`
    },
    tx
  );

  return restoredRes.rows[0];
}

export const restoreRecycleBinFile = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid file ID.', 400);

  const targetFolderId = String(req.body?.target_folder_id || '').trim() || null;
  if (targetFolderId && !isValidUuid(targetFolderId)) {
    throw new AppError('Invalid destination folder ID.', 400);
  }

  const fileRes = await query(
    `SELECT f.*, p.name AS project_name
     FROM files f
     JOIN projects p ON p.id = f.project_id
     WHERE f.id = $1 AND f.firm_id = $2 AND f.deleted_at IS NOT NULL`,
    [id, firmId]
  );
  if (fileRes.rowCount === 0) throw new AppError('File not found in Recycle Bin.', 404);

  const restored = await withTransaction(async (tx) =>
    restoreSingleFileRecord(
      fileRes.rows[0],
      targetFolderId,
      firmId,
      req.user.id,
      req.user.full_name,
      tx
    )
  );

  res.json({ ok: true, file: restored });
});

export const bulkRestoreRecycleBinFiles = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const fileIds = Array.isArray(req.body?.file_ids)
    ? req.body.file_ids.filter(isValidUuid)
    : [];
  const targetFolderId = String(req.body?.target_folder_id || '').trim() || null;

  if (!fileIds.length) throw new AppError('Select at least one deleted file to restore.', 400);

  const filesRes = await query(
    `SELECT f.*, p.name AS project_name
     FROM files f
     JOIN projects p ON p.id = f.project_id
     WHERE f.firm_id = $1 AND f.deleted_at IS NOT NULL AND f.id = ANY($2::uuid[])`,
    [firmId, fileIds]
  );

  const restored = [];
  const skipped = [];

  for (const file of filesRes.rows) {
    try {
      const r = await withTransaction(async (tx) =>
        restoreSingleFileRecord(file, targetFolderId, firmId, req.user.id, req.user.full_name, tx)
      );
      restored.push(r);
    } catch (err) {
      skipped.push({
        fileId: file.id,
        originalName: file.original_name,
        projectId: file.project_id,
        requiresTargetFolder: Boolean(err.details?.requiresTargetFolder),
        error: err.message
      });
    }
  }

  if (restored.length === 0 && skipped.length > 0) {
    throw new AppError(skipped[0].error, 409, { skipped });
  }

  res.json({ ok: true, restoredCount: restored.length, restored, skipped });
});

export const permanentlyDeleteRecycleBinFile = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid file ID.', 400);

  const fileRes = await query(
    'SELECT * FROM files WHERE id = $1 AND firm_id = $2 AND deleted_at IS NOT NULL',
    [id, firmId]
  );
  if (fileRes.rowCount === 0) throw new AppError('File not found in Recycle Bin.', 404);
  const file = fileRes.rows[0];

  const revRes = await query(
    'SELECT * FROM design_revisions WHERE file_id = $1 AND firm_id = $2',
    [id, firmId]
  );

  await withTransaction(async (tx) => {
    await tx.query(
      'UPDATE projects SET cover_image_file_id = NULL WHERE id = $1 AND firm_id = $2 AND cover_image_file_id = $3',
      [file.project_id, firmId, id]
    );
    await tx.query('DELETE FROM files WHERE id = $1 AND firm_id = $2', [id, firmId]);
  });

  await purgePhysicalFileArtifacts(file, revRes.rows);

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'permanent_delete_file',
    entityType: 'file',
    clientId: file.client_id,
    projectId: file.project_id,
    summary: `Permanently deleted "${file.original_name}" and cleaned up storage`
  });

  res.json({ ok: true, deletedFileId: id });
});

export const emptyRecycleBin = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const filesRes = await query(
    'SELECT * FROM files WHERE firm_id = $1 AND deleted_at IS NOT NULL',
    [firmId]
  );
  if (filesRes.rowCount === 0) {
    return res.json({ ok: true, deletedCount: 0 });
  }

  const fileIds = filesRes.rows.map((f) => f.id);
  const revsRes = await query(
    'SELECT * FROM design_revisions WHERE firm_id = $1 AND file_id = ANY($2::uuid[])',
    [firmId, fileIds]
  );

  await query(
    'DELETE FROM files WHERE firm_id = $1 AND deleted_at IS NOT NULL',
    [firmId]
  );

  const revsByFile = new Map();
  for (const r of revsRes.rows) {
    if (!revsByFile.has(r.file_id)) revsByFile.set(r.file_id, []);
    revsByFile.get(r.file_id).push(r);
  }
  for (const f of filesRes.rows) {
    await purgePhysicalFileArtifacts(f, revsByFile.get(f.id) || []);
  }

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'empty_recycle_bin',
    entityType: 'recycle_bin',
    summary: `Emptied Recycle Bin (${filesRes.rowCount} file(s) permanently purged)`
  });

  res.json({ ok: true, deletedCount: filesRes.rowCount });
});
