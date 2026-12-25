import { getBrowserSupabaseClient } from './supabaseClient.js';
import { resolveApiUrl } from '../utils/format.js';
import { fetchCached, invalidateAfterMutation, peekCached } from './dataCache.js';

async function getSupabaseBearerHeader() {
  try {
    const supabase = getBrowserSupabaseClient();
    if (!supabase) return {};
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

function isRawFetchError(err) {
  return /failed to fetch|networkerror|load failed/i.test(err?.message || '');
}

async function request(path, options = {}) {
  const {
    method = 'GET',
    body,
    headers = {},
    isFormData = false,
    signal,
    cacheTtl = 0
  } = options;

  const fetchOnce = async () => {
    const authHeader = await getSupabaseBearerHeader();

    const fetchOptions = {
      method,
      credentials: 'include',
      signal,
      headers: {
        ...authHeader,
        ...headers
      }
    };

    if (body !== undefined) {
      if (isFormData) {
        fetchOptions.body = body;
      } else {
        fetchOptions.headers['Content-Type'] = 'application/json';
        fetchOptions.body = JSON.stringify(body);
      }
    }

    let response;
    try {
      response = await fetch(resolveApiUrl(path), fetchOptions);
    } catch (networkErr) {
      if (networkErr?.name === 'AbortError') throw networkErr;
      const err = new Error('Cannot reach the ArchitectERP server.');
      err.isNetworkError = true;
      throw err;
    }
    const contentType = response.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      const data = await response.json();
      if (!response.ok) {
        const error = new Error(data.error || 'Request failed');
        error.status = response.status;
        error.details = data.details;
        throw error;
      }
      return data;
    }

    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response;
  };

  // Keep retrying for up to 90 seconds so a cold Render backend can finish waking up.
  const runFetch = async () => {
    const retryableStatuses = new Set([502, 503, 504, 520, 521, 522, 524]);
    const deadline = Date.now() + 90000;
    let lastError = null;
    let attempt = 0;
    for (;;) {
      try {
        return await fetchOnce();
      } catch (err) {
        lastError = err;
        const retryable =
          err?.isNetworkError ||
          isRawFetchError(err) ||
          (err?.status && retryableStatuses.has(err.status));
        const remaining = deadline - Date.now();
        if (!retryable || remaining <= 0) {
          break;
        }
        attempt += 1;
        const wait = Math.min(2000 + 1000 * (attempt - 1), 6000, remaining);
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
    if (
      lastError?.isNetworkError ||
      isRawFetchError(lastError) ||
      retryableStatuses.has(lastError?.status)
    ) {
      throw new Error(
        'The server is starting up. Please wait about a minute and try again.'
      );
    }
    throw lastError;
  };

  let result;
  if (method === 'GET' && cacheTtl > 0 && !signal) {
    result = await fetchCached(`${method} ${path}`, runFetch, cacheTtl);
  } else {
    result = await runFetch();
  }

  if (method !== 'GET') {
    invalidateAfterMutation(path);
  }

  return result;
}

function uploadWithProgress(path, method, formData, onProgress, onCancelReady) {
  return new Promise((resolve, reject) => {
    getSupabaseBearerHeader().then((authHeader) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, resolveApiUrl(path), true);
      xhr.withCredentials = true;
      if (authHeader.Authorization) {
        xhr.setRequestHeader('Authorization', authHeader.Authorization);
      }
      onCancelReady?.(() => xhr.abort());

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        const pct = Math.min(Math.round((event.loaded / event.total) * 100), 100);
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      let data = {};
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        invalidateAfterMutation(path);
        resolve(data);
      } else {
        const err = new Error(data.error || `Upload failed (HTTP ${xhr.status})`);
        err.status = xhr.status;
        reject(err);
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading files. Please try again.'));
    };

    xhr.onabort = () => {
      const err = new Error('Upload cancelled.');
      err.isCancelled = true;
      reject(err);
    };

    xhr.send(formData);
    });
  });
}

