import { AlertTriangle, X } from 'lucide-react';
import { ButtonSpinner } from './ButtonSpinner.jsx';

export function ConfirmModal({
  open,
  title = 'Confirm Action',
  message,
  confirmLabel = 'Delete',
  danger = true,
  loading = false,
  onConfirm,
  onClose
}) {
  if (!open) return null;

  return (
    <div className="lux-modal-backdrop" onClick={onClose}>
      <div
        className="lux-modal-dialog"
        style={{ maxWidth: 460 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <AlertTriangle size={18} style={{ color: danger ? '#d15b5b' : '#c9a96e' }} />
            <h6 className="mb-0 fw-semibold">{title}</h6>
          </div>
          <button
            type="button"
            className="btn btn-sm p-1 text-soft border-0"
            onClick={onClose}
            disabled={loading}
          >
            <X size={18} />
          </button>
        </div>
        <div className="lux-modal-body">
          <p className="text-soft mb-0">{message}</p>
        </div>
        <div className="lux-modal-footer">
          <button type="button" className="btn btn-graphite" onClick={onClose} disabled={loading}>
            Cancel
          </button>
          <button
            type="button"
            className={`${danger ? 'btn btn-ghost-danger fw-semibold' : 'btn btn-gold'} d-inline-flex align-items-center gap-2`}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading && <ButtonSpinner size={14} />}
            <span>{loading ? 'Processing...' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
