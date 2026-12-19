import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { sanitizeFilename } from '../../utils/formatters.js';

const DISK_SAFETY_BUFFER_BYTES = 64 * 1024 * 1024; // Reserve 64 MB minimum headroom

/**
 * Local persistent disk storage provider strictly isolated by:
 * <LOCAL_UPLOAD_DIR>/firms/<firmId>/projects/<projectId>/<folderId>/<uuid>-<safeName>
 */
export class LocalStorageProvider {
  constructor(baseDir = env.localUploadDir) {
    this.providerName = 'local';
    this.baseDir = path.resolve(baseDir);
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  resolveAbsolutePath(storageKey) {
    const normalized = path.normalize(storageKey).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.resolve(this.baseDir, normalized);
    const baseWithSep = this.baseDir.endsWith(path.sep)
      ? this.baseDir
      : `${this.baseDir}${path.sep}`;

    const isWindows = process.platform === 'win32';
    const cmpFull = isWindows ? fullPath.toLowerCase() : fullPath;
    const cmpBase = isWindows ? baseWithSep.toLowerCase() : baseWithSep;

    if (!cmpFull.startsWith(cmpBase)) {
      throw new Error('Invalid storage path traversal attempt');
    }
    return fullPath;
  }

  async checkCapacityAndPermissions(requiredBytes = 0) {
    await fs.promises.mkdir(this.baseDir, { recursive: true });
    try {
      await fs.promises.access(this.baseDir, fs.constants.R_OK | fs.constants.W_OK);
    } catch (err) {
      const permissionErr = new Error(
        `Upload storage directory (${this.baseDir}) is not writable by the server process.`
      );
      permissionErr.statusCode = 500;
      permissionErr.cause = err;
      throw permissionErr;
    }

    if (typeof fs.promises.statfs === 'function') {
      const stats = await fs.promises.statfs(this.baseDir);
      const freeBytes = Number(stats.bavail) * Number(stats.bsize);
      const usableBytes = Math.max(freeBytes - DISK_SAFETY_BUFFER_BYTES, 0);
      if (requiredBytes > 0 && requiredBytes > usableBytes) {
        const availMb = (usableBytes / (1024 * 1024)).toFixed(1);
        const reqMb = (requiredBytes / (1024 * 1024)).toFixed(1);
        const capErr = new Error(
          `Insufficient disk storage space for upload (required: ${reqMb} MB, available: ${availMb} MB).`
        );
        capErr.statusCode = 507;
        throw capErr;
      }
      return { writable: true, availableBytes: usableBytes };
    }

    return { writable: true, availableBytes: null };
  }

  async getHealthDetails() {
    try {
      const info = await this.checkCapacityAndPermissions(0);
      return {
        writable: info.writable,
        availableBytes: info.availableBytes,
        availableGb:
          info.availableBytes !== null
            ? Number((info.availableBytes / (1024 * 1024 * 1024)).toFixed(2))
            : null
      };
    } catch {
      return { writable: false, availableBytes: 0, availableGb: 0 };
    }
  }

  async saveFile({
    buffer,
    tempFilePath = '',
    fileSize = 0,
    originalName,
    firmId,
    projectId,
    folderId,
    scopeSegments = null
  }) {
    let expectedSize = Number(fileSize || buffer?.length || 0);
    if (tempFilePath && !expectedSize) {
      const stat = await fs.promises.stat(tempFilePath);
      expectedSize = stat.size;
    }

    await this.checkCapacityAndPermissions(expectedSize);

    const safeName = sanitizeFilename(originalName);
    const uniquePrefix = crypto.randomUUID();
    const segments = scopeSegments
      ? ['firms', String(firmId), ...scopeSegments.map(String), `${uniquePrefix}-${safeName}`]
      : [
          'firms',
          String(firmId),
          'projects',
          String(projectId),
          String(folderId),
          `${uniquePrefix}-${safeName}`
        ];
    const relativeKey = path.posix.join(...segments);
    const targetPath = this.resolveAbsolutePath(relativeKey);
    await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });

    if (tempFilePath) {
      await fs.promises.copyFile(tempFilePath, targetPath);
    } else if (Buffer.isBuffer(buffer)) {
      await fs.promises.writeFile(targetPath, buffer);
    } else {
      throw new Error('No file buffer or temp path provided to LocalStorageProvider.saveFile');
    }

    const writtenStat = await fs.promises.stat(targetPath);

    return {
      storageKey: relativeKey,
      storageProvider: this.providerName,
      storageUrl: `local://${relativeKey}`,
      storageMeta: { relativeKey },
      size: writtenStat.size
    };
  }

  async getFileStream(storageKey) {
    const targetPath = this.resolveAbsolutePath(storageKey);
    await fs.promises.access(targetPath, fs.constants.R_OK);
    const stat = await fs.promises.stat(targetPath);
    return {
      stream: fs.createReadStream(targetPath),
      size: stat.size
    };
  }

  async restoreRawFile(storageKey, sourcePath) {
    const targetPath = this.resolveAbsolutePath(storageKey);
    const stat = await fs.promises.stat(sourcePath);
    await this.checkCapacityAndPermissions(stat.size);
    await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.promises.copyFile(sourcePath, targetPath);
    return { storageKey, size: stat.size };
  }

  async deleteFile(storageKey) {
    if (!storageKey) return;
    try {
      const targetPath = this.resolveAbsolutePath(storageKey);
      await fs.promises.unlink(targetPath);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }

  async deleteProjectDirectory(firmId, projectId) {
    const projectDir = this.resolveAbsolutePath(
      path.posix.join('firms', String(firmId), 'projects', String(projectId))
    );
    await fs.promises.rm(projectDir, { recursive: true, force: true });
  }

  async deleteFolderDirectory(firmId, projectId, folderId) {
    const folderDir = this.resolveAbsolutePath(
      path.posix.join('firms', String(firmId), 'projects', String(projectId), String(folderId))
    );
    await fs.promises.rm(folderDir, { recursive: true, force: true });
  }
}
