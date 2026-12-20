import { Pool } from 'pg';
import { env } from '../src/config/env.js';
import { buildAvatarInitials, hashPassword } from '../src/utils/crypto.js';
import { getSupabaseAdmin, isSupabaseAdminConfigured } from '../src/services/supabaseClient.js';
import { ensureDefaultSuggestionCategories } from '../src/controllers/suggestionController.js';
import { listStorageObjects, parseCliArgs } from './lib/scriptHelpers.js';

/**
 * Prepares the private single-owner ArchitectERP workspace.
 *
 * Usage:
 *   node scripts/setupSingleAccount.js --email=owner@example.com --password='StrongPass123' \
 *     --name="Studio Owner" [--firm-name="My Studio"] [--purge-demo] [--dry-run]
 *
 * Without --purge-demo it only creates/updates the owner account and links it to Supabase Auth.
 * With --purge-demo it also removes all demo/test clients, projects, files, suggestions,
 * extra users and the matching private storage objects for the firm.
 */

// Order matters: child rows are removed before the rows they depend on.
const DEMO_PURGE_TABLES = [
  'design_suggestions',
  'files',
  'presentations',
  'payments',
  'project_milestones',
  'project_reminders',
  'notifications',
  'activity_logs',
  'projects',
  'clients',
  'email_logs'
];

const SUMMARY_TABLES = [
  'clients',
  'projects',
  'files',
  'design_suggestions',
  'suggestion_images',
  'payments'
];

const STORAGE_REMOVE_BATCH_SIZE = 100;
const OWNER_ROLE = 'Principal Architect';

function defaultNameFromEmail(email) {
  const local = String(email || '').split('@')[0] || '';
  const word = local.split(/[^a-zA-Z]+/).find(Boolean) || 'Studio Owner';
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

function isDemoFirm(firm) {
  return (
    firm.firm_name === 'Atelier Malhotra Architects' ||
    firm.email === 'studio@ateliermalhotra.in'
  );
}

async function findSupabaseAuthUser(supabase, email) {
  let page = 1;
  for (;;) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Supabase Auth user lookup failed: ${error.message}`);
    const users = data?.users || [];
    const matched = users.find((u) => String(u.email || '').toLowerCase() === email);
    if (matched) return matched;
    if (users.length < 200) return null;
    page += 1;
  }
}

async function syncSupabaseAuthUser(supabase, { authUserId, email, password, fullName, firmId }) {
  const metadata = { full_name: fullName, firm_id: firmId, role: OWNER_ROLE, app: 'ArchitectERP' };
  const appMetadata = { firm_id: firmId, role: OWNER_ROLE };

  if (authUserId) {
    const { data, error } = await supabase.auth.admin.updateUserById(authUserId, {
      password,
      email_confirm: true,
      user_metadata: metadata,
      app_metadata: appMetadata
    });
    if (error) throw new Error(`Supabase Auth update failed: ${error.message}`);
    return data?.user?.id || authUserId;
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: metadata,
    app_metadata: appMetadata
  });
  if (error) throw new Error(`Supabase Auth create failed: ${error.message}`);
  return data?.user?.id;
}

async function upsertOwnerUser(executor, { firmId, authUserId, email, fullName, passwordHash, initials }) {
  const res = await executor.query(
    `INSERT INTO users
     (firm_id, auth_user_id, full_name, email, password_hash, role, phone, avatar_initials, is_active, email_verified, password_changed_at)
     VALUES ($1, $2, $3, $4, $5, 'Principal Architect', '', $6, TRUE, TRUE, NOW())
     ON CONFLICT (email) DO UPDATE SET
       firm_id = EXCLUDED.firm_id,
       auth_user_id = COALESCE(EXCLUDED.auth_user_id, users.auth_user_id),
       full_name = EXCLUDED.full_name,
       password_hash = EXCLUDED.password_hash,
       role = 'Principal Architect',
       avatar_initials = EXCLUDED.avatar_initials,
       is_active = TRUE,
       email_verified = TRUE,
       password_changed_at = NOW(),
       updated_at = NOW()
     RETURNING id, firm_id, email, role, auth_user_id`,
    [firmId, authUserId || null, fullName, email, passwordHash, initials]
  );
  return res.rows[0];
}

async function printPurgePlan(client, supabase, firmId) {
  console.log('Rows to remove for the firm:');
  for (const table of DEMO_PURGE_TABLES) {
    const res = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM ${table} WHERE firm_id = $1`,
      [firmId]
    );
    console.log(`  - ${table.padEnd(24)} : ${res.rows[0].cnt}`);
  }
  const backupRes = await client.query(
    'SELECT COUNT(*)::int AS cnt FROM backup_records WHERE firm_id = $1',
    [firmId]
  );
  console.log(`  (kept) backup_records       : ${backupRes.rows[0].cnt}`);

  const keys = await listStorageObjects(supabase, env.supabase.storageBucket, `firms/${firmId}`);
  console.log(`Private storage objects to remove: ${keys.length}`);
}

