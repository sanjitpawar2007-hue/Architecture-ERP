import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { env } from '../config/env.js';
import { query, withTransaction } from '../db/index.js';
import { AppError } from '../middleware/errorHandler.js';
import { getStorageProvider, getStorageProviderByName } from './storage/index.js';
import { getSupabaseAdmin, isSupabaseAdminConfigured } from './supabaseClient.js';
import { recordActivity } from './activityService.js';

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (d) => hash.update(d));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function copyStreamToFile(readableStream, destPath) {
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(destPath);
    readableStream.pipe(out);
    out.on('finish', resolve);
    out.on('error', reject);
    readableStream.on('error', reject);
  });
}

function splitUstarPath(relPath) {
  const clean = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (Buffer.byteLength(clean, 'utf8') <= 99) {
    return { name: clean, prefix: '', needsPax: false };
  }
  const parts = clean.split('/');
  for (let i = parts.length - 1; i > 0; i--) {
    const prefix = parts.slice(0, i).join('/');
    const name = parts.slice(i).join('/');
    if (Buffer.byteLength(prefix, 'utf8') <= 155 && Buffer.byteLength(name, 'utf8') <= 99) {
      return { name, prefix, needsPax: true };
    }
  }
  return { name: clean.slice(-99), prefix: '', needsPax: true };
}

function buildPaxRecord(key, value) {
  const body = ` ${key}=${value}\n`;
  const bodyBytes = Buffer.byteLength(body, 'utf8');
  let len = String(bodyBytes).length + bodyBytes;
  while (String(len).length + bodyBytes !== len) {
    len = String(len).length + bodyBytes;
  }
  return Buffer.from(`${len}${body}`, 'utf8');
}

function buildUstarHeader(entryName, sizeBytes, { typeflag = '0', prefix = '', mtimeSec = Math.floor(Date.now() / 1000) } = {}) {
  const buf = Buffer.alloc(512, 0);
  const cleanName = String(entryName || '').replace(/^\/+/, '');
  const nameBuf = Buffer.from(cleanName, 'utf8');
  nameBuf.copy(buf, 0, 0, Math.min(nameBuf.length, 99));

  buf.write('0000644\0', 100, 8, 'ascii');
  buf.write('0000000\0', 108, 8, 'ascii');
  buf.write('0000000\0', 116, 8, 'ascii');
  buf.write(`${Number(sizeBytes).toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  buf.write(`${Math.max(0, Math.floor(mtimeSec)).toString(8).padStart(11, '0')}\0`, 136, 12, 'ascii');
  buf.fill(0x20, 148, 156);
  buf.write(typeflag, 156, 1, 'ascii');
  buf.write('ustar\0', 257, 6, 'ascii');
  buf.write('00', 263, 2, 'ascii');

  if (prefix) {
    const prefixBuf = Buffer.from(prefix, 'utf8');
    prefixBuf.copy(buf, 345, 0, Math.min(prefixBuf.length, 155));
  }

  let sum = 0;
  for (let i = 0; i < 512; i++) sum += buf[i];
  buf.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return buf;
}

async function collectFilesForTar(dir, prefix = '') {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const collected = [];
  for (const ent of entries) {
    const fullPath = path.join(dir, ent.name);
    const relPath = prefix ? `${prefix}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      collected.push(...(await collectFilesForTar(fullPath, relPath)));
    } else if (ent.isFile()) {
      collected.push({ relPath, fullPath });
    }
  }
  return collected;
}

async function writeTarEntriesToStream(backupDir, writable) {
  const files = await collectFilesForTar(backupDir);
  for (const { relPath, fullPath } of files) {
    const stat = await fs.promises.stat(fullPath);
    const data = await fs.promises.readFile(fullPath);
    const mtimeSec = Math.floor(stat.mtimeMs / 1000);
    const { name, prefix, needsPax } = splitUstarPath(relPath);

    if (needsPax) {
      const paxPayload = buildPaxRecord('path', relPath);
      const paxHeaderName = `PaxHeader/${path.posix.basename(relPath)}`.slice(0, 99);
      writable.write(
        buildUstarHeader(paxHeaderName, paxPayload.length, { typeflag: 'x', mtimeSec })
      );
      writable.write(paxPayload);
      const paxRem = paxPayload.length % 512;
      if (paxRem > 0) {
        writable.write(Buffer.alloc(512 - paxRem, 0));
      }
    }

    writable.write(buildUstarHeader(name, data.length, { typeflag: '0', prefix, mtimeSec }));
    writable.write(data);
    const remainder = data.length % 512;
    if (remainder > 0) {
      writable.write(Buffer.alloc(512 - remainder, 0));
    }
  }
  writable.write(Buffer.alloc(1024, 0)); // EOF 2 zeroed 512-byte blocks
}

