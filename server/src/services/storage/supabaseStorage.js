import fs from 'node:fs';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { getSupabaseAdmin, isSupabaseAdminConfigured } from '../supabaseClient.js';
import { sanitizeFilename } from '../../utils/formatters.js';

/**
 * Private Supabase Object Storage Provider.
 * Files live inside a private bucket (`public = false`) strictly namespaced under:
 * firms/<firmId>/projects/<projectId>/<folderId>/<uuid>-<safeName>
 * Private assets are never made public; access goes through authenticated backend checks.
 */
export class SupabaseStorageProvider {
  constructor(config) {
    this.providerName = 'supabase';
    this.bucket = config?.storageBucket || 'architecterp-private';
    this.bucketVerified = false;

    if (!isSupabaseAdminConfigured()) {
      throw new Error(
        'STORAGE_PROVIDER=supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
      );
    }
    this.client = getSupabaseAdmin();
  }

  async ensurePrivateBucket() {
    if (this.bucketVerified) return;
    const { data, error } = await this.client.storage.getBucket(this.bucket);
    if (!error && data) {
      if (data.public) {
        await this.client.storage.updateBucket(this.bucket, { public: false });
      }
      this.bucketVerified = true;
      return;
    }

    const { error: createErr } = await this.client.storage.createBucket(this.bucket, {
      public: false,
      fileSizeLimit: 52428800
    });
    if (createErr && !/already exists/i.test(createErr.message || '')) {
      throw new Error(`Supabase bucket setup failed: ${createErr.message}`);
    }
    this.bucketVerified = true;
  }

  async checkCapacityAndPermissions() {
    await this.ensurePrivateBucket();
    return { writable: true, availableBytes: null };
  }

  async getHealthDetails() {
    try {
      await this.ensurePrivateBucket();
      return { writable: true, availableBytes: null, availableGb: null };
    } catch (err) {
      return { writable: false, availableBytes: 0, availableGb: 0, error: err.message };
    }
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
    await this.ensurePrivateBucket();

    const safeName = sanitizeFilename(originalName);
    const prefix = scopeSegments
      ? `firms/${firmId}/${scopeSegments.join('/')}`
      : `firms/${firmId}/projects/${projectId}/${folderId}`;
    const key = `${prefix}/${crypto.randomUUID()}-${safeName}`;

    let payload = buffer;
    let resolvedSize = Number(fileSize || buffer?.length || 0);
    if (tempFilePath) {
      const stat = await fs.promises.stat(tempFilePath);
      resolvedSize = stat.size;
      payload = await fs.promises.readFile(tempFilePath);
    }

    const { data, error } = await this.client.storage
      .from(this.bucket)
      .upload(key, payload, {
        contentType: mimeType || 'application/octet-stream',
        upsert: false
      });

    if (error) {
      throw new Error(`Supabase storage upload failed: ${error.message}`);
    }

    return {
      storageKey: data?.path || key,
      storageProvider: this.providerName,
      storageUrl: `supabase://${this.bucket}/${data?.path || key}`,
      storageMeta: {
        bucket: this.bucket,
        path: data?.path || key,
        private: true
      },
      size: resolvedSize
    };
  }

  async getFileStream(storageKey, fileRecord = null) {
    const { data, error } = await this.client.storage.from(this.bucket).download(storageKey);
    if (error || !data) {
      throw new Error(`Failed to fetch file from Supabase Storage: ${error?.message || 'Not found'}`);
    }
    const arrayBuffer = await data.arrayBuffer();
    const buf = Buffer.from(arrayBuffer);
    return {
      stream: Readable.from(buf),
      size: buf.length || Number(fileRecord?.file_size || 0)
    };
  }

  async createSignedUrl(storageKey, expiresInSeconds = 120) {
    const { data, error } = await this.client.storage
      .from(this.bucket)
      .createSignedUrl(storageKey, expiresInSeconds);
    if (error) {
      throw new Error(`Signed URL generation failed: ${error.message}`);
    }
    return data?.signedUrl || '';
  }

  async restoreRawFile(storageKey, sourcePath, mimeType = 'application/octet-stream') {
    await this.ensurePrivateBucket();
    const stat = await fs.promises.stat(sourcePath);
    const buffer = await fs.promises.readFile(sourcePath);
    const { error } = await this.client.storage.from(this.bucket).upload(storageKey, buffer, {
      contentType: mimeType,
      upsert: true
    });
    if (error) {
      throw new Error(`Supabase storage restore failed: ${error.message}`);
    }
    return { storageKey, size: stat.size };
  }

  async deleteFile(storageKey) {
    if (!storageKey) return;
    const { error } = await this.client.storage.from(this.bucket).remove([storageKey]);
    if (error && !/not found/i.test(error.message || '')) {
      throw new Error(`Supabase storage delete failed: ${error.message}`);
    }
  }
}
