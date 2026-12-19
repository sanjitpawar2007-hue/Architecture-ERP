import { useEffect, useState } from 'react';
import { Building2, UserPlus, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { PROJECT_STATUSES } from '../../utils/constants.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';

export function ClientFormModal({ open, client = null, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(client);

  const [createInitialProject, setCreateInitialProject] = useState(true);
  const [form, setForm] = useState({
    full_name: '',
    phone: '',
    email: '',
    address: '',
    company: '',
    notes: '',
    project_name: '',
    project_location: '',
    start_date: new Date().toISOString().slice(0, 10),
    expected_completion_date: '',
    project_status: 'Planning',
    total_amount: ''
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (client) {
      setCreateInitialProject(false);
      setForm({
        full_name: client.full_name || '',
        phone: client.phone || '',
        email: client.email || '',
        address: client.address || '',
        company: client.company || '',
        notes: client.notes || '',
        project_name: '',
        project_location: '',
        start_date: new Date().toISOString().slice(0, 10),
        expected_completion_date: '',
        project_status: 'Planning',
        total_amount: ''
      });
    } else {
      setCreateInitialProject(true);
      setForm({
        full_name: '',
        phone: '',
        email: '',
        address: '',
        company: '',
        notes: '',
        project_name: '',
        project_location: '',
        start_date: new Date().toISOString().slice(0, 10),
        expected_completion_date: '',
        project_status: 'Planning',
        total_amount: ''
      });
    }
  }, [open, client]);

  if (!open) return null;

  const setField = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.full_name.trim() || !form.phone.trim()) {
      toast.error('Client full name and phone number are required.');
      return;
    }
    if (!isEdit && createInitialProject && !form.project_name.trim()) {
      toast.error('Project name is required when initializing a workspace.');
      return;
    }
    if (
      !isEdit &&
      createInitialProject &&
      form.expected_completion_date &&
      new Date(form.expected_completion_date) < new Date(form.start_date)
    ) {
      toast.error('Expected completion date cannot be earlier than starting date.');
      return;
    }

    setSaving(true);
    try {
      if (isEdit) {
        const res = await api.clients.update(client.id, {
          full_name: form.full_name.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          address: form.address.trim(),
          company: form.company.trim(),
          notes: form.notes.trim()
        });
        toast.success('Client profile updated.');
        onSaved?.(res);
      } else {
        const res = await api.clients.create({
          ...form,
          full_name: form.full_name.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          address: form.address.trim(),
          company: form.company.trim(),
          notes: form.notes.trim(),
          project_name: createInitialProject ? form.project_name.trim() : '',
          project_location: createInitialProject ? (form.project_location || form.address).trim() : '',
          total_amount: createInitialProject ? Number(form.total_amount || 0) : 0
        });
        toast.success(
          res.project
            ? `Added ${res.client.full_name} and created "${res.project.name}" with 10 default folders.`
            : `Added client ${res.client.full_name}.`
        );
        onSaved?.(res);
      }
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lux-modal-backdrop" onClick={onClose}>
      <div className="lux-modal-dialog lux-modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <UserPlus size={18} className="text-gold" />
            <h6 className="mb-0 fw-semibold">
              {isEdit ? `Edit Client — ${client.full_name}` : 'Add New Client & Project Workspace'}
            </h6>
          </div>
          <button
            type="button"
            className="btn btn-sm p-1 text-soft border-0"
            onClick={onClose}
            disabled={saving}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="lux-modal-body d-flex flex-column gap-4">
            <div>
              <div className="small text-gold fw-semibold text-uppercase mb-2">
                Client Details
              </div>
              <div className="row g-3">
                <div className="col-md-6">
                  <label className="form-label">Full Name *</label>
                  <input
                    type="text"
                    className="form-control"
                    value={form.full_name}
                    onChange={(e) => setField('full_name', e.target.value)}
                    placeholder="e.g., Mr. Rajesh Sharma"
                    required
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label">Phone Number *</label>
                  <input
                    type="text"
                    className="form-control"
                    value={form.phone}
                    onChange={(e) => setField('phone', e.target.value)}
                    placeholder="+91 98204 55190"
                    required
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label">Email Address</label>
                  <input
                    type="email"
                    className="form-control"
                    value={form.email}
                    onChange={(e) => setField('email', e.target.value)}
                    placeholder="client@domain.com"
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label">Company / Family Entity</label>
                  <input
                    type="text"
                    className="form-control"
                    value={form.company}
                    onChange={(e) => setField('company', e.target.value)}
                    placeholder="Optional"
                  />
                </div>
                <div className="col-12">
                  <label className="form-label">Client Address</label>
                  <input
                    type="text"
                    className="form-control"
                    value={form.address}
                    onChange={(e) => setField('address', e.target.value)}
                    placeholder="Street, Area, City, PIN"
                  />
                </div>
              </div>
            </div>

            {!isEdit && (
              <div className="lux-surface p-3 p-md-4">
                <div className="d-flex align-items-center justify-content-between mb-3">
                  <div className="d-flex align-items-center gap-2 small text-gold fw-semibold text-uppercase">
                    <Building2 size={15} />
                    <span>Dedicated Project Workspace (Auto-creates 10 Folders)</span>
                  </div>
                  <div className="form-check form-switch mb-0">
                    <input
                      id="toggleInitialProject"
                      type="checkbox"
                      className="form-check-input"
                      checked={createInitialProject}
                      onChange={(e) => setCreateInitialProject(e.target.checked)}
                    />
                    <label htmlFor="toggleInitialProject" className="form-check-label small text-soft">
                      Create now
                    </label>
                  </div>
                </div>

                {createInitialProject && (
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label">Project Name *</label>
                    <input
                      type="text"
                      className="form-control"
                      value={form.project_name}
                      onChange={(e) => setField('project_name', e.target.value)}
                      placeholder="e.g., Mr. Sharma – Villa Project"
                      required={createInitialProject}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Project Site Location</label>
                    <input
                      type="text"
                      className="form-control"
                      value={form.project_location}
                      onChange={(e) => setField('project_location', e.target.value)}
                      placeholder="e.g., Alibaug, Maharashtra"
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Project Starting Date *</label>
                    <input
                      type="date"
                      className="form-control"
                      value={form.start_date}
                      onChange={(e) => setField('start_date', e.target.value)}
                      required={createInitialProject}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Expected Completion Date</label>
                    <input
                      type="date"
                      className="form-control"
                      value={form.expected_completion_date}
                      onChange={(e) => setField('expected_completion_date', e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Project Status</label>
                    <select
                      className="form-select"
                      value={form.project_status}
                      onChange={(e) => setField('project_status', e.target.value)}
                    >
                      {PROJECT_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Total Project Fee / Amount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      className="form-control"
                      value={form.total_amount}
                      onChange={(e) => setField('total_amount', e.target.value)}
                      placeholder="e.g., 4500000"
                    />
                  </div>
                </div>
                )}
              </div>
            )}

            <div>
              <label className="form-label">Architect Brief & Notes</label>
              <textarea
                className="form-control"
                rows={3}
                value={form.notes}
                onChange={(e) => setField('notes', e.target.value)}
                placeholder="Design preferences, Vastu requirements, material constraints, consultation notes..."
              />
            </div>
          </div>

          <div className="lux-modal-footer">
            <button type="button" className="btn btn-graphite" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-gold d-inline-flex align-items-center gap-2"
              disabled={saving}
            >
              {saving && <ButtonSpinner size={14} />}
              <span>{saving ? 'Saving...' : isEdit ? 'Save Client Changes' : 'Create Client & Workspace'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