export async function buildBackupTarGzBuffer(backupDir) {
  return new Promise((resolve, reject) => {
    const gzip = zlib.createGzip();
    const chunks = [];
    gzip.on('data', (chunk) => chunks.push(chunk));
    gzip.on('end', () => resolve(Buffer.concat(chunks)));
    gzip.on('error', reject);

    writeTarEntriesToStream(backupDir, gzip)
      .then(() => gzip.end())
      .catch((err) => {
        gzip.destroy(err);
        reject(err);
      });
  });
}

function readCString(buf, start, length) {
  const slice = buf.subarray(start, start + length);
  const nullIdx = slice.indexOf(0);
  return slice.subarray(0, nullIdx === -1 ? length : nullIdx).toString('utf8');
}

function parsePaxPath(paxBuf) {
  let pos = 0;
  let paxPath = '';
  while (pos < paxBuf.length) {
    const spaceIdx = paxBuf.indexOf(0x20, pos);
    if (spaceIdx === -1) break;
    const len = parseInt(paxBuf.subarray(pos, spaceIdx).toString('ascii'), 10);
    if (!Number.isFinite(len) || len <= 0 || pos + len > paxBuf.length) break;
    const record = paxBuf.subarray(spaceIdx + 1, pos + len).toString('utf8');
    const eqIdx = record.indexOf('=');
    if (eqIdx !== -1) {
      const key = record.slice(0, eqIdx);
      const val = record.slice(eqIdx + 1).replace(/\n$/, '');
      if (key === 'path') {
        paxPath = val;
      }
    }
    pos += len;
  }
  return paxPath;
}

export async function extractBackupTarGzBuffer(tarGzBuf, destDir) {
  const resolvedDest = path.resolve(destDir);
  await fs.promises.mkdir(resolvedDest, { recursive: true });
  const tarBuf = zlib.gunzipSync(tarGzBuf);

  let offset = 0;
  let nextPaxPath = '';
  let nextGnuLongName = '';

  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    const isZeroBlock = header.every((b) => b === 0);
    if (isZeroBlock) break;

    const name = readCString(header, 0, 100);
    const sizeStr = readCString(header, 124, 12).trim();
    const size = sizeStr ? parseInt(sizeStr, 8) : 0;
    const typeflag = String.fromCharCode(header[156] || 48);
    const prefix = readCString(header, 345, 155);

    const dataStart = offset + 512;
    const dataEnd = dataStart + (Number.isFinite(size) ? size : 0);
    if (dataEnd > tarBuf.length) {
      throw new Error('Corrupted backup tar archive: truncated entry payload.');
    }

    const payload = tarBuf.subarray(dataStart, dataEnd);
    const paddedSize = Math.ceil((Number.isFinite(size) ? size : 0) / 512) * 512;
    offset = dataStart + paddedSize;

    if (typeflag === 'x') {
      nextPaxPath = parsePaxPath(payload);
      continue;
    }
    if (typeflag === 'L') {
      nextGnuLongName = payload.toString('utf8').replace(/\0+$/, '');
      continue;
    }

    const rawEntryPath = nextPaxPath || nextGnuLongName || (prefix ? `${prefix}/${name}` : name);
    nextPaxPath = '';
    nextGnuLongName = '';

    if (typeflag === 'g') {
      continue;
    }

    const normalizedRel = path.posix.normalize(String(rawEntryPath || '').replace(/\\/g, '/'));
    if (
      !normalizedRel ||
      normalizedRel === '.' ||
      normalizedRel.startsWith('/') ||
      normalizedRel === '..' ||
      normalizedRel.startsWith('../')
    ) {
      throw new Error(`Unsafe backup archive entry path: "${rawEntryPath}"`);
    }

    const targetPath = path.resolve(resolvedDest, normalizedRel);
    const destWithSep = resolvedDest.endsWith(path.sep)
      ? resolvedDest
      : `${resolvedDest}${path.sep}`;
    const cmpTarget = process.platform === 'win32' ? targetPath.toLowerCase() : targetPath;
    const cmpBase = process.platform === 'win32' ? destWithSep.toLowerCase() : destWithSep;
    if (!cmpTarget.startsWith(cmpBase)) {
      throw new Error(`Backup archive path escapes destination directory: "${rawEntryPath}"`);
    }

    if (typeflag === '5') {
      await fs.promises.mkdir(targetPath, { recursive: true });
    } else if (typeflag === '0' || typeflag === '\0') {
      await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.promises.writeFile(targetPath, payload);
    }
  }

  return resolvedDest;
}

