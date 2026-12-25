import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileText,
  FileUp,
  FolderLock,
  HardDrive,
  RefreshCw,
  X
} from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { DRAWING_TYPES } from '../../utils/constants.js';
import { formatFileSize, getFileContentUrl } from '../../utils/format.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';
import { UploadDropzone } from '../common/UploadDropzone.jsx';
import { AuthImage } from '../common/AuthImage.jsx';
import {
  DEFAULT_MAX_UPLOAD_BYTES,
  DEFAULT_MAX_UPLOAD_MB,
  executeQueuedFileUploads,
  MAX_BATCH_FILES,
  prepareQueuedFiles,
  revokeUploadItem,
  revokeUploadItems
} from '../../services/uploadService.js';

export function FileUploadModal({
  open,
  onClose,
  onUploaded,
  onPreviewFile,
  uploadMode = 'folder', // 'folder' | 'gallery'
  imageOnly = false,
  fixedProject = null,
  fixedFolder = null,
  projects = [],
  defaultClientId = '',
  defaultProjectId = '',
  defaultCategory = '',
  defaultDrawingType = '',
  title = 'Upload Files to Project Folder'
}) {
  const toast = useToast();
  const submittingRef = useRef(false);
  const abortUploadRef = useRef(null);
  const wasOpenRef = useRef(false);
  const queuedItemsRef = useRef([]);

  const enforceImagesOnly = imageOnly || uploadMode === 'gallery';
  const uploadProfile = enforceImagesOnly ? 'strict_image' : 'project_file';

  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [folders, setFolders] = useState([]);
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [queuedItems, setQueuedItems] = useState([]);
  const [drawingType, setDrawingType] = useState('');
  const [description, setDescription] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [storageStatus, setStorageStatus] = useState(null);

  queuedItemsRef.current = queuedItems;

  const maxUploadBytes = storageStatus?.maxUploadSizeBytes || DEFAULT_MAX_UPLOAD_BYTES;
  const maxUploadMb = storageStatus?.maxUploadSizeMb || DEFAULT_MAX_UPLOAD_MB;
  const maxBatchFiles = storageStatus?.maxBatchFiles || MAX_BATCH_FILES;

  const clientOptions = useMemo(() => {
    const map = new Map();
    for (const p of projects) {
      if (p.client_id && !map.has(p.client_id)) {
        map.set(p.client_id, { id: p.client_id, name: p.client_name });
      }
    }
    return Array.from(map.values());
  }, [projects]);

  const filteredProjects = useMemo(() => {
    if (!selectedClientId) return projects;
    return projects.filter((p) => p.client_id === selectedClientId);
  }, [projects, selectedClientId]);

  useEffect(() => {
    if (!open) return;
    api.files
      .storageStatus()
      .then((res) => setStorageStatus(res))
      .catch(() => {});
  }, [open]);

  // Initialize state ONLY when transitioning from closed -> open (never wipe queue on parent re-render!)
  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        revokeUploadItems(queuedItemsRef.current);
        setQueuedItems([]);
      }
      return;
    }

    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    submittingRef.current = false;
    abortUploadRef.current = null;
    revokeUploadItems(queuedItemsRef.current);
    setQueuedItems([]);
    setUploadedFiles([]);
    setUploadProgress(0);
    setUploadError('');
    setDescription('');
    setDrawingType(defaultDrawingType || '');

    if (fixedProject?.id) {
      setSelectedClientId(fixedProject.client_id || '');
      setSelectedProjectId(fixedProject.id);
    } else if (defaultProjectId && projects.some((p) => p.id === defaultProjectId)) {
      const matched = projects.find((p) => p.id === defaultProjectId);
      setSelectedClientId(matched?.client_id || defaultClientId || '');
      setSelectedProjectId(defaultProjectId);
    } else if (defaultClientId) {
      const firstForClient = projects.find((p) => p.client_id === defaultClientId);
      setSelectedClientId(defaultClientId);
      setSelectedProjectId(firstForClient?.id || '');
    } else if (projects.length > 0) {
      setSelectedClientId(projects[0].client_id || '');
      setSelectedProjectId(projects[0].id);
    } else {
      setSelectedClientId('');
      setSelectedProjectId('');
    }
  }, [open, fixedProject, projects, defaultClientId, defaultProjectId, defaultDrawingType]);

  // Sync fixedProject/fixedFolder if opened with updated project after projects load
  useEffect(() => {
    if (!open) return;
    if (fixedProject?.id) {
      setSelectedClientId(fixedProject.client_id || '');
      setSelectedProjectId(fixedProject.id);
    } else if (!selectedProjectId && projects.length > 0) {
      setSelectedClientId(defaultClientId || projects[0].client_id || '');
      const candidate =
        (defaultProjectId && projects.find((p) => p.id === defaultProjectId)) ||
        projects.find((p) => !defaultClientId || p.client_id === defaultClientId) ||
        projects[0];
      setSelectedProjectId(candidate?.id || '');
    }
  }, [open, fixedProject, projects, defaultClientId, defaultProjectId, selectedProjectId]);

  useEffect(() => {
    return () => {
      revokeUploadItems(queuedItemsRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open || !selectedProjectId) {
      setFolders([]);
      setSelectedFolderId('');
      return undefined;
    }

    if (fixedFolder?.id) {
      setFolders([fixedFolder]);
      setSelectedFolderId(fixedFolder.id);
      return undefined;
    }

    let cancelled = false;
    setLoadingFolders(true);
    api.projects
      .listFolders(selectedProjectId)
      .then((res) => {
        if (cancelled) return;
        const list = res.folders || [];
        setFolders(list);
        const preferred = defaultCategory
          ? list.find((f) => f.category === defaultCategory)
          : null;
        setSelectedFolderId(preferred?.id || list[0]?.id || '');
      })
      .catch((err) => {
        if (!cancelled) toast.error(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoadingFolders(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, selectedProjectId, fixedFolder, defaultCategory, toast]);

  const updateQueuedItem = useCallback((itemId, patch) => {
    setQueuedItems((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, ...patch } : item))
    );
  }, []);

  if (!open) return null;

  const activeProject =
    fixedProject || projects.find((p) => p.id === selectedProjectId) || null;
  const activeFolderObj =
    fixedFolder || folders.find((f) => f.id === selectedFolderId) || null;

  const pendingOrFailedCount = queuedItems.filter((i) => i.status !== 'uploaded').length;
  const failedItemsInQueue = queuedItems.filter((i) => i.status === 'error');
  const uploadedItemsInQueue = queuedItems.filter((i) => i.status === 'uploaded');

  const handleSelectFiles = (fileList) => {
    setUploadError('');
    setUploadedFiles([]);
    const { nextItems, errors } = prepareQueuedFiles(fileList, queuedItems, {
      profile: uploadProfile,
      maxBytes: maxUploadBytes,
      maxFiles: maxBatchFiles
    });

    if (errors.length > 0) {
      const msg = errors.join(' ');
      setUploadError(msg);
      toast.error(msg);
    }
    setQueuedItems(nextItems);
  };

  const handleRemoveQueuedFile = (idx) => {
    setQueuedItems((prev) => {
      const target = prev[idx];
      revokeUploadItem(target);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handleCancelActiveUpload = () => {
    abortUploadRef.current?.();
  };

  const handleClose = () => {
    if (uploading || submittingRef.current) return;
    revokeUploadItems(queuedItems);
    setQueuedItems([]);
    onClose();
  };

  const runBatchUpload = async (itemsToRun) => {
    if (submittingRef.current || uploading) return;

    setUploadError('');
    if (!selectedProjectId || !selectedFolderId) {
      const msg = 'Please select a target client project and folder.';
      setUploadError(msg);
      toast.error(msg);
      return;
    }

    const targets = itemsToRun || queuedItems;
    if (!targets.length || targets.every((it) => it.status === 'uploaded')) {
      const msg = 'Please add at least one file to upload.';
      setUploadError(msg);
      toast.error(msg);
      return;
    }

    if (storageStatus && storageStatus.writable === false) {
      const msg = storageStatus.storageError || 'Server storage directory is not writable.';
      setUploadError(msg);
      toast.error(msg);
      return;
    }

    submittingRef.current = true;
    setUploading(true);
    setUploadProgress(5);

    try {
      const useGalleryEndpoint = uploadMode === 'gallery' && !fixedProject && !fixedFolder;
      const { savedFiles, failedItems, cancelled } = await executeQueuedFileUploads({
        items: targets,
        projectId: selectedProjectId,
        folderId: selectedFolderId,
        useGalleryEndpoint,
        imageOnly: enforceImagesOnly,
        description,
        drawingType,
        onItemChange: updateQueuedItem,
        onOverallProgress: setUploadProgress,
        onCancelReady: (fn) => {
          abortUploadRef.current = fn;
        }
      });

      const destMeta = {
        clientId: activeProject?.client_id || selectedClientId,
        projectId: selectedProjectId,
        folderId: selectedFolderId,
        folderCategory: activeFolderObj?.category || '',
        drawingType
      };

      if (savedFiles.length > 0) {
        onUploaded?.(savedFiles, destMeta);
      }

      if (cancelled) {
        toast.info(
          savedFiles.length > 0
            ? `Upload cancelled after saving ${savedFiles.length} file(s).`
            : 'Upload cancelled.'
        );
        return;
      }

      if (failedItems.length > 0) {
        const msg =
          savedFiles.length > 0
            ? `${savedFiles.length} file(s) uploaded cleanly, ${failedItems.length} failed (${failedItems[0].error}). Click Retry Failed to upload only remaining files.`
            : failedItems[0].error || 'Upload failed.';
        setUploadError(msg);
        toast.error(msg);
        return;
      }

      toast.success(
        `Uploaded ${savedFiles.length} ${enforceImagesOnly ? 'image(s)' : 'file(s)'} to ${activeProject?.name || 'Project'} → ${activeFolderObj?.name || 'Folder'}.`
      );
      revokeUploadItems(queuedItemsRef.current);
      setQueuedItems([]);
      setUploadedFiles(savedFiles);
    } finally {
      submittingRef.current = false;
      abortUploadRef.current = null;
      setUploading(false);
    }
  };

  const handleRetrySingleItem = (targetItem) => {
    runBatchUpload([targetItem]);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    runBatchUpload(queuedItems);
  };

  return (
    <div className="lux-modal-backdrop" onClick={handleClose}>
      <div className="lux-modal-dialog lux-modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <FileUp size={18} className="text-gold" />
            <h6 className="mb-0 fw-semibold">{title}</h6>
          </div>
          <button
            type="button"
            className="btn btn-sm p-1 text-soft border-0"
            onClick={handleClose}
            disabled={uploading}
          >
            <X size={18} />
          </button>
        </div>

        {/* Post-Upload Persisted Preview State */}
        {uploadedFiles.length > 0 ? (
          <div>
            <div className="lux-modal-body d-flex flex-column gap-3">
              <div
                className="p-3 rounded-3 d-flex align-items-center gap-3"
                style={{
                  background: 'rgba(52, 194, 127, 0.12)',
                  border: '1px solid rgba(52, 194, 127, 0.34)'
                }}
              >
                <CheckCircle2 size={22} style={{ color: '#34c27f', flexShrink: 0 }} />
                <div>
                  <div className="fw-semibold text-white">
                    {uploadedFiles.length} file(s) permanently stored in PostgreSQL & Storage
                  </div>
                  <div className="small text-soft">
                    {activeProject?.client_name ? `${activeProject.client_name} → ` : ''}
                    {activeProject?.name} → <span className="text-gold">{activeFolderObj?.name}</span>
                  </div>
                </div>
              </div>

              <div className="row g-3" style={{ maxHeight: 340, overflowY: 'auto' }}>
                {uploadedFiles.map((f) => (
                  <div key={f.id} className="col-6 col-md-4">
                    <div className="lux-surface p-2 h-100 d-flex flex-column gap-2">
                      <div className="gold-frame-thumb">
                        {f.file_kind === 'image' ? (
                          <AuthImage
                            src={getFileContentUrl(f)}
                            version={f.active_revision_id || f.current_version || ''}
                            alt={f.original_name}
                          />
                        ) : (
                          <div className="w-100 h-100 d-flex align-items-center justify-content-center">
                            <FileText size={28} className="text-gold" />
                          </div>
                        )}
                      </div>
                      <div className="small fw-medium text-white text-truncate" title={f.original_name}>
                        {f.original_name}
                      </div>
                      <div className="d-flex align-items-center justify-content-between">
                        <span className="text-muted-custom" style={{ fontSize: 11 }}>
                          {formatFileSize(f.file_size)}
                        </span>
                        {onPreviewFile && (
                          <button
                            type="button"
                            className="btn btn-gold-outline btn-sm py-0 px-2 d-inline-flex align-items-center gap-1"
                            style={{ fontSize: 11 }}
                            onClick={() => {
                              handleClose();
                              onPreviewFile(f);
                            }}
                          >
                            <Eye size={12} /> Preview
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="lux-modal-footer">
              <button
                type="button"
                className="btn btn-gold-outline"
                onClick={() => {
                  setUploadedFiles([]);
                  setUploadProgress(0);
                  setUploadError('');
                }}
              >
                Upload More
              </button>
              <button type="button" className="btn btn-gold" onClick={handleClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="lux-modal-body d-flex flex-column gap-3">
              {/* Client -> Project -> Folder Destination */}
              <div className="lux-surface p-3">
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
                  <div className="d-flex align-items-center gap-2 small text-gold fw-semibold">
                    <FolderLock size={14} />
                    <span>
                      Destination:{' '}
                      {activeProject?.client_name ? `${activeProject.client_name} → ` : ''}
                      {activeProject?.name || 'Select Project'} →{' '}
                      {activeFolderObj?.name || 'Select Folder'}
                    </span>
                  </div>
                  {storageStatus && (
                    <span
                      className="small text-muted-custom d-inline-flex align-items-center gap-1"
                      style={{ fontSize: 11 }}
                    >
                      <HardDrive size={12} className="text-gold" />
                      <span>
                        Storage:{' '}
                        <strong className="text-beige text-uppercase">
                          {storageStatus.activeProvider}
                        </strong>
                        {storageStatus.availableGb !== null
                          ? ` (${storageStatus.availableGb} GB free)`
                          : ''}
                      </span>
                    </span>
                  )}
                </div>

                <div className="row g-2">
                  {!fixedProject && clientOptions.length > 0 && (
                    <div className="col-md-4">
                      <label className="form-label">Client</label>
                      <select
                        className="form-select"
                        value={selectedClientId}
                        disabled={uploading}
                        onChange={(e) => {
                          const nextClientId = e.target.value;
                          setSelectedClientId(nextClientId);
                          const firstProj = projects.find(
                            (p) => !nextClientId || p.client_id === nextClientId
                          );
                          setSelectedProjectId(firstProj?.id || '');
                        }}
                      >
                        <option value="">All Clients</option>
                        {clientOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className={!fixedProject && clientOptions.length > 0 ? 'col-md-4' : 'col-md-6'}>
                    <label className="form-label">Project Workspace *</label>
                    {fixedProject ? (
                      <input
                        type="text"
                        className="form-control"
                        value={`${fixedProject.name}${fixedProject.client_name ? ` (${fixedProject.client_name})` : ''}`}
                        disabled
                      />
                    ) : (
                      <select
                        className="form-select"
                        value={selectedProjectId}
                        disabled={uploading}
                        onChange={(e) => setSelectedProjectId(e.target.value)}
                        required
                      >
                        <option value="">Select Project...</option>
                        {filteredProjects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — {p.client_name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className={!fixedProject && clientOptions.length > 0 ? 'col-md-4' : 'col-md-6'}>
                    <label className="form-label">Target Folder *</label>
                    {fixedFolder ? (
                      <input type="text" className="form-control" value={fixedFolder.name} disabled />
                    ) : (
                      <select
                        className="form-select"
                        value={selectedFolderId}
                        onChange={(e) => setSelectedFolderId(e.target.value)}
                        disabled={uploading || loadingFolders || !folders.length}
                        required
                      >
                        {folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              </div>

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
                  {failedItemsInQueue.length > 0 && !uploading && (
                    <button
                      type="button"
                      className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                      onClick={() => runBatchUpload(failedItemsInQueue)}
                    >
                      <RefreshCw size={13} /> Retry Failed ({failedItemsInQueue.length})
                    </button>
                  )}
                </div>
              )}

              {/* Shared Gold-Framed Drag & Drop Selector + Previews */}
              <UploadDropzone
                items={queuedItems}
                profile={uploadProfile}
                maxMb={maxUploadMb}
                maxFiles={maxBatchFiles}
                disabled={uploading}
                onFilesSelected={handleSelectFiles}
                onRemoveItem={handleRemoveQueuedFile}
                onRetryItem={handleRetrySingleItem}
                onPreviewSaved={
                  onPreviewFile
                    ? (f) => {
                        handleClose();
                        onPreviewFile(f);
                      }
                    : undefined
                }
              />

              {/* Overall Batch Progress Bar */}
              {uploading && (
                <div className="lux-surface p-3">
                  <div className="d-flex justify-content-between align-items-center small mb-2">
                    <span className="text-gold fw-medium">
                      Uploading {uploadedItemsInQueue.length + 1} of {queuedItems.length} file(s)...
                    </span>
                    <div className="d-flex align-items-center gap-2">
                      <span className="tabular-nums text-white fw-semibold">{uploadProgress}%</span>
                      <button
                        type="button"
                        className="btn btn-ghost-danger btn-sm py-0 px-2"
                        style={{ fontSize: 11 }}
                        onClick={handleCancelActiveUpload}
                      >
                        Cancel Upload
                      </button>
                    </div>
                  </div>
                  <div
                    className="w-100 rounded-pill overflow-hidden"
                    style={{ height: 7, background: 'rgba(214,180,119,0.14)' }}
                  >
                    <div
                      style={{
                        width: `${uploadProgress}%`,
                        height: '100%',
                        background: '#d8b875',
                        transition: 'width 150ms ease'
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="row g-3">
                <div className="col-md-5">
                  <label className="form-label">Design / Drawing Category</label>
                  <select
                    className="form-select"
                    value={drawingType}
                    onChange={(e) => setDrawingType(e.target.value)}
                    disabled={uploading}
                  >
                    <option value="">General / Folder Default</option>
                    {DRAWING_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-md-7">
                  <label className="form-label">Image Description / Revision Note</label>
                  <input
                    type="text"
                    className="form-control"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="e.g., Living lounge warm lighting angle 01"
                    disabled={uploading}
                  />
                </div>
              </div>
            </div>

            <div className="lux-modal-footer">
              <button
                type="button"
                className="btn btn-graphite"
                onClick={handleClose}
                disabled={uploading}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-gold d-inline-flex align-items-center gap-2"
                disabled={uploading || pendingOrFailedCount === 0}
              >
                {uploading && <ButtonSpinner size={14} />}
                <span>
                  {uploading
                    ? `Uploading (${uploadProgress}%)...`
                    : failedItemsInQueue.length > 0 && queuedItems.length === failedItemsInQueue.length
                      ? `Retry ${failedItemsInQueue.length} Failed`
                      : `Upload ${pendingOrFailedCount || ''} ${enforceImagesOnly ? 'Image(s)' : 'File(s)'}`}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
