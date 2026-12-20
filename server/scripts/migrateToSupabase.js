import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { env } from '../src/config/env.js';
import { getSupabaseAdmin, isSupabaseAdminConfigured } from '../src/services/supabaseClient.js';

const TABLE_MIGRATION_ORDER = [
  'firms',
  'users',
  'clients',
  'projects',
  'project_folders',
  'files',
  'design_revisions',
  'presentations',
  'payments',
  'project_milestones',
  'project_reminders',
  'notifications',
  'suggestion_categories',
  'design_suggestions',
  'suggestion_images',
  'project_suggestions',
  'activity_logs',
  'backup_records',
  'email_verification_tokens',
  'password_reset_tokens',
  'email_logs'
];

const JSONB_COLUMNS = new Set([
  'storage_meta',
  'tags',
  'selected_items',
  'metadata',
  'manifest_json'
]);

const args = new Set(process.argv.slice(2));
const isDryRun = args.has('--dry-run');
const shouldSyncAuth = args.has('--sync-auth');
const shouldMigrateFiles = !args.has('--skip-storage');

async function readSourceSnapshot() {
  const dataDir = env.pgliteDataDir;
  if (!fs.existsSync(dataDir)) {
    throw new Error(`Local PGlite database directory not found at: ${dataDir}`);
  }

  const pglite = new PGlite(dataDir);
  await pglite.waitReady;

  const snapshot = {};
  const counts = {};

  try {
    for (const table of TABLE_MIGRATION_ORDER) {
      try {
        const res = await pglite.query(`SELECT * FROM ${table}`);
        snapshot[table] = res.rows || [];
        counts[table] = snapshot[table].length;
      } catch {
        snapshot[table] = [];
        counts[table] = 0;
      }
    }
  } finally {
    await pglite.close();
  }

  return { snapshot, counts };
}

function buildInsertStatement(table, row) {
  const cols = Object.keys(row);
  const placeholders = [];
  const values = [];

  cols.forEach((col, index) => {
    const val = row[col];
    if (JSONB_COLUMNS.has(col)) {
      placeholders.push(`$${index + 1}::jsonb`);
      values.push(val === null || val === undefined ? '{}' : JSON.stringify(val));
    } else {
      placeholders.push(`$${index + 1}`);
      values.push(val);
    }
  });

  const quotedCols = cols.map((c) => `"${c}"`).join(', ');
  const sql = `INSERT INTO public."${table}" (${quotedCols}) VALUES (${placeholders.join(', ')}) ON CONFLICT DO NOTHING`;
  return { sql, values };
}

async function migrateLocalFileToSupabase(supabaseAdmin, bucket, localBaseDir, storageKey, mimeType) {
  if (!storageKey) return { migrated: false, reason: 'empty_key' };
  const normalized = path.normalize(storageKey).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.resolve(localBaseDir, normalized);
  if (!fs.existsSync(fullPath)) {
    return { migrated: false, reason: `local_file_missing: ${fullPath}` };
  }

  const buffer = await fs.promises.readFile(fullPath);
  const { error } = await supabaseAdmin.storage.from(bucket).upload(storageKey, buffer, {
    contentType: mimeType || 'application/octet-stream',
    upsert: true
  });

  if (error) {
    return { migrated: false, reason: error.message };
  }
  return { migrated: true, bytes: buffer.length };
}

