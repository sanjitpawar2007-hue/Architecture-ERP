import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  CopyCheck,
  Database,
  Download,
  FileArchive,
  Film,
  FolderKanban,
  HardDrive,
  Images,
  RefreshCw,
  RotateCcw,
  Trash2
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { formatDateTime, formatFileSize } from '../utils/format.js';
import { StatCard } from '../components/common/StatCard.jsx';
import { SearchInput } from '../components/common/SearchInput.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { FilePreviewModal } from '../components/files/FilePreviewModal.jsx';
import { ButtonSpinner } from '../components/common/ButtonSpinner.jsx';

export function StorageManagerPage() {
  const { permissions } = useAuth();
  const canManageBackups = Boolean(permissions?.canManageBackups);
  const toast = useToast();

  const [data, setData] = useState(() => api.peek.storage({ sort: 'size_desc' }) || null);
  const [loading, setLoading] = useState(() => api.peek.storage({ sort: 'size_desc' }) === undefined);

  const [search, setSearch] = useState('');
  const [fileKind, setFileKind] = useState('');
  const [sort, setSort] = useState('size_desc');
  const [activeTab, setActiveTab] = useState('files'); // 'files' | 'duplicates' | 'backups'

  const [previewFile, setPreviewFile] = useState(null);
  const [deletingFile, setDeletingFile] = useState(null);

  // Backup form state
  const [backupName, setBackupName] = useState('');
  const [backupType, setBackupType] = useState('full');
  const [customDestination, setCustomDestination] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(null);
  const [deletingBackup, setDeletingBackup] = useState(null);
  const [busyAction, setBusyAction] = useState(false);

  const requestSeqRef = useRef(0);
  const firstLoadRef = useRef(true);

  const loadStorage = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    try {
      const res = await api.storage.overview({ search, file_kind: fileKind, sort });
      if (seq !== requestSeqRef.current) return;
      setData(res);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      toast.error(err.message);
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [search, fileKind, sort, toast]);

  useEffect(() => {
    if (firstLoadRef.current) {
      firstLoadRef.current = false;
      loadStorage();
      return undefined;
    }
    const t = setTimeout(loadStorage, 160);
    return () => clearTimeout(t);
  }, [loadStorage]);

  const handleSoftDeleteFile = async () => {
    if (!deletingFile) return;
    setBusyAction(true);
    try {
      await api.files.remove(deletingFile.id);
      toast.success(`Moved "${deletingFile.original_name}" to Recycle Bin.`);
      setDeletingFile(null);
      loadStorage();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateBackup = async (e) => {
    e.preventDefault();
    setCreatingBackup(true);
    try {
      const res = await api.storage.createBackup({
        backup_name: backupName.trim(),
        backup_type: backupType,
        destination_path: customDestination.trim()
      });
      toast.success(
        `Verified backup "${res.backup.backup_name}" saved (${res.backup.file_count} files, ${res.backup.db_record_count} DB records).`
      );
      setBackupName('');
      loadStorage();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoringBackup) return;
    setBusyAction(true);
    try {
      const res = await api.storage.restoreBackup(restoringBackup.id);
      toast.success(
        `Restored backup (${res.restoredFilesCount} binaries, ${res.restoredRowsCount} records verified).`
      );
      setRestoringBackup(null);
      loadStorage();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmDeleteBackup = async () => {
    if (!deletingBackup) return;
    setBusyAction(true);
    try {
      await api.storage.deleteBackup(deletingBackup.id);
      toast.success(`Removed backup "${deletingBackup.backup_name}".`);
      setDeletingBackup(null);
      loadStorage();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const metrics = data?.metrics || {};
  const provider = data?.provider || {};
  const projectUsage = data?.projectUsage || [];
  const files = data?.files || [];
  const duplicateCandidates = data?.duplicateCandidates || [];
  const backups = data?.backups || [];
  const warnings = data?.warnings || [];

  return (
    <div className="d-flex flex-column gap-4">
      {warnings.map((w) => (
        <div
          key={w.code}
          className={`alert ${w.level === 'critical' ? 'alert-danger' : 'alert-warning'} mb-0`}
          role="alert"
        >
          {w.message}
        </div>
      ))}
      {data?.backupScheduleIntervalHours > 0 && (
        <div className="small text-muted-custom">
          Automatic verified full backups run every {data.backupScheduleIntervalHours} hour(s). Old backups are never deleted.
        </div>
      )}
      {/* Real Storage KPIs */}
      <div className="row g-3">
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Total Storage Used"
            value={formatFileSize(metrics.totalUsedBytes || 0)}
            subtitle={
              provider.availableGb !== null
                ? `${provider.availableGb} GB free (${provider.activeProvider?.toUpperCase()})`
                : `Provider: ${provider.activeProvider || 'local'}`
            }
            icon={HardDrive}
            accent="gold"
          />
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Architectural Images"
            value={`${metrics.imageCount || 0}`}
            subtitle={`${formatFileSize(metrics.imageBytes || 0)} across folders`}
            icon={Images}
            accent="gold"
          />
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Plans, PDFs & Docs"
            value={`${metrics.documentCount || 0}`}
            subtitle={`${formatFileSize(metrics.documentBytes || 0)} stored`}
            icon={FileArchive}
            accent="blue"
          />
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <StatCard
            label="Videos & Revisions"
            value={`${metrics.videoCount || 0} vids`}
            subtitle={`${formatFileSize((metrics.videoBytes || 0) + (metrics.revisionExtraBytes || 0))} (+${metrics.revisionExtraCount || 0} rev snapshots)`}
            icon={Film}
            accent="amber"
          />
        </div>
      </div>

      {/* Project-Wise Storage Breakdown */}
      <div className="lux-card p-3 p-md-4">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
          <div>
            <h6 className="fw-semibold mb-0 d-flex align-items-center gap-2">
              <FolderKanban size={17} className="text-gold" /> Project-Wise Storage Utilization
            </h6>
            <div className="text-muted-custom small">
              Calculated directly from PostgreSQL file size records · {metrics.trashCount || 0} file(s) in Recycle Bin ({formatFileSize(metrics.trashBytes || 0)})
            </div>
          </div>
          <button
            type="button"
            className="btn btn-graphite btn-sm d-inline-flex align-items-center gap-1"
            onClick={loadStorage}
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>

        <div className="row g-2">
          {projectUsage.map((pu) => {
            const sharePct =
              metrics.activeBytes > 0
                ? Math.round((Number(pu.active_bytes || 0) / metrics.activeBytes) * 100)
                : 0;
            return (
              <div key={pu.project_id} className="col-md-6 col-xl-4">
                <div className="lux-surface p-3 h-100">
                  <div className="d-flex justify-content-between align-items-center gap-2">
                    <span className="small fw-semibold text-white text-truncate">
                      {pu.project_name}
                    </span>
                    <span className="small fw-bold text-gold tabular-nums">
                      {formatFileSize(pu.active_bytes)}
                    </span>
                  </div>
                  <div className="text-muted-custom small mb-2">
                    {pu.client_name} · {pu.file_count} active files ({pu.image_count} imgs)
                  </div>
                  <div
                    className="w-100 rounded-pill overflow-hidden"
                    style={{ height: 5, background: 'rgba(216,184,117,0.14)' }}
                  >
                    <div
                      style={{
                        width: `${Math.min(sharePct, 100)}%`,
                        height: '100%',
                        background: '#D8B875'
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Section Tabs: File Browser | Duplicate Review | Backup & Restore */}
      <div className="d-flex flex-wrap gap-2">
        <button
          type="button"
          className={`btn btn-sm d-inline-flex align-items-center gap-2 ${
            activeTab === 'files' ? 'btn-gold' : 'btn-gold-outline'
          }`}
          onClick={() => setActiveTab('files')}
        >
          <HardDrive size={14} /> Large &amp; Recent Files ({files.length})
        </button>
        <button
          type="button"
          className={`btn btn-sm d-inline-flex align-items-center gap-2 ${
            activeTab === 'duplicates' ? 'btn-gold' : 'btn-gold-outline'
          }`}
          onClick={() => setActiveTab('duplicates')}
        >
          <CopyCheck size={14} /> Duplicate Candidates ({duplicateCandidates.length})
        </button>
        <button
          type="button"
          className={`btn btn-sm d-inline-flex align-items-center gap-2 ${
            activeTab === 'backups' ? 'btn-gold' : 'btn-gold-outline'
          }`}
          onClick={() => setActiveTab('backups')}
        >
          <Database size={14} /> Backups &amp; Restore ({backups.length})
        </button>
      </div>

      {activeTab === 'files' && (
        <div className="lux-card overflow-hidden">
          <div className="p-3 p-md-4 border-bottom d-flex flex-wrap gap-2" style={{ borderColor: 'rgba(140,107,61,0.28)' }}>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search filename, project, client..."
              className="flex-grow-1"
            />
            <select
              className="form-select"
              style={{ width: 170 }}
              value={fileKind}
              onChange={(e) => setFileKind(e.target.value)}
            >
              <option value="">All Formats</option>
              <option value="image">Images</option>
              <option value="pdf">PDF Drawings</option>
              <option value="video">Videos</option>
              <option value="document">CAD / Docs</option>
            </select>
            <select
              className="form-select"
              style={{ width: 185 }}
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="size_desc">Largest Files First</option>
              <option value="size_asc">Smallest Files First</option>
              <option value="newest">Recently Uploaded</option>
              <option value="name_asc">Name (A–Z)</option>
            </select>
          </div>

          <div className="table-responsive">
            <table className="lux-table">
              <thead>
                <tr>
                  <th>File Name</th>
                  <th>Client &amp; Project</th>
                  <th>Folder</th>
                  <th>Uploaded</th>
                  <th className="text-end">Size</th>
                  <th className="text-end">Review</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="text-center py-4 text-soft">
                      Calculating file usage...
                    </td>
                  </tr>
                ) : files.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-4 text-soft">
                      No files match the selected filter.
                    </td>
                  </tr>
                ) : (
                  files.map((f) => (
                    <tr key={f.id}>
                      <td>
                        <div
                          className="fw-medium text-white small"
                          style={{ cursor: 'pointer' }}
                          onClick={() => setPreviewFile(f)}
                        >
                          {f.original_name}
                        </div>
                        <div className="text-muted-custom" style={{ fontSize: 11 }}>
                          {f.file_kind.toUpperCase()} · {f.storage_provider}
                        </div>
                      </td>
                      <td>
                        <div className="small text-white">{f.client_name}</div>
                        <div className="text-gold" style={{ fontSize: 11 }}>{f.project_name}</div>
                      </td>
                      <td className="small text-soft">{f.folder_name}</td>
                      <td className="small text-soft tabular-nums">{formatDateTime(f.created_at)}</td>
                      <td className="text-end fw-semibold text-gold tabular-nums">
                        {formatFileSize(f.file_size)}
                      </td>
                      <td className="text-end">
                        <div className="d-inline-flex gap-1">
                          <button
                            type="button"
                            className="btn btn-graphite btn-sm"
                            onClick={() => setPreviewFile(f)}
                          >
                            Review
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost-danger btn-sm p-2"
                            onClick={() => setDeletingFile(f)}
                            title="Move to Recycle Bin"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'duplicates' && (
        <div className="lux-card p-3 p-md-4 d-flex flex-column gap-3">
          <div>
            <h6 className="fw-semibold mb-1">Duplicate Candidate Review</h6>
            <div className="small text-soft">
              Files sharing identical filename and exact byte size are flagged for manual inspection. ArchitectERP never auto-deletes files.
            </div>
          </div>
          {duplicateCandidates.length === 0 ? (
            <div className="text-center py-4 text-soft">
              No duplicate file candidates detected in active project folders.
            </div>
          ) : (
            duplicateCandidates.map((grp) => (
              <div key={grp.key} className="lux-surface p-3">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                  <div>
                    <span className="fw-semibold text-white">{grp.original_name}</span>{' '}
                    <span className="small text-gold">
                      ({grp.occurrence_count} copies · {formatFileSize(grp.file_size)} each)
                    </span>
                  </div>
                  <span className="small text-soft">
                    Recoverable if consolidated: {formatFileSize(grp.wasted_bytes_estimate)}
                  </span>
                </div>
                <div className="d-flex flex-column gap-2">
                  {grp.items.map((item) => (
                    <div
                      key={item.id}
                      className="lux-card p-2 px-3 d-flex flex-wrap align-items-center justify-content-between gap-2 small"
                    >
                      <div>
                        <span className="text-white fw-medium">{item.client_name}</span> ·{' '}
                        <span className="text-gold">{item.project_name}</span> → {item.folder_name}{' '}
                        <span className="text-muted-custom">({formatDateTime(item.created_at)})</span>
                      </div>
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="btn btn-graphite btn-sm py-1"
                          onClick={() => setPreviewFile(item)}
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost-danger btn-sm py-1"
                          onClick={() => setDeletingFile(item)}
                        >
                          Move to Recycle Bin
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'backups' && (
        <div className="d-flex flex-column gap-4">
          {/* Create Backup Form (Owner & Admin Only) */}
          {canManageBackups ? (
            <form onSubmit={handleCreateBackup} className="lux-card p-3 p-md-4 d-flex flex-column gap-3">
              <div>
                <h6 className="fw-semibold mb-1 d-flex align-items-center gap-2">
                  <Archive size={16} className="text-gold" /> Create Verified Studio Backup
                </h6>
                <div className="small text-soft">
                  Generates SHA-256 verified snapshots isolated to your architecture firm. Default destination: <code className="text-gold">{provider.defaultBackupDir}</code>
                </div>
              </div>

              <div className="row g-3 align-items-end">
                <div className="col-md-4">
                  <label className="form-label">Backup Label</label>
                  <input
                    type="text"
                    className="form-control"
                    value={backupName}
                    onChange={(e) => setBackupName(e.target.value)}
                    placeholder="Optional custom label (auto-timestamped)"
                    disabled={creatingBackup}
                  />
                </div>
                <div className="col-md-3">
                  <label className="form-label">Backup Scope</label>
                  <select
                    className="form-select"
                    value={backupType}
                    onChange={(e) => setBackupType(e.target.value)}
                    disabled={creatingBackup}
                  >
                    <option value="full">Full Backup (PostgreSQL + All Files)</option>
                    <option value="database">Database Snapshot Only</option>
                    <option value="files">Storage Binaries Only</option>
                  </select>
                </div>
                <div className="col-md-3">
                  <label className="form-label">Destination Directory (Optional)</label>
                  <input
                    type="text"
                    className="form-control"
                    value={customDestination}
                    onChange={(e) => setCustomDestination(e.target.value)}
                    placeholder="Leave blank for configured BACKUP_DIR"
                    disabled={creatingBackup}
                  />
                </div>
                <div className="col-md-2">
                  <button
                    type="submit"
                    className="btn btn-gold w-100 d-inline-flex align-items-center justify-content-center gap-2"
                    disabled={creatingBackup}
                  >
                    {creatingBackup && <ButtonSpinner size={14} />}
                    <span>{creatingBackup ? 'Verifying...' : 'Run Backup'}</span>
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="lux-card p-3 p-md-4">
              <div className="d-flex align-items-center gap-2 text-gold fw-semibold small mb-1">
                <Archive size={16} /> Read-Only Backup History
              </div>
              <div className="small text-soft">
                Creating, downloading, restoring, or deleting studio backups is restricted to Studio Owners and Administrators.
              </div>
            </div>
          )}

          {/* Backup History */}
          <div className="lux-card overflow-hidden">
            <div className="p-3 p-md-4 border-bottom" style={{ borderColor: 'rgba(140,107,61,0.28)' }}>
              <h6 className="fw-semibold mb-0">Verified Backup History ({backups.length})</h6>
            </div>
            <div className="table-responsive">
              <table className="lux-table">
                <thead>
                  <tr>
                    <th>Backup Name</th>
                    <th>Scope &amp; Integrity</th>
                    <th>Contents</th>
                    <th>Timestamp</th>
                    <th className="text-end">Archive Size</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-4 text-soft">
                        No backups created yet. Run your first verified full backup above.
                      </td>
                    </tr>
                  ) : (
                    backups.map((b) => (
                      <tr key={b.id}>
                        <td>
                          <div className="fw-semibold text-white small">{b.backup_name}</div>
                          <div className="text-muted-custom text-truncate" style={{ fontSize: 10.5, maxWidth: 260 }} title={b.destination_path}>
                            {b.destination_path}
                          </div>
                        </td>
                        <td>
                          <span className="status-pill status-completed text-uppercase" style={{ fontSize: 10.5 }}>
                            {b.status} · {b.backup_type}
                          </span>
                          {b.checksum_sha256 && (
                            <div className="text-muted-custom mt-1" style={{ fontSize: 10 }}>
                              SHA256: {b.checksum_sha256.slice(0, 14)}...
                            </div>
                          )}
                        </td>
                        <td className="small text-soft tabular-nums">
                          {b.file_count} files · {b.db_record_count} rows
                        </td>
                        <td className="small text-soft tabular-nums">
                          {formatDateTime(b.completed_at || b.created_at)}
                        </td>
                        <td className="text-end small fw-semibold text-gold tabular-nums">
                          {formatFileSize(b.archive_size_bytes)}
                        </td>
                        <td className="text-end">
                          <div className="d-inline-flex gap-1">
                            {canManageBackups && b.status === 'completed' && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-graphite btn-sm p-2"
                                  title="Download .tar.gz Archive"
                                  onClick={async () => {
                                    try {
                                      const blob = await api.storage.downloadBackup(b.id);
                                      const url = URL.createObjectURL(blob);
                                      const a = document.createElement('a');
                                      a.href = url;
                                      a.download = `${b.backup_name || 'architecterp-backup'}.tar.gz`;
                                      document.body.appendChild(a);
                                      a.click();
                                      a.remove();
                                      URL.revokeObjectURL(url);
                                    } catch (err) {
                                      toast.error(err.message);
                                    }
                                  }}
                                >
                                  <Download size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                                  onClick={() => setRestoringBackup(b)}
                                >
                                  <RotateCcw size={13} /> Restore
                                </button>
                              </>
                            )}
                            {canManageBackups && (
                              <button
                                type="button"
                                className="btn btn-ghost-danger btn-sm p-2"
                                onClick={() => setDeletingBackup(b)}
                                title="Delete Backup"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <FilePreviewModal
        file={previewFile}
        files={files}
        onSelectFile={setPreviewFile}
        onClose={() => setPreviewFile(null)}
        onUpdated={loadStorage}
        onDeleted={loadStorage}
      />

      <ConfirmModal
        open={Boolean(deletingFile)}
        title="Move File to Recycle Bin"
        message={
          deletingFile
            ? `Move "${deletingFile.original_name}" (${formatFileSize(deletingFile.file_size)}) to Recycle Bin?`
            : ''
        }
        confirmLabel="Move to Recycle Bin"
        loading={busyAction}
        onConfirm={handleSoftDeleteFile}
        onClose={() => setDeletingFile(null)}
      />

      <ConfirmModal
        open={Boolean(restoringBackup)}
        title="Restore Verified Backup"
        danger={false}
        message={
          restoringBackup
            ? `Verify SHA-256 checksums and restore records and missing binaries from "${restoringBackup.backup_name}" into your studio workspace?`
            : ''
        }
        confirmLabel="Verify & Restore Backup"
        loading={busyAction}
        onConfirm={handleConfirmRestore}
        onClose={() => setRestoringBackup(null)}
      />

      <ConfirmModal
        open={Boolean(deletingBackup)}
        title="Delete Backup Archive"
        message={
          deletingBackup
            ? `Permanently delete backup archive "${deletingBackup.backup_name}" from disk? Live project files will NOT be affected.`
            : ''
        }
        confirmLabel="Delete Backup"
        loading={busyAction}
        onConfirm={handleConfirmDeleteBackup}
        onClose={() => setDeletingBackup(null)}
      />
    </div>
  );
}