export async function streamBackupTarGz(backupDir, res) {
  await new Promise((resolve, reject) => {
    const gzip = zlib.createGzip();
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve();
    };

    gzip.on('error', finish);
    res.on('error', finish);
    res.on('finish', () => finish());
    gzip.pipe(res);

    writeTarEntriesToStream(backupDir, gzip)
      .then(() => gzip.end())
      .catch((err) => {
        gzip.destroy(err);
        finish(err);
      });
  });
}

export function resolveSafeBackupBaseDir(customBasePath = '') {
  const chosen = String(customBasePath || '').trim();
  if (!chosen) return path.resolve(env.backupDir);
  return path.isAbsolute(chosen)
    ? path.resolve(chosen)
    : path.resolve(env.paths.serverRoot, chosen);
}

/**
 * Exports firm-isolated database snapshot and physical storage files,
 * verifies SHA-256 integrity of every written artifact, and persists verified backup metadata.
 */
export async function createFirmBackup({
  firmId,
  userId,
  userName,
  backupName = '',
  backupType = 'full',
  customDestination = ''
}) {
  if (!['full', 'database', 'files'].includes(backupType)) {
    throw new AppError('Invalid backup type. Allowed: full, database, files.', 400);
  }

  const backupId = crypto.randomUUID();
  const timestampLabel = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const finalName = backupName.trim() || `ArchitectERP-${backupType}-${timestampLabel}`;

  const baseBackupDir = resolveSafeBackupBaseDir(customDestination);
  const backupBundleDir = path.join(baseBackupDir, 'firms', firmId, backupId);

  try {
    await fs.promises.mkdir(backupBundleDir, { recursive: true });
    await fs.promises.access(backupBundleDir, fs.constants.R_OK | fs.constants.W_OK);
  } catch (err) {
    throw new AppError(
      `Backup destination directory (${backupBundleDir}) is not writable: ${err.message}`,
      500
    );
  }

  const activeStorage = getStorageProvider();

  await query(
    `INSERT INTO backup_records
     (id, firm_id, backup_name, backup_type, destination_path, storage_provider, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'creating', $7)`,
    [
      backupId,
      firmId,
      finalName,
      backupType,
      backupBundleDir,
      activeStorage.providerName,
      userId
    ]
  );

  try {
    const includeDb = backupType === 'full' || backupType === 'database';
    const includeFiles = backupType === 'full' || backupType === 'files';

    const dbTables = {};
    let dbRecordCount = 0;

    if (includeDb) {
      const tableQueries = [
        ['firms', 'SELECT * FROM firms WHERE id = $1'],
        ['users', 'SELECT * FROM users WHERE firm_id = $1'],
        ['clients', 'SELECT * FROM clients WHERE firm_id = $1 ORDER BY created_at ASC'],
        ['projects', 'SELECT * FROM projects WHERE firm_id = $1 ORDER BY created_at ASC'],
        ['project_folders', 'SELECT * FROM project_folders WHERE firm_id = $1 ORDER BY sort_order ASC'],
        ['files', 'SELECT * FROM files WHERE firm_id = $1 ORDER BY created_at ASC'],
        ['design_revisions', 'SELECT * FROM design_revisions WHERE firm_id = $1 ORDER BY version_number ASC'],
        ['payments', 'SELECT * FROM payments WHERE firm_id = $1 ORDER BY created_at ASC'],
        ['project_milestones', 'SELECT * FROM project_milestones WHERE firm_id = $1 ORDER BY created_at ASC'],
        ['project_reminders', 'SELECT * FROM project_reminders WHERE firm_id = $1 ORDER BY created_at ASC'],
        ['suggestion_categories', 'SELECT * FROM suggestion_categories WHERE firm_id = $1 ORDER BY sort_order ASC'],
        ['design_suggestions', 'SELECT * FROM design_suggestions WHERE firm_id = $1 ORDER BY created_at ASC'],
        ['suggestion_images', 'SELECT * FROM suggestion_images WHERE firm_id = $1 ORDER BY sort_order ASC'],
        ['project_suggestions', 'SELECT * FROM project_suggestions WHERE firm_id = $1 ORDER BY created_at ASC'],
        ['presentations', 'SELECT * FROM presentations WHERE firm_id = $1 ORDER BY created_at ASC']
      ];

      for (const [name, sql] of tableQueries) {
        const res = await query(sql, [firmId]);
        dbTables[name] = res.rows;
        dbRecordCount += res.rowCount;
      }
    }

    let dbChecksum = '';
    let archiveSizeBytes = 0;

    if (includeDb) {
      const snapshotJson = JSON.stringify({
        schemaVersion: '2.0',
        firmId,
        backupId,
        createdAt: new Date().toISOString(),
        tables: dbTables
      });
      const gzBuffer = zlib.gzipSync(Buffer.from(snapshotJson, 'utf8'));
      const dbGzPath = path.join(backupBundleDir, 'database.json.gz');
      await fs.promises.writeFile(dbGzPath, gzBuffer);
      dbChecksum = await sha256File(dbGzPath);
      archiveSizeBytes += gzBuffer.length;
    }

    const backedUpFiles = [];
    if (includeFiles) {
      const [filesRes, revsRes, sugImgsRes] = await Promise.all([
        query('SELECT id, storage_key, storage_provider, storage_url, mime_type, file_size FROM files WHERE firm_id = $1', [firmId]),
        query('SELECT id, storage_key, storage_provider, storage_url, mime_type, file_size FROM design_revisions WHERE firm_id = $1', [firmId]),
        query('SELECT id, storage_key, storage_provider, storage_url, mime_type, file_size FROM suggestion_images WHERE firm_id = $1', [firmId])
      ]);

      const uniqueObjects = new Map();
      for (const row of [...filesRes.rows, ...revsRes.rows, ...sugImgsRes.rows]) {
        if (row.storage_key && !uniqueObjects.has(row.storage_key)) {
          uniqueObjects.set(row.storage_key, row);
        }
      }

      for (const [storageKey, row] of uniqueObjects.entries()) {
        const provider = getStorageProviderByName(row.storage_provider);
        const safeRel = path.normalize(storageKey).replace(/^(\.\.(\/|\\|$))+/, '');
        const destFilePath = path.join(backupBundleDir, 'files', safeRel);

        const streamInfo = await provider.getFileStream(storageKey, row);
        await copyStreamToFile(streamInfo.stream, destFilePath);

        const verifiedStat = await fs.promises.stat(destFilePath);
        const verifiedSha = await sha256File(destFilePath);
        archiveSizeBytes += verifiedStat.size;

        backedUpFiles.push({
          storageKey,
          provider: row.storage_provider,
          mimeType: row.mime_type,
          size: verifiedStat.size,
          sha256: verifiedSha
        });
      }
    }

    const shouldMirrorToSupabase =
      env.storageProvider === 'supabase' && isSupabaseAdminConfigured();

    const manifest = {
      backupId,
      firmId,
      backupName: finalName,
      backupType,
      storageProvider: activeStorage.providerName,
      createdAt: new Date().toISOString(),
      dbRecordCount,
      dbChecksum,
      fileCount: backedUpFiles.length,
      files: backedUpFiles,
      ...(shouldMirrorToSupabase
        ? {
            cloudBackup: {
              bucket: env.supabase.storageBucket,
              prefix: `backups/firms/${firmId}/${backupId}`,
              archiveKey: `backups/firms/${firmId}/${backupId}/backup.tar.gz`,
              manifestKey: `backups/firms/${firmId}/${backupId}/manifest.json`
            }
          }
        : {})
    };

    const manifestBuf = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');
    const manifestPath = path.join(backupBundleDir, 'manifest.json');
    await fs.promises.writeFile(manifestPath, manifestBuf);
    archiveSizeBytes += manifestBuf.length;

    // Verify integrity before reporting completion
    const parsedCheck = JSON.parse(await fs.promises.readFile(manifestPath, 'utf8'));
    if (parsedCheck.backupId !== backupId || parsedCheck.firmId !== firmId) {
      throw new Error('Backup manifest verification failed.');
    }
    const manifestChecksum = sha256Buffer(manifestBuf);

    if (shouldMirrorToSupabase) {
      const supabaseAdmin = getSupabaseAdmin();
      const archiveBuffer = await buildBackupTarGzBuffer(backupBundleDir);
      const bucket = manifest.cloudBackup.bucket;

      const { error: archiveErr } = await supabaseAdmin.storage
        .from(bucket)
        .upload(manifest.cloudBackup.archiveKey, archiveBuffer, {
          contentType: 'application/gzip',
          upsert: true
        });
      if (archiveErr) {
        throw new Error(`Supabase backup archive upload failed: ${archiveErr.message}`);
      }

      const { error: manifestErr } = await supabaseAdmin.storage
        .from(bucket)
        .upload(manifest.cloudBackup.manifestKey, manifestBuf, {
          contentType: 'application/json',
          upsert: true
        });
      if (manifestErr) {
        throw new Error(`Supabase backup manifest upload failed: ${manifestErr.message}`);
      }
    }

    const updated = await query(
      `UPDATE backup_records
       SET status = 'completed',
           file_count = $1,
           db_record_count = $2,
           archive_size_bytes = $3,
           checksum_sha256 = $4,
           manifest_json = $5::jsonb,
           completed_at = NOW()
       WHERE id = $6 AND firm_id = $7
       RETURNING *`,
      [
        backedUpFiles.length,
        dbRecordCount,
        archiveSizeBytes,
        manifestChecksum,
        JSON.stringify(manifest),
        backupId,
        firmId
      ]
    );

    await recordActivity({
      firmId,
      userId,
      userName,
      action: 'create_backup',
      entityType: 'backup',
      entityId: backupId,
      summary: `Created verified ${backupType} backup "${finalName}" (${backedUpFiles.length} files, ${dbRecordCount} DB records)`
    });

    return updated.rows[0];
  } catch (err) {
    await query(
      `UPDATE backup_records
       SET status = 'failed', error_message = $1
       WHERE id = $2 AND firm_id = $3`,
      [err.message || 'Backup operation failed', backupId, firmId]
    ).catch(() => {});
    throw err;
  }
}