function toQuery(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      searchParams.set(key, String(value).trim());
    }
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

function extractDownloadFilename(response, fallbackFilename = 'download') {
  const disposition = response.headers.get('content-disposition') || '';
  const utfMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1].trim().replace(/^"|"$/g, ''));
    } catch {
      return utfMatch[1].trim();
    }
  }
  const plainMatch = disposition.match(/filename="?([^";]+)"?/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return fallbackFilename || 'download';
}

const blobUrlCache = new Map();

// Loads private file content with the login token and returns a local blob URL.
// This makes images work even when the browser blocks cross-site cookies.
export function getCachedBlobUrl(urlOrPath, version = '') {
  const resolved = resolveApiUrl(urlOrPath);
  const key = `${resolved}::${version}`;
  if (blobUrlCache.has(key)) return blobUrlCache.get(key);
  const promise = fetchAuthenticatedBlob(resolved)
    .then(({ blob }) => URL.createObjectURL(blob))
    .catch((err) => {
      blobUrlCache.delete(key);
      throw err;
    });
  blobUrlCache.set(key, promise);
  return promise;
}

async function fetchAuthenticatedBlob(urlOrPath) {
  const authHeader = await getSupabaseBearerHeader();
  const response = await fetch(resolveApiUrl(urlOrPath), {
    credentials: 'include',
    headers: { ...authHeader }
  });
  if (!response.ok) {
    let msg = `Download failed (HTTP ${response.status})`;
    try {
      const ct = response.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const data = await response.json();
        if (data?.error) msg = data.error;
      }
    } catch {
      // ignore
    }
    const err = new Error(msg);
    err.status = response.status;
    throw err;
  }
  const blob = await response.blob();
  return { blob, response };
}

// Synchronous reads from the in-memory cache. Pages use these to paint the
// last known data on the first frame, so tab switches never flash a loader.
const apiPeek = {
  dashboard: () => peekCached('GET /dashboard/overview'),
  clients: (params = {}) => peekCached(`GET /clients${toQuery(params)}`),
  client: (id) => peekCached(`GET /clients/${id}`),
  projects: (params = {}) => peekCached(`GET /projects${toQuery(params)}`),
  project: (id) => peekCached(`GET /projects/${id}`),
  gallery: (params = {}) => peekCached(`GET /files/gallery${toQuery(params)}`),
  plansDesigns: (params = {}) => peekCached(`GET /files/plans-designs${toQuery(params)}`),
  storageStatus: () => peekCached('GET /files/storage-status'),
  suggestionCategories: () => peekCached('GET /suggestions/categories'),
  suggestions: (params = {}) => peekCached(`GET /suggestions${toQuery(params)}`),
  payments: (params = {}) => peekCached(`GET /payments${toQuery(params)}`),
  reminders: () => peekCached('GET /reminders'),
  calendar: () => peekCached('GET /milestones/calendar'),
  recycleBin: (params = {}) => peekCached(`GET /recycle-bin${toQuery(params)}`),
  storage: (params = {}) => peekCached(`GET /storage/overview${toQuery(params)}`),
  reports: () => peekCached('GET /reports/overview'),
  settings: () => peekCached('GET /settings'),
  notifications: () => peekCached('GET /reminders/notifications')
};

