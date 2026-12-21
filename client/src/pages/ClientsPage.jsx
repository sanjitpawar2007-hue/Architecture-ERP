import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Eye,
  FolderOpen,
  Mail,
  Pencil,
  Phone,
  Plus,
  Trash2,
  Users
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { PROJECT_STATUSES } from '../utils/constants.js';
import { formatCurrency, formatFileSize } from '../utils/format.js';
import { SearchInput } from '../components/common/SearchInput.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { EmptyState } from '../components/common/EmptyState.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { ClientFormModal } from '../components/clients/ClientFormModal.jsx';

export function ClientsPage() {
  const { currencySymbol, permissions } = useAuth();
  const canFinancial = Boolean(permissions?.canAccessFinancials);
  const canDelete = Boolean(permissions?.canDeleteRecords);
  const toast = useToast();
  const navigate = useNavigate();

  const [clients, setClients] = useState(() => api.peek.clients()?.clients || []);
  const [loading, setLoading] = useState(() => api.peek.clients() === undefined);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [deletingClient, setDeletingClient] = useState(null);
  const [deleteImpact, setDeleteImpact] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const requestSeqRef = useRef(0);
  const firstLoadRef = useRef(true);

  const loadClients = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    try {
      const res = await api.clients.list({ search, status: statusFilter });
      if (seq !== requestSeqRef.current) return;
      setClients(res.clients || []);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      toast.error(err.message);
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [search, statusFilter, toast]);

  useEffect(() => {
    if (firstLoadRef.current) {
      firstLoadRef.current = false;
      loadClients();
      return undefined;
    }
    const t = setTimeout(loadClients, 180);
    return () => clearTimeout(t);
  }, [loadClients]);

  const requestDeleteClient = async (client) => {
    try {
      const res = await api.clients.deleteImpact(client.id);
      setDeleteImpact(res.impact || null);
      setDeletingClient(client);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingClient) return;
    setDeletingBusy(true);
    try {
      await api.clients.remove(deletingClient.id);
      toast.success(`Moved client "${deletingClient.full_name}" to Recycle Bin.`);
      setDeletingClient(null);
      setDeleteImpact(null);
      loadClients();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      {/* Toolbar */}
      <div className="lux-card marble-section-header p-3 p-md-4 d-flex flex-wrap align-items-center justify-content-between gap-3">
        <div className="d-flex flex-wrap align-items-center gap-2 flex-grow-1">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search clients..."
            className="flex-grow-1"
          />
          <select
            className="form-select"
            style={{ width: 190 }}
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
        </div>

        <button
          type="button"
          className="btn btn-gold d-inline-flex align-items-center gap-2"
          onClick={() => {
            setEditingClient(null);
            setFormModalOpen(true);
          }}
        >
          <Plus size={16} />
          Add New Client
        </button>
      </div>

      {/* Clients Table */}
      {loading ? (
        <div className="py-5 text-center text-soft">Loading...</div>
      ) : clients.length === 0 ? (
        <EmptyState
          icon={Users}
          title={search || statusFilter ? 'No clients found' : 'No clients yet'}
          description={
            search || statusFilter
              ? 'Try a different search or status.'
              : 'Add your first client to get started.'
          }
          actionLabel={search || statusFilter ? 'Reset Filters' : 'Add First Client'}
          onAction={() => {
            if (search || statusFilter) {
              setSearch('');
              setStatusFilter('');
            } else {
              setEditingClient(null);
              setFormModalOpen(true);
            }
          }}
        />
      ) : (
        <div className="lux-card overflow-hidden">
          <div className="table-responsive">
            <table className="lux-table">
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Contact</th>
                  <th>Project</th>
                  <th>Status</th>
                  <th className="text-end">Total Fee</th>
                  <th className="text-end">Pending</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div
                        className="fw-semibold text-white"
                        style={{ cursor: 'pointer' }}
                        onClick={() => navigate(`/clients/${c.id}`)}
                      >
                        {c.display_name || c.full_name}
                      </div>
                      <div className="text-muted-custom small">
                        {c.company || c.address || 'Private Client'}
                      </div>
                    </td>
                    <td>
                      <div className="small d-flex align-items-center gap-1 text-white">
                        <Phone size={12} className="text-gold" /> {c.phone}
                      </div>
                      {c.email && (
                        <div className="small d-flex align-items-center gap-1 text-soft">
                          <Mail size={12} className="text-muted-custom" /> {c.email}
                        </div>
                      )}
                    </td>
                    <td>
                      {c.primary_project_id ? (
                        <div>
                          <div className="fw-medium text-beige">{c.primary_project_name}</div>
                          <div className="text-muted-custom small">
                            {c.primary_project_location || '—'} · {c.project_count} project(s)
                          </div>
                        </div>
                      ) : (
                        <span className="text-muted-custom small">No projects yet</span>
                      )}
                    </td>
                    <td>
                      {c.primary_project_status ? (
                        <StatusBadge status={c.primary_project_status} />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="text-end tabular-nums fw-medium">
                      {canFinancial ? formatCurrency(c.total_contracted, currencySymbol) : '—'}
                    </td>
                    <td className="text-end tabular-nums fw-semibold text-gold">
                      {canFinancial ? formatCurrency(c.pending_amount, currencySymbol) : '—'}
                    </td>
                    <td className="text-end">
                      <div className="d-inline-flex align-items-center gap-1">
                        {c.primary_project_id && (
                          <button
                            type="button"
                            className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                            onClick={() => navigate(`/projects/${c.primary_project_id}`)}
                            title="Open Project Folders"
                          >
                            <FolderOpen size={14} className="text-gold" />
                            <span className="d-none d-xxl-inline">Open</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-graphite btn-sm p-2"
                          onClick={() => navigate(`/clients/${c.id}`)}
                          title="View Client Details"
                        >
                          <Eye size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-graphite btn-sm p-2"
                          onClick={() => {
                            setEditingClient(c);
                            setFormModalOpen(true);
                          }}
                          title="Edit Client"
                        >
                          <Pencil size={14} />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            className="btn btn-ghost-danger btn-sm p-2"
                            onClick={() => requestDeleteClient(c)}
                            title="Move Client to Recycle Bin"
                          >
                            <Trash2 size={14} />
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

      <ClientFormModal
        open={formModalOpen}
        client={editingClient}
        onClose={() => setFormModalOpen(false)}
        onSaved={loadClients}
      />

      <ConfirmModal
        open={Boolean(deletingClient)}
        title="Move Client to Recycle Bin"
        message={
          deletingClient
            ? `Move "${deletingClient.full_name}" to Recycle Bin? Nothing is deleted. You can restore it later.` +
              (deleteImpact
                ? ` Hidden items: ${deleteImpact.projects} project(s), ${deleteImpact.files} file(s) (${formatFileSize(Number(deleteImpact.file_bytes || 0))}), ${deleteImpact.payments} payment(s), ${deleteImpact.milestones} milestone(s).`
                : '')
            : ''
        }
        confirmLabel="Move to Recycle Bin"
        loading={deletingBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => {
          setDeletingClient(null);
          setDeleteImpact(null);
        }}
      />
    </div>
  );
}
