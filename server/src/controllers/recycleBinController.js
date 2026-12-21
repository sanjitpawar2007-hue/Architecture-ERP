import { query, withTransaction } from '../db/index.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { isValidUuid } from '../utils/formatters.js';
import { getStorageProviderByName } from '../services/storage/index.js';
import { recordActivity } from '../services/activityService.js';
import {
  collectArtifactsFromPayloadSafe,
  collectProjectStorageArtifacts,
  purgeArchivedRecord,
  purgeClientPermanently,
  purgeProjectPermanently,
  purgeStorageArtifacts,
  restoreArchivedRecord
} from '../services/trashService.js';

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
      OR c.display_name ILIKE $${params.length}
    )`);
  }

  const [filesRes, clientsRes, projectsRes, recordsRes] = await Promise.all([
    query(
      `SELECT
        f.*,
        pf.id AS existing_folder_id,
        COALESCE(pf.name, NULLIF(f.original_folder_name, ''), 'Deleted Folder') AS folder_name,
        p.name AS project_name,
        p.project_code,
        c.display_name AS client_name,
        u.full_name AS deleted_by_name
       FROM files f
       LEFT JOIN project_folders pf ON pf.id = f.folder_id AND pf.project_id = f.project_id
       JOIN projects p ON p.id = f.project_id
       JOIN clients c ON c.id = f.client_id
       LEFT JOIN users u ON u.id = f.deleted_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY f.deleted_at DESC`,
      params
    ),
    query(
      `SELECT
        c.*,
        u.full_name AS deleted_by_name,
        (SELECT COUNT(*)::int FROM projects p WHERE p.client_id = c.id AND p.firm_id = c.firm_id) AS project_count,
        (SELECT COUNT(*)::int FROM files f WHERE f.client_id = c.id AND f.firm_id = c.firm_id) AS file_count,
        (SELECT COALESCE(SUM(f.file_size), 0)::bigint FROM files f WHERE f.client_id = c.id AND f.firm_id = c.firm_id) AS file_bytes
       FROM clients c
       LEFT JOIN users u ON u.id = c.deleted_by
       WHERE c.firm_id = $1 AND c.deleted_at IS NOT NULL
       ORDER BY c.deleted_at DESC`,
      [firmId]
    ),
    query(
      `SELECT
        p.*,
        c.display_name AS client_name,
        u.full_name AS deleted_by_name,
        (SELECT COUNT(*)::int FROM project_folders pf WHERE pf.project_id = p.id AND pf.firm_id = p.firm_id) AS folder_count,
        (SELECT COUNT(*)::int FROM files f WHERE f.project_id = p.id AND f.firm_id = p.firm_id) AS file_count,
        (SELECT COALESCE(SUM(f.file_size), 0)::bigint FROM files f WHERE f.project_id = p.id AND f.firm_id = p.firm_id) AS file_bytes,
        (SELECT COUNT(*)::int FROM payments pay WHERE pay.project_id = p.id AND pay.firm_id = p.firm_id) AS payment_count,
        (SELECT COUNT(*)::int FROM project_milestones m WHERE m.project_id = p.id AND m.firm_id = p.firm_id) AS milestone_count,
        (SELECT COUNT(*)::int FROM project_reminders rm WHERE rm.project_id = p.id AND rm.firm_id = p.firm_id) AS reminder_count,
        (SELECT COUNT(*)::int FROM project_suggestions ps WHERE ps.project_id = p.id AND ps.firm_id = p.firm_id) AS suggestion_count,
        (SELECT COUNT(*)::int FROM presentations pr WHERE pr.project_id = p.id AND pr.firm_id = p.firm_id) AS presentation_count
       FROM projects p
       JOIN clients c ON c.id = p.client_id
       LEFT JOIN users u ON u.id = p.deleted_by
       WHERE p.firm_id = $1 AND p.deleted_at IS NOT NULL AND c.deleted_at IS NULL
       ORDER BY p.deleted_at DESC`,
      [firmId]
    ),
    query(
      `SELECT dr.*, u.full_name AS deleted_by_name
       FROM deleted_records dr
       LEFT JOIN users u ON u.id = dr.deleted_by
       WHERE dr.firm_id = $1
       ORDER BY dr.deleted_at DESC`,
      [firmId]
    )
  ]);

  const items = filesRes.rows.map((row) => ({
    ...row,
    original_folder_exists: Boolean(row.existing_folder_id),
    preview_url: `/api/recycle-bin/${row.id}/content`
  }));

  res.json({
    items,
    clients: clientsRes.rows,
    projects: projectsRes.rows,
    records: recordsRes.rows
  });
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
  const parentCheck = await tx.query(
    `SELECT p.deleted_at AS project_deleted_at, c.deleted_at AS client_deleted_at
     FROM projects p
     JOIN clients c ON c.id = p.client_id
     WHERE p.id = $1 AND c.id = $2 AND p.firm_id = $3`,
    [file.project_id, file.client_id, firmId]
  );
  if (parentCheck.rowCount === 0) {
    throw new AppError('Cannot restore: the parent project or client was permanently deleted.', 409);
  }
  if (parentCheck.rows[0].project_deleted_at) {
    throw new AppError('Cannot restore: restore the parent project from Recycle Bin first.', 409);
  }
  if (parentCheck.rows[0].client_deleted_at) {
    throw new AppError('Cannot restore: restore the parent client from Recycle Bin first.', 409);
  }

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

// ---------- Trashed clients ----------

export const restoreRecycleBinClient = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid client ID.', 400);

  const restored = await withTransaction(async (tx) => {
    const clientRes = await tx.query(
      'SELECT * FROM clients WHERE id = $1 AND firm_id = $2 AND deleted_at IS NOT NULL',
      [id, firmId]
    );
    if (clientRes.rowCount === 0) throw new AppError('Deleted client not found in Recycle Bin.', 404);
    const client = clientRes.rows[0];

    const updated = await tx.query(
      'UPDATE clients SET deleted_at = NULL, deleted_by = NULL, updated_at = NOW() WHERE id = $1 AND firm_id = $2 RETURNING *',
      [id, firmId]
    );

    await recordActivity(
      {
        firmId,
        userId: req.user.id,
        userName: req.user.full_name,
        action: 'restore_client',
        entityType: 'client',
        entityId: id,
        clientId: id,
        summary: `Restored client "${client.full_name}" from Recycle Bin`
      },
      tx
    );

    return updated.rows[0];
  });

  res.json({ ok: true, client: restored });
});

export const permanentlyDeleteRecycleBinClient = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid client ID.', 400);

  const result = await purgeClientPermanently({
    firmId,
    clientId: id,
    userId: req.user.id,
    userName: req.user.full_name
  });

  res.json({
    ok: true,
    deletedClientId: id,
    deletedProjects: result.deletedProjects,
    deletedFiles: result.deletedFiles,
    storageFailures: result.storageFailures
  });
});

// ---------- Trashed projects ----------

export const restoreRecycleBinProject = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid project ID.', 400);

  const restored = await withTransaction(async (tx) => {
    const projRes = await tx.query(
      `SELECT p.*, c.deleted_at AS client_deleted_at
       FROM projects p
       JOIN clients c ON c.id = p.client_id
       WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NOT NULL`,
      [id, firmId]
    );
    if (projRes.rowCount === 0) throw new AppError('Deleted project not found in Recycle Bin.', 404);
    const project = projRes.rows[0];
    if (project.client_deleted_at) {
      throw new AppError('Cannot restore: restore the parent client from Recycle Bin first.', 409);
    }

    const updated = await tx.query(
      'UPDATE projects SET deleted_at = NULL, deleted_by = NULL, updated_at = NOW() WHERE id = $1 AND firm_id = $2 RETURNING *',
      [id, firmId]
    );

    await recordActivity(
      {
        firmId,
        userId: req.user.id,
        userName: req.user.full_name,
        action: 'restore_project',
        entityType: 'project',
        entityId: id,
        clientId: project.client_id,
        projectId: id,
        summary: `Restored project workspace "${project.name}" (${project.project_code}) from Recycle Bin`
      },
      tx
    );

    return updated.rows[0];
  });

  res.json({ ok: true, project: restored });
});

export const permanentlyDeleteRecycleBinProject = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid project ID.', 400);

  const result = await purgeProjectPermanently({
    firmId,
    projectId: id,
    userId: req.user.id,
    userName: req.user.full_name
  });

  res.json({
    ok: true,
    deletedProjectId: id,
    deletedFiles: result.deletedFiles,
    storageFailures: result.storageFailures
  });
});

// ---------- Archived records (payments, milestones, reminders, presentations, folders, suggestions) ----------

export const restoreRecycleBinRecord = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid record ID.', 400);

  await withTransaction(async (tx) => {
    const recRes = await tx.query(
      'SELECT * FROM deleted_records WHERE id = $1 AND firm_id = $2',
      [id, firmId]
    );
    if (recRes.rowCount === 0) throw new AppError('Deleted record not found in Recycle Bin.', 404);
    const record = recRes.rows[0];

    await restoreArchivedRecord(record, firmId, tx);
    await tx.query('DELETE FROM deleted_records WHERE id = $1 AND firm_id = $2', [id, firmId]);

    await recordActivity(
      {
        firmId,
        userId: req.user.id,
        userName: req.user.full_name,
        action: 'restore_record',
        entityType: record.entity_type,
        entityId: record.entity_id,
        clientId: record.client_id || null,
        projectId: record.project_id || null,
        summary: `Restored ${record.label || record.entity_type} from Recycle Bin`
      },
      tx
    );
  });

  res.json({ ok: true, restoredRecordId: id });
});

export const permanentlyDeleteRecycleBinRecord = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid record ID.', 400);

  const recRes = await query(
    'SELECT * FROM deleted_records WHERE id = $1 AND firm_id = $2',
    [id, firmId]
  );
  if (recRes.rowCount === 0) throw new AppError('Deleted record not found in Recycle Bin.', 404);

  const result = await purgeArchivedRecord({
    firmId,
    record: recRes.rows[0],
    userId: req.user.id,
    userName: req.user.full_name
  });

  res.json({ ok: true, deletedRecordId: id, storageFailures: result.storageFailures });
});

export const emptyRecycleBin = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const [filesRes, recordsRes, projectsRes, clientsRes] = await Promise.all([
    query('SELECT * FROM files WHERE firm_id = $1 AND deleted_at IS NOT NULL', [firmId]),
    query('SELECT * FROM deleted_records WHERE firm_id = $1', [firmId]),
    query(
      `SELECT p.* FROM projects p JOIN clients c ON c.id = p.client_id
       WHERE p.firm_id = $1 AND p.deleted_at IS NOT NULL AND c.deleted_at IS NULL`,
      [firmId]
    ),
    query('SELECT * FROM clients WHERE firm_id = $1 AND deleted_at IS NOT NULL', [firmId])
  ]);

  const totalCount =
    filesRes.rowCount + recordsRes.rowCount + projectsRes.rowCount + clientsRes.rowCount;
  if (totalCount === 0) {
    return res.json({ ok: true, deletedCount: 0, deletedFiles: 0, deletedRecords: 0, deletedProjects: 0, deletedClients: 0 });
  }

  const storageFailures = [];

  // 1. Files in Recycle Bin
  if (filesRes.rowCount > 0) {
    const fileIds = filesRes.rows.map((f) => f.id);
    const revsRes = await query(
      'SELECT * FROM design_revisions WHERE firm_id = $1 AND file_id = ANY($2::uuid[])',
      [firmId, fileIds]
    );
    await query('DELETE FROM files WHERE firm_id = $1 AND deleted_at IS NOT NULL', [firmId]);
    const artifacts = new Map();
    const addRow = (row) => {
      if (row?.storage_key) artifacts.set(row.storage_key, { provider: row.storage_provider, record: row });
    };
    filesRes.rows.forEach(addRow);
    revsRes.rows.forEach(addRow);
    storageFailures.push(...(await purgeStorageArtifacts(artifacts)));
  }

  // 2. Archived records
  for (const rec of recordsRes.rows) {
    const artifacts = collectArtifactsFromPayloadSafe(rec.payload);
    storageFailures.push(...(await purgeStorageArtifacts(artifacts)));
  }
  if (recordsRes.rowCount > 0) {
    await query('DELETE FROM deleted_records WHERE firm_id = $1', [firmId]);
  }

  // 3. Trashed projects
  for (const p of projectsRes.rows) {
    const r = await purgeProjectPermanently({
      firmId,
      projectId: p.id,
      userId: req.user.id,
      userName: req.user.full_name
    });
    storageFailures.push(...r.storageFailures);
  }

  // 4. Trashed clients
  for (const c of clientsRes.rows) {
    const r = await purgeClientPermanently({
      firmId,
      clientId: c.id,
      userId: req.user.id,
      userName: req.user.full_name
    });
    storageFailures.push(...r.storageFailures);
  }

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'empty_recycle_bin',
    entityType: 'recycle_bin',
    summary: `Emptied Recycle Bin (${filesRes.rowCount} file(s), ${projectsRes.rowCount} project(s), ${clientsRes.rowCount} client(s), ${recordsRes.rowCount} record(s) permanently purged)`
  });

  res.json({
    ok: true,
    deletedCount: totalCount,
    deletedFiles: filesRes.rowCount,
    deletedRecords: recordsRes.rowCount,
    deletedProjects: projectsRes.rowCount,
    deletedClients: clientsRes.rowCount,
    storageFailures
  });
});
