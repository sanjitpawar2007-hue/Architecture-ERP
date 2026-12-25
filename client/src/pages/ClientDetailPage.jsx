import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CreditCard,
  FolderKanban,
  FolderOpen,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Upload
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { formatCurrency, formatDate, getFileContentUrl } from '../utils/format.js';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { AuthImage } from '../components/common/AuthImage.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { ClientFormModal } from '../components/clients/ClientFormModal.jsx';
import { ProjectFormModal } from '../components/projects/ProjectFormModal.jsx';
import { FileUploadModal } from '../components/files/FileUploadModal.jsx';

export function ClientDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { currencySymbol, permissions } = useAuth();
  const canFinancial = Boolean(permissions?.canAccessFinancials);
  const toast = useToast();

  const [data, setData] = useState(() => api.peek.client(id) || null);
  const [loading, setLoading] = useState(() => api.peek.client(id) === undefined);
  const [editOpen, setEditOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [uploadProject, setUploadProject] = useState(null);
  const [uploadAllOpen, setUploadAllOpen] = useState(false);

  const loadClient = useCallback(async () => {
    if (api.peek.client(id) === undefined) setLoading(true);
    try {
      const res = await api.clients.get(id);
      setData(res);
    } catch (err) {
      toast.error(err.message);
      navigate('/clients');
    } finally {
      setLoading(false);
    }
  }, [id, toast, navigate]);

  useEffect(() => {
    loadClient();
  }, [loadClient]);

  if (loading || !data) {
    return <div className="py-5 text-center text-soft">Loading client profile...</div>;
  }

  const { client, projects, payments, summary } = data;

  return (
    <div className="d-flex flex-column gap-4">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <Link to="/clients" className="btn btn-graphite btn-sm d-inline-flex align-items-center gap-2">
          <ArrowLeft size={15} /> Back to Clients
        </Link>
        <div className="d-flex align-items-center gap-2">
          <button
            type="button"
            className="btn btn-graphite btn-sm d-inline-flex align-items-center gap-1"
            onClick={() => setEditOpen(true)}
          >
            <Pencil size={14} /> Edit Client
          </button>
          {projects.length > 0 && (
            <button
              type="button"
              className="btn btn-gold-outline btn-upload-animated btn-sm d-inline-flex align-items-center gap-1"
              onClick={() => setUploadAllOpen(true)}
            >
              <Upload size={14} /> Upload Files
            </button>
          )}
          {canFinancial && projects.length > 0 && (
            <Link
              to="/payments"
              className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
            >
              <CreditCard size={14} /> Record Payment
            </Link>
          )}
          <button
            type="button"
            className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
            onClick={() => setNewProjectOpen(true)}
          >
            <Plus size={15} /> Assign New Project
          </button>
        </div>
      </div>

      {/* Client Dossier Header */}
      <div className="lux-card marble-project-overview p-4">
        <div className="row g-4 align-items-center">
          <div className="col-lg-7">
            <div className="text-gold small fw-semibold text-uppercase mb-1">Client Dossier</div>
            <h3 className="fw-bold mb-2">{client.display_name || client.full_name}</h3>
            {client.company && <div className="text-beige small mb-2">{client.company}</div>}
            <div className="d-flex flex-wrap gap-3 small text-soft">
              <span className="d-inline-flex align-items-center gap-1">
                <Phone size={14} className="text-gold" /> {client.phone}
              </span>
              {client.email && (
                <span className="d-inline-flex align-items-center gap-1">
                  <Mail size={14} className="text-gold" /> {client.email}
                </span>
              )}
              {client.address && (
                <span className="d-inline-flex align-items-center gap-1">
                  <MapPin size={14} className="text-gold" /> {client.address}
                </span>
              )}
            </div>
            {client.notes && (
              <div className="lux-surface p-3 mt-3 small text-soft">{client.notes}</div>
            )}
          </div>

          <div className="col-lg-5">
            <div className="row g-2">
              <div className="col-6">
                <div className="lux-surface p-3">
                  <div className="text-muted-custom small">Projects / Files</div>
                  <div className="fs-5 fw-bold tabular-nums">
                    {summary.projectCount} / {summary.totalFiles}
                  </div>
                </div>
              </div>
              {canFinancial && (
                <>
                  <div className="col-6">
                    <div className="lux-surface p-3">
                      <div className="text-muted-custom small">Total Contracted</div>
                      <div className="fs-5 fw-bold tabular-nums">
                        {formatCurrency(summary.totalContracted, currencySymbol)}
                      </div>
                    </div>
                  </div>
                  <div className="col-6">
                    <div className="lux-surface p-3">
                      <div className="text-muted-custom small">Total Received</div>
                      <div className="fs-5 fw-bold tabular-nums" style={{ color: '#30b879' }}>
                        {formatCurrency(summary.totalReceived, currencySymbol)}
                      </div>
                    </div>
                  </div>
                  <div className="col-6">
                    <div className="lux-surface p-3">
                      <div className="text-muted-custom small">Pending Balance</div>
                      <div className="fs-5 fw-bold tabular-nums text-gold">
                        {formatCurrency(summary.pendingAmount, currencySymbol)}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Assigned Projects */}
      <div className="lux-card p-4">
        <div className="d-flex align-items-center justify-content-between mb-3">
          <h6 className="fw-semibold mb-0">Isolated Project Workspaces ({projects.length})</h6>
        </div>
        {projects.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No project workspaces assigned yet"
            description={`Create ${client.display_name || client.full_name}'s first architectural project to initialize 10 dedicated folders for drawings, renders, and site files.`}
            actionLabel="Assign First Project"
            onAction={() => setNewProjectOpen(true)}
          />
        ) : (
        <div className="row g-3">
          {projects.map((p) => (
            <div key={p.id} className="col-md-6 col-xl-4">
              <div className="lux-surface p-3 h-100 d-flex flex-column gap-3">
                <div className="project-thumb-wrap">
                  {p.cover_image_file_id ? (
                    <AuthImage src={getFileContentUrl(p.cover_image_file_id)} alt={p.name} />
                  ) : (
                    <div className="w-100 h-100 d-flex align-items-center justify-content-center text-muted-custom small">
                      No Cover Uploaded
                    </div>
                  )}
                  <div className="position-absolute top-0 end-0 m-2">
                    <StatusBadge status={p.status} />
                  </div>
                </div>

                <div>
                  <div className="small text-gold fw-semibold">{p.project_code}</div>
                  <h6 className="fw-semibold mb-1">{p.name}</h6>
                  <div className="text-soft small">{p.location || 'Location TBD'}</div>
                  <div className="text-muted-custom small mt-1">
                    {p.folder_count} folders · {p.file_count} files ({p.image_count} images)
                  </div>
                </div>

                <div className="d-flex justify-content-between align-items-center gap-2 pt-2 border-top mt-auto" style={{ borderColor: 'rgba(140,107,61,0.28)' }}>
                  <div className="small tabular-nums">
                    {canFinancial ? (
                      <>
                        <span className="text-soft">Pending: </span>
                        <span className="fw-semibold text-gold">
                          {formatCurrency(p.pending_amount, currencySymbol)}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-custom">{p.folder_count} folders</span>
                    )}
                  </div>
                  <div className="d-flex gap-1">
                    <button
                      type="button"
                      className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                      onClick={() =>
                        setUploadProject({
                          ...p,
                          client_name: client.display_name || client.full_name
                        })
                      }
                      title="Upload directly to a folder of this project"
                    >
                      <Upload size={13} /> Upload
                    </button>
                    <button
                      type="button"
                      className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
                      onClick={() => navigate(`/projects/${p.id}`)}
                    >
                      <FolderOpen size={14} /> Folders
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
        )}
      </div>

      {/* Client Payment History (Owner & Admin Only) */}
      {canFinancial && (
      <div className="lux-card overflow-hidden">
        <div className="p-3 p-md-4 border-bottom d-flex justify-content-between align-items-center" style={{ borderColor: 'rgba(150,120,75,0.16)' }}>
          <h6 className="fw-semibold mb-0">Client Payment History</h6>
          <div className="d-flex align-items-center gap-2">
            {projects.length > 0 && (
              <Link to="/payments" className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1">
                <Plus size={14} /> Record Payment
              </Link>
            )}
            <Link to="/payments" className="btn btn-graphite btn-sm">
              Manage All Payments
            </Link>
          </div>
        </div>
        <div className="table-responsive">
          <table className="lux-table">
            <thead>
              <tr>
                <th>Receipt #</th>
                <th>Project</th>
                <th>Type</th>
                <th>Date</th>
                <th>Method & Ref</th>
                <th>Status</th>
                <th className="text-end">Amount</th>
              </tr>
            </thead>
            <tbody>
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center text-soft py-4">
                    No payments recorded for this client yet.
                  </td>
                </tr>
              ) : (
                payments.map((pay) => (
                  <tr key={pay.id}>
                    <td className="fw-medium text-gold tabular-nums">{pay.receipt_number}</td>
                    <td>{pay.project_name}</td>
                    <td>{pay.payment_type}</td>
                    <td className="tabular-nums">{formatDate(pay.payment_date)}</td>
                    <td className="small text-soft">
                      {pay.payment_method}
                      {pay.transaction_ref ? ` · ${pay.transaction_ref}` : ''}
                    </td>
                    <td>
                      <StatusBadge status={pay.status} />
                    </td>
                    <td className="text-end fw-semibold tabular-nums">
                      {formatCurrency(pay.amount, currencySymbol)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      <ClientFormModal
        open={editOpen}
        client={client}
        onClose={() => setEditOpen(false)}
        onSaved={loadClient}
      />

      <ProjectFormModal
        open={newProjectOpen}
        clients={[client]}
        defaultClientId={client.id}
        onClose={() => setNewProjectOpen(false)}
        onSaved={(proj) => {
          loadClient();
          if (proj?.id) navigate(`/projects/${proj.id}`);
        }}
      />

      <FileUploadModal
        open={Boolean(uploadProject) || uploadAllOpen}
        fixedProject={uploadProject}
        projects={
          uploadProject
            ? []
            : projects.map((p) => ({ ...p, client_id: client.id, client_name: client.display_name || client.full_name }))
        }
        defaultClientId={client.id}
        onClose={() => {
          setUploadProject(null);
          setUploadAllOpen(false);
        }}
        onUploaded={(_files, dest) => {
          loadClient();
          if (dest?.projectId && dest?.folderId) {
            navigate(`/projects/${dest.projectId}?folder=${dest.folderId}`);
          }
        }}
      />
    </div>
  );
}
