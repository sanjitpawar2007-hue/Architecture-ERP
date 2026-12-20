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

const resolvedStorageProvider = process.env.STORAGE_PROVIDER || 'local';
const rawMaxUploadSizeMb = process.env.MAX_UPLOAD_SIZE_MB;
const defaultMaxUploadSizeMb = resolvedStorageProvider === 'supabase' ? 50 : 100;
const parsedMaxUploadSizeMb =
  rawMaxUploadSizeMb !== undefined && String(rawMaxUploadSizeMb).trim() !== ''
    ? Number(rawMaxUploadSizeMb)
    : defaultMaxUploadSizeMb;
const resolvedMaxUploadSizeMb =
  Number.isFinite(parsedMaxUploadSizeMb) && parsedMaxUploadSizeMb > 0
    ? parsedMaxUploadSizeMb
    : defaultMaxUploadSizeMb;

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 5000),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  appPublicUrl: process.env.APP_PUBLIC_URL || process.env.CLIENT_URL || 'http://localhost:5173',
  apiPublicUrl: String(process.env.API_PUBLIC_URL || '').trim(),
  allowedOrigins: process.env.ALLOWED_ORIGINS || process.env.CLIENT_URL || '',
  allowVercelPreviews: process.env.ALLOW_VERCEL_PREVIEWS === 'true',
  crossSiteCookies: process.env.CROSS_SITE_COOKIES === 'true',
  enableDemoSeed: process.env.ENABLE_DEMO_SEED === 'true',

  authProvider: process.env.AUTH_PROVIDER || 'hybrid', // 'local' | 'hybrid' | 'supabase'
  allowedLoginEmail: String(process.env.ALLOWED_LOGIN_EMAIL || '').trim().toLowerCase(),
  requireEmailVerification: process.env.REQUIRE_EMAIL_VERIFICATION === 'true',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-architect-erp-secret-change-me',
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'architerp_session',
  tokenExpiresInHours: Number(process.env.TOKEN_EXPIRES_IN_HOURS || 168),
  firmRegistrationKey: process.env.FIRM_REGISTRATION_KEY || 'ARCHI-FIRM-2026',
  allowDevResetPreview:
    process.env.ALLOW_DEV_RESET_PREVIEW !== undefined
      ? process.env.ALLOW_DEV_RESET_PREVIEW === 'true'
      : (process.env.NODE_ENV || 'development') !== 'production',
  authLoginRateLimitMax: Number(process.env.AUTH_LOGIN_RATE_LIMIT_MAX || 25),
  authSensitiveRateLimitMax: Number(process.env.AUTH_SENSITIVE_RATE_LIMIT_MAX || 15),

  databaseUrl: process.env.DATABASE_URL || '',
  dbMode: process.env.DB_MODE || 'auto', // 'auto' | 'pg' | 'pglite'
  dbSsl: process.env.DB_SSL === 'true',
  pgliteDataDir: resolveFromServer(process.env.PGLITE_DATA_DIR, './data/pgdata'),

  supabase: {
    url: process.env.SUPABASE_URL || '',
    anonKey: process.env.SUPABASE_ANON_KEY || '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    jwtSecret: process.env.SUPABASE_JWT_SECRET || '',
    storageBucket: process.env.SUPABASE_STORAGE_BUCKET || 'architecterp-private'
  },

  resend: {
    apiKey: process.env.RESEND_API_KEY || '',
    fromEmail: process.env.RESEND_FROM_EMAIL || '',
    fromName: process.env.RESEND_FROM_NAME || 'ArchitectERP Studio',
    replyTo: process.env.RESEND_REPLY_TO || ''
  },

  storageProvider: resolvedStorageProvider, // 'local' | 'supabase' | 's3' | 'cloudinary'
  localUploadDir: resolveFromServer(process.env.LOCAL_UPLOAD_DIR, './uploads'),
  backupDir: resolveFromServer(process.env.BACKUP_DIR, './backups'),
  // Automatic verified backup interval. Enabled by default in production; set 0 to disable.
  backupScheduleIntervalHours: (() => {
    const raw = process.env.BACKUP_SCHEDULE_INTERVAL_HOURS;
    if (raw !== undefined && raw !== '') {
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 ? n : 24;
    }
    return process.env.NODE_ENV === 'production' ? 24 : 0;
  })(),
  // Soft storage quota in MB used only for usage warnings (never for automatic deletion).
  storageQuotaMb: (() => {
    const raw = process.env.STORAGE_QUOTA_MB;
    if (raw !== undefined && raw !== '') {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return resolvedStorageProvider === 'supabase' ? 1024 : 0;
  })(),
  maxUploadSizeMb: resolvedMaxUploadSizeMb,
  maxUploadSizeBytes: resolvedMaxUploadSizeMb * 1024 * 1024,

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

const WEAK_JWT_SECRETS = new Set([
  '',
  'dev-only-architect-erp-secret-change-me',
  'change-me',
  'secret'
]);
const WEAK_REGISTRATION_KEYS = new Set([
  '',
  'ARCHI-FIRM-2026',
  'REPLACE_WITH_PRIVATE_STUDIO_KEY'
]);
const WEAK_SEED_PASSWORDS = new Set([
  '',
  'Studio@2026',
  'ReplaceWithStrongPassword123!'
]);

export function validateProductionConfig(cfg = env) {
  if (!cfg || cfg.nodeEnv !== 'production') return;

  const jwtSecret = String(cfg.jwtSecret || '').trim();
  if (WEAK_JWT_SECRETS.has(jwtSecret) || jwtSecret.length < 32) {
    throw new Error(
      'Production boot aborted: JWT_SECRET must be set to a strong secret (min 32 characters).'
    );
  }

  const regKey = String(cfg.firmRegistrationKey || '').trim();
  if (WEAK_REGISTRATION_KEYS.has(regKey)) {
    throw new Error(
      'Production boot aborted: FIRM_REGISTRATION_KEY must be changed from the default dev value.'
    );
  }

  const seedPass = String(cfg.seedAdmin?.password || '').trim();
  if (WEAK_SEED_PASSWORDS.has(seedPass)) {
    throw new Error(
      'Production boot aborted: SEED_ADMIN_PASSWORD must be changed from the default dev value.'
    );
  }
}
