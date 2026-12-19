import fs from 'node:fs';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3';
import { sanitizeFilename } from '../../utils/formatters.js';

/**
 * S3-Compatible Persistent Object Storage (AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces).
 * Keys are isolated by firms/<firmId>/projects/<projectId>/<folderId>/<uuid>-<safeName>.
 */
export class S3StorageProvider {
  constructor(config) {
    this.providerName = 's3';
    this.config = config;
    if (!config?.bucket || !config?.accessKeyId || !config?.secretAccessKey) {
      throw new Error(
        'STORAGE_PROVIDER=s3 requires S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.'
      );
    }

    this.client = new S3Client({
      region: config.region || 'auto',
      ...(config.endpoint ? { endpoint: config.endpoint } : {}),
      forcePathStyle: Boolean(config.forcePathStyle),
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey
      }
    });
  }

  async checkCapacityAndPermissions() {
    return { writable: true, availableBytes: null };
  }

  async getHealthDetails() {
    return { writable: true, availableBytes: null, availableGb: null };
  }

  async saveFile({
    buffer,
    tempFilePath = '',
    fileSize = 0,
    originalName,
    mimeType,
    firmId,
    projectId,
    folderId,
    scopeSegments = null
  }) {
    const safeName = sanitizeFilename(originalName);
    const prefix = scopeSegments
      ? `firms/${firmId}/${scopeSegments.join('/')}`
      : `firms/${firmId}/projects/${projectId}/${folderId}`;
    const key = `${prefix}/${crypto.randomUUID()}-${safeName}`;

    let resolvedSize = Number(fileSize || buffer?.length || 0);
    let bodyPayload = buffer;
    if (tempFilePath) {
      const stat = await fs.promises.stat(tempFilePath);
      resolvedSize = stat.size;
      bodyPayload = fs.createReadStream(tempFilePath);
    }

    const putRes = await this.client.send(
      new PutObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
        Body: bodyPayload,
        ...(resolvedSize ? { ContentLength: resolvedSize } : {}),
        ContentType: mimeType || 'application/octet-stream'
      })
    );

    return {
      storageKey: key,
      storageProvider: this.providerName,
      storageUrl: this.config.endpoint
        ? `${this.config.endpoint.replace(/\/+$/, '')}/${this.config.bucket}/${key}`
        : `s3://${this.config.bucket}/${key}`,
      storageMeta: {
        bucket: this.config.bucket,
        etag: putRes.ETag || ''
      },
      size: resolvedSize
    };
  }

  async getFileStream(storageKey) {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.config.bucket,
        Key: storageKey
      })
    );
    return {
      stream: res.Body,
      size: Number(res.ContentLength || 0)
    };
  }

  async restoreRawFile(storageKey, sourcePath, mimeType = 'application/octet-stream') {
    const stat = await fs.promises.stat(sourcePath);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.config.bucket,
        Key: storageKey,
        Body: fs.createReadStream(sourcePath),
        ContentLength: stat.size,
        ContentType: mimeType
      })
    );
    return { storageKey, size: stat.size };
  }

  async deleteFile(storageKey) {
    if (!storageKey) return;
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.config.bucket,
        Key: storageKey
      })
    );
  }
}

/**
 * Cloudinary Persistent Cloud Storage Provider using signed REST API requests.
 * Private delivery is proxied through the authenticated ArchitectERP API endpoint
 * so unauthorized firms cannot access another firm's assets.
 */
export class CloudinaryStorageProvider {
  constructor(config) {
    this.providerName = 'cloudinary';
    this.config = config;
    if (!config?.cloudName || !config?.apiKey || !config?.apiSecret) {
      throw new Error(
        'STORAGE_PROVIDER=cloudinary requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.'
      );
    }
  }

  async checkCapacityAndPermissions() {
    return { writable: true, availableBytes: null };
  }

  async getHealthDetails() {
    return { writable: true, availableBytes: null, availableGb: null };
  }

  signParams(params) {
    const serialized = Object.keys(params)
      .filter((k) => params[k] !== undefined && params[k] !== '')
      .sort()
      .map((k) => `${k}=${params[k]}`)
      .join('&');
    return crypto
      .createHash('sha1')
      .update(`${serialized}${this.config.apiSecret}`)
      .digest('hex');
  }

  async saveFile({
    buffer,
    tempFilePath = '',
    fileSize = 0,
    originalName,
    mimeType,
    firmId,
    projectId,
    folderId,
    scopeSegments = null
  }) {
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = scopeSegments
      ? `${this.config.folderPrefix}/firms/${firmId}/${scopeSegments.join('/')}`
      : `${this.config.folderPrefix}/firms/${firmId}/projects/${projectId}/${folderId}`;
    const publicId = `${crypto.randomUUID()}-${sanitizeFilename(originalName).replace(/\.[^.]+$/, '')}`;

    const signature = this.signParams({ folder, public_id: publicId, timestamp });
    const form = new FormData();

    let resolvedSize = Number(fileSize || buffer?.length || 0);
    let fileBlob;
    if (tempFilePath) {
      const stat = await fs.promises.stat(tempFilePath);
      resolvedSize = stat.size;
      fileBlob =
        typeof fs.openAsBlob === 'function'
          ? await fs.openAsBlob(tempFilePath, { type: mimeType || 'application/octet-stream' })
          : new Blob([await fs.promises.readFile(tempFilePath)], {
              type: mimeType || 'application/octet-stream'
            });
    } else {
      fileBlob = new Blob([buffer], { type: mimeType || 'application/octet-stream' });
    }

    form.append('file', fileBlob, originalName);
    form.append('api_key', this.config.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('public_id', publicId);
    form.append('signature', signature);

    const uploadUrl = `https://api.cloudinary.com/v1_1/${this.config.cloudName}/auto/upload`;
    const res = await fetch(uploadUrl, { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error?.message || 'Cloudinary upload failed');
    }

    return {
      storageKey: data.public_id,
      storageProvider: this.providerName,
      storageUrl: data.secure_url,
      storageMeta: {
        resourceType: data.resource_type,
        format: data.format,
        version: data.version
      },
      size: Number(data.bytes || resolvedSize)
    };
  }

  async getFileStream(storageKey, fileRecord = null) {
    const targetUrl = fileRecord?.storage_url;
    if (!targetUrl) {
      throw new Error('Cloudinary storage URL missing for file');
    }
    const res = await fetch(targetUrl);
    if (!res.ok || !res.body) {
      throw new Error('Failed to fetch file from Cloudinary');
    }
    const contentLength = Number(res.headers.get('content-length') || fileRecord?.file_size || 0);
    return {
      stream: Readable.fromWeb(res.body),
      size: contentLength
    };
  }

  async deleteFile(storageKey, fileRecord = null) {
    if (!storageKey) return;
    const timestamp = Math.floor(Date.now() / 1000);
    const resourceType = fileRecord?.storage_meta?.resourceType || 'image';
    const signature = this.signParams({ public_id: storageKey, timestamp });

    const form = new FormData();
    form.append('public_id', storageKey);
    form.append('api_key', this.config.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('signature', signature);

    const destroyUrl = `https://api.cloudinary.com/v1_1/${this.config.cloudName}/${resourceType}/destroy`;
    await fetch(destroyUrl, { method: 'POST', body: form });
  }
}
