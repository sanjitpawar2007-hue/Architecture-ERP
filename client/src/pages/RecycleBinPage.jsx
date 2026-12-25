import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  Eye,
  FileSpreadsheet,
  FileText,
  Film,
  FolderInput,
  RotateCcw,
  Square,
  Trash2,
  X
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { formatDateTime, formatFileSize, resolveApiUrl } from '../utils/format.js';
import { SearchInput } from '../components/common/SearchInput.jsx';
import { AuthImage } from '../components/common/AuthImage.jsx';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { ButtonSpinner } from '../components/common/ButtonSpinner.jsx';

export function RecycleBinPage() {
  const { permissions } = useAuth();
  const canDelete = Boolean(permissions?.canDeleteRecords);
  const canEmptyBin = Boolean(permissions?.canEmptyRecycleBin);
  const toast = useToast();

  const [items, setItems] = useState(() => api.peek.recycleBin()?.items || []);
  const [projects, setProjects] = useState(() => api.peek.projects()?.projects || []);
  const [deletedClients, setDeletedClients] = useState(() => api.peek.recycleBin()?.clients || []);
  const [deletedProjects, setDeletedProjects] = useState(() => api.peek.recycleBin()?.projects || []);
  const [deletedRecords, setDeletedRecords] = useState(() => api.peek.recycleBin()?.records || []);
  const [loading, setLoading] = useState(
    () => api.peek.recycleBin() === undefined || api.peek.projects() === undefined
  );

  const [search, setSearch] = useState('');
  const [projectId, setProjectId] = useState('');
  const [fileKind, setFileKind] = useState('');
  const [selectedIds, setSelectedIds] = useState(new Set());

  const [previewItem, setPreviewItem] = useState(null);
  const [permDeleteItem, setPermDeleteItem] = useState(null);
  const [emptyBinOpen, setEmptyBinOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Fallback destination modal when original folder no longer exists
  const [folderPrompt, setFolderPrompt] = useState(null); // { fileId, fileIds?, projectId, projectName, folders, selectedFolderId }

  const requestSeqRef = useRef(0);
  const firstLoadRef = useRef(true);

  const loadData = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    try {
      const [binRes, projRes] = await Promise.all([
        api.recycleBin.list({ search, project_id: projectId, file_kind: fileKind }),
        api.projects.list()
      ]);
      if (seq !== requestSeqRef.current) return;
      setItems(binRes.items || []);
      setDeletedClients(binRes.clients || []);
      setDeletedProjects(binRes.projects || []);
      setDeletedRecords(binRes.records || []);
      setProjects(projRes.projects || []);
      setSelectedIds(new Set());
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      toast.error(err.message);
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [search, projectId, fileKind, toast]);

  useEffect(() => {
    if (firstLoadRef.current) {
      firstLoadRef.current = false;
      loadData();
      return undefined;
    }
    const t = setTimeout(loadData, 160);
    return () => clearTimeout(t);
  }, [loadData]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === items.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((i) => i.id)));
    }
  };

  const promptForDestinationFolder = async (fileOrBulkInfo) => {
    try {
      const res = await api.projects.listFolders(fileOrBulkInfo.projectId);
      const folders = res.folders || [];
      setFolderPrompt({
        ...fileOrBulkInfo,
        folders,
        selectedFolderId: folders[0]?.id || ''
      });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleRestoreSingle = async (item, targetFolderId = null) => {
    setBusy(true);
    try {
      await api.recycleBin.restore(item.id, targetFolderId);
      toast.success(`Restored "${item.original_name}" cleanly.`);
      setFolderPrompt(null);
      loadData();
    } catch (err) {
      if (err.details?.requiresTargetFolder) {
        await promptForDestinationFolder({
          fileId: item.id,
          projectId: item.project_id,
          projectName: item.project_name,
          title: item.original_name
        });
      } else {
        toast.error(err.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleBulkRestore = async () => {
    if (!selectedIds.size) return;
    setBusy(true);
    try {
      const res = await api.recycleBin.restoreBulk(Array.from(selectedIds));
      if (res.skipped?.length > 0) {
        toast.info(
          `Restored ${res.restoredCount} file(s). ${res.skipped.length} item(s) require selecting a destination folder.`
        );
      } else {
        toast.success(`Restored ${res.restoredCount} file(s) to original folders.`);
      }
      loadData();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreGroupItem = async (kind, item) => {
    setBusy(true);
    try {
      if (kind === 'client') {
        await api.recycleBin.restoreClient(item.id);
        toast.success(`Restored client "${item.full_name}" and its projects.`);
      } else if (kind === 'project') {
        await api.recycleBin.restoreProject(item.id);
        toast.success(`Restored project "${item.name}".`);
      } else {
        await api.recycleBin.restoreRecord(item.id);
        toast.success(`Restored ${item.label || item.entity_type}.`);
      }
      loadData();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!permDeleteItem) return;
    setBusy(true);
    try {
      const kind = permDeleteItem.kind || 'file';
      const item = permDeleteItem.item || permDeleteItem;
      let res;
      if (kind === 'client') {
        res = await api.recycleBin.permanentDeleteClient(item.id);
        toast.success(`Permanently deleted client "${item.full_name}" (${res.deletedFiles} storage object(s) purged).`);
      } else if (kind === 'project') {
        res = await api.recycleBin.permanentDeleteProject(item.id);
        toast.success(`Permanently deleted project "${item.name}" (${res.deletedFiles} storage object(s) purged).`);
      } else if (kind === 'record') {
        res = await api.recycleBin.permanentDeleteRecord(item.id);
        toast.success(`Permanently deleted ${item.label || item.entity_type}.`);
      } else {
        await api.recycleBin.permanentDelete(item.id);
        toast.success(`Permanently purged "${item.original_name}" from storage.`);
      }
      if (res?.storageFailures?.length > 0) {
        toast.info(`${res.storageFailures.length} storage object(s) could not be removed. See Activity Log.`);
      }
      setPermDeleteItem(null);
      loadData();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleEmptyRecycleBin = async () => {
    setBusy(true);
    try {
      const res = await api.recycleBin.empty();
      toast.success(`Permanently purged ${res.deletedCount} item(s) from Recycle Bin.`);
      setEmptyBinOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const totalBinCount =
    items.length + deletedClients.length + deletedProjects.length + deletedRecords.length;

  return (
    <div className="d-flex flex-column gap-4">
      <div className="lux-card marble-section-header p-3 p-md-4 d-flex flex-column gap-3">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div>
            <h5 className="fw-semibold mb-0">Studio Recycle Bin</h5>
            <div className="text-muted-custom small">
              Soft-deleted photographs and documents remain recoverable here until permanently purged
            </div>
          </div>

          <div className="d-flex flex-wrap align-items-center gap-2">
            {selectedIds.size > 0 && (
              <button
                type="button"
                className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
                disabled={busy}
                onClick={handleBulkRestore}
              >
                <RotateCcw size={14} /> Restore Selected ({selectedIds.size})
              </button>
            )}
            {canEmptyBin && totalBinCount > 0 && (
              <button
                type="button"
                className="btn btn-ghost-danger btn-sm d-inline-flex align-items-center gap-1"
                disabled={busy}
                onClick={() => setEmptyBinOpen(true)}
              >
                <Trash2 size={14} /> Empty Recycle Bin ({totalBinCount})
              </button>
            )}
          </div>
        </div>

        <div className="row g-2 align-items-center">
          <div className="col-md-5">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search deleted filename, original folder, client, project..."
            />
          </div>
          <div className="col-6 col-md-4">
            <select
              className="form-select"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.client_name}
                </option>
              ))}
            </select>
          </div>
          <div className="col-6 col-md-3">
            <select
              className="form-select"
              value={fileKind}
              onChange={(e) => setFileKind(e.target.value)}
            >
              <option value="">All File Types</option>
              <option value="image">Images</option>
              <option value="pdf">PDF Drawings</option>
              <option value="video">Videos</option>
              <option value="document">CAD / Documents</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-5 text-center text-soft">Loading deleted items...</div>
      ) : totalBinCount === 0 ? (
        <EmptyState
          icon={Trash2}
          title="Recycle Bin is empty"
          description="Deleted clients, projects, files, and records land here safely. Restore them or permanently delete them here."
        />
      ) : (
        <div className="d-flex flex-column gap-4">
          {deletedClients.length > 0 && (
            <div className="lux-card overflow-hidden">
              <div className="px-3 py-2 border-bottom small fw-semibold text-gold">
                Deleted Clients ({deletedClients.length})
              </div>
              <div className="table-responsive">
                <table className="lux-table">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Contents</th>
                      <th>Deleted On</th>
                      <th className="text-end">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deletedClients.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <div className="fw-medium text-white small">{c.display_name || c.full_name}</div>
                          <div className="text-muted-custom" style={{ fontSize: 11 }}>{c.phone}</div>
                        </td>
                        <td className="small text-soft">
                          {c.project_count} project(s) · {c.file_count} file(s) ({formatFileSize(Number(c.file_bytes || 0))})
                        </td>
                        <td className="small text-soft tabular-nums">
                          {formatDateTime(c.deleted_at)}
                          {c.deleted_by_name && <div className="text-muted-custom" style={{ fontSize: 10.5 }}>by {c.deleted_by_name}</div>}
                        </td>
                        <td className="text-end">
                          <div className="d-inline-flex align-items-center gap-1">
                            <button type="button" className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1" disabled={busy} onClick={() => handleRestoreGroupItem('client', c)}>
                              <RotateCcw size={13} /> Restore
                            </button>
                            {canDelete && (
                              <button type="button" className="btn btn-ghost-danger btn-sm p-2" disabled={busy} title="Permanently Delete" onClick={() => setPermDeleteItem({ kind: 'client', item: c })}>
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {deletedProjects.length > 0 && (
            <div className="lux-card overflow-hidden">
              <div className="px-3 py-2 border-bottom small fw-semibold text-gold">
                Deleted Projects ({deletedProjects.length})
              </div>
              <div className="table-responsive">
                <table className="lux-table">
                  <thead>
                    <tr>
                      <th>Project</th>
                      <th>Client</th>
                      <th>Contents</th>
                      <th>Deleted On</th>
                      <th className="text-end">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deletedProjects.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <div className="fw-medium text-white small">{p.name}</div>
                          <div className="text-gold" style={{ fontSize: 11 }}>{p.project_code}</div>
                        </td>
                        <td className="small text-soft">{p.client_name}</td>
                        <td className="small text-soft">
                          {p.folder_count} folder(s) · {p.file_count} file(s) ({formatFileSize(Number(p.file_bytes || 0))}) · {p.payment_count} payment(s) · {p.milestone_count} milestone(s) · {p.reminder_count} reminder(s) · {p.suggestion_count} suggestion(s) · {p.presentation_count} presentation(s)
                        </td>
                        <td className="small text-soft tabular-nums">
                          {formatDateTime(p.deleted_at)}
                          {p.deleted_by_name && <div className="text-muted-custom" style={{ fontSize: 10.5 }}>by {p.deleted_by_name}</div>}
                        </td>
                        <td className="text-end">
                          <div className="d-inline-flex align-items-center gap-1">
                            <button type="button" className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1" disabled={busy} onClick={() => handleRestoreGroupItem('project', p)}>
                              <RotateCcw size={13} /> Restore
                            </button>
                            {canDelete && (
                              <button type="button" className="btn btn-ghost-danger btn-sm p-2" disabled={busy} title="Permanently Delete" onClick={() => setPermDeleteItem({ kind: 'project', item: p })}>
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {deletedRecords.length > 0 && (
            <div className="lux-card overflow-hidden">
              <div className="px-3 py-2 border-bottom small fw-semibold text-gold">
                Deleted Records ({deletedRecords.length})
              </div>
              <div className="table-responsive">
                <table className="lux-table">
                  <thead>
                    <tr>
                      <th>Record</th>
                      <th>Type</th>
                      <th>Deleted On</th>
                      <th className="text-end">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deletedRecords.map((r) => (
                      <tr key={r.id}>
                        <td className="small text-white">{r.label || r.entity_type}</td>
                        <td className="small text-soft text-capitalize">{String(r.entity_type || '').replace(/_/g, ' ')}</td>
                        <td className="small text-soft tabular-nums">
                          {formatDateTime(r.deleted_at)}
                          {r.deleted_by_name && <div className="text-muted-custom" style={{ fontSize: 10.5 }}>by {r.deleted_by_name}</div>}
                        </td>
                        <td className="text-end">
                          <div className="d-inline-flex align-items-center gap-1">
                            <button type="button" className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1" disabled={busy} onClick={() => handleRestoreGroupItem('record', r)}>
                              <RotateCcw size={13} /> Restore
                            </button>
                            {canDelete && (
                              <button type="button" className="btn btn-ghost-danger btn-sm p-2" disabled={busy} title="Permanently Delete" onClick={() => setPermDeleteItem({ kind: 'record', item: r })}>
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {items.length > 0 && (
        <div className="lux-card overflow-hidden">
          <div className="table-responsive">
            <table className="lux-table">
              <thead>
                <tr>
                  <th style={{ width: 38 }}>
                    <button
                      type="button"
                      className="btn btn-sm p-0 border-0 text-gold"
                      onClick={toggleSelectAll}
                      title="Select all"
                    >
                      {selectedIds.size === items.length ? (
                        <CheckSquare size={16} />
                      ) : (
                        <Square size={16} />
                      )}
                    </button>
                  </th>
                  <th>File</th>
                  <th>Client &amp; Project</th>
                  <th>Original Folder</th>
                  <th>Deleted On</th>
                  <th className="text-end">Size</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const isSelected = selectedIds.has(item.id);
                  return (
                    <tr key={item.id}>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm p-0 border-0 text-gold"
                          onClick={() => toggleSelect(item.id)}
                        >
                          {isSelected ? <CheckSquare size={15} /> : <Square size={15} />}
                        </button>
                      </td>
                      <td>
                        <div className="d-flex align-items-center gap-2">
                          <div
                            className="gold-frame-thumb flex-shrink-0"
                            style={{ width: 48, height: 36, cursor: 'pointer' }}
                            onClick={() => item.file_kind === 'image' && setPreviewItem(item)}
                          >
                            {item.file_kind === 'image' ? (
                              <AuthImage src={resolveApiUrl(item.preview_url)} alt={item.original_name} />
                            ) : item.file_kind === 'pdf' ? (
                              <div className="w-100 h-100 d-flex align-items-center justify-content-center">
                                <FileText size={16} className="text-gold" />
                              </div>
                            ) : item.file_kind === 'video' ? (
                              <div className="w-100 h-100 d-flex align-items-center justify-content-center">
                                <Film size={16} className="text-gold" />
                              </div>
                            ) : (
                              <div className="w-100 h-100 d-flex align-items-center justify-content-center">
                                <FileSpreadsheet size={16} className="text-beige" />
                              </div>
                            )}
                          </div>
                          <div>
                            <div className="fw-medium text-white small">{item.original_name}</div>
                            <div className="text-muted-custom" style={{ fontSize: 11 }}>
                              {item.file_kind.toUpperCase()} · v{item.current_version || 1}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="small text-white">{item.client_name}</div>
                        <div className="text-gold" style={{ fontSize: 11 }}>{item.project_name}</div>
                      </td>
                      <td>
                        <span className="small text-soft">{item.folder_name}</span>
                        {!item.original_folder_exists && (
                          <div className="text-warning" style={{ fontSize: 10.5 }}>
                            Original folder deleted
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="small text-soft tabular-nums">
                          {formatDateTime(item.deleted_at)}
                        </div>
                        {item.deleted_by_name && (
                          <div className="text-muted-custom" style={{ fontSize: 10.5 }}>
                            by {item.deleted_by_name}
                          </div>
                        )}
                      </td>
                      <td className="text-end small tabular-nums">
                        {formatFileSize(item.file_size)}
                      </td>
                      <td className="text-end">
                        <div className="d-inline-flex align-items-center gap-1">
                          {item.file_kind === 'image' && (
                            <button
                              type="button"
                              className="btn btn-graphite btn-sm p-2"
                              onClick={() => setPreviewItem(item)}
                              title="Preview Deleted Image"
                            >
                              <Eye size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                            disabled={busy}
                            onClick={() => handleRestoreSingle(item)}
                          >
                            <RotateCcw size={13} /> Restore
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              className="btn btn-ghost-danger btn-sm p-2"
                              disabled={busy}
                              onClick={() => setPermDeleteItem({ kind: 'file', item })}
                              title="Permanently Delete"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
          )}
        </div>
      )}

      {/* Preview Deleted Image Lightbox */}
      {previewItem && (
        <div className="lightbox-backdrop no-print" onClick={() => setPreviewItem(null)}>
          <div
            className="d-flex align-items-center justify-content-between px-4 py-3 border-bottom"
            style={{ borderColor: 'rgba(166,124,61,0.25)', background: '#f6f1e8' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="fw-semibold text-white">{previewItem.original_name}</div>
              <div className="small text-soft">
                From {previewItem.client_name} · {previewItem.project_name} · {previewItem.folder_name}
              </div>
            </div>
            <div className="d-flex align-items-center gap-2">
              <button
                type="button"
                className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
                onClick={() => {
                  const target = previewItem;
                  setPreviewItem(null);
                  handleRestoreSingle(target);
                }}
              >
                <RotateCcw size={14} /> Restore File
              </button>
              <button
                type="button"
                className="btn btn-graphite btn-sm p-2"
                onClick={() => setPreviewItem(null)}
              >
                <X size={16} />
              </button>
            </div>
          </div>
          <div
            className="flex-grow-1 d-flex align-items-center justify-content-center p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <AuthImage
              src={resolveApiUrl(previewItem.preview_url)}
              alt={previewItem.original_name}
              style={{
                maxWidth: '90vw',
                maxHeight: '80vh',
                objectFit: 'contain',
                borderRadius: 12,
                border: '1px solid rgba(201,164,92,0.55)'
              }}
            />
          </div>
        </div>
      )}

      {/* Select Destination Folder Modal when original folder was deleted */}
      {folderPrompt && (
        <div className="lux-modal-backdrop" onClick={() => setFolderPrompt(null)}>
          <div
            className="lux-modal-dialog"
            style={{ maxWidth: 460 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lux-modal-header">
              <div className="d-flex align-items-center gap-2">
                <FolderInput size={17} className="text-gold" />
                <h6 className="mb-0 fw-semibold">Select Restore Destination Folder</h6>
              </div>
              <button
                type="button"
                className="btn btn-sm p-1 text-soft border-0"
                onClick={() => setFolderPrompt(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="lux-modal-body d-flex flex-column gap-3">
              <div className="small text-soft">
                The original folder for <strong className="text-white">{folderPrompt.title}</strong> in{' '}
                <strong className="text-gold">{folderPrompt.projectName}</strong> no longer exists. Choose
                a valid folder inside the project workspace:
              </div>
              <select
                className="form-select"
                value={folderPrompt.selectedFolderId}
                onChange={(e) =>
                  setFolderPrompt((prev) => ({ ...prev, selectedFolderId: e.target.value }))
                }
              >
                {folderPrompt.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="lux-modal-footer">
              <button
                type="button"
                className="btn btn-graphite"
                onClick={() => setFolderPrompt(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-gold d-inline-flex align-items-center gap-2"
                disabled={busy || !folderPrompt.selectedFolderId}
                onClick={() =>
                  handleRestoreSingle(
                    { id: folderPrompt.fileId, original_name: folderPrompt.title },
                    folderPrompt.selectedFolderId
                  )
                }
              >
                {busy && <ButtonSpinner size={14} />}
                <span>Restore Here</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(permDeleteItem)}
        title="Permanently Delete"
        message={
          permDeleteItem
            ? permDeleteItem.kind === 'client'
              ? `Permanently delete client "${permDeleteItem.item.full_name}", all its projects, records, and stored files? This action cannot be undone.`
              : permDeleteItem.kind === 'project'
                ? `Permanently delete project "${permDeleteItem.item.name}", its records, and all stored files? This action cannot be undone.`
                : permDeleteItem.kind === 'record'
                  ? `Permanently delete ${permDeleteItem.item.label || permDeleteItem.item.entity_type} and its stored images? This action cannot be undone.`
                  : `Permanently delete "${permDeleteItem.item.original_name}" and all its stored binaries? This action cannot be undone.`
            : ''
        }
        confirmLabel="Permanently Delete"
        loading={busy}
        onConfirm={handleConfirmPermanentDelete}
        onClose={() => setPermDeleteItem(null)}
      />

      <ConfirmModal
        open={emptyBinOpen}
        title="Empty Recycle Bin"
        message={`Permanently purge all ${totalBinCount} item(s) currently in the Recycle Bin (${deletedClients.length} client(s), ${deletedProjects.length} project(s), ${items.length} file(s), ${deletedRecords.length} record(s)) from database and storage? This action cannot be undone.`}
        confirmLabel="Empty Permanently"
        loading={busy}
        onConfirm={handleEmptyRecycleBin}
        onClose={() => setEmptyBinOpen(false)}
      />
    </div>
  );
}