async function removeFirmStorageObjects(supabase, bucket, firmId) {
  const keys = await listStorageObjects(supabase, bucket, `firms/${firmId}`);
  for (let i = 0; i < keys.length; i += STORAGE_REMOVE_BATCH_SIZE) {
    const batch = keys.slice(i, i + STORAGE_REMOVE_BATCH_SIZE);
    const { error } = await supabase.storage.from(bucket).remove(batch);
    if (error) throw new Error(`Storage purge failed: ${error.message}`);
  }
  return keys.length;
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2));
  const email = String(options.email || '').trim().toLowerCase();
  const password = String(options.password || '');
  const fullName = String(options.name || '').trim() || defaultNameFromEmail(email);
  const firmNameArg = String(options.firmName || '').trim();
  const dryRun = options.dryRun === true;
  const purgeDemo = options.purgeDemo === true;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Provide a valid owner email with --email=owner@example.com');
  }
  if (password.length < 8) {
    throw new Error('Provide an owner password of at least 8 characters with --password=...');
  }
  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL is missing in .env');
  }
  if (!isSupabaseAdminConfigured()) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for Auth linking');
  }

  const pool = new Pool({
    connectionString: env.databaseUrl,
    ssl: env.dbSsl ? { rejectUnauthorized: false } : false
  });
  const client = await pool.connect();
  const supa = getSupabaseAdmin();

  try {
    let firm = (await client.query('SELECT * FROM firms ORDER BY created_at ASC LIMIT 1')).rows[0] || null;
    const userCount = (await client.query('SELECT COUNT(*)::int AS cnt FROM users')).rows[0].cnt;

    console.log('==============================================================');
    console.log(' ArchitectERP Single-Owner Account Setup');
    console.log(` Mode: ${dryRun ? 'DRY-RUN' : 'LIVE'}${purgeDemo ? ' + PURGE DEMO DATA' : ''}`);
    console.log(` Owner email: ${email}`);
    console.log(` Existing users: ${userCount}`);
    console.log('==============================================================');

    if (!firm) {
      if (dryRun) {
        console.log('No firm exists yet. A new firm will be created.');
      } else {
        firm = (
          await client.query(
            `INSERT INTO firms (firm_name, email, invoice_prefix)
             VALUES ($1, $2, 'ARC')
             RETURNING *`,
            [firmNameArg || 'ArchitectERP Studio', email]
          )
        ).rows[0];
        console.log(`Created firm "${firm.firm_name}" (${firm.id})`);
      }
    }

    if (dryRun) {
      if (purgeDemo && firm) await printPurgePlan(client, supa, firm.id);
      console.log('\nDry-run complete. No database, auth or storage writes were made.');
      return;
    }

    // 1. Supabase Auth owner account (pre-verified)
    const existingAuthUser = await findSupabaseAuthUser(supa, email);
    const authUserId = await syncSupabaseAuthUser(supa, {
      authUserId: existingAuthUser?.id || null,
      email,
      password,
      fullName,
      firmId: firm.id
    });
    console.log(`${existingAuthUser ? 'Updated' : 'Created'} Supabase Auth user for ${email}`);

    // 2. Firm profile + owner user + optional demo purge in one transaction
    const passwordHash = await hashPassword(password);
    const initials = buildAvatarInitials(fullName);
    let ownerUser = null;

    await client.query('BEGIN');
    try {
      if (purgeDemo) {
        for (const table of DEMO_PURGE_TABLES) {
          await client.query(`DELETE FROM ${table} WHERE firm_id = $1`, [firm.id]);
        }
        const nextFirmName =
          firmNameArg || (isDemoFirm(firm) ? 'ArchitectERP Studio' : firm.firm_name);
        await client.query(
          `UPDATE firms
           SET firm_name = $1,
               tagline = 'Bespoke Residential & Commercial Architecture',
               registration_number = '',
               gstin = '',
               email = $2,
               phone = '',
               address = '',
               updated_at = NOW()
           WHERE id = $3`,
          [nextFirmName, email, firm.id]
        );
      } else {
        await client.query(
          `UPDATE firms
           SET firm_name = COALESCE(NULLIF($1, ''), firm_name),
               email = $2,
               updated_at = NOW()
           WHERE id = $3`,
          [firmNameArg, email, firm.id]
        );
      }

      ownerUser = await upsertOwnerUser(client, {
        firmId: firm.id,
        authUserId,
        email,
        fullName,
        passwordHash,
        initials
      });

      if (purgeDemo) {
        await client.query('DELETE FROM users WHERE id <> $1', [ownerUser.id]);
      }
      await ensureDefaultSuggestionCategories(firm.id, client);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
    console.log(`Workspace owner prepared: ${ownerUser.email} (${ownerUser.role})`);

    // 3. Private storage purge after the database commit
    if (purgeDemo) {
      const removed = await removeFirmStorageObjects(supa, env.supabase.storageBucket, firm.id);
      console.log(`Removed ${removed} private storage objects for firm ${firm.id}`);
    }

    const finalUsers = await client.query(
      'SELECT id, email, role, auth_user_id, is_active, email_verified FROM users ORDER BY created_at ASC'
    );
    const finalCounts = {};
    for (const table of SUMMARY_TABLES) {
      const res = await client.query(`SELECT COUNT(*)::int AS cnt FROM ${table}`);
      finalCounts[table] = res.rows[0].cnt;
    }
    console.log('\nFinal state:');
    console.log('  users:', JSON.stringify(finalUsers.rows));
    console.log('  counts:', JSON.stringify(finalCounts));
    console.log('\nSingle-owner account setup complete.');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('\n[SETUP ERROR]', err.message);
  process.exit(1);
});
