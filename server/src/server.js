import { env, validateProductionConfig } from './config/env.js';
import { createApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabaseIfEmpty } from './db/seed.js';
import { closeDb, getDbInfo } from './db/index.js';
import { purgeStaleTempFiles } from './middleware/upload.js';
import { getStorageStatus } from './services/storage/index.js';
import { runScheduledBackupsIfDue } from './services/backupService.js';

async function startServer() {
  try {
    validateProductionConfig(env);
    await purgeStaleTempFiles();
    await runMigrations();
    const seedInfo = await seedDatabaseIfEmpty();
    const dbInfo = await getDbInfo();
    const storageStatus = await getStorageStatus();

    const app = createApp();
    const server = app.listen(env.port, () => {
      console.log(`ArchitectERP API listening on http://localhost:${env.port}`);
      console.log(`Database engine: ${dbInfo.engine}`);
      console.log(
        `Storage engine: ${storageStatus.activeProvider} (writable=${storageStatus.writable}${
          storageStatus.availableGb !== null ? `, free=${storageStatus.availableGb}GB` : ''
        })`
      );
      if (seedInfo.seeded) {
        console.log('Initialized realistic architecture portfolio seed data.');
      }
    });

    // Support large architectural CAD/video/multi-image uploads safely (15 minutes)
    server.requestTimeout = 15 * 60 * 1000;

    // Scheduled verified backups. Never deletes old backups.
    if (env.backupScheduleIntervalHours > 0) {
      const backupTimer = setTimeout(() => {
        runScheduledBackupsIfDue().catch((err) =>
          console.error('Scheduled backup check failed:', err.message)
        );
      }, 15000);
      backupTimer.unref?.();
      const backupInterval = setInterval(() => {
        runScheduledBackupsIfDue().catch((err) =>
          console.error('Scheduled backup check failed:', err.message)
        );
      }, 60 * 60 * 1000);
      backupInterval.unref?.();
    }

    const shutdown = async () => {
      console.log('Shutting down ArchitectERP server...');
      server.close(async () => {
        await closeDb();
        process.exit(0);
      });
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (err) {
    console.error('Failed to start ArchitectERP server:', err);
    process.exit(1);
  }
}

startServer();
