import { query } from '../db/index.js';

export async function recordActivity(
  {
    firmId,
    userId = null,
    userName = 'Architect',
    action,
    entityType,
    entityId = null,
    projectId = null,
    clientId = null,
    summary,
    metadata = {}
  },
  dbClient = null
) {
  if (!firmId) return;
  const executor = dbClient || { query };
  try {
    await executor.query(
      `INSERT INTO activity_logs
       (firm_id, user_id, user_name, action, entity_type, entity_id, project_id, client_id, summary, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
      [
        firmId,
        userId,
        userName,
        action,
        entityType,
        entityId,
        projectId,
        clientId,
        summary,
        JSON.stringify(metadata)
      ]
    );
  } catch (err) {
    console.error('Failed to log activity:', err.message);
  }
}
