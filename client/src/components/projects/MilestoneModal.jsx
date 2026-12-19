import { useEffect, useState } from 'react';
import { Flag, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { MILESTONE_STATUSES } from '../../utils/constants.js';
import { toInputDate } from '../../utils/format.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';

export function MilestoneModal({
  open,
  projectId,
  projects = [],
  milestone = null,
  onClose,
  onSaved
}) {
  const toast = useToast();
  const isEdit = Boolean(milestone);

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState('Pending');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (milestone) {
      setSelectedProjectId(milestone.project_id || projectId || '');
      setTitle(milestone.title || '');
      setDueDate(toInputDate(milestone.due_date) || new Date().toISOString().slice(0, 10));
      setStatus(milestone.status || 'Pending');
      setDescription(milestone.description || '');
    } else {
      setSelectedProjectId(projectId || projects[0]?.id || '');
      setTitle('');
      setDueDate(new Date().toISOString().slice(0, 10));
      setStatus('Pending');
      setDescription('');
    }
  }, [open, milestone, projectId, projects]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !dueDate || (!isEdit && !selectedProjectId)) {
      toast.error('Project, milestone title, and due date are required.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        due_date: dueDate,
        status,
        description: description.trim()
      };
      const res = isEdit
        ? await api.milestones.update(milestone.id, payload)
        : await api.projects.createMilestone(selectedProjectId, payload);

      toast.success(isEdit ? 'Milestone updated.' : 'Project milestone added.');
      onSaved?.(res.milestone);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lux-modal-backdrop" onClick={onClose}>
      <div className="lux-modal-dialog" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <Flag size={17} className="text-gold" />
            <h6 className="mb-0 fw-semibold">{isEdit ? 'Edit Milestone' : 'Add Project Milestone'}</h6>
          </div>
          <button type="button" className="btn btn-sm p-1 text-soft border-0" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="lux-modal-body d-flex flex-column gap-3">
            {!projectId && !isEdit && (
              <div>
                <label className="form-label">Project *</label>
                <select
                  className="form-select"
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  required
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {p.client_name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="form-label">Milestone Title *</label>
              <input
                type="text"
                className="form-control"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Structural Drawing Release / Site Slab Inspection"
                required
              />
            </div>

            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label">Target Due Date *</label>
                <input
                  type="date"
                  className="form-control"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  required
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">Status</label>
                <select
                  className="form-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  {MILESTONE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="form-label">Deliverable Notes</label>
              <textarea
                className="form-control"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Key checklist items or stakeholder review notes..."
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
              <span>{saving ? 'Saving...' : isEdit ? 'Save Milestone' : 'Add Milestone'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
