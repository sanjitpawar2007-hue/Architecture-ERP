import { useEffect, useState } from 'react';
import { FolderKanban, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { PROJECT_STATUSES } from '../../utils/constants.js';
import { toInputDate } from '../../utils/format.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';

export function ProjectFormModal({
  open,
  project = null,
  clients = [],
  defaultClientId = '',
  onClose,
  onSaved
}) {
  const toast = useToast();
  const isEdit = Boolean(project);

  const [form, setForm] = useState({
    client_id: '',
    name: '',
    location: '',
    start_date: new Date().toISOString().slice(0, 10),
    expected_completion_date: '',
    actual_completion_date: '',
    status: 'Planning',
    total_amount: '',
    notes: ''
  });
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    if (!open) return;
    setFieldErrors({});
    if (project) {
      setForm({
        client_id: project.client_id || '',
        name: project.name || '',
        location: project.location || '',
        start_date: toInputDate(project.start_date) || new Date().toISOString().slice(0, 10),
        expected_completion_date: toInputDate(project.expected_completion_date),
        actual_completion_date: toInputDate(project.actual_completion_date),
        status: project.status || 'Planning',
        total_amount: project.total_amount ?? '',
        notes: project.notes || ''
      });
    } else {
      setForm({
        client_id: defaultClientId || clients[0]?.id || '',
        name: '',
        location: '',
        start_date: new Date().toISOString().slice(0, 10),
        expected_completion_date: '',
        actual_completion_date: '',
        status: 'Planning',
        total_amount: '',
        notes: ''
      });
    }
  }, [open, project, clients, defaultClientId]);

  if (!open) return null;

  const setField = (k, v) => {
    setForm((prev) => ({ ...prev, [k]: v }));
    setFieldErrors((prev) => {
      if (!prev[k]) return prev;
      const next = { ...prev };
      delete next[k];
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errors = {};
    if (!form.client_id) {
      errors.client_id = 'Please select a client.';
    }
    if (!form.name.trim()) {
      errors.name = 'Project name is required.';
    }
    if (
      form.expected_completion_date &&
      form.start_date &&
      new Date(form.expected_completion_date) < new Date(form.start_date)
    ) {
      errors.expected_completion_date = 'Expected completion date cannot be earlier than start date.';
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      toast.error(Object.values(errors)[0]);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        client_id: form.client_id,
        name: form.name.trim(),
        location: form.location.trim(),
        start_date: form.start_date,
        expected_completion_date: form.expected_completion_date || null,
        actual_completion_date: form.actual_completion_date || null,
        status: form.status,
        total_amount: Number(form.total_amount || 0),
        notes: form.notes.trim()
      };

      const res = isEdit
        ? await api.projects.update(project.id, payload)
        : await api.projects.create(payload);

      toast.success(
        isEdit
          ? 'Project details updated.'
          : `Created project "${res.project.name}" with 10 isolated architectural folders.`
      );
      onSaved?.(res.project);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lux-modal-backdrop" onClick={onClose}>
      <div className="lux-modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <FolderKanban size={18} className="text-gold" />
            <h6 className="mb-0 fw-semibold">
              {isEdit ? `Edit Project — ${project.name}` : 'Create New Architectural Project'}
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

        <form onSubmit={handleSubmit} noValidate>
          <div className="lux-modal-body d-flex flex-column gap-4">
            <div>
              <div className="small text-gold fw-semibold text-uppercase mb-2">
                1. Client &amp; Project Details
              </div>
              <div className="row g-3">
                <div className="col-md-6">
                  <label className="form-label">Assigned Client *</label>
                  <select
                    className={`form-select ${fieldErrors.client_id ? 'is-invalid' : ''}`}
                    value={form.client_id}
                    onChange={(e) => setField('client_id', e.target.value)}
                    disabled={isEdit || Boolean(defaultClientId)}
                    required
                  >
                    <option value="">Select Client...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.full_name}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.client_id && (
                    <div className="invalid-feedback d-block">{fieldErrors.client_id}</div>
                  )}
                </div>

                <div className="col-md-6">
                  <label className="form-label">Project Status</label>
                  <select
                    className="form-select"
                    value={form.status}
                    onChange={(e) => setField('status', e.target.value)}
                  >
                    {PROJECT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-md-7">
                  <label className="form-label">Project Name *</label>
                  <input
                    type="text"
                    className={`form-control ${fieldErrors.name ? 'is-invalid' : ''}`}
                    value={form.name}
                    onChange={(e) => setField('name', e.target.value)}
                    placeholder="e.g., Courtyard Residence – Phase 1"
                    required
                  />
                  {fieldErrors.name && (
                    <div className="invalid-feedback d-block">{fieldErrors.name}</div>
                  )}
                </div>

                <div className="col-md-5">
                  <label className="form-label">Project Site Location <span className="text-muted-custom">(Optional)</span></label>
                  <input
                    type="text"
                    className="form-control"
                    value={form.location}
                    onChange={(e) => setField('location', e.target.value)}
                    placeholder="Site address or city"
                  />
                </div>
              </div>
            </div>

            <div className="lux-surface p-3">
              <div className="small text-gold fw-semibold text-uppercase mb-2">
                2. Timeline &amp; Budget
              </div>
              <div className="row g-3">
                <div className="col-md-4">
                  <label className="form-label">Starting Date *</label>
                  <input
                    type="date"
                    className="form-control"
                    value={form.start_date}
                    onChange={(e) => setField('start_date', e.target.value)}
                    required
                  />
                </div>

                <div className="col-md-4">
                  <label className="form-label">Expected Completion <span className="text-muted-custom">(Optional)</span></label>
                  <input
                    type="date"
                    className={`form-control ${fieldErrors.expected_completion_date ? 'is-invalid' : ''}`}
                    value={form.expected_completion_date}
                    onChange={(e) => setField('expected_completion_date', e.target.value)}
                  />
                  {fieldErrors.expected_completion_date && (
                    <div className="invalid-feedback d-block">
                      {fieldErrors.expected_completion_date}
                    </div>
                  )}
                </div>

                <div className="col-md-4">
                  <label className="form-label">Actual Completion <span className="text-muted-custom">(Optional)</span></label>
                  <input
                    type="date"
                    className="form-control"
                    value={form.actual_completion_date}
                    onChange={(e) => setField('actual_completion_date', e.target.value)}
                  />
                </div>

                <div className="col-md-6">
                  <label className="form-label">Total Project Amount (₹) <span className="text-muted-custom">(Optional)</span></label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    className="form-control"
                    value={form.total_amount}
                    onChange={(e) => setField('total_amount', e.target.value)}
                    placeholder="0"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="form-label">3. Scope &amp; Architectural Notes <span className="text-muted-custom">(Optional)</span></label>
              <textarea
                className="form-control"
                rows={3}
                value={form.notes}
                onChange={(e) => setField('notes', e.target.value)}
                placeholder="Site area, structural brief, special deliverables..."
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
              <span>{saving ? 'Saving...' : isEdit ? 'Save Project' : 'Create Project Workspace'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
