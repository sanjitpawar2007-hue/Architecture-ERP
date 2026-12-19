import { runMigrations } from '../src/db/migrate.js';
import { seedDatabaseIfEmpty } from '../src/db/seed.js';
import { closeDb, getDbInfo } from '../src/db/index.js';

async function init() {
  try {
    await runMigrations();
    const res = await seedDatabaseIfEmpty();
    const info = await getDbInfo();
    console.log('Database initialized successfully:', info);
    console.log('Seed applied:', res.seeded);
  } catch (err) {
    console.error('Database init failed:', err);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}

init();
