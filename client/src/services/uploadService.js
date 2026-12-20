import { api } from './api.js';

export const DEFAULT_MAX_UPLOAD_MB = 50;
export const DEFAULT_MAX_UPLOAD_BYTES = DEFAULT_MAX_UPLOAD_MB * 1024 * 1024;
export const MAX_BATCH_FILES = 20;

const STRICT_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const STRICT_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp'
]);

const SUGGESTION_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const SUGGESTION_IMAGE_MIMES = new Set([...STRICT_IMAGE_MIMES, 'image/gif']);

const PROJECT_FILE_EXTS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.svg',
  '.pdf',
  '.mp4',
  '.webm',
  '.mov',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.txt',
  '.csv',
  '.zip',
  '.dwg',
  '.dxf'
]);

const RECEIPT_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf']);

function getExt(fileName = '') {
  const idx = String(fileName).lastIndexOf('.');
  return idx >= 0 ? String(fileName).slice(idx).toLowerCase() : '';
}

export function createBatchId(prefix = 'batch') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getAcceptForProfile(profile = 'project_file') {
  if (profile === 'strict_image') {
    return '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp';
  }
  if (profile === 'suggestion_image') {
    return '.jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif';
  }
  if (profile === 'receipt') {
    return '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf';
  }
  return '.jpg,.jpeg,.png,.webp,.gif,.svg,.pdf,.mp4,.webm,.mov,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.dwg,.dxf,image/*,video/*,application/pdf';
}

export function getProfileFormatSummary(profile = 'project_file') {
  if (profile === 'strict_image') return 'JPG, JPEG, PNG, WEBP';
  if (profile === 'suggestion_image') return 'JPG, JPEG, PNG, WEBP, GIF';
  if (profile === 'receipt') return 'JPG, JPEG, PNG, WEBP, PDF';
  return 'JPG, JPEG, PNG, WEBP, PDF, CAD (.dwg/.dxf), Office docs & videos';
}

function isFileSupportedForProfile(file, profile) {
  const ext = getExt(file?.name || '');
  const mime = String(file?.type || '').toLowerCase();

  if (profile === 'strict_image') {
    return STRICT_IMAGE_EXTS.has(ext) && (!mime || mime === 'application/octet-stream' || STRICT_IMAGE_MIMES.has(mime));
  }
  if (profile === 'suggestion_image') {
    return SUGGESTION_IMAGE_EXTS.has(ext) && (!mime || mime === 'application/octet-stream' || SUGGESTION_IMAGE_MIMES.has(mime));
  }
  if (profile === 'receipt') {
    if (ext === '.pdf') return !mime || mime === 'application/pdf' || mime === 'application/octet-stream';
    return STRICT_IMAGE_EXTS.has(ext) && (!mime || mime === 'application/octet-stream' || STRICT_IMAGE_MIMES.has(mime));
  }
  if (PROJECT_FILE_EXTS.has(ext)) return true;
  if (!ext && (mime.startsWith('image/') || mime.startsWith('video/') || mime === 'application/pdf')) {
    return true;
  }
  return false;
}

export function revokeUploadItem(item) {
  if (item?.previewUrl) {
    URL.revokeObjectURL(item.previewUrl);
  }
}

export function revokeUploadItems(items = []) {
  for (const item of items) {
    revokeUploadItem(item);
  }
}

/**
 * Validates and appends files to the upload queue without duplicating entries
 * or losing existing blob preview URLs.
 */
export function prepareQueuedFiles(fileList, existingItems = [], options = {}) {
  const {
    profile = 'project_file',
    maxBytes = DEFAULT_MAX_UPLOAD_BYTES,
    maxFiles = MAX_BATCH_FILES
  } = options;

  const incoming = Array.from(fileList || []);
  if (!incoming.length) {
    return { nextItems: existingItems, errors: [] };
  }

  const maxMb = options.maxUploadSizeMb || Math.max(Math.round(maxBytes / (1024 * 1024)), 1);
  const unsupportedNames = [];
  const emptyNames = [];
  const oversizedNames = [];
  const duplicateNames = [];
  const acceptedNew = [];

  const existingKeys = new Set(existingItems.map((it) => it.dedupeKey));

  for (const file of incoming) {
    if (!file) continue;
    if (file.size === 0) {
      emptyNames.push(file.name);
      continue;
    }
    if (file.size > maxBytes) {
      oversizedNames.push(file.name);
      continue;
    }
    if (!isFileSupportedForProfile(file, profile)) {
      unsupportedNames.push(file.name);
      continue;
    }

    const dedupeKey = `${file.name}::${file.size}::${file.lastModified}`;
    if (existingKeys.has(dedupeKey)) {
      duplicateNames.push(file.name);
      continue;
    }
    existingKeys.add(dedupeKey);

    const ext = getExt(file.name);
    const mime = String(file.type || '').toLowerCase();
    const isImage = mime.startsWith('image/') || ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'].includes(ext);

    acceptedNew.push({
      id: createBatchId('file'),
      batchId: createBatchId('item'),
      file,
      name: file.name,
      size: file.size,
      ext,
      isImage,
      dedupeKey,
      previewUrl: isImage ? URL.createObjectURL(file) : null,
      status: 'queued', // 'queued' | 'uploading' | 'uploaded' | 'error'
      progress: 0,
      error: '',
      savedFile: null
    });
  }

  const errors = [];
  if (emptyNames.length > 0) {
    errors.push(`Empty 0-byte file(s) skipped: ${emptyNames.join(', ')}.`);
  }
  if (unsupportedNames.length > 0) {
    errors.push(
      `Unsupported format (${unsupportedNames.join(', ')}). Supported: ${getProfileFormatSummary(profile)}.`
    );
  }
  if (oversizedNames.length > 0) {
    errors.push(
      `Exceeds the ${maxMb} MB per-file upload limit (${oversizedNames.join(', ')}). Please upload files under ${maxMb} MB.`
    );
  }
  if (duplicateNames.length > 0 && acceptedNew.length === 0) {
    errors.push(`Already queued: ${duplicateNames.join(', ')}.`);
  }

  let nextItems = maxFiles === 1 ? acceptedNew.slice(0, 1) : [...existingItems, ...acceptedNew];
  if (maxFiles === 1 && acceptedNew.length > 0) {
    revokeUploadItems(existingItems);
  } else if (nextItems.length > maxFiles) {
    const dropped = nextItems.slice(maxFiles);
    revokeUploadItems(dropped);
    nextItems = nextItems.slice(0, maxFiles);
    errors.push(`Maximum ${maxFiles} files allowed per batch. Extra files were excluded.`);
  }

  return { nextItems, errors, addedCount: acceptedNew.length };
}