/**
 * Creates a verified full backup for each firm when the scheduled interval has passed.
 * Never deletes old backups. Failures are recorded on the backup record and logged.
 */
export async function runScheduledBackupsIfDue({ force = false } = {}) {
  const intervalHours = Number(env.backupScheduleIntervalHours || 0);
  if (!force && intervalHours <= 0) return { ran: 0 };

  const firmsRes = await query('SELECT id, firm_name FROM firms');
  let ran = 0;

  for (const firm of firmsRes.rows) {
    try {
      const recentRes = await query(
        `SELECT id, status, created_at FROM backup_records
         WHERE firm_id = $1 AND backup_type = 'full'
           AND created_at > NOW() - ($2::numeric * INTERVAL '1 hour')
         ORDER BY created_at DESC LIMIT 1`,
        [firm.id, intervalHours]
      );
      if (recentRes.rowCount > 0) continue;

      const ownerRes = await query(
        `SELECT id, full_name FROM users WHERE firm_id = $1 AND is_active = TRUE
         ORDER BY CASE WHEN role = 'Studio Owner' THEN 0 ELSE 1 END, created_at ASC LIMIT 1`,
        [firm.id]
      );
      const owner = ownerRes.rows[0];
      if (!owner) continue;

      await createFirmBackup({
        firmId: firm.id,
        userId: owner.id,
        userName: owner.full_name,
        backupName: `Scheduled-full-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`,
        backupType: 'full'
      });
      ran += 1;
    } catch (err) {
      console.error(`Scheduled backup failed for firm ${firm.id}:`, err.message);
    }
  }

  return { ran };
}