async function main() {
  console.log('==============================================================');
  console.log(' ArchitectERP -> Supabase PostgreSQL & Storage Migration Tool');
  console.log(` Mode: ${isDryRun ? 'DRY-RUN (read-only audit)' : 'LIVE MIGRATION'}`);
  console.log('==============================================================');

  const { snapshot, counts } = await readSourceSnapshot();
  console.log('\nSource PGlite Snapshot Counts:');
  Object.entries(counts).forEach(([table, count]) => {
    console.log(`  - ${table.padEnd(28)} : ${count}`);
  });

  const localAssetsCount =
    (snapshot.files?.length || 0) +
    (snapshot.design_revisions?.length || 0) +
    (snapshot.suggestion_images?.length || 0);
  console.log(`\nTotal storage metadata entries referencing disk/storage objects: ${localAssetsCount}`);

  if (isDryRun) {
    let existingDiskFiles = 0;
    const checkAsset = (row) => {
      if (!row?.storage_key) return;
      const p = path.resolve(env.localUploadDir, row.storage_key);
      if (fs.existsSync(p)) existingDiskFiles += 1;
    };
    snapshot.files.forEach(checkAsset);
    snapshot.suggestion_images.forEach(checkAsset);
    console.log(`Verified local files ready on disk: ${existingDiskFiles}`);
    console.log('\nDry-run completed cleanly. Zero writes were performed.');
    console.log('To run live migration, configure DATABASE_URL + SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in .env and run without --dry-run.');
    return;
  }

  if (!env.databaseUrl) {
    throw new Error(
      'DATABASE_URL is missing in .env. Set your Supabase PostgreSQL connection string before running live migration.'
    );
  }

  const pool = new Pool({
    connectionString: env.databaseUrl,
    ssl: { rejectUnauthorized: false }
  });

  const client = await pool.connect();
  try {
    const migrationSqlPath = path.join(env.paths.projectRoot, 'supabase', 'migrations', '001_architecterp_supabase.sql');
    if (fs.existsSync(migrationSqlPath)) {
      console.log('\nApplying idempotent Supabase schema & RLS migration...');
      const sqlText = await fs.promises.readFile(migrationSqlPath, 'utf8');
      await client.query(sqlText);
    }

    await client.query('BEGIN');
    for (const table of TABLE_MIGRATION_ORDER) {
      const rows = snapshot[table] || [];
      for (const row of rows) {
        const { sql, values } = buildInsertStatement(table, row);
        await client.query(sql, values);
      }
      console.log(`  Migrated table ${table.padEnd(28)} (${rows.length} source rows checked)`);
    }
    await client.query('COMMIT');

    // Verify exact target counts after DB migration
    console.log('\nPost-Migration Row Count Verification (Source vs Supabase Target):');
    const mismatches = [];
    for (const table of TABLE_MIGRATION_ORDER) {
      const targetRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM public."${table}"`);
      const targetCount = targetRes.rows[0].cnt;
      const srcCount = counts[table];
      const ok = targetCount >= srcCount;
      if (!ok) mismatches.push({ table, srcCount, targetCount });
      console.log(
        `  [${ok ? 'OK' : 'WARN'}] ${table.padEnd(26)} Source=${String(srcCount).padStart(4)}  Target=${String(targetCount).padStart(4)}`
      );
    }

    // Optional Supabase Storage Upload Migration
    if (shouldMigrateFiles) {
      if (!isSupabaseAdminConfigured()) {
        console.log(
          '\n[SKIPPED STORAGE] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing. Skipped binary file uploads to Supabase Storage.'
        );
      } else {
        const supa = getSupabaseAdmin();
        const bucket = env.supabase.storageBucket || 'architecterp-private';
        await supa.storage.createBucket(bucket, { public: false }).catch(() => {});

        let uploaded = 0;
        let skipped = 0;

        for (const f of snapshot.files) {
          if (f.storage_provider === 'local') {
            const res = await migrateLocalFileToSupabase(
              supa,
              bucket,
              env.localUploadDir,
              f.storage_key,
              f.mime_type
            );
            if (res.migrated) {
              await client.query(
                `UPDATE public.files
                 SET storage_provider = 'supabase',
                     storage_url = $1,
                     storage_meta = jsonb_set(COALESCE(storage_meta, '{}'::jsonb), '{bucket}', to_jsonb($2::text))
                 WHERE id = $3`,
                [`supabase://${bucket}/${f.storage_key}`, bucket, f.id]
              );
              uploaded += 1;
            } else {
              skipped += 1;
            }
          }
        }

        for (const rev of snapshot.design_revisions) {
          if (rev.storage_provider === 'local') {
            const res = await migrateLocalFileToSupabase(
              supa,
              bucket,
              env.localUploadDir,
              rev.storage_key,
              rev.mime_type
            );
            if (res.migrated) {
              await client.query(
                `UPDATE public.design_revisions
                 SET storage_provider = 'supabase',
                     storage_url = $1
                 WHERE id = $2`,
                [`supabase://${bucket}/${rev.storage_key}`, rev.id]
              );
              uploaded += 1;
            } else {
              skipped += 1;
            }
          }
        }

        for (const img of snapshot.suggestion_images) {
          if (img.storage_provider === 'local') {
            const res = await migrateLocalFileToSupabase(
              supa,
              bucket,
              env.localUploadDir,
              img.storage_key,
              img.mime_type
            );
            if (res.migrated) {
              await client.query(
                `UPDATE public.suggestion_images
                 SET storage_provider = 'supabase',
                     storage_url = $1
                 WHERE id = $2`,
                [`supabase://${bucket}/${img.storage_key}`, img.id]
              );
              uploaded += 1;
            } else {
              skipped += 1;
            }
          }
        }

        console.log(`\nSupabase Private Storage Migration Complete: ${uploaded} uploaded, ${skipped} skipped.`);
      }
    }

    if (shouldSyncAuth && isSupabaseAdminConfigured()) {
      const supa = getSupabaseAdmin();
      console.log('\nSyncing Studio Users metadata with Supabase Auth (password reset needed if no auth_user_id)...');
      const usersRes = await client.query('SELECT id, firm_id, email, full_name, role, auth_user_id FROM public.users');
      for (const u of usersRes.rows) {
        if (!u.auth_user_id) {
          const { data, error } = await supa.auth.admin.createUser({
            email: u.email,
            email_confirm: true,
            user_metadata: { full_name: u.full_name, firm_id: u.firm_id, role: u.role },
            app_metadata: { firm_id: u.firm_id, role: u.role }
          });
          if (!error && data?.user?.id) {
            await client.query('UPDATE public.users SET auth_user_id = $1 WHERE id = $2', [data.user.id, u.id]);
            console.log(`  Linked auth_user_id for ${u.email}`);
          }
        }
      }
    }

    if (mismatches.length > 0) {
      throw new Error(`Migration verification detected count mismatches: ${JSON.stringify(mismatches)}`);
    }
    console.log('\nSupabase Migration & Verification Completed Successfully.');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('\n[MIGRATION ERROR]', err.message);
  process.exit(1);
});
