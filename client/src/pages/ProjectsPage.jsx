import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  FolderKanban,
  FolderOpen,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Upload
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { PROJECT_STATUSES } from '../utils/constants.js';
import {
  calculateProjectDuration,
  formatCurrency,
  formatDate,
  formatFileSize,
  getFileContentUrl
} from '../utils/format.js';
import { SearchInput } from '../components/common/SearchInput.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { ProjectFormModal } from '../components/projects/ProjectFormModal.jsx';
import { FileUploadModal } from '../components/files/FileUploadModal.jsx';

export function ProjectsPage() {
  const { currencySymbol, permissions } = useAuth();
  const canFinancial = Boolean(permissions?.canAccessFinancials);
  const canDelete = Boolean(permissions?.canDeleteRecords);
  const toast = useToast();
  const navigate = useNavigate();

  const [projects, setProjects] = useState([]);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [clientFilter, setClientFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [deletingProject, setDeletingProject] = useState(null);
  const [deleteImpact, setDeleteImpact] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [uploadProject, setUploadProject] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [projRes, clientRes] = await Promise.all([
        api.projects.list({ search, status: statusFilter, client_id: clientFilter }),
        api.clients.list()
      ]);
      setProjects(projRes.projects || []);
      setClients(clientRes.clients || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, clientFilter, toast]);

  useEffect(() => {
    const t = setTimeout(loadData, 180);
    return () => clearTimeout(t);
  }, [loadData]);

  const requestDeleteProject = async (project) => {
    try {
      const res = await api.projects.deleteImpact(project.id);
      setDeleteImpact(res.impact || null);
      setDeletingProject(project);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingProject) return;
    setDeletingBusy(true);
    try {
      await api.projects.remove(deletingProject.id);
      toast.success(`Moved project "${deletingProject.name}" to Recycle Bin. You can restore it there.`);
      setDeletingProject(null);
      setDeleteImpact(null);
      loadData();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      <div className="lux-card marble-section-header p-3 p-md-4 d-flex flex-wrap align-items-center justify-content-between gap-3">
        <div className="d-flex flex-wrap align-items-center gap-2 flex-grow-1">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search project name, code, location, client..."
            className="flex-grow-1"
          />
          <select
            className="form-select"
            style={{ width: 175 }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Statuses</option>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            className="form-select"
            style={{ width: 210 }}
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
          >
            <option value="">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.full_name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          className="btn btn-gold d-inline-flex align-items-center gap-2"
          onClick={() => {
            setEditingProject(null);
            setModalOpen(true);
          }}
        >
          <Plus size={16} />
          New Project
        </button>
      </div>

      {loading ? (
        <div className="py-5 text-center text-soft">Loading architectural projects...</div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title={
            search || statusFilter || clientFilter
              ? 'No projects match your filters'
              : 'No architectural projects yet'
          }
          description={
            search || statusFilter || clientFilter
              ? 'Clear your active search, status, or client filters to view all studio projects.'
              : clients.length === 0
                ? 'Add a client first (or create a client + initial project together) to initialize 10 dedicated architectural folders.'
                : 'Create a project for any client to automatically initialize 10 dedicated architectural folders.'
          }
          actionLabel={
            search || statusFilter || clientFilter
              ? 'Reset Filters'
              : clients.length === 0
                ? 'Add Client & Workspace'
                : 'Create First Project'
          }
          onAction={() => {
            if (search || statusFilter || clientFilter) {
              setSearch('');
              setStatusFilter('');
              setClientFilter('');
            } else if (clients.length === 0) {
              navigate('/clients');
            } else {
              setEditingProject(null);
              setModalOpen(true);
            }
          }}
        />
      ) : (
        <div className="row g-4">
          {projects.map((p) => {
            const total = Number(p.total_amount || 0);
            const received = Number(p.received_amount || 0);
            const paidPct = total > 0 ? Math.min(Math.round((received / total) * 100), 100) : 0;

            return (
              <div key={p.id} className="col-12 col-md-6 col-xl-4">
                <div className="lux-card lux-card-interactive h-100 d-flex flex-column overflow-hidden">
                  <div
                    className="project-thumb-wrap rounded-0 border-0"
                    style={{ cursor: 'pointer' }}
                    onClick={() => navigate(`/projects/${p.id}`)}
                  >
                    {p.cover_image_file_id ? (
                      <img src={getFileContentUrl(p.cover_image_file_id)} alt={p.name} />
                    ) : (
                      <div className="w-100 h-100 d-flex align-items-center justify-content-center text-muted-custom small">
                        No Project Cover Yet
                      </div>
                    )}
                    <div className="position-absolute top-0 start-0 m-3">
                      <span
                        className="px-2 py-1 rounded-2 small fw-semibold"
                        style={{
                          background: 'rgba(9,10,13,0.82)',
                          border: '1px solid rgba(201,169,110,0.35)',
                          color: '#c9a96e'
                        }}
                      >
                        {p.project_code}
                      </span>
                    </div>
                    <div className="position-absolute top-0 end-0 m-3">
                      <StatusBadge status={p.status} />
                    </div>
                  </div>

                  <div className="p-4 d-flex flex-column flex-grow-1 gap-3">
                    <div>
                      <h5
                        className="fw-semibold mb-1 text-truncate"
                        style={{ cursor: 'pointer' }}
                        onClick={() => navigate(`/projects/${p.id}`)}
                      >
                        {p.name}
                      </h5>
                      <div className="text-gold small fw-medium">{p.client_name}</div>
                      <div className="text-soft small d-flex align-items-center gap-1 mt-1">
                        <MapPin size={13} className="text-muted-custom flex-shrink-0" />
                        <span className="text-truncate">{p.location || 'Location TBD'}</span>
                      </div>
                    </div>

                    <div className="lux-surface p-3 d-flex flex-column gap-2 small">
                      <div className="d-flex justify-content-between">
                        <span className="text-muted-custom d-inline-flex align-items-center gap-1">
                          <Calendar size={12} /> Timeline
                        </span>
                        <span className="text-white tabular-nums">
                          {formatDate(p.start_date)} → {formatDate(p.expected_completion_date)}
                        </span>
                      </div>
                      <div className="d-flex justify-content-between">
                        <span className="text-muted-custom">Duration</span>
                        <span className="text-soft">
                          {calculateProjectDuration(p.start_date, p.expected_completion_date)}
                        </span>
                      </div>
                      <div className="d-flex justify-content-between">
                        <span className="text-muted-custom">Workspace Assets</span>
                        <span className="text-beige tabular-nums">
                          {p.folder_count} folders · {p.file_count} files ({p.image_count} imgs)
                        </span>
                      </div>
                    </div>

                    {canFinancial && (
                      <div>
                        <div className="d-flex justify-content-between small mb-1 tabular-nums">
                          <span className="text-soft">
                            Collected: <strong className="text-white">{formatCurrency(received, currencySymbol)}</strong>
                          </span>
                          <span className="text-gold">
                            Pending: {formatCurrency(p.pending_amount, currencySymbol)}
                          </span>
                        </div>
                        <div
                          className="w-100 rounded-pill overflow-hidden"
                          style={{ height: 5, background: 'rgba(255,255,255,0.08)' }}
                        >
                          <div style={{ width: `${paidPct}%`, height: '100%', background: '#c9a96e' }} />
                        </div>
                      </div>
                    )}

                    <div className="d-flex align-items-center justify-content-between gap-2 pt-2 border-top mt-auto" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                      <button
                        type="button"
                        className="btn btn-gold btn-sm flex-grow-1 d-inline-flex align-items-center justify-content-center gap-2"
                        onClick={() => navigate(`/projects/${p.id}`)}
                      >
                        <FolderOpen size={15} />
                        Open Workspace
                      </button>
                      <button
                        type="button"
                        className="btn btn-gold-outline btn-upload-animated btn-sm p-2"
                        onClick={() => setUploadProject(p)}
                        title="Upload Files to Project Folder"
                      >
                        <Upload size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-graphite btn-sm p-2"
                        onClick={() => {
                          setEditingProject(p);
                          setModalOpen(true);
                        }}
                        title="Edit Project"
                      >
                        <Pencil size={14} />
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          className="btn btn-ghost-danger btn-sm p-2"
                          onClick={() => requestDeleteProject(p)}
                          title="Move Project to Recycle Bin"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ProjectFormModal
        open={modalOpen}
        project={editingProject}
        clients={clients}
        onClose={() => setModalOpen(false)}
        onSaved={(proj) => {
          loadData();
          if (!editingProject && proj?.id) {
            navigate(`/projects/${proj.id}`);
          }
        }}
      />

      <ConfirmModal
        open={Boolean(deletingProject)}
        title="Move Project to Recycle Bin"
        message={
          deletingProject
            ? `Move "${deletingProject.name}" to the Recycle Bin? Nothing is deleted now. ` +
              (deleteImpact
                ? `This also hides ${deleteImpact.folders} folder(s), ${deleteImpact.files} file(s) (${formatFileSize(Number(deleteImpact.file_bytes || 0))}), ${deleteImpact.revisions} revision(s), ${deleteImpact.payments} payment(s), ${deleteImpact.milestones} milestone(s), ${deleteImpact.reminders} reminder(s), ${deleteImpact.suggestions} suggestion link(s) and ${deleteImpact.presentations} presentation(s). `
                : '') +
              'You can restore the project from Recycle Bin at any time. Only a permanent delete from Recycle Bin removes data.'
            : ''
        }
        confirmLabel="Move to Recycle Bin"
        loading={deletingBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => {
          setDeletingProject(null);
          setDeleteImpact(null);
        }}
      />

      <FileUploadModal
        open={Boolean(uploadProject)}
        fixedProject={uploadProject}
        onClose={() => setUploadProject(null)}
        onUploaded={(_files, dest) => {
          loadData();
          if (dest?.projectId && dest?.folderId) {
            navigate(`/projects/${dest.projectId}?folder=${dest.folderId}`);
          }
        }}
      />
    </div>
  );
}
