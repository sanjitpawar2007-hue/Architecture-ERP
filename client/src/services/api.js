async function request(path, options = {}) {
  const { method = 'GET', body, headers = {}, isFormData = false, signal } = options;

  const fetchOptions = {
    method,
    credentials: 'include',
    signal,
    headers: {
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

  const response = await fetch(`/api${path}`, fetchOptions);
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
    throw new Error(`HTTP ${response.status}`);
  }
  return response;
}

function uploadWithProgress(path, method, formData, onProgress, onCancelReady) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `/api${path}`, true);
    xhr.withCredentials = true;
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

export const api = {
  auth: {
    login: (payload) => request('/auth/login', { method: 'POST', body: payload }),
    registerFirm: (payload) => request('/auth/register-firm', { method: 'POST', body: payload }),
    forgotPassword: (payload) => request('/auth/forgot-password', { method: 'POST', body: payload }),
    resetPassword: (payload) => request('/auth/reset-password', { method: 'POST', body: payload }),
    logout: () => request('/auth/logout', { method: 'POST' }),
    me: () => request('/auth/me'),
    updateProfile: (payload) => request('/auth/profile', { method: 'PATCH', body: payload }),
    changePassword: (payload) => request('/auth/password', { method: 'PATCH', body: payload })
  },
  dashboard: {
    overview: () => request('/dashboard/overview'),
    search: (q) => request(`/dashboard/search${toQuery({ q })}`)
  },
  clients: {
    list: (params) => request(`/clients${toQuery(params)}`),
    get: (id) => request(`/clients/${id}`),
    create: (payload) => request('/clients', { method: 'POST', body: payload }),
    update: (id, payload) => request(`/clients/${id}`, { method: 'PATCH', body: payload }),
    remove: (id) => request(`/clients/${id}`, { method: 'DELETE' })
  },
  projects: {
    list: (params) => request(`/projects${toQuery(params)}`),
    get: (id) => request(`/projects/${id}`),
    create: (payload) => request('/projects', { method: 'POST', body: payload }),
    update: (id, payload) => request(`/projects/${id}`, { method: 'PATCH', body: payload }),
    remove: (id) => request(`/projects/${id}`, { method: 'DELETE' }),
    listFolders: (projectId) => request(`/projects/${projectId}/folders`),
    createFolder: (projectId, name) =>
      request(`/projects/${projectId}/folders`, { method: 'POST', body: { name } }),
    renameFolder: (projectId, folderId, name) =>
      request(`/projects/${projectId}/folders/${folderId}`, { method: 'PATCH', body: { name } }),
    deleteFolder: (projectId, folderId) =>
      request(`/projects/${projectId}/folders/${folderId}`, { method: 'DELETE' }),
    listFiles: (projectId, params, signal) =>
      request(`/projects/${projectId}/files${toQuery(params)}`, { signal }),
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
      const response = await fetch(`/api/projects/${projectId}/report-pdf`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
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
    storageStatus: () => request('/files/storage-status'),
    gallery: (params) => request(`/files/gallery${toQuery(params)}`),
    uploadGallery: (formData, onProgress, onCancelReady) =>
      uploadWithProgress('/files/gallery/upload', 'POST', formData, onProgress, onCancelReady),
    plansDesigns: (params) => request(`/files/plans-designs${toQuery(params)}`),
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
    list: (params) => request(`/recycle-bin${toQuery(params)}`),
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
    empty: () => request('/recycle-bin', { method: 'DELETE' })
  },
  storage: {
    overview: (params) => request(`/storage/overview${toQuery(params)}`),
    createBackup: (payload) => request('/storage/backups', { method: 'POST', body: payload }),
    restoreBackup: (id) => request(`/storage/backups/${id}/restore`, { method: 'POST' }),
    deleteBackup: (id) => request(`/storage/backups/${id}`, { method: 'DELETE' })
  },
  reminders: {
    list: (params) => request(`/reminders${toQuery(params)}`),
    create: (payload) => request('/reminders', { method: 'POST', body: payload }),
    update: (id, payload) => request(`/reminders/${id}`, { method: 'PATCH', body: payload }),
    remove: (id) => request(`/reminders/${id}`, { method: 'DELETE' }),
    notifications: () => request('/reminders/notifications'),
    markNotificationRead: (id) =>
      request(`/reminders/notifications/${id}/read`, { method: 'PATCH' }),
    markAllNotificationsRead: () =>
      request('/reminders/notifications/read-all', { method: 'POST' })
  },
  suggestions: {
    categories: () => request('/suggestions/categories'),
    createCategory: (name) => request('/suggestions/categories', { method: 'POST', body: { name } }),
    list: (params) => request(`/suggestions${toQuery(params)}`),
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
    list: (params) => request(`/payments${toQuery(params)}`),
    create: (formData) =>
      request('/payments', { method: 'POST', body: formData, isFormData: true }),
    update: (id, payload) => request(`/payments/${id}`, { method: 'PATCH', body: payload }),
    remove: (id) => request(`/payments/${id}`, { method: 'DELETE' })
  },
  milestones: {
    calendar: () => request('/milestones/calendar'),
    update: (id, payload) => request(`/milestones/${id}`, { method: 'PATCH', body: payload }),
    remove: (id) => request(`/milestones/${id}`, { method: 'DELETE' })
  },
  reports: {
    overview: () => request('/reports/overview'),
    exportCsvUrl: '/api/reports/export'
  },
  settings: {
    overview: () => request('/settings'),
    updateStudio: (payload) => request('/settings/studio', { method: 'PATCH', body: payload }),
    addTeamMember: (payload) => request('/settings/team', { method: 'POST', body: payload }),
    toggleTeamMember: (id) => request(`/settings/team/${id}/toggle`, { method: 'PATCH' })
  }
};
