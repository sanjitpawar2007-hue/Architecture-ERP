import { query, withTransaction } from '../db/index.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { isValidUuid, slugifyFolderName } from '../utils/formatters.js';
import { recordActivity } from '../services/activityService.js';
import { archiveDeletedRecord } from '../services/trashService.js';

export const listProjectFolders = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId)) throw new AppError('Invalid project ID.', 400);

  const projCheck = await query(
    'SELECT p.id FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL AND c.deleted_at IS NULL',
    [projectId, firmId]
  );
  if (projCheck.rowCount === 0) throw new AppError('Project not found.', 404);

  const result = await query(
    `SELECT
      pf.*,
      COUNT(f.id)::int AS file_count,
      COUNT(f.id) FILTER (WHERE f.file_kind = 'image')::int AS image_count
    FROM project_folders pf
    LEFT JOIN files f ON f.folder_id = pf.id AND f.project_id = $1 AND f.firm_id = $2 AND f.deleted_at IS NULL
    WHERE pf.project_id = $1 AND pf.firm_id = $2
    GROUP BY pf.id
    ORDER BY pf.sort_order ASC, pf.created_at ASC`,
    [projectId, firmId]
  );

  res.json({ folders: result.rows });
});

export const createCustomFolder = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId)) throw new AppError('Invalid project ID.', 400);

  const name = String(req.body?.name || '').trim();
  if (!name) throw new AppError('Folder name is required.', 400);
  if (name.length > 80) throw new AppError('Folder name must be 80 characters or less.', 400);

  const projRes = await query(
    'SELECT p.id, p.client_id, p.name FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL AND c.deleted_at IS NULL',
    [projectId, firmId]
  );
  if (projRes.rowCount === 0) throw new AppError('Project not found.', 404);
  const project = projRes.rows[0];

  const maxOrderRes = await query(
    'SELECT COALESCE(MAX(sort_order), 10)::int AS max_order FROM project_folders WHERE project_id = $1 AND firm_id = $2',
    [projectId, firmId]
  );
  const nextOrder = (maxOrderRes.rows[0]?.max_order || 10) + 1;

  const slug = slugifyFolderName(name);
  const created = await query(
    `INSERT INTO project_folders (firm_id, project_id, name, slug, category, sort_order, is_default)
     VALUES ($1, $2, $3, $4, 'custom', $5, FALSE)
     RETURNING *`,
    [firmId, projectId, name, slug, nextOrder]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'create_folder',
    entityType: 'folder',
    entityId: created.rows[0].id,
    clientId: project.client_id,
    projectId,
    summary: `Created custom folder "${name}" in ${project.name}`
  });

  res.status(201).json({ folder: { ...created.rows[0], file_count: 0, image_count: 0 } });
});

export const renameFolder = asyncHandler(async (req, res) => {
  const { projectId, folderId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId) || !isValidUuid(folderId)) {
    throw new AppError('Invalid project or folder ID.', 400);
  }

  const name = String(req.body?.name || '').trim();
  if (!name) throw new AppError('Folder name is required.', 400);

  const folderRes = await query(
    'SELECT * FROM project_folders WHERE id = $1 AND project_id = $2 AND firm_id = $3',
    [folderId, projectId, firmId]
  );
  if (folderRes.rowCount === 0) throw new AppError('Folder not found in this project.', 404);
  if (folderRes.rows[0].is_default) {
    throw new AppError('Standard architectural default folders cannot be renamed.', 400);
  }

  const updated = await query(
    `UPDATE project_folders
     SET name = $1, slug = $2, updated_at = NOW()
     WHERE id = $3 AND project_id = $4 AND firm_id = $5
     RETURNING *`,
    [name, slugifyFolderName(name), folderId, projectId, firmId]
  );

  res.json({ folder: updated.rows[0] });
});

export const deleteFolder = asyncHandler(async (req, res) => {
  const { projectId, folderId } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(projectId) || !isValidUuid(folderId)) {
    throw new AppError('Invalid project or folder ID.', 400);
  }

  const projCheck = await query(
    'SELECT p.id FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL AND c.deleted_at IS NULL',
    [projectId, firmId]
  );
  if (projCheck.rowCount === 0) throw new AppError('Project not found.', 404);

  const folderRes = await query(
    'SELECT * FROM project_folders WHERE id = $1 AND project_id = $2 AND firm_id = $3',
    [folderId, projectId, firmId]
  );
  if (folderRes.rowCount === 0) throw new AppError('Folder not found in this project.', 404);
  const folder = folderRes.rows[0];

  if (folder.is_default) {
    throw new AppError('Default architectural project folders cannot be deleted.', 400);
  }

  await withTransaction(async (tx) => {
    // Preserve folder name for any active or already deleted files in Recycle Bin before unlinking folder_id
    await tx.query(
      `UPDATE files
       SET deleted_at = COALESCE(deleted_at, NOW()),
           deleted_by = COALESCE(deleted_by, $1),
           original_folder_name = COALESCE(NULLIF(original_folder_name, ''), $2),
           folder_id = NULL,
           updated_at = NOW()
       WHERE folder_id = $3 AND project_id = $4 AND firm_id = $5`,
      [req.user.id, folder.name, folderId, projectId, firmId]
    );

    await archiveDeletedRecord(
      {
        firmId,
        entityType: 'folder',
        entityId: folderId,
        label: `Folder "${folder.name}"`,
        payload: { row: folder },
        projectId,
        deletedBy: req.user.id
      },
      tx
    );
    await tx.query(
      'DELETE FROM project_folders WHERE id = $1 AND project_id = $2 AND firm_id = $3',
      [folderId, projectId, firmId]
    );

    await tx.query(
      `UPDATE projects p
       SET cover_image_file_id = (
         SELECT id FROM files
         WHERE project_id = p.id AND firm_id = p.firm_id AND file_kind = 'image' AND deleted_at IS NULL
         ORDER BY created_at DESC LIMIT 1
       )
       WHERE p.id = $1 AND p.firm_id = $2
         AND p.cover_image_file_id IS NOT NULL
         AND EXISTS (SELECT 1 FROM files WHERE id = p.cover_image_file_id AND deleted_at IS NOT NULL)`,
      [projectId, firmId]
    );
  });

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'delete_folder',
    entityType: 'folder',
    projectId,
    summary: `Removed custom folder "${folder.name}"`
  });

  res.json({ ok: true, deletedFolderId: folderId });
});
