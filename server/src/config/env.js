import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '../..');
const PROJECT_ROOT = path.resolve(SERVER_ROOT, '..');

dotenv.config({ path: path.join(PROJECT_ROOT, '.env') });
dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

function resolveFromServer(targetPath, fallbackRelative) {
  const chosen = targetPath || fallbackRelative;
  return path.isAbsolute(chosen) ? chosen : path.resolve(SERVER_ROOT, chosen);
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 5000),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',

  jwtSecret: process.env.JWT_SECRET || 'dev-only-architect-erp-secret-change-me',
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'architerp_session',
  tokenExpiresInHours: Number(process.env.TOKEN_EXPIRES_IN_HOURS || 168),
  firmRegistrationKey: process.env.FIRM_REGISTRATION_KEY || 'ARCHI-FIRM-2026',
  allowDevResetPreview:
    process.env.ALLOW_DEV_RESET_PREVIEW !== undefined
      ? process.env.ALLOW_DEV_RESET_PREVIEW === 'true'
      : (process.env.NODE_ENV || 'development') !== 'production',

  databaseUrl: process.env.DATABASE_URL || '',
  dbMode: process.env.DB_MODE || 'auto', // 'auto' | 'pg' | 'pglite'
  dbSsl: process.env.DB_SSL === 'true',
  pgliteDataDir: resolveFromServer(process.env.PGLITE_DATA_DIR, './data/pgdata'),

  storageProvider: process.env.STORAGE_PROVIDER || 'local', // 'local' | 's3' | 'cloudinary'
  localUploadDir: resolveFromServer(process.env.LOCAL_UPLOAD_DIR, './uploads'),
  backupDir: resolveFromServer(process.env.BACKUP_DIR, './backups'),
  maxUploadSizeBytes: Number(process.env.MAX_UPLOAD_SIZE_MB || 100) * 1024 * 1024,

  s3: {
    bucket: process.env.S3_BUCKET || '',
    region: process.env.S3_REGION || 'auto',
    endpoint: process.env.S3_ENDPOINT || '',
    accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true'
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
    folderPrefix: process.env.CLOUDINARY_FOLDER_PREFIX || 'architect_erp'
  },

  seedAdmin: {
    name: process.env.SEED_ADMIN_NAME || 'Ar. Vikram Malhotra',
    email: process.env.SEED_ADMIN_EMAIL || 'architect@studioatelier.in',
    password: process.env.SEED_ADMIN_PASSWORD || 'Studio@2026'
  },

  paths: {
    projectRoot: PROJECT_ROOT,
    serverRoot: SERVER_ROOT
  }
};
