import { env } from '../config/env.js';

export class AppError extends Error {
  constructor(message, statusCode = 400, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function errorHandler(err, req, res, _next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  const maxMb = Math.round(env.maxUploadSizeBytes / (1024 * 1024));

  // Multer & multipart upload error mapping
  if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 413;
    message = `Uploaded file exceeds the maximum allowed limit of ${maxMb} MB per file.`;
  } else if (err.code === 'LIMIT_FILE_COUNT') {
    statusCode = 400;
    message = 'Too many files uploaded at once (maximum 20 files per batch).';
  } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    statusCode = 400;
    message = 'Unexpected upload field or too many files attached to this request.';
  } else if (err.code === 'LIMIT_PART_COUNT' || err.code === 'LIMIT_FIELD_VALUE') {
    statusCode = 400;
    message = 'Multipart upload form exceeds allowed complexity limits.';
  } else if (err.message === 'Unexpected end of form') {
    statusCode = 400;
    message = 'Upload connection ended prematurely before the file transfer completed.';
  } else if (err.code === 'ENOSPC') {
    statusCode = 507;
    message = 'Insufficient server disk space to save the uploaded file.';
  } else if (err.code === 'EACCES' || err.code === 'EROFS') {
    statusCode = 500;
    message = 'Server upload directory is not writable. Please verify storage folder permissions.';
  }

  // PostgreSQL constraint error mapping
  if (err.code === '23505') {
    statusCode = 409;
    message = err.detail?.includes('email')
      ? 'An account with this email already exists.'
      : 'A record with this unique identifier or name already exists.';
  } else if (err.code === '23503') {
    statusCode = 400;
    message = 'Referenced record does not exist or cannot be linked.';
  } else if (err.code === '22P02') {
    statusCode = 400;
    message = 'Invalid identifier format.';
  } else if (err.code === 'P0001') {
    statusCode = 400;
  }

  if (statusCode >= 500) {
    console.error('[ArchitectERP Error]', err);
  }

  res.status(statusCode).json({
    error: message,
    ...(err.details ? { details: err.details } : {})
  });
}
