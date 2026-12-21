import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FolderOpen, PenTool, Upload } from 'lucide-react';
import { api } from '../services/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { DRAWING_TYPES } from '../utils/constants.js';
import { SearchInput } from '../components/common/SearchInput.jsx';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { FileCard } from '../components/files/FileCard.jsx';
import { FilePreviewModal } from '../components/files/FilePreviewModal.jsx';
import { FileUploadModal } from '../components/files/FileUploadModal.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';

const DRAWING_TABS = [
  { value: '', label: 'All Plans & Designs' },
  { value: '2D Floor Plan', label: '2D Floor Plans' },
  { value: '3D Render', label: '3D Renders' },
  { value: 'Elevation Design', label: 'Elevations' },
  { value: 'Section Drawing', label: 'Sections' },
  { value: 'PDF Architectural Drawing', label: 'PDF Drawings' },
  { value: 'Interior Layout', label: 'Interior Layouts' }
];

export function PlansDesignsPage() {
  const toast = useToast();
  const navigate = useNavigate();

  const [files, setFiles] = useState(() => api.peek.plansDesigns()?.files || []);
  const [clients, setClients] = useState(() => api.peek.clients()?.clients || []);
  const [projects, setProjects] = useState(() => api.peek.projects()?.projects || []);
  const [loading, setLoading] = useState(
    () => api.peek.plansDesigns() === undefined || api.peek.projects() === undefined
  );

  const [clientId, setClientId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [drawingType, setDrawingType] = useState('');
  const [fileKind, setFileKind] = useState('');
  const [search, setSearch] = useState('');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState(null);
  const [deletingFile, setDeletingFile] = useState(null);

  const loadMeta = useCallback(async () => {
    try {
      const [cRes, pRes] = await Promise.all([api.clients.list(), api.projects.list()]);
      setClients(cRes.clients || []);
      setProjects(pRes.projects || []);
    } catch (err) {
      toast.error(err.message);
    }
  }, [toast]);

  const requestSeqRef = useRef(0);
  const firstLoadRef = useRef(true);

  const loadDrawings = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    try {
      const res = await api.files.plansDesigns({
        client_id: clientId,
        project_id: projectId,
        drawing_type: drawingType,
        file_kind: fileKind,
        search
      });
      if (seq !== requestSeqRef.current) return;
      setFiles(res.files || []);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      toast.error(err.message);
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [clientId, projectId, drawingType, fileKind, search, toast]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    if (firstLoadRef.current) {
      firstLoadRef.current = false;
      loadDrawings();
      return undefined;
    }
    const t = setTimeout(loadDrawings, 180);
    return () => clearTimeout(t);
  }, [loadDrawings]);

  // Project-wise grouping preserves strict project separation
  const groupedByProject = useMemo(() => {
    const map = new Map();
    for (const f of files) {
      if (!map.has(f.project_id)) {
        map.set(f.project_id, {
          project_id: f.project_id,
          project_name: f.project_name,
          project_code: f.project_code,
          project_status: f.project_status,
          client_name: f.client_name,
          items: []
        });
      }
      map.get(f.project_id).items.push(f);
    }
    return Array.from(map.values());
  }, [files]);

  const handleDelete = async () => {
    if (!deletingFile) return;
    try {
      await api.files.remove(deletingFile.id);
      toast.success(`Deleted "${deletingFile.original_name}".`);
      setDeletingFile(null);
      loadDrawings();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      <div className="lux-card marble-section-header p-3 p-md-4 d-flex flex-column gap-3">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div>
            <h5 className="fw-semibold mb-0">Plans, Drawings & Architectural Designs</h5>
            <div className="text-muted-custom small">
              2D floor plans, 3D renders, elevations, sections, interior layouts & PDF working sets
            </div>
          </div>

          <button
            type="button"
            className="btn btn-gold-outline btn-upload-animated d-inline-flex align-items-center gap-2"
            onClick={() => setUploadOpen(true)}
            disabled={projects.length === 0}
          >
            <Upload size={16} />
            Upload Plan / Drawing
          </button>
        </div>

        {/* Drawing Type Tabs */}
        <div className="d-flex flex-wrap gap-2">
          {DRAWING_TABS.map((tab) => (
            <button
              key={tab.value || 'all'}
              type="button"
              className={`btn btn-sm ${
                drawingType === tab.value ? 'btn-gold' : 'btn-graphite'
              }`}
              onClick={() => setDrawingType(tab.value)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="row g-2">
          <div className="col-12 col-md-4">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search sheet no., drawing title, project..."
            />
          </div>
          <div className="col-12 col-sm-4 col-md-3">
            <select
              className="form-select"
              value={clientId}
              onChange={(e) => {
                setClientId(e.target.value);
                setProjectId('');
              }}
            >
              <option value="">All Clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name || c.full_name}
                </option>
              ))}
            </select>
          </div>
          <div className="col-12 col-sm-4 col-md-3">
            <select
              className="form-select"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">All Projects</option>
              {projects
                .filter((p) => !clientId || p.client_id === clientId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="col-12 col-sm-4 col-md-2">
            <select
              className="form-select"
              value={fileKind}
              onChange={(e) => setFileKind(e.target.value)}
            >
              <option value="">All File Types</option>
              <option value="pdf">PDF Sheets</option>
              <option value="image">Images / Renders</option>
              <option value="document">CAD / Docs</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-5 text-center text-soft">Loading architectural plans & drawings...</div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={PenTool}
          title="Create a project first to upload plans & drawings"
          description="Architectural floor plans, elevations, sections, and PDF sets live inside each project's isolated workspace."
          actionLabel="Go to Projects"
          onAction={() => navigate('/projects')}
        />
      ) : groupedByProject.length === 0 ? (
        <EmptyState
          icon={PenTool}
          title="No architectural plans match your filters"
          description="Upload 2D plans, PDF blueprints, elevations, or 3D renders to a client's project folder."
          actionLabel={projects.length > 0 ? 'Upload Drawing' : undefined}
          onAction={() => setUploadOpen(true)}
        />
      ) : (
        <div className="d-flex flex-column gap-4">
          {groupedByProject.map((group) => (
            <div key={group.project_id} className="lux-card p-3 p-md-4">
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3 pb-3 border-bottom" style={{ borderColor: 'rgba(150,120,75,0.16)' }}>
                <div>
                  <div className="d-flex align-items-center gap-2">
                    <span className="small fw-semibold text-gold">{group.project_code}</span>
                    <StatusBadge status={group.project_status} />
                  </div>
                  <h6 className="fw-semibold mb-0 mt-1">
                    {group.project_name} <span className="text-soft fw-normal">· {group.client_name}</span>
                  </h6>
                </div>
                <Link
                  to={`/projects/${group.project_id}`}
                  className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                >
                  <FolderOpen size={14} className="text-gold" /> Open Workspace
                </Link>
              </div>

              <div className="row g-3">
                {group.items.map((item) => (
                  <div key={item.id} className="col-12 col-sm-6 col-md-4 col-xl-3">
                    <FileCard
                      file={item}
                      onPreview={setPreviewFile}
                      onDelete={setDeletingFile}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <FileUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        projects={projects}
        defaultClientId={clientId}
        defaultProjectId={projectId}
        defaultCategory="plans_drawings"
        defaultDrawingType={drawingType || DRAWING_TYPES[0]}
        title="Upload Architectural Plan or Design"
        onPreviewFile={(file) => setPreviewFile(file)}
        onUploaded={(savedFiles, dest) => {
          if (search.trim()) setSearch('');
          if (clientId && dest?.clientId && clientId !== dest.clientId) {
            setClientId(dest.clientId);
          }
          if (projectId && dest?.projectId && projectId !== dest.projectId) {
            setProjectId(dest.projectId);
          }
          if (drawingType && savedFiles?.[0]?.drawing_type !== drawingType) {
            setDrawingType(savedFiles?.[0]?.drawing_type || '');
          }
          if (fileKind && savedFiles?.[0]?.file_kind && savedFiles[0].file_kind !== fileKind) {
            setFileKind('');
          }
          loadDrawings();
        }}
      />

      <FilePreviewModal
        file={previewFile}
        files={files}
        onSelectFile={setPreviewFile}
        onClose={() => setPreviewFile(null)}
        onUpdated={loadDrawings}
        onDeleted={loadDrawings}
      />

      <ConfirmModal
        open={Boolean(deletingFile)}
        title="Delete Drawing / Design"
        message={
          deletingFile
            ? `Permanently remove "${deletingFile.original_name}" from ${deletingFile.project_name}?`
            : ''
        }
        onConfirm={handleDelete}
        onClose={() => setDeletingFile(null)}
      />
    </div>
  );
}
