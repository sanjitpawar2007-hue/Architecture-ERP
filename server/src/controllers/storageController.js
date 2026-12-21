import fs from 'node:fs';
import { query } from '../db/index.js';
import { env } from '../config/env.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { isValidUuid } from '../utils/formatters.js';
import { getStorageStatus } from '../services/storage/index.js';
import { getSupabaseAdmin, isSupabaseAdminConfigured } from '../services/supabaseClient.js';
import {
  createFirmBackup,
  streamBackupTarGz,
  verifyAndRestoreBackup
} from '../services/backupService.js';

export const getStorageOverview = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const search = String(req.query?.search || '').trim();
  const fileKind = String(req.query?.file_kind || '').trim();
  const projectId = String(req.query?.project_id || '').trim();
  const sort = String(req.query?.sort || 'size_desc').trim();

  const fileConditions = ['f.firm_id = $1', 'f.deleted_at IS NULL'];
  const params = [firmId];

  if (projectId && isValidUuid(projectId)) {
    params.push(projectId);
    fileConditions.push(`f.project_id = $${params.length}`);
  }
  if (fileKind && ['image', 'pdf', 'video', 'document'].includes(fileKind)) {
    params.push(fileKind);
    fileConditions.push(`f.file_kind = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    fileConditions.push(`(f.original_name ILIKE $${params.length} OR p.name ILIKE $${params.length} OR c.display_name ILIKE $${params.length})`);
  }

  const sortMap = {
    size_desc: 'f.file_size DESC',
    size_asc: 'f.file_size ASC',
    newest: 'f.created_at DESC',
    name_asc: 'f.original_name ASC'
  };
  const orderBy = sortMap[sort] || sortMap.size_desc;

  const [
    storageInfo,
    totalsRes,
    revisionsExtraRes,
    sugStorageRes,
    projectBreakdownRes,
    browseFilesRes,
    recentFilesRes,
    duplicatesRes,
    backupsRes
  ] = await Promise.all([
    getStorageStatus(),
    query(
      `SELECT
        COUNT(*) FILTER (WHERE deleted_at IS NULL)::int AS active_count,
        COALESCE(SUM(file_size) FILTER (WHERE deleted_at IS NULL), 0)::bigint AS active_bytes,
        COUNT(*) FILTER (WHERE deleted_at IS NULL AND file_kind = 'image')::int AS image_count,
        COALESCE(SUM(file_size) FILTER (WHERE deleted_at IS NULL AND file_kind = 'image'), 0)::bigint AS image_bytes,
        COUNT(*) FILTER (WHERE deleted_at IS NULL AND file_kind IN ('document', 'pdf'))::int AS document_count,
        COALESCE(SUM(file_size) FILTER (WHERE deleted_at IS NULL AND file_kind IN ('document', 'pdf')), 0)::bigint AS document_bytes,
        COUNT(*) FILTER (WHERE deleted_at IS NULL AND file_kind = 'video')::int AS video_count,
        COALESCE(SUM(file_size) FILTER (WHERE deleted_at IS NULL AND file_kind = 'video'), 0)::bigint AS video_bytes,
        COUNT(*) FILTER (WHERE deleted_at IS NOT NULL)::int AS trash_count,
        COALESCE(SUM(file_size) FILTER (WHERE deleted_at IS NOT NULL), 0)::bigint AS trash_bytes
       FROM files
       WHERE firm_id = $1`,
      [firmId]
    ),
    query(
      `SELECT COUNT(*)::int AS revision_extra_count,
              COALESCE(SUM(dr.file_size), 0)::bigint AS revision_extra_bytes
       FROM design_revisions dr
       JOIN files f ON f.id = dr.file_id
       WHERE dr.firm_id = $1 AND dr.storage_key <> f.storage_key`,
      [firmId]
    ),
    query(
      `SELECT COUNT(*)::int AS sug_img_count,
              COALESCE(SUM(file_size), 0)::bigint AS sug_img_bytes
       FROM suggestion_images
       WHERE firm_id = $1`,
      [firmId]
    ),
    query(
      `SELECT
        p.id AS project_id,
        p.name AS project_name,
        p.project_code,
        c.display_name AS client_name,
        COUNT(f.id) FILTER (WHERE f.deleted_at IS NULL)::int AS file_count,
        COALESCE(SUM(f.file_size) FILTER (WHERE f.deleted_at IS NULL), 0)::bigint AS active_bytes,
        COUNT(f.id) FILTER (WHERE f.deleted_at IS NULL AND f.file_kind = 'image')::int AS image_count,
        COUNT(f.id) FILTER (WHERE f.deleted_at IS NOT NULL)::int AS trash_count
       FROM projects p
       JOIN clients c ON c.id = p.client_id
       LEFT JOIN files f ON f.project_id = p.id AND f.firm_id = $1
       WHERE p.firm_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL
       GROUP BY p.id, c.id
       ORDER BY active_bytes DESC`,
      [firmId]
    ),
    query(
      `SELECT f.*, pf.name AS folder_name, p.name AS project_name, p.project_code, c.display_name AS client_name
       FROM files f
       LEFT JOIN project_folders pf ON pf.id = f.folder_id
       JOIN projects p ON p.id = f.project_id
       JOIN clients c ON c.id = f.client_id
       WHERE ${fileConditions.join(' AND ')} AND p.deleted_at IS NULL AND c.deleted_at IS NULL
       ORDER BY ${orderBy}
       LIMIT 60`,
      params
    ),
    query(
      `SELECT f.id, f.original_name, f.file_kind, f.file_size, f.created_at, p.name AS project_name, pf.name AS folder_name
       FROM files f
       LEFT JOIN project_folders pf ON pf.id = f.folder_id
       JOIN projects p ON p.id = f.project_id
       JOIN clients c ON c.id = f.client_id
       WHERE f.firm_id = $1 AND f.deleted_at IS NULL AND p.deleted_at IS NULL AND c.deleted_at IS NULL
       ORDER BY f.created_at DESC
       LIMIT 10`,
      [firmId]
    ),
    query(
      `SELECT
        LOWER(original_name) AS normalized_name,
        file_size,
        COUNT(*)::int AS occurrence_count,
        ARRAY_AGG(id::text ORDER BY created_at DESC) AS file_ids
       FROM files
       WHERE firm_id = $1 AND deleted_at IS NULL
       GROUP BY LOWER(original_name), file_size
       HAVING COUNT(*) > 1
       ORDER BY file_size DESC
       LIMIT 25`,
      [firmId]
    ),
    query(
      `SELECT b.*, u.full_name AS created_by_name
       FROM backup_records b
       LEFT JOIN users u ON u.id = b.created_by
       WHERE b.firm_id = $1
       ORDER BY b.created_at DESC`,
      [firmId]
    )
  ]);

  const t = totalsRes.rows[0];
  const revExtra = revisionsExtraRes.rows[0];
  const sugStats = sugStorageRes.rows[0];

  const totalUsedBytes =
    Number(t.active_bytes || 0) +
    Number(t.trash_bytes || 0) +
    Number(revExtra.revision_extra_bytes || 0) +
    Number(sugStats.sug_img_bytes || 0);

  // Hydrate duplicate file candidate groups safely for architect review (never auto-deleted!)
  const dupGroups = [];
  if (duplicatesRes.rows.length > 0) {
    const allDupIds = duplicatesRes.rows.flatMap((g) => g.file_ids);
    const dupDetailsRes = await query(
      `SELECT f.id, f.original_name, f.file_size, f.file_kind, f.created_at,
              p.name AS project_name, pf.name AS folder_name, c.display_name AS client_name
       FROM files f
       LEFT JOIN project_folders pf ON pf.id = f.folder_id
       JOIN projects p ON p.id = f.project_id
       JOIN clients c ON c.id = f.client_id
       WHERE f.firm_id = $1 AND f.deleted_at IS NULL AND p.deleted_at IS NULL AND c.deleted_at IS NULL AND f.id = ANY($2::uuid[])`,
      [firmId, allDupIds]
    );
    const byId = new Map(dupDetailsRes.rows.map((r) => [r.id, r]));
    for (const grp of duplicatesRes.rows) {
      const items = grp.file_ids.map((id) => byId.get(id)).filter(Boolean);
      if (items.length > 1) {
        dupGroups.push({
          key: `${grp.normalized_name}::${grp.file_size}`,
          original_name: items[0].original_name,
          file_size: Number(grp.file_size),
          occurrence_count: items.length,
          wasted_bytes_estimate: Number(grp.file_size) * (items.length - 1),
          items
        });
      }
    }
  }

  const quotaBytes = Number(env.storageQuotaMb || 0) * 1024 * 1024;
  const usagePct = quotaBytes > 0 ? Math.round((totalUsedBytes / quotaBytes) * 1000) / 10 : null;
  const warnings = [];
  if (quotaBytes > 0 && usagePct >= 80) {
    warnings.push({
      level: usagePct >= 95 ? 'critical' : 'warning',
      code: 'storage_quota_near_limit',
      message:
        usagePct >= 95
          ? `Storage is ${usagePct}% full (${Math.round(quotaBytes / (1024 * 1024))} MB limit). Uploads may fail. Nothing is deleted automatically. Free space with an authorised permanent delete or upgrade the storage plan.`
          : `Storage is ${usagePct}% full (${Math.round(quotaBytes / (1024 * 1024))} MB limit). Nothing is deleted automatically.`
    });
  }
  if (storageInfo.writable === false) {
    warnings.push({
      level: 'critical',
      code: 'storage_not_writable',
      message: `Storage is not writable: ${storageInfo.storageError || 'unknown error'}. Existing data is kept.`
    });
  }

  res.json({
    provider: {
      ...storageInfo,
      defaultBackupDir: env.backupDir
    },
    warnings,
    quotaBytes,
    usagePct,
    backupScheduleIntervalHours: env.backupScheduleIntervalHours,
    metrics: {
      totalUsedBytes,
      activeBytes: Number(t.active_bytes || 0),
      activeCount: t.active_count,
      imageCount: t.image_count,
      imageBytes: Number(t.image_bytes || 0),
      documentCount: t.document_count,
      documentBytes: Number(t.document_bytes || 0),
      videoCount: t.video_count,
      videoBytes: Number(t.video_bytes || 0),
      trashCount: t.trash_count,
      trashBytes: Number(t.trash_bytes || 0),
      revisionExtraCount: revExtra.revision_extra_count,
      revisionExtraBytes: Number(revExtra.revision_extra_bytes || 0),
      suggestionImageCount: sugStats.sug_img_count,
      suggestionImageBytes: Number(sugStats.sug_img_bytes || 0)
    },
    projectUsage: projectBreakdownRes.rows,
    files: browseFilesRes.rows.map((r) => ({ ...r, file_url: r.file_url || `/api/files/${r.id}/content` })),
    recentFiles: recentFilesRes.rows,
    duplicateCandidates: dupGroups,
    backups: backupsRes.rows
  });
});

export const createBackupHandler = asyncHandler(async (req, res) => {
  const backup = await createFirmBackup({
    firmId: req.user.firm_id,
    userId: req.user.id,
    userName: req.user.full_name,
    backupName: String(req.body?.backup_name || ''),
    backupType: String(req.body?.backup_type || 'full'),
    customDestination: String(req.body?.destination_path || '')
  });

  res.status(201).json({ backup });
});

export const restoreBackupHandler = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) throw new AppError('Invalid backup ID.', 400);

  const result = await verifyAndRestoreBackup({
    firmId: req.user.firm_id,
    userId: req.user.id,
    userName: req.user.full_name,
    backupId: id
  });

  res.json(result);
});

export const downloadBackupHandler = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid backup ID.', 400);

  const recRes = await query(
    'SELECT * FROM backup_records WHERE id = $1 AND firm_id = $2',
    [id, firmId]
  );
  if (recRes.rowCount === 0) throw new AppError('Backup record not found.', 404);
  const rec = recRes.rows[0];
  if (rec.status !== 'completed') {
    throw new AppError('Only completed backups can be downloaded.', 400);
  }

  const safeSlug = rec.backup_name.replace(/[^a-zA-Z0-9._-]/g, '-');
  res.setHeader('Content-Type', 'application/gzip');
  res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.tar.gz"`);

  if (rec.destination_path && fs.existsSync(rec.destination_path)) {
    await streamBackupTarGz(rec.destination_path, res);
    return;
  }

  const cloudBackup = rec.manifest_json?.cloudBackup;
  if (cloudBackup?.archiveKey && isSupabaseAdminConfigured()) {
    const supabaseAdmin = getSupabaseAdmin();
    const bucket = cloudBackup.bucket || env.supabase.storageBucket;
    const { data, error } = await supabaseAdmin.storage
      .from(bucket)
      .download(cloudBackup.archiveKey);
    if (error || !data) {
      throw new AppError(
        `Cloud backup archive could not be downloaded: ${error?.message || 'Not found'}`,
        404
      );
    }
    const buf = Buffer.from(await data.arrayBuffer());
    res.setHeader('Content-Length', buf.length);
    res.send(buf);
    return;
  }

  throw new AppError('Backup archive directory is unavailable on disk and cloud storage.', 404);
});

export const deleteBackupHandler = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid backup ID.', 400);

  const recRes = await query(
    'SELECT * FROM backup_records WHERE id = $1 AND firm_id = $2',
    [id, firmId]
  );
  if (recRes.rowCount === 0) throw new AppError('Backup record not found.', 404);
  const rec = recRes.rows[0];

  await query('DELETE FROM backup_records WHERE id = $1 AND firm_id = $2', [id, firmId]);
  if (rec.destination_path && fs.existsSync(rec.destination_path)) {
    await fs.promises.rm(rec.destination_path, { recursive: true, force: true }).catch(() => {});
  }

  const cloudBackup = rec.manifest_json?.cloudBackup;
  if (cloudBackup && isSupabaseAdminConfigured()) {
    const keys = [cloudBackup.archiveKey, cloudBackup.manifestKey].filter(Boolean);
    if (keys.length > 0) {
      const supabaseAdmin = getSupabaseAdmin();
      const bucket = cloudBackup.bucket || env.supabase.storageBucket;
      await supabaseAdmin.storage.from(bucket).remove(keys).catch(() => {});
    }
  }

  res.json({ ok: true, deletedBackupId: id });
});
