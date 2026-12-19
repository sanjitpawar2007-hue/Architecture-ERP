import path from 'node:path';

export function sanitizeFilename(filename) {
  const base = path.basename(String(filename || 'file'));
  return base.replace(/[^a-zA-Z0-9._-\s]/g, '_').replace(/\s+/g, '-').slice(0, 140) || 'unnamed-file';
}

export function slugifyFolderName(name) {
  return String(name || 'custom')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'custom_folder';
}

export function classifyFileKind(mimeType = '', ext = '') {
  const lowerMime = String(mimeType).toLowerCase();
  const lowerExt = String(ext).toLowerCase();
  if (lowerMime.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(lowerExt)) {
    return 'image';
  }
  if (lowerMime === 'application/pdf' || lowerExt === '.pdf') {
    return 'pdf';
  }
  if (lowerMime.startsWith('video/') || ['.mp4', '.webm', '.mov'].includes(lowerExt)) {
    return 'video';
  }
  return 'document';
}

export function isValidUuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function buildProjectCode(indexOrRand) {
  const year = new Date().getFullYear();
  const suffix = String(indexOrRand).padStart(3, '0');
  return `ARC-${year}-${suffix}`;
}

export function csvEscape(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
