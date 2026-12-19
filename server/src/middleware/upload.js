import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { env } from '../config/env.js';
import {
  ALLOWED_DOCUMENT_MIMES,
  ALLOWED_EXTENSIONS,
  ALLOWED_MIME_PREFIXES
} from '../config/constants.js';

export const TEMP_UPLOAD_DIR = path.join(path.resolve(env.localUploadDir), '.tmp');
export const MAX_BATCH_FILES = 20;

const STRICT_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp'
]);
const STRICT_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const SUGGESTION_IMAGE_MIMES = new Set([
  ...STRICT_IMAGE_MIMES,
  'image/gif'
]);
const SUGGESTION_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

export function ensureTempUploadDir() {
  fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });
  return TEMP_UPLOAD_DIR;
}

export async function purgeStaleTempFiles(maxAgeMs = 60 * 60 * 1000) {
  try {
    ensureTempUploadDir();
    const entries = await fs.promises.readdir(TEMP_UPLOAD_DIR, { withFileTypes: true });
    const now = Date.now();
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const target = path.join(TEMP_UPLOAD_DIR, entry.name);
      const stat = await fs.promises.stat(target).catch(() => null);
      if (stat && now - stat.mtimeMs > maxAgeMs) {
        await fs.promises.unlink(target).catch(() => {});
      }
    }
  } catch {
    // non-fatal startup sweep
  }
}

export async function cleanupTempFiles(reqOrFiles) {
  const rawList = Array.isArray(reqOrFiles)
    ? reqOrFiles
    : [
        ...(Array.isArray(reqOrFiles?.files) ? reqOrFiles.files : []),
        ...(reqOrFiles?.file ? [reqOrFiles.file] : [])
      ];

  for (const item of rawList) {
    if (item?.path) {
      await fs.promises.unlink(item.path).catch(() => {});
    }
  }
}

export function isAllowedFile(file) {
  const mime = String(file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();

  if (ALLOWED_EXTENSIONS.has(ext)) {
    return true;
  }
  if (!ext && ALLOWED_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix))) {
    return true;
  }
  if (ALLOWED_DOCUMENT_MIMES.has(mime) && ALLOWED_EXTENSIONS.has(ext)) {
    return true;
  }
  return false;
}

export function isStrictWebImage(file) {
  const mime = String(file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!STRICT_IMAGE_EXTS.has(ext)) return false;
  return !mime || mime === 'application/octet-stream' || STRICT_IMAGE_MIMES.has(mime);
}

export function isSuggestionImageFile(file) {
  const mime = String(file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!SUGGESTION_IMAGE_EXTS.has(ext)) return false;
  return !mime || mime === 'application/octet-stream' || SUGGESTION_IMAGE_MIMES.has(mime);
}

/**
 * Inspects leading bytes to verify genuine JPG/JPEG, PNG, WEBP, or GIF content.
 */
export function hasValidImageMagicBytes(buffer, ext = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length < 6) return false;
  const lowerExt = ext.toLowerCase();

  // JPEG: FF D8 FF
  if (lowerExt === '.jpg' || lowerExt === '.jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  // PNG: 89 50 4E 47
  if (lowerExt === '.png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  // WEBP: RIFF....WEBP
  if (lowerExt === '.webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  // GIF: GIF87a or GIF89a
  if (lowerExt === '.gif') {
    const hdr = buffer.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  return false;
}

export async function hasValidImageMagicBytesFromFile(multerFile, ext = '') {
  if (Buffer.isBuffer(multerFile?.buffer)) {
    return hasValidImageMagicBytes(multerFile.buffer, ext);
  }
  if (!multerFile?.path) return false;
  const fh = await fs.promises.open(multerFile.path, 'r');
  try {
    const head = Buffer.alloc(32);
    const { bytesRead } = await fh.read(head, 0, 32, 0);
    return hasValidImageMagicBytes(head.subarray(0, bytesRead), ext);
  } finally {
    await fh.close();
  }
}

const diskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    try {
      ensureTempUploadDir();
      cb(null, TEMP_UPLOAD_DIR);
    } catch (err) {
      cb(err);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^.a-z0-9]/g, '');
    cb(null, `${crypto.randomUUID()}${ext}`);
  }
});

export function wrapUploadMiddleware(multerMiddleware) {
  return (req, res, next) => {
    let cleaned = false;
    const doCleanup = () => {
      if (cleaned) return;
      cleaned = true;
      cleanupTempFiles(req).catch(() => {});
    };

    res.once('finish', doCleanup);
    res.once('close', doCleanup);

    multerMiddleware(req, res, (err) => {
      if (err) {
        doCleanup();
        return next(err);
      }
      return next();
    });
  };
}

export const uploadMiddleware = multer({
  storage: diskStorage,
  limits: {
    fileSize: env.maxUploadSizeBytes,
    files: MAX_BATCH_FILES
  },
  fileFilter: (_req, file, cb) => {
    if (!isAllowedFile(file)) {
      const err = new Error(
        `Unsupported file format (${file.originalname}). Allowed: JPG, JPEG, PNG, WEBP, PDF, videos, Office docs, CAD (.dwg/.dxf), TXT/CSV/ZIP.`
      );
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  }
});

export const imageUploadMiddleware = multer({
  storage: diskStorage,
  limits: {
    fileSize: env.maxUploadSizeBytes,
    files: MAX_BATCH_FILES
  },
  fileFilter: (_req, file, cb) => {
    if (!isStrictWebImage(file)) {
      const err = new Error(
        `Unsupported image format (${file.originalname}). Supported image formats: JPG, JPEG, PNG, WEBP.`
      );
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  }
});

export const suggestionUploadMiddleware = multer({
  storage: diskStorage,
  limits: {
    fileSize: env.maxUploadSizeBytes,
    files: MAX_BATCH_FILES
  },
  fileFilter: (_req, file, cb) => {
    if (!isSuggestionImageFile(file)) {
      const err = new Error(
        `Unsupported suggestion image (${file.originalname}). Supported image formats: JPG, JPEG, PNG, WEBP, GIF.`
      );
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  }
});
