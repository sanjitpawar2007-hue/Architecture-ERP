import { useEffect, useRef, useState } from 'react';
import { Lightbulb, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { getSuggestionImageUrl } from '../../utils/format.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';
import { UploadDropzone } from '../common/UploadDropzone.jsx';
import { AuthImage } from '../common/AuthImage.jsx';
import {
  createBatchId,
  DEFAULT_MAX_UPLOAD_BYTES,
  DEFAULT_MAX_UPLOAD_MB,
  MAX_BATCH_FILES,
  prepareQueuedFiles,
  revokeUploadItem,
  revokeUploadItems
} from '../../services/uploadService.js';

export function SuggestionFormModal({
  open,
  suggestion = null,
  categories = [],
  onClose,
  onSaved,
  onCategoryCreated
}) {
  const toast = useToast();
  const isEdit = Boolean(suggestion);
  const wasOpenRef = useRef(false);
  const queuedImagesRef = useRef([]);
  const batchIdRef = useRef(createBatchId('sug'));
  const abortUploadRef = useRef(null);

  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [existingImages, setExistingImages] = useState([]);
  const [removedImageIds, setRemovedImageIds] = useState([]);
  const [queuedImages, setQueuedImages] = useState([]);
  const [uploadError, setUploadError] = useState('');

  const [newCatOpen, setNewCatOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [addingCat, setAddingCat] = useState(false);

  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [storageStatus, setStorageStatus] = useState(null);

  queuedImagesRef.current = queuedImages;

  const maxUploadBytes = storageStatus?.maxUploadSizeBytes || DEFAULT_MAX_UPLOAD_BYTES;
  const maxUploadMb = storageStatus?.maxUploadSizeMb || DEFAULT_MAX_UPLOAD_MB;
  const maxBatchFiles = storageStatus?.maxBatchFiles || MAX_BATCH_FILES;

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        revokeUploadItems(queuedImagesRef.current);
        setQueuedImages([]);
      }
      return;
    }

    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    revokeUploadItems(queuedImagesRef.current);
    batchIdRef.current = createBatchId('sug');
    abortUploadRef.current = null;
    setQueuedImages([]);
    setRemovedImageIds([]);
    setProgress(0);
    setUploadError('');
    setNewCatOpen(false);
    setNewCatName('');
    api.files
      .storageStatus()
      .then((res) => setStorageStatus(res))
      .catch(() => {});

    if (suggestion) {
      setTitle(suggestion.title || '');
      setCategoryId(suggestion.category_id || categories[0]?.id || '');
      setDescription(suggestion.description || '');
      setTagsText(Array.isArray(suggestion.tags) ? suggestion.tags.join(', ') : '');
      setExistingImages(suggestion.images || []);
    } else {
      setTitle('');
      setCategoryId(categories[0]?.id || '');
      setDescription('');
      setTagsText('');
      setExistingImages([]);
    }
  }, [open, suggestion, categories]);

  // Clean up blob preview URLs ONLY on unmount (never mid-edit when queuedImages changes!)
  useEffect(() => {
    return () => {
      revokeUploadItems(queuedImagesRef.current);
    };
  }, []);

  if (!open) return null;

  const handleSelectImages = (fileList) => {
    setUploadError('');
    const { nextItems, errors } = prepareQueuedFiles(fileList, queuedImages, {
      profile: 'suggestion_image',
      maxBytes: maxUploadBytes,
      maxFiles: maxBatchFiles
    });
    if (errors.length > 0) {
      const msg = errors.join(' ');
      setUploadError(msg);
      toast.error(msg);
    }
    setQueuedImages(nextItems);
  };

  const handleRemoveQueued = (idx) => {
    setQueuedImages((prev) => {
      const target = prev[idx];
      revokeUploadItem(target);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const markExistingRemoved = (imgId) => {
    setRemovedImageIds((prev) => [...prev, imgId]);
    setExistingImages((prev) => prev.filter((img) => img.id !== imgId));
  };

  const handleCreateCategory = async () => {
    if (!newCatName.trim()) return;
    setAddingCat(true);
    try {
      const res = await api.suggestions.createCategory(newCatName.trim());
      toast.success(`Added category "${res.category.name}".`);
      onCategoryCreated?.(res.category);
      setCategoryId(res.category.id);
      setNewCatName('');
      setNewCatOpen(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAddingCat(false);
    }
  };

  const executeSave = async () => {
    if (saving) return;
    setUploadError('');

    if (!title.trim()) {
      const msg = 'Suggestion title is required.';
      setUploadError(msg);
      toast.error(msg);
      return;
    }
    if (!categoryId) {
      const msg = 'Please select a design category.';
      setUploadError(msg);
      toast.error(msg);
      return;
    }

    setSaving(true);
    setProgress(5);
    try {
      const fd = new FormData();
      fd.append('title', title.trim());
      fd.append('category_id', categoryId);
      fd.append('description', description.trim());
      fd.append('tags', tagsText);
      fd.append('upload_batch_id', batchIdRef.current);
      if (isEdit && removedImageIds.length > 0) {
        fd.append('remove_image_ids', JSON.stringify(removedImageIds));
      }
      queuedImages.forEach((item) => fd.append('images', item.file));

      const setAbort = (fn) => {
        abortUploadRef.current = fn;
      };

      const res = isEdit
        ? await api.suggestions.update(suggestion.id, fd, setProgress, setAbort)
        : await api.suggestions.create(fd, setProgress, setAbort);

      if (res?.failed?.length > 0) {
        toast.info(
          `Saved "${res.suggestion.title}" (${res.failed.length} unsupported image skipped: ${res.failed[0].error}).`
        );
      } else {
        toast.success(
          isEdit
            ? `Updated suggestion "${res.suggestion.title}".`
            : `Added design suggestion "${res.suggestion.title}".`
        );
      }

      revokeUploadItems(queuedImagesRef.current);
      setQueuedImages([]);
      onSaved?.(res.suggestion);
      onClose();
    } catch (err) {
      const msg = err.message || 'Failed to save design suggestion.';
      setUploadError(msg);
      if (err.isCancelled) {
        toast.info('Suggestion upload cancelled.');
      } else {
        toast.error(msg);
      }
    } finally {
      abortUploadRef.current = null;
      setSaving(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    executeSave();
  };

  const handleClose = () => {
    if (saving) return;
    revokeUploadItems(queuedImagesRef.current);
    setQueuedImages([]);
    onClose();
  };

  return (
    <div className="lux-modal-backdrop" onClick={handleClose}>
      <div className="lux-modal-dialog lux-modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <Lightbulb size={18} className="text-gold" />
            <h6 className="mb-0 fw-semibold">
              {isEdit ? `Edit Design Suggestion — ${suggestion.title}` : 'New Design Suggestion'}
            </h6>
          </div>
          <button
            type="button"
            className="btn btn-sm p-1 text-soft border-0"
            onClick={handleClose}
            disabled={saving}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="lux-modal-body d-flex flex-column gap-3">
            {uploadError && (
              <div
                className="p-3 rounded-3 small d-flex flex-wrap align-items-center justify-content-between gap-2"
                style={{
                  background: 'rgba(212, 98, 98, 0.14)',
                  border: '1px solid rgba(212, 98, 98, 0.42)',
                  color: '#f49595'
                }}
              >
                <span>{uploadError}</span>
                {!saving && (
                  <button
                    type="button"
                    className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                    onClick={executeSave}
                  >
                    <RefreshCw size={13} /> Retry Save
                  </button>
                )}
              </div>
            )}

            <div className="row g-3">
              <div className="col-md-7">
                <label className="form-label">Suggestion Title *</label>
                <input
                  type="text"
                  className="form-control"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Modern Luxury Living Room"
                  required
                  disabled={saving}
                />
              </div>

              <div className="col-md-5">
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <label className="form-label mb-0">Category *</label>
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-gold text-decoration-none"
                    onClick={() => setNewCatOpen((v) => !v)}
                    disabled={saving}
                  >
                    + Custom Category
                  </button>
                </div>
                <select
                  className="form-select"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  required
                  disabled={saving}
                >
                  <option value="">Select Category...</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {newCatOpen && (
              <div className="lux-surface p-2 px-3 d-flex align-items-center gap-2">
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="New custom category name (e.g., Landscape & Pergolas)"
                />
                <button
                  type="button"
                  className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1 flex-shrink-0"
                  onClick={handleCreateCategory}
                  disabled={addingCat || !newCatName.trim()}
                >
                  <Plus size={14} /> {addingCat ? 'Adding...' : 'Add'}
                </button>
              </div>
            )}

            <div>
              <label className="form-label">Description & Architectural Notes</label>
              <textarea
                className="form-control"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe lighting temperature, stone finishes, joinery details, or room proportions..."
                disabled={saving}
              />
            </div>

            <div>
              <label className="form-label">Tags (comma separated)</label>
              <input
                type="text"
                className="form-control"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="e.g., Warm Lighting, Travertine, Minimalist, Double Height"
                disabled={saving}
              />
            </div>

            {/* Existing Images when Editing */}
            {isEdit && existingImages.length > 0 && (
              <div>
                <div className="form-label">Saved Reference Images ({existingImages.length})</div>
                <div className="row g-2">
                  {existingImages.map((img) => (
                    <div key={img.id} className="col-4 col-sm-3">
                      <div className="lux-surface p-1 position-relative">
                        <div className="gold-frame-thumb">
                          <AuthImage src={getSuggestionImageUrl(img.id)} alt={img.original_name} />
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm position-absolute top-0 end-0 m-2 p-1 rounded-circle"
                          style={{
                            background: 'rgba(11,11,11,0.86)',
                            border: '1px solid rgba(212,98,98,0.6)',
                            color: '#d46262'
                          }}
                          onClick={() => markExistingRemoved(img.id)}
                          disabled={saving}
                          title="Remove image"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Shared Multi-Image Dropzone */}
            <div>
              <label className="form-label">
                {isEdit ? 'Add More Reference Images' : 'Upload Reference Images'}
              </label>
              <UploadDropzone
                items={queuedImages}
                profile="suggestion_image"
                maxMb={maxUploadMb}
                maxFiles={maxBatchFiles}
                disabled={saving}
                compact
                onFilesSelected={handleSelectImages}
                onRemoveItem={handleRemoveQueued}
              />
            </div>

            {saving && (
              <div className="lux-surface p-3">
                <div className="d-flex justify-content-between align-items-center small mb-1">
                  <span className="text-gold">Uploading reference images...</span>
                  <div className="d-flex align-items-center gap-2">
                    <span className="tabular-nums text-white">{progress}%</span>
                    <button
                      type="button"
                      className="btn btn-ghost-danger btn-sm py-0 px-2"
                      style={{ fontSize: 11 }}
                      onClick={() => abortUploadRef.current?.()}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
                <div
                  className="w-100 rounded-pill overflow-hidden"
                  style={{ height: 6, background: 'rgba(214,180,119,0.14)' }}
                >
                  <div style={{ width: `${progress}%`, height: '100%', background: '#d8b875' }} />
                </div>
              </div>
            )}
          </div>

          <div className="lux-modal-footer">
            <button
              type="button"
              className="btn btn-graphite"
              onClick={handleClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-gold d-inline-flex align-items-center gap-2"
              disabled={saving}
            >
              {saving && <ButtonSpinner size={14} />}
              <span>
                {saving
                  ? `Saving (${progress}%)...`
                  : isEdit
                    ? 'Save Suggestion Changes'
                    : 'Save Design Suggestion'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
