export function formatCurrency(amount, symbol = '₹') {
  const num = Number(amount || 0);
  const formatted = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0
  }).format(Math.round(num));
  return `${symbol}${formatted}`;
}

export function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function toInputDate(value) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

export function formatFileSize(bytes) {
  const num = Number(bytes || 0);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function calculateProjectDuration(startDate, endDate) {
  if (!startDate || !endDate) return '—';
  const s = new Date(startDate);
  const e = new Date(endDate);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return '—';
  const diffDays = Math.max(Math.round((e - s) / (1000 * 60 * 60 * 24)), 0);
  if (diffDays >= 60) {
    const months = Math.round(diffDays / 30);
    return `${months} months (${diffDays}d)`;
  }
  return `${diffDays} days`;
}

export function daysUntil(dateStr) {
  if (!dateStr) return null;
  const target = new Date(String(dateStr).slice(0, 10));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').trim().replace(/\/+$/, '');
const API_ORIGIN = /^https?:\/\//i.test(RAW_API_BASE)
  ? RAW_API_BASE.replace(/\/api$/i, '')
  : '';

export function resolveApiUrl(apiPath = '') {
  if (!apiPath) return '';
  if (/^https?:\/\//i.test(apiPath) || apiPath.startsWith('blob:') || apiPath.startsWith('data:')) {
    return apiPath;
  }
  const normalized = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (normalized.startsWith('/api/')) {
    return `${API_ORIGIN}${normalized}`;
  }
  return `${RAW_API_BASE}${normalized}`;
}

export function getFileContentUrl(fileOrId, download = false) {
  if (!fileOrId) return '';
  const baseUrl =
    typeof fileOrId === 'object'
      ? fileOrId.file_url || (fileOrId.id ? `/api/files/${fileOrId.id}/content` : '')
      : `/api/files/${fileOrId}/content`;
  if (!baseUrl) return '';
  return resolveApiUrl(`${baseUrl}${download ? '?download=1' : ''}`);
}

export function getSuggestionImageUrl(imageId, download = false) {
  if (!imageId) return '';
  return resolveApiUrl(`/api/suggestions/images/${imageId}/content${download ? '?download=1' : ''}`);
}
