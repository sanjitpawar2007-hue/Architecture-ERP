import { query, withTransaction } from '../db/index.js';
import { AppError } from '../middleware/errorHandler.js';
import { getStorageProviderByName } from './storage/index.js';
import { recordActivity } from './activityService.js';

// Whitelisted columns per archived entity type. Only these columns are restored
// from the archived payload so archive rows can never inject arbitrary SQL.
const RESTORE_TABLES = {
  payment: {
    table: 'payments',
    columns: [
      'id', 'firm_id', 'client_id', 'project_id', 'receipt_number', 'payment_type', 'amount',
      'payment_date', 'payment_method', 'transaction_ref', 'status', 'receipt_file_id', 'notes',
      'recorded_by', 'created_at', 'updated_at'
    ],
    jsonb: []
  },
  milestone: {
    table: 'project_milestones',
    columns: [
      'id', 'firm_id', 'project_id', 'title', 'description', 'due_date', 'completed_at',
      'status', 'sort_order', 'created_at', 'updated_at'
    ],
    jsonb: []
  },
  reminder: {
    table: 'project_reminders',
    columns: [
      'id', 'firm_id', 'project_id', 'title', 'description', 'due_date', 'due_time',
      'priority', 'status', 'completed_at', 'created_by', 'created_at', 'updated_at'
    ],
    jsonb: []
  },
  presentation: {
    table: 'presentations',
    columns: [
      'id', 'firm_id', 'project_id', 'title', 'notes', 'selected_items', 'created_by',
      'created_at', 'updated_at'
    ],
    jsonb: ['selected_items']
  },
  folder: {
    table: 'project_folders',
    columns: [
      'id', 'firm_id', 'project_id', 'name', 'slug', 'category', 'sort_order',
      'is_default', 'created_at', 'updated_at'
    ],
    jsonb: []
  },
  project_suggestion: {
    table: 'project_suggestions',
    columns: [
      'id', 'firm_id', 'client_id', 'project_id', 'suggestion_id', 'status',
      'architect_notes', 'assigned_by', 'created_at', 'updated_at'
    ],
    jsonb: []
  },
  suggestion_image: {
    table: 'suggestion_images',
    columns: [
      'id', 'firm_id', 'suggestion_id', 'original_name', 'storage_key', 'storage_provider',
      'storage_url', 'file_url', 'storage_meta', 'mime_type', 'file_size', 'sort_order',
      'uploaded_by', 'created_at'
    ],
    jsonb: ['storage_meta']
  },
  design_suggestion: {
    table: 'design_suggestions',
    columns: [
      'id', 'firm_id', 'category_id', 'title', 'description', 'tags', 'upload_batch_id',
      'created_by', 'created_at', 'updated_at'
    ],
    jsonb: ['tags']
  }
};

async function insertRowFromPayload(db, tableDef, row, firmId) {
  const present = tableDef.columns.filter((c) => row[c] !== undefined);
  if (!present.length) return false;
  const values = present.map((c) => {
    if (c === 'firm_id') return firmId;
    const v = row[c];
    if (tableDef.jsonb.includes(c)) {
      return v === null || v === undefined ? null : JSON.stringify(v);
    }
    return v === undefined ? null : v;
  });
  const placeholders = present.map((c, idx) =>
    tableDef.jsonb.includes(c) ? `$${idx + 1}::jsonb` : `$${idx + 1}`
  );
  const res = await db.query(
    `INSERT INTO ${tableDef.table} (${present.join(', ')})
     VALUES (${placeholders.join(', ')})
     ON CONFLICT (id) DO NOTHING
     RETURNING id`,
    values
  );
  return res.rowCount > 0;
}

/**
 * Moves a non-file record into the archive so it can be restored or permanently
 * deleted from Recycle Bin. The active table row can then be removed safely.
 */