export async function verifyAndRestoreBackup({ firmId, userId, userName, backupId }) {
  const recRes = await query(
    'SELECT * FROM backup_records WHERE id = $1 AND firm_id = $2',
    [backupId, firmId]
  );
  if (recRes.rowCount === 0) throw new AppError('Backup record not found.', 404);
  const record = recRes.rows[0];

  if (record.status !== 'completed') {
    throw new AppError('Only verified completed backups can be restored.', 400);
  }

  let tempRestoreDir = '';
  let backupDir = record.destination_path || '';
  let manifestPath = backupDir ? path.join(backupDir, 'manifest.json') : '';

  try {
    if (!manifestPath || !fs.existsSync(manifestPath)) {
      const cloudBackup = record.manifest_json?.cloudBackup;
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
        const tarGzBuf = Buffer.from(await data.arrayBuffer());
        tempRestoreDir = path.join(
          os.tmpdir(),
          `architerp-restore-${backupId}-${crypto.randomUUID()}`
        );
        await extractBackupTarGzBuffer(tarGzBuf, tempRestoreDir);
        backupDir = tempRestoreDir;
        manifestPath = path.join(backupDir, 'manifest.json');
      }
    }

    if (!manifestPath || !fs.existsSync(manifestPath)) {
      throw new AppError('Backup manifest is missing on disk and cloud storage.', 404);
    }

    const manifestRaw = await fs.promises.readFile(manifestPath);
    if (record.checksum_sha256 && sha256Buffer(manifestRaw) !== record.checksum_sha256) {
      throw new AppError('Backup integrity verification failed: manifest checksum mismatch.', 422);
    }
    const manifest = JSON.parse(manifestRaw.toString('utf8'));
    if (manifest.firmId !== firmId) {
      throw new AppError('Cross-organization backup restore is forbidden.', 403);
    }

    let dbTables = null;
    if (manifest.backupType === 'full' || manifest.backupType === 'database') {
      const dbGzPath = path.join(backupDir, 'database.json.gz');
      if (!fs.existsSync(dbGzPath)) {
        throw new AppError('Database snapshot file missing from backup bundle.', 404);
      }
      const actualDbSha = await sha256File(dbGzPath);
      if (manifest.dbChecksum && actualDbSha !== manifest.dbChecksum) {
        throw new AppError('Database backup checksum mismatch — restore aborted.', 422);
      }
      const gzBuf = await fs.promises.readFile(dbGzPath);
      const parsedDb = JSON.parse(zlib.gunzipSync(gzBuf).toString('utf8'));
      dbTables = parsedDb.tables || {};
    }

    // Verify every backed-up binary checksum before mutating live data/storage
    const filesToRestore = manifest.files || [];
    for (const item of filesToRestore) {
      const safeRel = path.normalize(item.storageKey).replace(/^(\.\.(\/|\\|$))+/, '');
      const srcPath = path.join(backupDir, 'files', safeRel);
      if (!fs.existsSync(srcPath)) {
        throw new AppError(`Missing backed-up asset for key "${item.storageKey}".`, 404);
      }
      if (item.sha256) {
        const actualSha = await sha256File(srcPath);
        if (actualSha !== item.sha256) {
          throw new AppError(`Checksum mismatch for backed-up file "${item.storageKey}".`, 422);
        }
      }
    }

    // 1. Restore physical file binaries first so active storage references remain valid
    let restoredFilesCount = 0;
    for (const item of filesToRestore) {
      const safeRel = path.normalize(item.storageKey).replace(/^(\.\.(\/|\\|$))+/, '');
      const srcPath = path.join(backupDir, 'files', safeRel);
      const provider = getStorageProviderByName(item.provider);
      if (typeof provider.restoreRawFile === 'function') {
        await provider.restoreRawFile(item.storageKey, srcPath, item.mimeType);
        restoredFilesCount += 1;
      }
    }

    // 2. Restore PostgreSQL rows idempotently in FK-safe topological order
    let restoredRowsCount = 0;
    if (dbTables) {
      await withTransaction(async (tx) => {
        for (const c of dbTables.clients || []) {
          await tx.query(
            `INSERT INTO clients (id, firm_id, full_name, name_prefix, phone, email, address, company, notes, created_by, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
             ON CONFLICT (id) DO UPDATE SET
               full_name = EXCLUDED.full_name, name_prefix = EXCLUDED.name_prefix, phone = EXCLUDED.phone, email = EXCLUDED.email,
               address = EXCLUDED.address, company = EXCLUDED.company, notes = EXCLUDED.notes, updated_at = NOW()`,
            [c.id, firmId, c.full_name, c.name_prefix || '', c.phone, c.email, c.address, c.company, c.notes, c.created_by, c.created_at, c.updated_at]
          );
          restoredRowsCount += 1;
        }

        for (const p of dbTables.projects || []) {
          await tx.query(
            `INSERT INTO projects (id, firm_id, client_id, project_code, name, location, start_date, expected_completion_date, actual_completion_date, status, total_amount, cover_image_file_id, notes, created_by, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
             ON CONFLICT (id) DO UPDATE SET
               name = EXCLUDED.name, location = EXCLUDED.location, status = EXCLUDED.status,
               total_amount = EXCLUDED.total_amount, cover_image_file_id = EXCLUDED.cover_image_file_id,
               notes = EXCLUDED.notes, updated_at = NOW()`,
            [
              p.id, firmId, p.client_id, p.project_code, p.name, p.location,
              p.start_date, p.expected_completion_date, p.actual_completion_date,
              p.status, p.total_amount, p.cover_image_file_id, p.notes,
              p.created_by, p.created_at, p.updated_at
            ]
          );
          restoredRowsCount += 1;
        }

        for (const pf of dbTables.project_folders || []) {
          await tx.query(
            `INSERT INTO project_folders (id, firm_id, project_id, name, slug, category, sort_order, is_default, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             ON CONFLICT (id) DO NOTHING`,
            [pf.id, firmId, pf.project_id, pf.name, pf.slug, pf.category, pf.sort_order, pf.is_default, pf.created_at, pf.updated_at]
          );
          restoredRowsCount += 1;
        }

        for (const f of dbTables.files || []) {
          await tx.query(
            `INSERT INTO files (id, firm_id, client_id, project_id, folder_id, original_name, storage_key, storage_provider, storage_url, file_url, storage_meta, upload_batch_id, mime_type, file_ext, file_kind, file_size, drawing_type, description, tags, is_favorite, current_version, revision_count, active_revision_id, deleted_at, deleted_by, original_folder_name, uploaded_by, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19::jsonb,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29)
             ON CONFLICT (id) DO UPDATE SET
               folder_id = EXCLUDED.folder_id, original_name = EXCLUDED.original_name,
               description = EXCLUDED.description, tags = EXCLUDED.tags, is_favorite = EXCLUDED.is_favorite,
               current_version = EXCLUDED.current_version, revision_count = EXCLUDED.revision_count,
               active_revision_id = EXCLUDED.active_revision_id, deleted_at = EXCLUDED.deleted_at,
               updated_at = NOW()`,
            [
              f.id, firmId, f.client_id, f.project_id, f.folder_id, f.original_name,
              f.storage_key, f.storage_provider, f.storage_url, f.file_url || `/api/files/${f.id}/content`,
              JSON.stringify(f.storage_meta || {}), f.upload_batch_id || '', f.mime_type,
              f.file_ext || '', f.file_kind, f.file_size, f.drawing_type || '', f.description || '',
              JSON.stringify(f.tags || []), Boolean(f.is_favorite), f.current_version || 1,
              f.revision_count || 1, f.active_revision_id || null, f.deleted_at || null,
              f.deleted_by || null, f.original_folder_name || '', f.uploaded_by, f.created_at, f.updated_at
            ]
          );
          restoredRowsCount += 1;
        }

        for (const dr of dbTables.design_revisions || []) {
          await tx.query(
            `INSERT INTO design_revisions (id, firm_id, file_id, client_id, project_id, folder_id, version_number, revision_label, description, original_name, storage_key, storage_provider, storage_url, file_url, storage_meta, mime_type, file_ext, file_size, is_current, is_approved, approved_by, approved_at, uploaded_by, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$18,$19,$20,$21,$22,$23,$24)
             ON CONFLICT (id) DO NOTHING`,
            [
              dr.id, firmId, dr.file_id, dr.client_id, dr.project_id, dr.folder_id,
              dr.version_number, dr.revision_label, dr.description, dr.original_name,
              dr.storage_key, dr.storage_provider, dr.storage_url, dr.file_url,
              JSON.stringify(dr.storage_meta || {}), dr.mime_type, dr.file_ext,
              dr.file_size, dr.is_current, dr.is_approved, dr.approved_by,
              dr.approved_at, dr.uploaded_by, dr.created_at
            ]
          );
          restoredRowsCount += 1;
        }

        for (const pay of dbTables.payments || []) {
          await tx.query(
            `INSERT INTO payments (id, firm_id, client_id, project_id, receipt_number, payment_type, amount, payment_date, payment_method, transaction_ref, status, receipt_file_id, notes, recorded_by, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
             ON CONFLICT (id) DO UPDATE SET
               amount = EXCLUDED.amount, status = EXCLUDED.status, notes = EXCLUDED.notes, updated_at = NOW()`,
            [
              pay.id, firmId, pay.client_id, pay.project_id, pay.receipt_number, pay.payment_type,
              pay.amount, pay.payment_date, pay.payment_method, pay.transaction_ref, pay.status,
              pay.receipt_file_id, pay.notes, pay.recorded_by, pay.created_at, pay.updated_at
            ]
          );
          restoredRowsCount += 1;
        }

        for (const ms of dbTables.project_milestones || []) {
          await tx.query(
            `INSERT INTO project_milestones (id, firm_id, project_id, title, description, due_date, completed_at, status, sort_order, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
             ON CONFLICT (id) DO UPDATE SET
               title = EXCLUDED.title, status = EXCLUDED.status, due_date = EXCLUDED.due_date, updated_at = NOW()`,
            [
              ms.id, firmId, ms.project_id, ms.title, ms.description, ms.due_date,
              ms.completed_at, ms.status, ms.sort_order, ms.created_at, ms.updated_at
            ]
          );
          restoredRowsCount += 1;
        }

        for (const rm of dbTables.project_reminders || []) {
          await tx.query(
            `INSERT INTO project_reminders (id, firm_id, project_id, title, description, due_date, due_time, priority, status, completed_at, created_by, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
             ON CONFLICT (id) DO NOTHING`,
            [
              rm.id, firmId, rm.project_id, rm.title, rm.description, rm.due_date,
              rm.due_time, rm.priority, rm.status, rm.completed_at, rm.created_by,
              rm.created_at, rm.updated_at
            ]
          );
          restoredRowsCount += 1;
        }

        for (const sc of dbTables.suggestion_categories || []) {
          await tx.query(
            `INSERT INTO suggestion_categories (id, firm_id, name, slug, sort_order, is_default, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7)
             ON CONFLICT (id) DO NOTHING`,
            [sc.id, firmId, sc.name, sc.slug, sc.sort_order, sc.is_default, sc.created_at]
          );
          restoredRowsCount += 1;
        }

        for (const ds of dbTables.design_suggestions || []) {
          await tx.query(
            `INSERT INTO design_suggestions (id, firm_id, category_id, title, description, tags, upload_batch_id, created_by, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10)
             ON CONFLICT (id) DO NOTHING`,
            [ds.id, firmId, ds.category_id, ds.title, ds.description, JSON.stringify(ds.tags || []), ds.upload_batch_id || '', ds.created_by, ds.created_at, ds.updated_at]
          );
          restoredRowsCount += 1;
        }

        for (const si of dbTables.suggestion_images || []) {
          await tx.query(
            `INSERT INTO suggestion_images (id, firm_id, suggestion_id, original_name, storage_key, storage_provider, storage_url, file_url, storage_meta, mime_type, file_size, sort_order, uploaded_by, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14)
             ON CONFLICT (id) DO NOTHING`,
            [si.id, firmId, si.suggestion_id, si.original_name, si.storage_key, si.storage_provider, si.storage_url, si.file_url || '', JSON.stringify(si.storage_meta || {}), si.mime_type, si.file_size, si.sort_order, si.uploaded_by, si.created_at]
          );
          restoredRowsCount += 1;
        }

        for (const ps of dbTables.project_suggestions || []) {
          await tx.query(
            `INSERT INTO project_suggestions (id, firm_id, client_id, project_id, suggestion_id, status, architect_notes, assigned_by, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             ON CONFLICT (id) DO NOTHING`,
            [ps.id, firmId, ps.client_id, ps.project_id, ps.suggestion_id, ps.status, ps.architect_notes, ps.assigned_by, ps.created_at, ps.updated_at]
          );
          restoredRowsCount += 1;
        }

        for (const pr of dbTables.presentations || []) {
          await tx.query(
            `INSERT INTO presentations (id, firm_id, project_id, title, notes, selected_items, created_by, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9)
             ON CONFLICT (id) DO NOTHING`,
            [pr.id, firmId, pr.project_id, pr.title, pr.notes, JSON.stringify(pr.selected_items || []), pr.created_by, pr.created_at, pr.updated_at]
          );
          restoredRowsCount += 1;
        }
      });
    }

    await recordActivity({
      firmId,
      userId,
      userName,
      action: 'restore_backup',
      entityType: 'backup',
      entityId: backupId,
      summary: `Restored backup "${record.backup_name}" (${restoredFilesCount} binaries, ${restoredRowsCount} records verified)`
    });

    return {
      ok: true,
      backupId,
      restoredFilesCount,
      restoredRowsCount
    };
  } finally {
    if (tempRestoreDir) {
      await fs.promises.rm(tempRestoreDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
