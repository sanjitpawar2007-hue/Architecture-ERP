import { useEffect, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { REMINDER_PRIORITIES, REMINDER_STATUSES } from '../../utils/constants.js';
import { toInputDate } from '../../utils/format.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';

export function ReminderModal({
  open,
  projectId = '',
  projects = [],
  reminder = null,
  onClose,
  onSaved
}) {
  const toast = useToast();
  const isEdit = Boolean(reminder);

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueTime, setDueTime] = useState('10:00');
  const [priority, setPriority] = useState('Medium');
  const [status, setStatus] = useState('Pending');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (reminder) {
      setSelectedProjectId(reminder.project_id || projectId || '');
      setTitle(reminder.title || '');
      setDueDate(toInputDate(reminder.due_date) || new Date().toISOString().slice(0, 10));
      setDueTime(reminder.due_time || '10:00');
      setPriority(reminder.priority || 'Medium');
      setStatus(reminder.status || 'Pending');
      setDescription(reminder.description || '');
    } else {
      setSelectedProjectId(projectId || projects[0]?.id || '');
      setTitle('');
      setDueDate(new Date().toISOString().slice(0, 10));
      setDueTime('10:00');
      setPriority('Medium');
      setStatus('Pending');
      setDescription('');
    }
  }, [open, reminder, projectId, projects]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !dueDate) {
      toast.error('Reminder title and due date are required.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        project_id: selectedProjectId || null,
        title: title.trim(),
        due_date: dueDate,
        due_time: dueTime || '09:00',
        priority,
        status,
        description: description.trim()
      };
      const res = isEdit
        ? await api.reminders.update(reminder.id, payload)
        : await api.reminders.create(payload);

      toast.success(isEdit ? 'Reminder updated.' : 'Reminder scheduled.');
      onSaved?.(res.reminder);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lux-modal-backdrop" onClick={() => !saving && onClose()}>
      <div className="lux-modal-dialog" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <BellRing size={17} className="text-gold" />
            <h6 className="mb-0 fw-semibold">{isEdit ? 'Edit Reminder' : 'Schedule Reminder'}</h6>
          </div>
          <button
            type="button"
            className="btn btn-sm p-1 text-soft border-0"
            onClick={() => !saving && onClose()}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="lux-modal-body d-flex flex-column gap-3">
            {!projectId && (
              <div>
                <label className="form-label">Related Project</label>
                <select
                  className="form-select"
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                >
                  <option value="">General Studio Reminder</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.client_name ? `— ${p.client_name}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="form-label">Reminder Title *</label>
              <input
                type="text"
                className="form-control"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Present updated lighting moodboard to client"
                required
              />
            </div>

            <div className="row g-3">
              <div className="col-6 col-md-4">
                <label className="form-label">Due Date *</label>
                <input
                  type="date"
                  className="form-control"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  required
                />
              </div>
              <div className="col-6 col-md-3">
                <label className="form-label">Time</label>
                <input
                  type="time"
                  className="form-control"
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value)}
                />
              </div>
              <div className="col-6 col-md-2">
                <label className="form-label">Priority</label>
                <select
                  className="form-select"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  {REMINDER_PRIORITIES.map((pr) => (
                    <option key={pr} value={pr}>
                      {pr}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-6 col-md-3">
                <label className="form-label">Status</label>
                <select
                  className="form-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  {REMINDER_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="form-label">Description &amp; Notes</label>
              <textarea
                className="form-control"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Agenda, site engineer contact, or drawing sheets required..."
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
              <span>{saving ? 'Saving...' : isEdit ? 'Save Reminder' : 'Create Reminder'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
