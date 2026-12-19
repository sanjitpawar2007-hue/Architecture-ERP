import { useEffect, useMemo, useState } from 'react';
import { FolderPlus, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { SUGGESTION_STATUSES } from '../../utils/constants.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';

export function AssignSuggestionModal({
  open,
  suggestion = null,
  projects = [],
  onClose,
  onAssigned
}) {
  const toast = useToast();

  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [status, setStatus] = useState('Suggested');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const clients = useMemo(() => {
    const map = new Map();
    for (const p of projects) {
      if (p.client_id && !map.has(p.client_id)) {
        map.set(p.client_id, { id: p.client_id, name: p.client_name });
      }
    }
    return Array.from(map.values());
  }, [projects]);

  const filteredProjects = useMemo(() => {
    if (!selectedClientId) return projects;
    return projects.filter((p) => p.client_id === selectedClientId);
  }, [projects, selectedClientId]);

  useEffect(() => {
    if (!open) return;
    setSelectedClientId(projects[0]?.client_id || '');
    setSelectedProjectId(projects[0]?.id || '');
    setStatus('Suggested');
    setNotes('');
  }, [open, projects]);

  if (!open || !suggestion) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedProjectId) {
      toast.error('Please select a target client project.');
      return;
    }

    setSaving(true);
    try {
      await api.suggestions.assign(suggestion.id, {
        project_id: selectedProjectId,
        status,
        architect_notes: notes.trim()
      });
      const proj = projects.find((p) => p.id === selectedProjectId);
      toast.success(
        `Associated "${suggestion.title}" with ${proj?.name || 'project'} (${status}).`
      );
      onAssigned?.();
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lux-modal-backdrop" onClick={() => !saving && onClose()}>
      <div className="lux-modal-dialog" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <FolderPlus size={18} className="text-gold" />
            <h6 className="mb-0 fw-semibold">Associate Suggestion with Client Project</h6>
          </div>
          <button type="button" className="btn btn-sm p-1 text-soft border-0" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="lux-modal-body d-flex flex-column gap-3">
            <div className="lux-surface p-3">
              <div className="small text-gold fw-semibold">{suggestion.category_name}</div>
              <div className="fw-semibold text-white">{suggestion.title}</div>
              <div className="text-muted-custom small mt-1">
                Creates a lightweight project reference without duplicating stored image binaries.
              </div>
            </div>

            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label">Client</label>
                <select
                  className="form-select"
                  value={selectedClientId}
                  onChange={(e) => {
                    const cid = e.target.value;
                    setSelectedClientId(cid);
                    const first = projects.find((p) => !cid || p.client_id === cid);
                    setSelectedProjectId(first?.id || '');
                  }}
                >
                  <option value="">All Clients</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label">Client Project *</label>
                <select
                  className="form-select"
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  required
                >
                  <option value="">Select Project...</option>
                  {filteredProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.project_code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="form-label">Initial Recommendation Status</label>
              <select
                className="form-select"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {SUGGESTION_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="form-label">Client Discussion Notes</label>
              <textarea
                className="form-control"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Proposed for ground floor formal living area..."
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
              disabled={saving || !projects.length}
            >
              {saving && <ButtonSpinner size={14} />}
              <span>{saving ? 'Linking...' : 'Link to Project'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
