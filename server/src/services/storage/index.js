import { env } from '../../config/env.js';
import { LocalStorageProvider } from './localStorage.js';
import { CloudinaryStorageProvider, S3StorageProvider } from './cloudStorage.js';

let activeProvider = null;

export function getStorageProvider() {
  if (activeProvider) return activeProvider;

  switch (env.storageProvider) {
    case 's3':
      activeProvider = new S3StorageProvider(env.s3);
      break;
    case 'cloudinary':
      activeProvider = new CloudinaryStorageProvider(env.cloudinary);
      break;
    case 'local':
    default:
      activeProvider = new LocalStorageProvider(env.localUploadDir);
      break;
  }

  return activeProvider;
}

export function getStorageProviderByName(providerName) {
  if (providerName === 's3') {
    return new S3StorageProvider(env.s3);
  }
  if (providerName === 'cloudinary') {
    return new CloudinaryStorageProvider(env.cloudinary);
  }
  if (providerName === 'local') {
    return new LocalStorageProvider(env.localUploadDir);
  }
  return getStorageProvider();
}

export async function getStorageStatus() {
  const s3Missing = [];
  if (!env.s3.bucket) s3Missing.push('S3_BUCKET');
  if (!env.s3.accessKeyId) s3Missing.push('S3_ACCESS_KEY_ID');
  if (!env.s3.secretAccessKey) s3Missing.push('S3_SECRET_ACCESS_KEY');

  const cloudinaryMissing = [];
  if (!env.cloudinary.cloudName) cloudinaryMissing.push('CLOUDINARY_CLOUD_NAME');
  if (!env.cloudinary.apiKey) cloudinaryMissing.push('CLOUDINARY_API_KEY');
  if (!env.cloudinary.apiSecret) cloudinaryMissing.push('CLOUDINARY_API_SECRET');

  const s3Configured = s3Missing.length === 0;
  const cloudinaryConfigured = cloudinaryMissing.length === 0;

  let health = { writable: true, availableBytes: null, availableGb: null };
  try {
    const provider = getStorageProvider();
    if (typeof provider.getHealthDetails === 'function') {
      health = await provider.getHealthDetails();
    }
  } catch (err) {
    health = { writable: false, availableBytes: 0, availableGb: 0, error: err.message };
  }

  return {
    activeProvider: env.storageProvider,
    localUploadDir: env.localUploadDir,
    maxUploadSizeBytes: env.maxUploadSizeBytes,
    maxUploadSizeMb: Math.round(env.maxUploadSizeBytes / (1024 * 1024)),
    maxBatchFiles: 20,
    writable: health.writable,
    availableBytes: health.availableBytes,
    availableGb: health.availableGb,
    ...(health.error ? { storageError: health.error } : {}),
    s3Configured,
    cloudinaryConfigured,
    cloudConfigured: s3Configured || cloudinaryConfigured,
    s3MissingEnvVars: s3Missing,
    cloudinaryMissingEnvVars: cloudinaryMissing
  };
}
