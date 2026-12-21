import crypto from 'node:crypto';
import path from 'node:path';
import { query, withTransaction } from '../db/index.js';
import { AppError } from '../middleware/errorHandler.js';
import { classifyFileKind, isValidUuid } from '../utils/formatters.js';
import { getStorageProvider } from './storage/index.js';
import { recordActivity } from './activityService.js';
import {
  hasValidImageMagicBytesFromFile,
  isAllowedFile,
  isStrictWebImage,
  isSuggestionImageFile
} from '../middleware/upload.js';

const EXT_TO_IMAGE_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

export function withFileUrl(row) {
  if (!row) return row;
  return {
    ...row,
    file_url: row.file_url || `/api/files/${row.id}/content`
  };
}

export function withSuggestionImageUrl(row) {
  if (!row) return row;
  return {
    ...row,
    file_url: row.file_url || `/api/suggestions/images/${row.id}/content`
  };
}

export async function validateUploadCandidate(file, mode = 'project_file') {
  const originalName = file?.originalname || 'file';
  const ext = path.extname(originalName).toLowerCase();
  const size = Number(file?.size ?? file?.buffer?.length ?? 0);

  if (size <= 0) {
    return {
      ok: false,
      error: `File "${originalName}" is empty (0 bytes) and cannot be uploaded.`
    };
  }

  if (mode === 'image_only') {
    if (!isStrictWebImage(file) || !(await hasValidImageMagicBytesFromFile(file, ext))) {
      return {
        ok: false,
        error: `Invalid or unsupported image "${originalName}". Supported formats: JPG, JPEG, PNG, WEBP.`
      };
    }
  } else if (mode === 'suggestion_image') {
    if (!isSuggestionImageFile(file) || !(await hasValidImageMagicBytesFromFile(file, ext))) {
      return {
        ok: false,
        error: `Invalid suggestion image "${originalName}". Supported formats: JPG, JPEG, PNG, WEBP.`
      };
    }
  } else if (mode === 'receipt') {
    const allowedReceiptExts = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf']);
    if (!allowedReceiptExts.has(ext)) {
      return {
        ok: false,
        error: `Unsupported receipt format "${originalName}". Upload JPG, JPEG, PNG, WEBP, or PDF.`
      };
    }
    if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      if (!(await hasValidImageMagicBytesFromFile(file, ext))) {
        return {
          ok: false,
          error: `Corrupted receipt image "${originalName}".`
        };
      }
    }
  } else {
    if (!isAllowedFile(file)) {
      return {
        ok: false,
        error: `Unsupported format "${originalName}". Allowed: JPG, JPEG, PNG, WEBP, PDF, CAD (.dwg/.dxf), Office docs, videos.`
      };
    }
    if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      if (!(await hasValidImageMagicBytesFromFile(file, ext))) {
        return {
          ok: false,
          error: `Corrupted or invalid image header in "${originalName}".`
        };
      }
    }
  }

  const normalizedMime =
    EXT_TO_IMAGE_MIME[ext] || file.mimetype || 'application/octet-stream';

  return {
    ok: true,
    ext,
    size,
    normalizedMime,
    fileKind: classifyFileKind(normalizedMime, ext)
  };
}

/**
 * Centralized project folder + gallery file persistence pipeline:
 * - Enforces Firm + Client + Project + Folder isolation
 * - Verifies disk/storage write permissions and available capacity
 * - Deduplicates repeated batch submissions via upload_batch_id
 * - Validates and persists files with partial-batch failure resilience
 */