export const api = {
  peek: apiPeek,
  auth: {
    config: () => request('/auth/config'),
    login: (payload) => request('/auth/login', { method: 'POST', body: payload }),
    registerFirm: (payload) => request('/auth/register-firm', { method: 'POST', body: payload }),
    forgotPassword: (payload) => request('/auth/forgot-password', { method: 'POST', body: payload }),
    resetPassword: (payload) => request('/auth/reset-password', { method: 'POST', body: payload }),
    verifyEmail: (payload) => request('/auth/verify-email', { method: 'POST', body: payload }),
    resendVerification: (payload) =>
      request('/auth/resend-verification', { method: 'POST', body: payload }),
    logout: () => request('/auth/logout', { method: 'POST' }),
    me: () => request('/auth/me'),
    // Note: auth endpoints are never cached.
    updateProfile: (payload) => request('/auth/profile', { method: 'PATCH', body: payload }),
    changePassword: (payload) => request('/auth/password', { method: 'PATCH', body: payload })
  },
  dashboard: {
    overview: (signal) => request('/dashboard/overview', { cacheTtl: 15000, signal }),
    search: (q, signal) => request(`/dashboard/search${toQuery({ q })}`, { signal })
  },
  clients: {
    list: (params, signal) => request(`/clients${toQuery(params)}`, { cacheTtl: 30000, signal }),
    get: (id, signal) => request(`/clients/${id}`, { cacheTtl: 15000, signal }),
    create: (payload) => request('/clients', { method: 'POST', body: payload }),
    update: (id, payload) => request(`/clients/${id}`, { method: 'PATCH', body: payload }),
    deleteImpact: (id) => request(`/clients/${id}/delete-impact`),
    remove: (id) => request(`/clients/${id}`, { method: 'DELETE' })
  },
  projects: {
    list: (params, signal) => request(`/projects${toQuery(params)}`, { cacheTtl: 30000, signal }),
    get: (id, signal) => request(`/projects/${id}`, { cacheTtl: 15000, signal }),
    create: (payload) => request('/projects', { method: 'POST', body: payload }),
    update: (id, payload) => request(`/projects/${id}`, { method: 'PATCH', body: payload }),
    deleteImpact: (id) => request(`/projects/${id}/delete-impact`),
    remove: (id) => request(`/projects/${id}`, { method: 'DELETE' }),
    listFolders: (projectId) => request(`/projects/${projectId}/folders`, { cacheTtl: 30000 }),
    createFolder: (projectId, name) =>
      request(`/projects/${projectId}/folders`, { method: 'POST', body: { name } }),
    renameFolder: (projectId, folderId, name) =>
      request(`/projects/${projectId}/folders/${folderId}`, { method: 'PATCH', body: { name } }),
    deleteFolder: (projectId, folderId) =>
      request(`/projects/${projectId}/folders/${folderId}`, { method: 'DELETE' }),
    listFiles: (projectId, params, signal) =>
      request(`/projects/${projectId}/files${toQuery(params)}`, { signal, cacheTtl: signal ? 0 : 15000 }),
    uploadFiles: (projectId, folderId, formData, onProgress, onCancelReady) =>
      uploadWithProgress(
        `/projects/${projectId}/folders/${folderId}/files`,
        'POST',
        formData,
        onProgress,
        onCancelReady
      ),
    createMilestone: (projectId, payload) =>
      request(`/projects/${projectId}/milestones`, { method: 'POST', body: payload }),
    presentationCandidates: (projectId) => request(`/projects/${projectId}/presentation-candidates`),
    listPresentations: (projectId) => request(`/projects/${projectId}/presentations`),
    createPresentation: (projectId, payload) =>
      request(`/projects/${projectId}/presentations`, { method: 'POST', body: payload }),
    deletePresentation: (projectId, presId) =>
      request(`/projects/${projectId}/presentations/${presId}`, { method: 'DELETE' }),
    generateReportPdf: async (projectId, options = {}) => {
      const authHeader = await getSupabaseBearerHeader();
      const response = await fetch(resolveApiUrl(`/projects/${projectId}/report-pdf`), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...authHeader },
        body: JSON.stringify(options)
      });
      if (!response.ok) {
        let msg = `PDF export failed (HTTP ${response.status})`;
        try {
          const data = await response.json();
          if (data?.error) msg = data.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      return response.blob();
    },
    listSuggestions: (projectId) => request(`/projects/${projectId}/suggestions`),
    updateSuggestionLink: (projectId, linkId, payload) =>
      request(`/projects/${projectId}/suggestions/${linkId}`, { method: 'PATCH', body: payload }),
    unlinkSuggestion: (projectId, linkId) =>
      request(`/projects/${projectId}/suggestions/${linkId}`, { method: 'DELETE' })
  },
  files: {
    storageStatus: () => request('/files/storage-status', { cacheTtl: 60000 }),
    signedUrl: (id) => request(`/files/${id}/signed-url`),
    downloadContent: async (urlOrPath, fallbackFilename = 'download') => {
      const { blob, response } = await fetchAuthenticatedBlob(urlOrPath);
      const filename = extractDownloadFilename(response, fallbackFilename);
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    },
    openAuthenticatedBlob: async (urlOrPath) => {
      const { blob } = await fetchAuthenticatedBlob(urlOrPath);
      const blobUrl = URL.createObjectURL(blob);
      const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
      if (!win) {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.target = '_blank';
        a.rel = 'noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    },
    gallery: (params, signal) =>
      request(`/files/gallery${toQuery(params)}`, { cacheTtl: 20000, signal }),
    uploadGallery: (formData, onProgress, onCancelReady) =>
      uploadWithProgress('/files/gallery/upload', 'POST', formData, onProgress, onCancelReady),
    plansDesigns: (params, signal) =>
      request(`/files/plans-designs${toQuery(params)}`, { cacheTtl: 20000, signal }),
    update: (id, payload) => request(`/files/${id}`, { method: 'PATCH', body: payload }),
    remove: (id) => request(`/files/${id}`, { method: 'DELETE' }),
    listRevisions: (id) => request(`/files/${id}/revisions`),
    uploadRevision: (id, formData, onProgress, onCancelReady) =>
      uploadWithProgress(`/files/${id}/revisions`, 'POST', formData, onProgress, onCancelReady),
    restoreRevision: (id, revId) =>
      request(`/files/${id}/revisions/${revId}/restore`, { method: 'POST' }),
    toggleApproveRevision: (id, revId, isApproved) =>
      request(`/files/${id}/revisions/${revId}/approve`, {
        method: 'PATCH',
        body: { is_approved: isApproved }
      })
  },
  recycleBin: {
    list: (params, signal) => request(`/recycle-bin${toQuery(params)}`, { cacheTtl: 15000, signal }),
    restore: (id, targetFolderId = null) =>
      request(`/recycle-bin/${id}/restore`, {
        method: 'POST',
        body: targetFolderId ? { target_folder_id: targetFolderId } : {}
      }),
    restoreBulk: (fileIds, targetFolderId = null) =>
      request('/recycle-bin/restore-bulk', {
        method: 'POST',
        body: { file_ids: fileIds, ...(targetFolderId ? { target_folder_id: targetFolderId } : {}) }
      }),
    permanentDelete: (id) => request(`/recycle-bin/${id}`, { method: 'DELETE' }),
    restoreClient: (id) => request(`/recycle-bin/clients/${id}/restore`, { method: 'POST' }),
    permanentDeleteClient: (id) => request(`/recycle-bin/clients/${id}`, { method: 'DELETE' }),
    restoreProject: (id) => request(`/recycle-bin/projects/${id}/restore`, { method: 'POST' }),
    permanentDeleteProject: (id) => request(`/recycle-bin/projects/${id}`, { method: 'DELETE' }),
    restoreRecord: (id) => request(`/recycle-bin/records/${id}/restore`, { method: 'POST' }),
    permanentDeleteRecord: (id) => request(`/recycle-bin/records/${id}`, { method: 'DELETE' }),
    empty: () => request('/recycle-bin', { method: 'DELETE' })
  },
  storage: {
    overview: (params, signal) => request(`/storage/overview${toQuery(params)}`, { cacheTtl: 20000, signal }),
    createBackup: (payload) => request('/storage/backups', { method: 'POST', body: payload }),
    restoreBackup: (id) => request(`/storage/backups/${id}/restore`, { method: 'POST' }),
    deleteBackup: (id) => request(`/storage/backups/${id}`, { method: 'DELETE' }),
    downloadBackup: async (id) => {
      const authHeader = await getSupabaseBearerHeader();
      const response = await fetch(resolveApiUrl(`/storage/backups/${id}/download`), {
        credentials: 'include',
        headers: { ...authHeader }
      });
      if (!response.ok) throw new Error(`Backup download failed (HTTP ${response.status})`);
      return response.blob();
    }
  },
  reminders: {
    list: (params) => request(`/reminders${toQuery(params)}`, { cacheTtl: 15000 }),
    create: (payload) => request('/reminders', { method: 'POST', body: payload }),
    update: (id, payload) => request(`/reminders/${id}`, { method: 'PATCH', body: payload }),
    remove: (id) => request(`/reminders/${id}`, { method: 'DELETE' }),
    notifications: () => request('/reminders/notifications', { cacheTtl: 20000 }),
    markNotificationRead: (id) =>
      request(`/reminders/notifications/${id}/read`, { method: 'PATCH' }),
    markAllNotificationsRead: () =>
      request('/reminders/notifications/read-all', { method: 'POST' })
  },
  suggestions: {
    categories: () => request('/suggestions/categories', { cacheTtl: 60000 }),
    createCategory: (name) => request('/suggestions/categories', { method: 'POST', body: { name } }),
    list: (params, signal) => request(`/suggestions${toQuery(params)}`, { cacheTtl: 20000, signal }),
    create: (formData, onProgress, onCancelReady) =>
      uploadWithProgress('/suggestions', 'POST', formData, onProgress, onCancelReady),
    update: (id, formData, onProgress, onCancelReady) =>
      uploadWithProgress(`/suggestions/${id}`, 'PATCH', formData, onProgress, onCancelReady),
    remove: (id) => request(`/suggestions/${id}`, { method: 'DELETE' }),
    removeImage: (id, imageId) =>
      request(`/suggestions/${id}/images/${imageId}`, { method: 'DELETE' }),
    assign: (id, payload) => request(`/suggestions/${id}/assign`, { method: 'POST', body: payload })
  },
  payments: {
    list: (params, signal) => request(`/payments${toQuery(params)}`, { cacheTtl: 10000, signal }),
    create: (formData) =>
      request('/payments', { method: 'POST', body: formData, isFormData: true }),
    update: (id, payload) => request(`/payments/${id}`, { method: 'PATCH', body: payload }),
    remove: (id) => request(`/payments/${id}`, { method: 'DELETE' })
  },
  milestones: {
    calendar: () => request('/milestones/calendar', { cacheTtl: 20000 }),
    update: (id, payload) => request(`/milestones/${id}`, { method: 'PATCH', body: payload }),
    remove: (id) => request(`/milestones/${id}`, { method: 'DELETE' })
  },
  reports: {
    overview: (signal) => request('/reports/overview', { cacheTtl: 15000, signal }),
    exportCsvUrl: resolveApiUrl('/reports/export'),
    downloadCsv: async () => {
      const authHeader = await getSupabaseBearerHeader();
      const response = await fetch(resolveApiUrl('/reports/export'), {
        credentials: 'include',
        headers: { ...authHeader }
      });
      if (!response.ok) throw new Error(`CSV export failed (HTTP ${response.status})`);
      return response.blob();
    }
  },
  settings: {
    overview: () => request('/settings', { cacheTtl: 30000 }),
    updateStudio: (payload) => request('/settings/studio', { method: 'PATCH', body: payload }),
    addTeamMember: (payload) => request('/settings/team', { method: 'POST', body: payload }),
    updateTeamRole: (id, role) =>
      request(`/settings/team/${id}/role`, { method: 'PATCH', body: { role } }),
    toggleTeamMember: (id) => request(`/settings/team/${id}/toggle`, { method: 'PATCH' }),
    resendInvite: (id) => request(`/settings/team/${id}/resend-invite`, { method: 'POST' })
  }
};
