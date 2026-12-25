import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Columns2,
  Download,
  FileText,
  History,
  RotateCcw,
  ShieldCheck,
  Upload,
  X
} from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { formatDateTime, formatFileSize, resolveApiUrl } from '../../utils/format.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';
import { UploadDropzone } from '../common/UploadDropzone.jsx';
import { AuthImage } from '../common/AuthImage.jsx';
import {
  DEFAULT_MAX_UPLOAD_BYTES,
  DEFAULT_MAX_UPLOAD_MB,
  prepareQueuedFiles,
  revokeUploadItems
} from '../../services/uploadService.js';

export function DesignRevisionsModal({ open, file, onClose, onUpdated }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const [uploadQueue, setUploadQueue] = useState([]);
  const [revisionLabel, setRevisionLabel] = useState('');
  const [description, setDescription] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busyRevId, setBusyRevId] = useState('');

  const [compareMode, setCompareMode] = useState(false);
  const [leftRevId, setLeftRevId] = useState('');
  const [rightRevId, setRightRevId] = useState('');
  const [storageStatus, setStorageStatus] = useState(null);

  const queueRef = useRef([]);
  queueRef.current = uploadQueue;

  const maxUploadBytes = storageStatus?.maxUploadSizeBytes || DEFAULT_MAX_UPLOAD_BYTES;
  const maxUploadMb = storageStatus?.maxUploadSizeMb || DEFAULT_MAX_UPLOAD_MB;

  const loadRevisions = useCallback(async () => {
    if (!file?.id) return;
    setLoading(true);
    try {
      const res = await api.files.listRevisions(file.id);
      setData(res);
      const list = res.revisions || [];
      if (list.length >= 2) {
        setRightRevId(list[0].id);
        setLeftRevId(list[list.length - 1].id);
      } else if (list.length === 1) {
        setRightRevId(list[0].id);
        setLeftRevId(list[0].id);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [file?.id, toast]);

  useEffect(() => {
    if (open && file?.id) {
      revokeUploadItems(queueRef.current);
      setUploadQueue([]);
      setRevisionLabel('');
      setDescription('');
      setCompareMode(false);
      loadRevisions();
      api.files
        .storageStatus()
        .then((res) => setStorageStatus(res))
        .catch(() => {});
    }
  }, [open, file?.id, loadRevisions]);

  useEffect(() => {
    return () => revokeUploadItems(queueRef.current);
  }, []);

  if (!open || !file) return null;

  const revisions = data?.revisions || [];
  const fileInfo = data?.file || file;
  const leftRev = revisions.find((r) => r.id === leftRevId) || revisions[revisions.length - 1] || null;
  const rightRev = revisions.find((r) => r.id === rightRevId) || revisions[0] || null;

  const handleUploadRevision = async (e) => {
    e.preventDefault();
    if (!uploadQueue[0]?.file) {
      toast.error('Please select the updated revision file.');
      return;
    }

    setUploading(true);
    setProgress(10);
    try {
      const fd = new FormData();
      fd.append('file', uploadQueue[0].file);
      fd.append('revision_label', revisionLabel.trim());
      fd.append('description', description.trim());
      fd.append('mark_as_current', 'true');

      const res = await api.files.uploadRevision(file.id, fd, setProgress);
      toast.success(`Saved Version ${res.revision.version_number} (${res.revision.revision_label}).`);
      revokeUploadItems(queueRef.current);
      setUploadQueue([]);
      setRevisionLabel('');
      setDescription('');
      await loadRevisions();
      onUpdated?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleRestoreVersion = async (rev) => {
    setBusyRevId(rev.id);
    try {
      await api.files.restoreRevision(file.id, rev.id);
      toast.success(`Restored Version ${rev.version_number} as current working design without deleting later versions.`);
      await loadRevisions();
      onUpdated?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyRevId('');
    }
  };

  const handleToggleApprove = async (rev) => {
    setBusyRevId(rev.id);
    try {
      await api.files.toggleApproveRevision(file.id, rev.id, !rev.is_approved);
      toast.success(
        !rev.is_approved
          ? `Marked Version ${rev.version_number} as Approved.`
          : `Removed approval mark from Version ${rev.version_number}.`
      );
      await loadRevisions();
      onUpdated?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyRevId('');
    }
  };

  const isImageMime = (m = '') => m.toLowerCase().startsWith('image/');

  return (
    <div className="lux-modal-backdrop" onClick={() => !uploading && onClose()}>
      <div
        className="lux-modal-dialog lux-modal-xl"
        style={{ maxWidth: 1080 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2 min-w-0">
            <History size={18} className="text-gold flex-shrink-0" />
            <div className="min-w-0">
              <h6 className="mb-0 fw-semibold text-truncate">
                Design Version History — {fileInfo.original_name}
              </h6>
              <div className="text-muted-custom" style={{ fontSize: 11 }}>
                {fileInfo.client_name} · {fileInfo.project_name} · {fileInfo.folder_name}
              </div>
            </div>
          </div>

          <div className="d-flex align-items-center gap-2">
            {revisions.length >= 2 && (
              <button
                type="button"
                className={`btn btn-sm d-inline-flex align-items-center gap-1 ${
                  compareMode ? 'btn-gold' : 'btn-gold-outline'
                }`}
                onClick={() => setCompareMode((v) => !v)}
              >
                <Columns2 size={14} />
                {compareMode ? 'Exit Compare' : 'Compare Two Versions'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm p-1 text-soft border-0"
              onClick={() => !uploading && onClose()}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="lux-modal-body d-flex flex-column gap-4" style={{ maxHeight: '78vh', overflowY: 'auto' }}>
          {/* Side-by-Side Comparison View */}
          {compareMode && revisions.length >= 2 && (
            <div className="lux-surface p-3 p-md-4">
              <div className="row g-3">
                {[
                  { side: 'Earlier / Reference Version', rev: leftRev, id: leftRevId, setId: setLeftRevId },
                  { side: 'Comparison / Latest Version', rev: rightRev, id: rightRevId, setId: setRightRevId }
                ].map((pane, idx) => (
                  <div key={idx} className="col-md-6">
                    <div className="d-flex justify-content-between align-items-center gap-2 mb-2">
                      <span className="small fw-semibold text-gold">{pane.side}</span>
                      <select
                        className="form-select form-select-sm"
                        style={{ width: 220 }}
                        value={pane.id}
                        onChange={(e) => pane.setId(e.target.value)}
                      >
                        {revisions.map((r) => (
                          <option key={r.id} value={r.id}>
                            v{r.version_number} — {r.revision_label || r.original_name}
                            {r.is_current ? ' (Current)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    {pane.rev && (
                      <div className="lux-card p-2">
                        <div className="gold-frame-thumb" style={{ height: 260 }}>
                          {isImageMime(pane.rev.mime_type) ? (
                            <AuthImage
                              src={resolveApiUrl(pane.rev.file_url)}
                              version={pane.rev.id || ''}
                              alt={pane.rev.original_name}
                              style={{ objectFit: 'contain', background: '#efe9df' }}
                            />
                          ) : (
                            <div className="w-100 h-100 d-flex flex-column align-items-center justify-content-center gap-2">
                              <FileText size={32} className="text-gold" />
                              <span className="small text-soft">{pane.rev.original_name}</span>
                            </div>
                          )}
                        </div>
                        <div className="p-2 d-flex justify-content-between align-items-center small">
                          <span className="text-white fw-semibold">
                            v{pane.rev.version_number} · {pane.rev.revision_label}
                          </span>
                          <span className="text-muted-custom">{formatFileSize(pane.rev.file_size)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="row g-4">
            {/* Left: Upload New Revision */}
            <div className="col-lg-5">
              <form onSubmit={handleUploadRevision} className="lux-surface p-3 p-md-4 d-flex flex-column gap-3">
                <div className="d-flex align-items-center gap-2 text-gold fw-semibold small text-uppercase">
                  <Upload size={15} /> Upload New Revision (v{(revisions[0]?.version_number || 1) + 1})
                </div>
                <div className="small text-soft">
                  Previous versions are preserved permanently in storage and can be restored anytime.
                </div>

                <div>
                  <label className="form-label">Revision Title / Milestone *</label>
                  <input
                    type="text"
                    className="form-control"
                    value={revisionLabel}
                    onChange={(e) => setRevisionLabel(e.target.value)}
                    placeholder="e.g., Updated Lighting / Final Design"
                    disabled={uploading}
                    required
                  />
                </div>

                <div>
                  <label className="form-label">Change Notes</label>
                  <textarea
                    className="form-control"
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe wall textures, ceiling cove adjustments, or client feedback..."
                    disabled={uploading}
                  />
                </div>

                <UploadDropzone
                  items={uploadQueue}
                  profile="project_file"
                  maxMb={maxUploadMb}
                  maxFiles={1}
                  compact
                  disabled={uploading}
                  onFilesSelected={(fl) => {
                    const { nextItems, errors } = prepareQueuedFiles(fl, uploadQueue, {
                      profile: 'project_file',
                      maxBytes: maxUploadBytes,
                      maxFiles: 1
                    });
                    if (errors.length > 0) toast.error(errors.join(' '));
                    setUploadQueue(nextItems);
                  }}
                  onRemoveItem={() => {
                    revokeUploadItems(queueRef.current);
                    setUploadQueue([]);
                  }}
                />

                {uploading && (
                  <div className="small text-gold">Uploading revision... {progress}%</div>
                )}

                <button
                  type="submit"
                  className="btn btn-gold d-inline-flex align-items-center justify-content-center gap-2"
                  disabled={uploading || uploadQueue.length === 0}
                >
                  {uploading && <ButtonSpinner size={14} />}
                  <span>Save New Revision</span>
                </button>
              </form>
            </div>

            {/* Right: Immutable Revisions Timeline */}
            <div className="col-lg-7">
              <div className="fw-semibold text-gold small text-uppercase mb-3">
                Stored Design Revisions ({revisions.length})
              </div>
              {loading ? (
                <div className="py-4 text-center text-soft">Loading revision timeline...</div>
              ) : (
                <div className="d-flex flex-column gap-3">
                  {revisions.map((rev) => (
                    <div
                      key={rev.id}
                      className="lux-surface p-3 d-flex flex-wrap align-items-center justify-content-between gap-3"
                      style={{
                        borderColor: rev.is_current
                          ? 'rgba(216, 184, 117, 0.7)'
                          : rev.is_approved
                            ? 'rgba(52, 194, 127, 0.45)'
                            : undefined
                      }}
                    >
                      <div className="d-flex align-items-center gap-3 min-w-0">
                        <div
                          className="gold-frame-thumb flex-shrink-0"
                          style={{ width: 84, height: 64 }}
                        >
                          {isImageMime(rev.mime_type) ? (
                            <AuthImage
                              src={resolveApiUrl(rev.file_url)}
                              version={rev.id || ''}
                              alt={rev.original_name}
                            />
                          ) : (
                            <div className="w-100 h-100 d-flex align-items-center justify-content-center">
                              <FileText size={20} className="text-gold" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="d-flex flex-wrap align-items-center gap-2">
                            <span className="fw-bold text-gold">Version {rev.version_number}</span>
                            <span className="fw-semibold text-white text-truncate">
                              {rev.revision_label || rev.original_name}
                            </span>
                            {rev.is_current && (
                              <span
                                className="px-2 py-0 rounded-pill small fw-semibold"
                                style={{
                                  background: 'rgba(216,184,117,0.18)',
                                  border: '1px solid #c9a45c',
                                  color: '#d8b875',
                                  fontSize: 10.5
                                }}
                              >
                                Current Working
                              </span>
                            )}
                            {rev.is_approved && (
                              <span
                                className="px-2 py-0 rounded-pill small fw-semibold d-inline-flex align-items-center gap-1"
                                style={{
                                  background: 'rgba(52,194,127,0.14)',
                                  border: '1px solid rgba(52,194,127,0.45)',
                                  color: '#34c27f',
                                  fontSize: 10.5
                                }}
                              >
                                <CheckCircle2 size={10} /> Approved
                              </span>
                            )}
                          </div>
                          {rev.description && (
                            <div className="small text-soft mt-1">{rev.description}</div>
                          )}
                          <div className="text-muted-custom mt-1" style={{ fontSize: 11 }}>
                            {rev.original_name} · {formatFileSize(rev.file_size)} ·{' '}
                            {formatDateTime(rev.created_at)}
                            {rev.uploaded_by_name ? ` · ${rev.uploaded_by_name}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="d-flex flex-wrap align-items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            api.files
                              .downloadContent(`${rev.file_url}?download=1`, rev.original_name)
                              .catch((err) => toast.error(err.message || 'Download failed.'))
                          }
                          className="btn btn-graphite btn-sm p-2"
                          title="Download this revision"
                        >
                          <Download size={13} />
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm d-inline-flex align-items-center gap-1 ${
                            rev.is_approved ? 'btn-gold' : 'btn-graphite'
                          }`}
                          onClick={() => handleToggleApprove(rev)}
                          disabled={busyRevId === rev.id}
                          title="Toggle Final Approval"
                        >
                          <ShieldCheck size={13} />
                          <span>{rev.is_approved ? 'Approved' : 'Approve'}</span>
                        </button>
                        {!rev.is_current && (
                          <button
                            type="button"
                            className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                            onClick={() => handleRestoreVersion(rev)}
                            disabled={busyRevId === rev.id}
                          >
                            {busyRevId === rev.id ? (
                              <ButtonSpinner size={12} />
                            ) : (
                              <RotateCcw size={13} />
                            )}
                            <span>Restore as Current</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