/**
 * Shared sequential uploader for project folders & gallery uploads:
 * - Prevents duplicate uploads (skips items already in 'uploaded' status)
 * - Uses per-item idempotency batch IDs
 * - Handles partial batch failures cleanly so only failed items remain retryable
 */
export async function executeQueuedFileUploads({
  items,
  projectId,
  folderId,
  useGalleryEndpoint = false,
  imageOnly = false,
  description = '',
  drawingType = '',
  onItemChange,
  onOverallProgress,
  onCancelReady
}) {
  const pendingTargets = items.filter((item) => item.status !== 'uploaded');
  if (!pendingTargets.length) {
    return {
      savedFiles: items.filter((i) => i.savedFile).map((i) => i.savedFile),
      failedItems: [],
      cancelled: false
    };
  }

  let cancelled = false;
  let activeAbortFn = null;
  let totalSavedBytes = items.reduce(
    (acc, it) => acc + (it.status === 'uploaded' ? it.size : 0),
    0
  );
  const totalBytesAll = Math.max(
    items.reduce((acc, it) => acc + it.size, 0),
    1
  );

  onCancelReady?.(() => {
    cancelled = true;
    activeAbortFn?.();
  });

  const savedFiles = items.filter((i) => i.status === 'uploaded' && i.savedFile).map((i) => i.savedFile);
  const failedItems = [];

  for (const item of pendingTargets) {
    if (cancelled) break;

    onItemChange?.(item.id, { status: 'uploading', progress: 5, error: '' });

    const formData = new FormData();
    formData.append('files', item.file);
    formData.append('description', description.trim());
    formData.append('drawing_type', drawingType);
    formData.append('upload_batch_id', item.batchId);
    if (imageOnly) {
      formData.append('upload_mode', 'image_only');
    }

    const handleProgress = (pct) => {
      onItemChange?.(item.id, { status: 'uploading', progress: pct });
      const loadedEstimate = totalSavedBytes + (item.size * pct) / 100;
      const overall = Math.min(Math.round((loadedEstimate / totalBytesAll) * 100), 100);
      onOverallProgress?.(overall);
    };

    const setAbort = (fn) => {
      activeAbortFn = fn;
    };

    try {
      let res;
      if (useGalleryEndpoint) {
        formData.append('project_id', projectId);
        formData.append('folder_id', folderId);
        res = await api.files.uploadGallery(formData, handleProgress, setAbort);
      } else {
        res = await api.projects.uploadFiles(
          projectId,
          folderId,
          formData,
          handleProgress,
          setAbort
        );
      }

      const persisted = res?.files?.[0];
      if (!persisted) {
        throw new Error(res?.failed?.[0]?.error || 'Server did not return saved file metadata.');
      }

      totalSavedBytes += item.size;
      savedFiles.push(persisted);
      onItemChange?.(item.id, {
        status: 'uploaded',
        progress: 100,
        error: '',
        savedFile: persisted
      });
    } catch (err) {
      const msg = err.message || 'Upload failed';
      onItemChange?.(item.id, {
        status: err.isCancelled ? 'queued' : 'error',
        progress: 0,
        error: err.isCancelled ? '' : msg
      });
      failedItems.push({ item, error: msg, isCancelled: Boolean(err.isCancelled) });
      if (err.isCancelled) {
        cancelled = true;
        break;
      }
    } finally {
      activeAbortFn = null;
    }
  }

  onCancelReady?.(null);
  return { savedFiles, failedItems, cancelled };
}
