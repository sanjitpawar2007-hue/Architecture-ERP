import { useCallback, useEffect, useState } from 'react';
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

  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [deletingClient, setDeletingClient] = useState(null);
  const [deleteImpact, setDeleteImpact] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const loadClients = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.clients.list({ search, status: statusFilter });
      setClients(res.clients || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, toast]);

  useEffect(() => {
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
      toast.success(`Moved client "${deletingClient.full_name}" to Recycle Bin. You can restore it there.`);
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
            placeholder="Search client name, phone, email, or project..."
            className="flex-grow-1"
          />
          <select
            className="form-select"
            style={{ width: 190 }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Project Statuses</option>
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
        <div className="py-5 text-center text-soft">Loading client directory...</div>
      ) : clients.length === 0 ? (
        <EmptyState
          icon={Users}
          title={search || statusFilter ? 'No clients match your search' : 'No clients added yet'}
          description={
            search || statusFilter
              ? 'Clear or adjust your search and status filters to view all firm clients.'
              : 'Add your first client to automatically initialize their isolated architectural project workspace and 10 default folders.'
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
                  <th>Primary Project Workspace</th>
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
                        {c.full_name}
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
                            <span className="d-none d-xxl-inline">Workspace</span>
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
            ? `Move "${deletingClient.full_name}" to the Recycle Bin? Nothing is deleted now. ` +
              (deleteImpact
                ? `This also hides ${deleteImpact.projects} project(s), ${deleteImpact.folders} folder(s), ${deleteImpact.files} file(s) (${formatFileSize(Number(deleteImpact.file_bytes || 0))}), ${deleteImpact.payments} payment(s), ${deleteImpact.milestones} milestone(s), ${deleteImpact.suggestions} suggestion link(s) and ${deleteImpact.presentations} presentation(s). `
                : '') +
              'You can restore the client from Recycle Bin at any time. Only a permanent delete from Recycle Bin removes data.'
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