export async function persistFilesToProjectFolder({
  firmId,
  userId,
  userName,
  projectId,
  folderId,
  uploadedList,
  description = '',
  drawingType = '',
  uploadBatchId = '',
  imageOnly = false
}) {
  if (!isValidUuid(projectId) || !isValidUuid(folderId)) {
    throw new AppError('Valid project_id and folder_id are required.', 400);
  }

  if (!uploadedList?.length) {
    throw new AppError('Please select at least one file to upload.', 400);
  }

  if (uploadedList.length > 20) {
    throw new AppError('Maximum 20 files allowed per upload batch.', 400);
  }

  const folderRes = await query(
    `SELECT pf.*, p.client_id, p.name AS project_name, p.cover_image_file_id, c.display_name AS client_name
     FROM project_folders pf
     JOIN projects p ON p.id = pf.project_id
     JOIN clients c ON c.id = p.client_id
     WHERE pf.id = $1 AND pf.project_id = $2 AND pf.firm_id = $3 AND p.firm_id = $3 AND p.deleted_at IS NULL AND c.deleted_at IS NULL`,
    [folderId, projectId, firmId]
  );

  if (folderRes.rowCount === 0) {
    throw new AppError(
      'Isolation error: Folder does not exist inside the specified project workspace for your firm.',
      404
    );
  }

  const folder = folderRes.rows[0];
  const cleanBatchId = String(uploadBatchId || '').trim().slice(0, 120);

  if (cleanBatchId) {
    const existingBatchRes = await query(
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
       WHERE f.firm_id = $1 AND f.project_id = $2 AND f.folder_id = $3 AND f.upload_batch_id = $4 AND f.deleted_at IS NULL
       ORDER BY f.created_at ASC`,
      [firmId, projectId, folderId, cleanBatchId]
    );
    if (existingBatchRes.rowCount > 0) {
      return { files: existingBatchRes.rows.map(withFileUrl), failed: [], deduplicated: true };
    }
  }

  const validationMode = imageOnly ? 'image_only' : 'project_file';
  const validItems = [];
  const failedItems = [];

  for (const rawFile of uploadedList) {
    const check = await validateUploadCandidate(rawFile, validationMode);
    if (check.ok) {
      validItems.push({ rawFile, ...check });
    } else {
      failedItems.push({
        original_name: rawFile.originalname || 'file',
        error: check.error
      });
    }
  }

  if (validItems.length === 0) {
    throw new AppError(failedItems[0]?.error || 'No valid files found to upload.', 400, {
      failed: failedItems
    });
  }

  const storage = getStorageProvider();
  const totalBytesNeeded = validItems.reduce((sum, item) => sum + item.size, 0);
  if (typeof storage.checkCapacityAndPermissions === 'function') {
    await storage.checkCapacityAndPermissions(totalBytesNeeded);
  }

  const createdFiles = [];
  let coverNeedsUpdate = !folder.cover_image_file_id;

  for (const item of validItems) {
    const { rawFile, ext, size, normalizedMime, fileKind } = item;
    let storedArtifact = null;

    try {
      const savedRow = await withTransaction(async (tx) => {
        const fileId = crypto.randomUUID();
        const apiFileUrl = `/api/files/${fileId}/content`;

        storedArtifact = await storage.saveFile({
          buffer: rawFile.buffer,
          tempFilePath: rawFile.path || '',
          fileSize: size,
          originalName: rawFile.originalname,
          mimeType: normalizedMime,
          firmId,
          projectId,
          folderId
        });

        const inserted = await tx.query(
          `INSERT INTO files
           (id, firm_id, client_id, project_id, folder_id, original_name, storage_key, storage_provider, storage_url, file_url, storage_meta, upload_batch_id, mime_type, file_ext, file_kind, file_size, drawing_type, description, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15, $16, $17, $18, $19)
           RETURNING *`,
          [
            fileId,
            firmId,
            folder.client_id,
            projectId,
            folderId,
            rawFile.originalname,
            storedArtifact.storageKey,
            storedArtifact.storageProvider,
            storedArtifact.storageUrl || apiFileUrl,
            apiFileUrl,
            JSON.stringify(storedArtifact.storageMeta || {}),
            cleanBatchId,
            normalizedMime,
            ext,
            fileKind,
            storedArtifact.size,
            drawingType,
            description,
            userId
          ]
        );

        if (coverNeedsUpdate && fileKind === 'image') {
          await tx.query('UPDATE projects SET cover_image_file_id = $1 WHERE id = $2 AND firm_id = $3', [
            fileId,
            projectId,
            firmId
          ]);
          coverNeedsUpdate = false;
        }

        return withFileUrl({
          ...inserted.rows[0],
          folder_name: folder.name,
          folder_category: folder.category,
          project_name: folder.project_name,
          client_name: folder.client_name
        });
      });

      createdFiles.push(savedRow);
    } catch (err) {
      if (storedArtifact) {
        await storage
          .deleteFile(storedArtifact.storageKey, { storage_meta: storedArtifact.storageMeta })
          .catch(() => {});
      }
      failedItems.push({
        original_name: rawFile.originalname || 'file',
        statusCode: err.statusCode || 500,
        error: err.message || 'Failed to save file'
      });
    }
  }

  if (createdFiles.length === 0) {
    const firstErr = failedItems[0];
    throw new AppError(
      firstErr?.error || 'Failed to store uploaded files.',
      firstErr?.statusCode || 500,
      { failed: failedItems }
    );
  }

  await recordActivity({
    firmId,
    userId,
    userName,
    action: 'upload_files',
    entityType: 'file',
    clientId: folder.client_id,
    projectId,
    summary: `Uploaded ${createdFiles.length} file(s) to "${folder.name}" in ${folder.project_name}`
  });

  return {
    files: createdFiles,
    failed: failedItems,
    partial: failedItems.length > 0
  };
}

/**
 * Shared receipt storage helper used inside payment creation transaction.
 */
export async function persistPaymentReceiptFile(
  tx,
  { firmId, userId, clientId, projectId, rawFile, paymentType }
) {
  const check = await validateUploadCandidate(rawFile, 'receipt');
  if (!check.ok) {
    throw new AppError(check.error, 400);
  }

  let docFolderRes = await tx.query(
    `SELECT id FROM project_folders
     WHERE project_id = $1 AND firm_id = $2 AND category = 'documents'
     ORDER BY sort_order ASC LIMIT 1`,
    [projectId, firmId]
  );
  if (docFolderRes.rowCount === 0) {
    docFolderRes = await tx.query(
      'SELECT id FROM project_folders WHERE project_id = $1 AND firm_id = $2 ORDER BY sort_order ASC LIMIT 1',
      [projectId, firmId]
    );
  }

  const folderId = docFolderRes.rows[0]?.id;
  if (!folderId) return { receiptFileId: null, storedArtifact: null };

  const storage = getStorageProvider();
  if (typeof storage.checkCapacityAndPermissions === 'function') {
    await storage.checkCapacityAndPermissions(check.size);
  }

  const fileId = crypto.randomUUID();
  const apiFileUrl = `/api/files/${fileId}/content`;

  const storedArtifact = await storage.saveFile({
    buffer: rawFile.buffer,
    tempFilePath: rawFile.path || '',
    fileSize: check.size,
    originalName: rawFile.originalname,
    mimeType: check.normalizedMime,
    firmId,
    projectId,
    folderId
  });

  await tx.query(
    `INSERT INTO files
     (id, firm_id, client_id, project_id, folder_id, original_name, storage_key, storage_provider, storage_url, file_url, storage_meta, mime_type, file_ext, file_kind, file_size, description, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15, $16, $17)`,
    [
      fileId,
      firmId,
      clientId,
      projectId,
      folderId,
      rawFile.originalname,
      storedArtifact.storageKey,
      storedArtifact.storageProvider,
      storedArtifact.storageUrl || apiFileUrl,
      apiFileUrl,
      JSON.stringify(storedArtifact.storageMeta || {}),
      check.normalizedMime,
      check.ext,
      check.fileKind,
      storedArtifact.size,
      `Payment receipt (${paymentType})`,
      userId
    ]
  );

  return { receiptFileId: fileId, storedArtifact };
}

/**
 * Shared suggestion image validator + persister with batch capacity and magic-byte verification.
 */
export async function validateAndSaveSuggestionImages(tx, { firmId, suggestionId, userId, rawFiles = [], startSortOrder = 0 }) {
  if (!rawFiles.length) return { savedArtifacts: [], failed: [] };

  const validItems = [];
  const failed = [];
  for (const rawFile of rawFiles) {
    const check = await validateUploadCandidate(rawFile, 'suggestion_image');
    if (check.ok) {
      validItems.push({ rawFile, ...check });
    } else {
      failed.push({ original_name: rawFile.originalname || 'image', error: check.error });
    }
  }

  if (validItems.length === 0) {
    throw new AppError(
      failed[0]?.error || 'Design suggestions support valid image files (JPG, JPEG, PNG, WEBP, GIF).',
      400,
      { failed }
    );
  }

  const storage = getStorageProvider();
  const totalBytes = validItems.reduce((sum, item) => sum + item.size, 0);
  if (typeof storage.checkCapacityAndPermissions === 'function') {
    await storage.checkCapacityAndPermissions(totalBytes);
  }

  const savedArtifacts = [];
  for (let i = 0; i < validItems.length; i++) {
    const { rawFile, size, normalizedMime } = validItems[i];
    const imgId = crypto.randomUUID();
    const apiFileUrl = `/api/suggestions/images/${imgId}/content`;

    const stored = await storage.saveFile({
      buffer: rawFile.buffer,
      tempFilePath: rawFile.path || '',
      fileSize: size,
      originalName: rawFile.originalname,
      mimeType: normalizedMime,
      firmId,
      scopeSegments: ['suggestions', suggestionId]
    });
    savedArtifacts.push(stored);

    await tx.query(
      `INSERT INTO suggestion_images
       (id, firm_id, suggestion_id, original_name, storage_key, storage_provider, storage_url, file_url, storage_meta, mime_type, file_size, sort_order, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13)`,
      [
        imgId,
        firmId,
        suggestionId,
        rawFile.originalname,
        stored.storageKey,
        stored.storageProvider,
        stored.storageUrl || apiFileUrl,
        apiFileUrl,
        JSON.stringify(stored.storageMeta || {}),
        normalizedMime,
        stored.size,
        startSortOrder + i + 1,
        userId
      ]
    );
  }

  return { savedArtifacts, failed };
}