export async function archiveDeletedRecord(
  { firmId, entityType, entityId, label = '', payload = {}, clientId = null, projectId = null, deletedBy = null },
  db = { query }
) {
  await db.query(
    `INSERT INTO deleted_records
     (firm_id, client_id, project_id, entity_type, entity_id, label, payload, deleted_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
    [firmId, clientId, projectId, entityType, entityId, String(label || '').slice(0, 300), JSON.stringify(payload || {}), deletedBy]
  );
}

function collectArtifactsFromPayload(payload, artifacts) {
  if (!payload) return;
  const addRow = (row) => {
    if (row?.storage_key) {
      artifacts.set(row.storage_key, {
        provider: row.storage_provider,
        record: row
      });
    }
  };
  if (payload.row) addRow(payload.row);
  if (Array.isArray(payload.images)) payload.images.forEach(addRow);
}

export function collectArtifactsFromPayloadSafe(payload) {
  const artifacts = new Map();
  collectArtifactsFromPayload(payload, artifacts);
  return artifacts;
}

export async function collectProjectStorageArtifacts(firmId, projectId) {
  const artifacts = new Map();
  const addRow = (row) => {
    if (row?.storage_key) {
      artifacts.set(row.storage_key, { provider: row.storage_provider, record: row });
    }
  };
  const [filesRes, revsRes, archivedRes] = await Promise.all([
    query('SELECT * FROM files WHERE firm_id = $1 AND project_id = $2', [firmId, projectId]),
    query('SELECT * FROM design_revisions WHERE firm_id = $1 AND project_id = $2', [firmId, projectId]),
    query('SELECT * FROM deleted_records WHERE firm_id = $1 AND project_id = $2', [firmId, projectId])
  ]);
  filesRes.rows.forEach(addRow);
  revsRes.rows.forEach(addRow);
  archivedRes.rows.forEach((r) => collectArtifactsFromPayload(r.payload, artifacts));
  return artifacts;
}

export async function collectClientStorageArtifacts(firmId, clientId) {
  const artifacts = new Map();
  const addRow = (row) => {
    if (row?.storage_key) {
      artifacts.set(row.storage_key, { provider: row.storage_provider, record: row });
    }
  };
  const [filesRes, revsRes, archivedRes] = await Promise.all([
    query('SELECT * FROM files WHERE firm_id = $1 AND client_id = $2', [firmId, clientId]),
    query('SELECT * FROM design_revisions WHERE firm_id = $1 AND client_id = $2', [firmId, clientId]),
    query('SELECT * FROM deleted_records WHERE firm_id = $1 AND client_id = $2', [firmId, clientId])
  ]);
  filesRes.rows.forEach(addRow);
  revsRes.rows.forEach(addRow);
  archivedRes.rows.forEach((r) => collectArtifactsFromPayload(r.payload, artifacts));
  return artifacts;
}

/**
 * Best-effort storage purge. Returns the list of keys that could not be removed.
 */
export async function purgeStorageArtifacts(artifacts) {
  const failures = [];
  for (const [key, info] of artifacts.entries()) {
    try {
      const provider = getStorageProviderByName(info.provider);
      await provider.deleteFile(key, info.record);
    } catch (err) {
      failures.push({ key, error: err.message || 'Storage delete failed' });
    }
  }
  return failures;
}

export async function recordPurgeFailures({ firmId, userId, userName, action, entityType, entityId, clientId, projectId, failures, summary }) {
  if (!failures.length) return;
  await recordActivity({
    firmId,
    userId,
    userName,
    action,
    entityType,
    entityId,
    clientId,
    projectId,
    summary: `${summary}. ${failures.length} storage object(s) could not be removed: ${failures.map((f) => f.key).join(', ')}`
  }).catch(() => {});
}

/**
 * Permanently deletes a trashed project: archived records, DB rows (cascade) and storage objects.
 */
export async function purgeProjectPermanently({ firmId, projectId, userId, userName }) {
  const projRes = await query(
    'SELECT * FROM projects WHERE id = $1 AND firm_id = $2',
    [projectId, firmId]
  );
  if (projRes.rowCount === 0) throw new AppError('Deleted project not found in Recycle Bin.', 404);
  const project = projRes.rows[0];

  const artifacts = await collectProjectStorageArtifacts(firmId, projectId);

  await query('DELETE FROM deleted_records WHERE firm_id = $1 AND project_id = $2', [firmId, projectId]);
  await query('DELETE FROM notifications WHERE firm_id = $1 AND project_id = $2', [firmId, projectId]);
  await query('DELETE FROM projects WHERE id = $1 AND firm_id = $2', [projectId, firmId]);

  const failures = await purgeStorageArtifacts(artifacts);

  await recordActivity({
    firmId,
    userId,
    userName,
    action: 'permanent_delete_project',
    entityType: 'project',
    entityId: projectId,
    clientId: project.client_id,
    summary: `Permanently deleted project workspace "${project.name}" (${project.project_code}) and ${artifacts.size} storage object(s)`
  });
  await recordPurgeFailures({
    firmId,
    userId,
    userName,
    action: 'storage_purge_failed',
    entityType: 'project',
    entityId: projectId,
    clientId: project.client_id,
    failures,
    summary: `Storage cleanup for project "${project.name}"`
  });

  return { project, deletedFiles: artifacts.size, storageFailures: failures };
}

/**
 * Permanently deletes a trashed client: archived records, DB rows (cascade) and storage objects.
 */
export async function purgeClientPermanently({ firmId, clientId, userId, userName }) {
  const clientRes = await query(
    'SELECT * FROM clients WHERE id = $1 AND firm_id = $2',
    [clientId, firmId]
  );
  if (clientRes.rowCount === 0) throw new AppError('Deleted client not found in Recycle Bin.', 404);
  const client = clientRes.rows[0];

  const artifacts = await collectClientStorageArtifacts(firmId, clientId);

  const projIdsRes = await query('SELECT id FROM projects WHERE client_id = $1 AND firm_id = $2', [clientId, firmId]);
  const projectIds = projIdsRes.rows.map((r) => r.id);

  await query('DELETE FROM deleted_records WHERE firm_id = $1 AND client_id = $2', [firmId, clientId]);
  if (projectIds.length) {
    await query('DELETE FROM notifications WHERE firm_id = $1 AND project_id = ANY($2::uuid[])', [firmId, projectIds]);
  }
  await query('DELETE FROM clients WHERE id = $1 AND firm_id = $2', [clientId, firmId]);

  const failures = await purgeStorageArtifacts(artifacts);

  await recordActivity({
    firmId,
    userId,
    userName,
    action: 'permanent_delete_client',
    entityType: 'client',
    entityId: clientId,
    summary: `Permanently deleted client "${client.full_name}", ${projectIds.length} project(s) and ${artifacts.size} storage object(s)`
  });
  await recordPurgeFailures({
    firmId,
    userId,
    userName,
    action: 'storage_purge_failed',
    entityType: 'client',
    entityId: clientId,
    failures,
    summary: `Storage cleanup for client "${client.full_name}"`
  });

  return { client, deletedProjects: projectIds.length, deletedFiles: artifacts.size, storageFailures: failures };
}

/**
 * Restores an archived record into its active table. Throws 409 when the parent
 * project/client is trashed or missing.
 */
export async function restoreArchivedRecord(record, firmId, tx) {
  const { entity_type: entityType, entity_id: entityId, payload = {} } = record;
  const row = payload.row;
  if (!row) throw new AppError('Archived record has no saved data to restore.', 422);

  const projectId = record.project_id || row.project_id || null;
  if (projectId) {
    const projCheck = await tx.query(
      'SELECT id, deleted_at FROM projects WHERE id = $1 AND firm_id = $2',
      [projectId, firmId]
    );
    if (projCheck.rowCount === 0) {
      throw new AppError('Cannot restore: the parent project was permanently deleted.', 409);
    }
    if (projCheck.rows[0].deleted_at) {
      throw new AppError('Cannot restore: restore the parent project from Recycle Bin first.', 409);
    }
  }
  const clientId = record.client_id || row.client_id || null;
  if (clientId) {
    const clientCheck = await tx.query(
      'SELECT id, deleted_at FROM clients WHERE id = $1 AND firm_id = $2',
      [clientId, firmId]
    );
    if (clientCheck.rowCount === 0) {
      throw new AppError('Cannot restore: the parent client was permanently deleted.', 409);
    }
    if (clientCheck.rows[0].deleted_at) {
      throw new AppError('Cannot restore: restore the parent client from Recycle Bin first.', 409);
    }
  }

  if (entityType === 'design_suggestion') {
    const tableDef = RESTORE_TABLES.design_suggestion;
    const restored = await insertRowFromPayload(tx, tableDef, row, firmId);
    const images = Array.isArray(payload.images) ? payload.images : [];
    for (const img of images) {
      await insertRowFromPayload(tx, RESTORE_TABLES.suggestion_image, img, firmId);
    }
    const links = Array.isArray(payload.links) ? payload.links : [];
    for (const link of links) {
      await tx.query(
        `INSERT INTO project_suggestions (id, firm_id, client_id, project_id, suggestion_id, status, architect_notes, assigned_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO NOTHING`,
        [
          link.id, firmId, link.client_id, link.project_id, entityId, link.status || 'Suggested',
          link.architect_notes || '', link.assigned_by || null, link.created_at || new Date(), link.updated_at || new Date()
        ]
      ).catch(() => {});
    }
    return restored;
  }

  const tableDef = RESTORE_TABLES[entityType];
  if (!tableDef) throw new AppError(`Unsupported archived record type: ${entityType}`, 400);

  const cleanRow = { ...row };
  if (entityType === 'payment' && cleanRow.receipt_file_id) {
    const fileCheck = await tx.query('SELECT id FROM files WHERE id = $1 AND firm_id = $2', [cleanRow.receipt_file_id, firmId]);
    if (fileCheck.rowCount === 0) cleanRow.receipt_file_id = null;
  }
  if (entityType === 'suggestion_image') {
    const sugCheck = await tx.query(
      'SELECT id FROM design_suggestions WHERE id = $1 AND firm_id = $2',
      [cleanRow.suggestion_id, firmId]
    );
    if (sugCheck.rowCount === 0) {
      throw new AppError('Cannot restore: restore the parent design suggestion first.', 409);
    }
  }

  return insertRowFromPayload(tx, tableDef, cleanRow, firmId);
}

/**
 * Permanently deletes one archived record: removes its archive row and purges its storage objects.
 */
export async function purgeArchivedRecord({ firmId, record, userId, userName }) {
  const artifacts = new Map();
  collectArtifactsFromPayload(record.payload, artifacts);

  let label = record.label || record.entity_type;
  if (record.entity_type === 'design_suggestion' && record.payload?.row?.title) {
    label = `design suggestion "${record.payload.row.title}"`;
  }

  await query('DELETE FROM deleted_records WHERE id = $1 AND firm_id = $2', [record.id, firmId]);
  const failures = await purgeStorageArtifacts(artifacts);

  await recordActivity({
    firmId,
    userId,
    userName,
    action: 'permanent_delete_record',
    entityType: record.entity_type,
    entityId: record.entity_id,
    clientId: record.client_id || null,
    projectId: record.project_id || null,
    summary: `Permanently deleted ${label} from Recycle Bin`
  });
  await recordPurgeFailures({
    firmId,
    userId,
    userName,
    action: 'storage_purge_failed',
    entityType: record.entity_type,
    entityId: record.entity_id,
    failures,
    summary: `Storage cleanup for ${label}`
  });

  return { storageFailures: failures };
}
