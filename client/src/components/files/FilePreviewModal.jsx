import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Film,
  History,
  Image as ImageIcon,
  Pencil,
  Plus,
  Star,
  Tag,
  Trash2,
  X
} from 'lucide-react';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';
import { ConfirmModal } from '../common/ConfirmModal.jsx';
import { DesignRevisionsModal } from './DesignRevisionsModal.jsx';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { DRAWING_TYPES } from '../../utils/constants.js';
import { formatDateTime, formatFileSize, getFileContentUrl } from '../../utils/format.js';
import { useAuthBlobUrl } from '../common/AuthImage.jsx';

const SUGGESTED_IMAGE_TAGS = [
  'Modern Kitchen',
  'Luxury Bedroom',
  'False Ceiling',
  'Marble Flooring',
  'Wooden Furniture',
  'Warm Lighting',
  'Minimalist Design'
];

export function FilePreviewModal({
  file,
  files = [],
  onSelectFile,
  onClose,
  onUpdated,
  onDeleted
}) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [drawingTypeInput, setDrawingTypeInput] = useState('');
  const [tagsList, setTagsList] = useState([]);
  const [newTagInput, setNewTagInput] = useState('');
  const [isFavorite, setIsFavorite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    if (file) {
      setNameInput(file.original_name || '');
      setDescInput(file.description || '');
      setDrawingTypeInput(file.drawing_type || '');
      setTagsList(Array.isArray(file.tags) ? file.tags : []);
      setIsFavorite(Boolean(file.is_favorite));
      setNewTagInput('');
      setEditing(false);
      setDrawerOpen(false);
      setConfirmDeleteOpen(false);
    }
  }, [file]);

  const currentIndex = file && files.length ? files.findIndex((f) => f.id === file.id) : -1;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < files.length - 1;

  useEffect(() => {
    if (!file || revisionsOpen || confirmDeleteOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && hasPrev && onSelectFile) onSelectFile(files[currentIndex - 1]);
      if (e.key === 'ArrowRight' && hasNext && onSelectFile) onSelectFile(files[currentIndex + 1]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [file, revisionsOpen, confirmDeleteOpen, hasPrev, hasNext, currentIndex, files, onSelectFile, onClose]);

  const contentUrl = getFileContentUrl(file, false);
  const downloadUrl = getFileContentUrl(file, true);
  const mediaUrl = useAuthBlobUrl(
    file && file.file_kind !== 'document' ? contentUrl : '',
    file?.active_revision_id || file?.current_version || ''
  );

  if (!file) return null;

  const addTag = (rawTag) => {
    const clean = String(rawTag || '').trim();
    if (!clean || tagsList.includes(clean)) return;
    setTagsList((prev) => [...prev, clean].slice(0, 25));
    setNewTagInput('');
  };

  const removeTag = (tagToRemove) => {
    setTagsList((prev) => prev.filter((t) => t !== tagToRemove));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!nameInput.trim()) {
      toast.error('File name cannot be empty.');
      return;
    }
    setSaving(true);
    try {
      const res = await api.files.update(file.id, {
        original_name: nameInput.trim(),
        description: descInput.trim(),
        drawing_type: drawingTypeInput,
        tags: tagsList,
        is_favorite: isFavorite
      });
      toast.success('File details and tags updated.');
      setEditing(false);
      onUpdated?.({ ...file, ...res.file });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickFavorite = async () => {
    const next = !isFavorite;
    setIsFavorite(next);
    try {
      const res = await api.files.update(file.id, { is_favorite: next });
      toast.success(next ? 'Marked as favorite.' : 'Removed from favorites.');
      onUpdated?.({ ...file, ...res.file });
    } catch (err) {
      setIsFavorite(!next);
      toast.error(err.message);
    }
  };

  const handleSetCover = async () => {
    setSaving(true);
    try {
      await api.files.update(file.id, { set_as_cover: true });
      toast.success('Project cover image updated.');
      onUpdated?.(file, { coverUpdated: true });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await api.files.downloadContent(downloadUrl, file.original_name);
    } catch (err) {
      toast.error(err.message || 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const handleOpenPdfTab = async () => {
    try {
      await api.files.openAuthenticatedBlob(contentUrl);
    } catch (err) {
      toast.error(err.message || 'Unable to open PDF.');
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await api.files.remove(file.id);
      toast.success('Moved file to Recycle Bin.');
      setConfirmDeleteOpen(false);
      onDeleted?.(file.id);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="lightbox-backdrop no-print" onClick={onClose}>
      {/* Top Toolbar */}
      <div
        className="file-preview-toolbar d-flex align-items-center justify-content-between px-4 py-3 border-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="d-flex align-items-center gap-2">
            <span className="fw-semibold text-white text-truncate">{file.original_name}</span>
            {file.drawing_type && (
              <span className="status-pill status-progress">{file.drawing_type}</span>
            )}
          </div>
          <div className="text-soft small text-truncate">
            {file.client_name ? `${file.client_name} · ` : ''}
            {file.project_name ? `${file.project_name} · ` : ''}
            {file.folder_name || ''} · {formatFileSize(file.file_size)}
          </div>
        </div>

        <div className="d-flex align-items-center gap-2 flex-shrink-0">
          <button
            type="button"
            className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
            onClick={() => setRevisionsOpen(true)}
            title="View & upload design version history"
          >
            <History size={14} />
            <span className="d-none d-md-inline">
              Versions ({file.revision_count || 1})
            </span>
          </button>
          {file.file_kind === 'image' && (
            <>
              <button
                type="button"
                className={`btn btn-sm d-inline-flex align-items-center gap-1 ${
                  isFavorite ? 'btn-gold' : 'btn-graphite'
                }`}
                onClick={handleQuickFavorite}
                title="Toggle Favorite"
              >
                <Star size={14} fill={isFavorite ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                className="btn btn-graphite btn-sm d-none d-md-inline-flex align-items-center gap-1"
                onClick={handleSetCover}
                disabled={saving}
                title="Set as Project Cover Thumbnail"
              >
                <ImageIcon size={14} className="text-gold" />
                Set Cover
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-graphite btn-sm d-inline-flex align-items-center gap-1"
            onClick={() => {
              if (drawerOpen) {
                setDrawerOpen(false);
              } else {
                setEditing(false);
                setDrawerOpen(true);
              }
            }}
            title="Show or hide file details"
          >
            <Pencil size={14} />
            <span className="d-none d-sm-inline">{drawerOpen ? 'Hide Details' : 'Edit & Tags'}</span>
          </button>
          <button
            type="button"
            className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
            onClick={handleDownload}
            disabled={downloading}
          >
            {downloading ? <ButtonSpinner size={13} /> : <Download size={14} />}
            <span className="d-none d-sm-inline">{downloading ? 'Downloading...' : 'Download'}</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost-danger btn-sm d-inline-flex align-items-center"
            onClick={() => setConfirmDeleteOpen(true)}
            disabled={deleting}
            title="Delete file"
          >
            <Trash2 size={14} />
          </button>
          <button
            type="button"
            className="btn btn-graphite btn-sm p-2"
            onClick={onClose}
            aria-label="Close preview"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div
        className="flex-grow-1 d-flex flex-column flex-lg-row overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Media Viewport */}
        <div className="flex-grow-1 position-relative d-flex align-items-center justify-content-center p-3 p-md-4 overflow-auto">
          {hasPrev && onSelectFile && (
            <button
              type="button"
              className="btn btn-graphite position-absolute start-0 ms-3 top-50 translate-middle-y rounded-circle p-2"
              style={{ zIndex: 5 }}
              onClick={() => onSelectFile(files[currentIndex - 1])}
              aria-label="Previous file"
            >
              <ChevronLeft size={20} />
            </button>
          )}

          {file.file_kind === 'image' && (
            <img
              src={mediaUrl || contentUrl}
              alt={file.original_name}
              style={{
                maxWidth: '100%',
                maxHeight: '78vh',
                objectFit: 'contain',
                borderRadius: 12,
                border: '1px solid rgba(201, 164, 92, 0.55)',
                boxShadow: '0 20px 60px rgba(0,0,0,0.65)'
              }}
            />
          )}

          {file.file_kind === 'pdf' && (
            <div className="w-100 h-100 d-flex flex-column" style={{ minHeight: '72vh' }}>
              <iframe
                title={file.original_name}
                src={mediaUrl || contentUrl}
                className="w-100 flex-grow-1 rounded-3 border"
                style={{ borderColor: 'rgba(150,120,75,0.25)', background: '#ffffff' }}
              />
              <div className="text-center mt-2">
                <button
                  type="button"
                  onClick={handleOpenPdfTab}
                  className="btn btn-link btn-sm p-0 small text-gold text-decoration-none d-inline-flex align-items-center gap-1"
                >
                  Open PDF in new browser tab <ExternalLink size={13} />
                </button>
              </div>
            </div>
          )}

          {file.file_kind === 'video' && (
            <video
              controls
              src={mediaUrl || contentUrl}
              style={{ maxWidth: '100%', maxHeight: '76vh', borderRadius: 12 }}
            />
          )}

          {file.file_kind === 'document' && (
            <div className="lux-card p-5 text-center" style={{ maxWidth: 460 }}>
              <FileSpreadsheet size={44} className="text-gold mb-3" />
              <h5 className="mb-1">{file.original_name}</h5>
              <p className="text-soft small mb-4">
                {file.mime_type} · {formatFileSize(file.file_size)}
              </p>
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                className="btn btn-gold d-inline-flex align-items-center gap-2"
              >
                {downloading ? <ButtonSpinner size={15} /> : <Download size={16} />}
                {downloading ? 'Downloading...' : 'Download File to View'}
              </button>
            </div>
          )}

          {hasNext && onSelectFile && (
            <button
              type="button"
              className="btn btn-graphite position-absolute end-0 me-3 top-50 translate-middle-y rounded-circle p-2"
              style={{ zIndex: 5 }}
              onClick={() => onSelectFile(files[currentIndex + 1])}
              aria-label="Next file"
            >
              <ChevronRight size={20} />
            </button>
          )}
        </div>

        {/* Metadata / Edit Drawer */}
        {drawerOpen && (
        <div
          className="file-preview-drawer border-start p-4 overflow-auto"
          style={{
            width: '100%',
            maxWidth: 340
          }}
        >
          {editing ? (
            <form onSubmit={handleSave} className="d-flex flex-column gap-3">
              <h6 className="fw-semibold mb-1 text-gold">Edit File Metadata</h6>
              <div>
                <label className="form-label">File Name</label>
                <input
                  type="text"
                  className="form-control"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="form-label">Drawing / Design Tag</label>
                <select
                  className="form-select"
                  value={drawingTypeInput}
                  onChange={(e) => setDrawingTypeInput(e.target.value)}
                >
                  <option value="">None / General File</option>
                  {DRAWING_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="form-label">Description &amp; Notes</label>
                <textarea
                  className="form-control"
                  rows={3}
                  value={descInput}
                  onChange={(e) => setDescInput(e.target.value)}
                  placeholder="Revision notes, scale, room specification..."
                />
              </div>
              <div>
                <label className="form-label">Image Tags ({tagsList.length})</label>
                <div className="d-flex gap-1 mb-2">
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addTag(newTagInput);
                      }
                    }}
                    placeholder="Add tag (e.g. Warm Lighting)..."
                  />
                  <button
                    type="button"
                    className="btn btn-gold-outline btn-sm px-2"
                    onClick={() => addTag(newTagInput)}
                  >
                    <Plus size={13} />
                  </button>
                </div>
                {tagsList.length > 0 && (
                  <div className="d-flex flex-wrap gap-1 mb-2">
                    {tagsList.map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0 rounded-2 small d-inline-flex align-items-center gap-1"
                        style={{
                          background: 'rgba(216,184,117,0.14)',
                          border: '1px solid rgba(201,164,92,0.45)',
                          color: '#2b2620',
                          fontSize: 11
                        }}
                      >
                        {tag}
                        <button
                          type="button"
                          className="btn btn-sm p-0 border-0 text-soft"
                          onClick={() => removeTag(tag)}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="d-flex flex-wrap gap-1">
                  {SUGGESTED_IMAGE_TAGS.filter((t) => !tagsList.includes(t))
                    .slice(0, 5)
                    .map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="btn btn-graphite btn-sm py-0 px-2"
                        style={{ fontSize: 10.5 }}
                        onClick={() => addTag(preset)}
                      >
                        + {preset}
                      </button>
                    ))}
                </div>
              </div>
              <div className="d-flex gap-2 mt-1">
                <button
                  type="button"
                  className="btn btn-graphite flex-grow-1"
                  onClick={() => setEditing(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-gold flex-grow-1 d-inline-flex align-items-center justify-content-center gap-2"
                  disabled={saving}
                >
                  {saving && <ButtonSpinner size={14} />}
                  <span>{saving ? 'Saving...' : 'Save'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="d-flex flex-column gap-3">
              <div className="d-flex align-items-center gap-2 text-gold small fw-semibold text-uppercase">
                {file.file_kind === 'image' && <ImageIcon size={15} />}
                {file.file_kind === 'pdf' && <FileText size={15} />}
                {file.file_kind === 'video' && <Film size={15} />}
                {file.file_kind === 'document' && <FileSpreadsheet size={15} />}
                <span>File Specification (v{file.current_version || 1})</span>
              </div>

              <div>
                <div className="text-muted-custom small">Description</div>
                <div className="small text-white mt-1">
                  {file.description || 'No description added yet.'}
                </div>
              </div>

              <div>
                <div className="d-flex justify-content-between align-items-center">
                  <span className="text-muted-custom small d-inline-flex align-items-center gap-1">
                    <Tag size={12} className="text-gold" /> Tags
                  </span>
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-gold text-decoration-none"
                    style={{ fontSize: 11 }}
                    onClick={() => setEditing(true)}
                  >
                    Manage Tags
                  </button>
                </div>
                {tagsList.length > 0 ? (
                  <div className="d-flex flex-wrap gap-1 mt-1">
                    {tagsList.map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0 rounded-2"
                        style={{
                          background: 'rgba(216,184,117,0.12)',
                          border: '1px solid rgba(140,107,61,0.4)',
                          color: '#6b6257',
                          fontSize: 11
                        }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="small text-soft mt-1">No tags assigned.</div>
                )}
              </div>

              <hr style={{ borderColor: 'rgba(150,120,75,0.20)', margin: '4px 0' }} />

              <div className="d-flex flex-column gap-2 small">
                <div className="d-flex justify-content-between gap-2">
                  <span className="text-muted-custom">Client</span>
                  <span className="text-white text-end">{file.client_name || '—'}</span>
                </div>
                <div className="d-flex justify-content-between gap-2">
                  <span className="text-muted-custom">Project</span>
                  <span className="text-white text-end">{file.project_name || '—'}</span>
                </div>
                <div className="d-flex justify-content-between gap-2">
                  <span className="text-muted-custom">Folder</span>
                  <span className="text-gold text-end">{file.folder_name || '—'}</span>
                </div>
                <div className="d-flex justify-content-between gap-2">
                  <span className="text-muted-custom">Active Version</span>
                  <span className="text-white text-end">
                    v{file.current_version || 1} ({file.revision_count || 1} saved)
                  </span>
                </div>
                <div className="d-flex justify-content-between gap-2">
                  <span className="text-muted-custom">Uploaded</span>
                  <span className="text-white text-end">{formatDateTime(file.created_at)}</span>
                </div>
                <div className="d-flex justify-content-between gap-2">
                  <span className="text-muted-custom">File Size</span>
                  <span className="text-white tabular-nums">{formatFileSize(file.file_size)}</span>
                </div>
              </div>
            </div>
          )}
        </div>
        )}
      </div>

      <DesignRevisionsModal
        open={revisionsOpen}
        file={file}
        onClose={() => setRevisionsOpen(false)}
        onUpdated={() => onUpdated?.(file)}
      />

      <ConfirmModal
        open={confirmDeleteOpen}
        title="Move File to Recycle Bin"
        message={`Move "${file.original_name}" to Recycle Bin? You can restore it anytime from the Recycle Bin.`}
        confirmLabel="Move to Recycle Bin"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setConfirmDeleteOpen(false)}
      />
    </div>
  );
}
