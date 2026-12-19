import { useEffect, useMemo, useRef, useState } from 'react';
import { CreditCard, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { PAYMENT_METHODS, PAYMENT_STATUSES, PAYMENT_TYPES } from '../../utils/constants.js';
import { formatCurrency, toInputDate } from '../../utils/format.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';
import { UploadDropzone } from '../common/UploadDropzone.jsx';
import {
  DEFAULT_MAX_UPLOAD_BYTES,
  prepareQueuedFiles,
  revokeUploadItems
} from '../../services/uploadService.js';

export function PaymentFormModal({
  open,
  payment = null,
  projectSummaries = [],
  defaultProjectId = '',
  onClose,
  onSaved
}) {
  const toast = useToast();
  const { currencySymbol } = useAuth();
  const isEdit = Boolean(payment);

  const [projectId, setProjectId] = useState('');
  const [paymentType, setPaymentType] = useState('Installment');
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer (NEFT/RTGS)');
  const [transactionRef, setTransactionRef] = useState('');
  const [status, setStatus] = useState('Received');
  const [notes, setNotes] = useState('');
  const [receiptQueue, setReceiptQueue] = useState([]);
  const [saving, setSaving] = useState(false);
  const receiptQueueRef = useRef([]);
  receiptQueueRef.current = receiptQueue;

  useEffect(() => {
    return () => {
      revokeUploadItems(receiptQueueRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    revokeUploadItems(receiptQueueRef.current);
    setReceiptQueue([]);
    if (payment) {
      setProjectId(payment.project_id || '');
      setPaymentType(payment.payment_type || 'Installment');
      setAmount(payment.amount ?? '');
      setPaymentDate(toInputDate(payment.payment_date) || new Date().toISOString().slice(0, 10));
      setPaymentMethod(payment.payment_method || 'Bank Transfer (NEFT/RTGS)');
      setTransactionRef(payment.transaction_ref || '');
      setStatus(payment.status || 'Received');
      setNotes(payment.notes || '');
    } else {
      setProjectId(defaultProjectId || projectSummaries[0]?.project_id || '');
      setPaymentType('Installment');
      setAmount('');
      setPaymentDate(new Date().toISOString().slice(0, 10));
      setPaymentMethod('Bank Transfer (NEFT/RTGS)');
      setTransactionRef('');
      setStatus('Received');
      setNotes('');
    }
  }, [open, payment, defaultProjectId, projectSummaries]);

  const activeSummary = useMemo(
    () => projectSummaries.find((p) => p.project_id === projectId),
    [projectSummaries, projectId]
  );

  if (!open) return null;

  const numericAmount = Number(amount || 0);
  const previousReceivedContribution =
    isEdit && payment.status === 'Received' ? Number(payment.amount || 0) : 0;
  const nextReceivedContribution = status === 'Received' ? numericAmount : 0;

  const projectedPending = activeSummary
    ? Math.max(
      Number(activeSummary.pending_amount || 0) +
      previousReceivedContribution -
      nextReceivedContribution,
      0
    )
    : 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!projectId) {
      toast.error('Please select a project.');
      return;
    }
    if (!numericAmount || numericAmount <= 0) {
      toast.error('Payment amount must be greater than zero.');
      return;
    }

    setSaving(true);
    try {
      if (isEdit) {
        const res = await api.payments.update(payment.id, {
          payment_type: paymentType,
          amount: numericAmount,
          payment_date: paymentDate,
          payment_method: paymentMethod,
          transaction_ref: transactionRef.trim(),
          status,
          notes: notes.trim()
        });
        toast.success(`Updated payment record ${res.payment.receipt_number}.`);
        onSaved?.(res.payment);
      } else {
        const formData = new FormData();
        formData.append('project_id', projectId);
        formData.append('payment_type', paymentType);
        formData.append('amount', String(numericAmount));
        formData.append('payment_date', paymentDate);
        formData.append('payment_method', paymentMethod);
        formData.append('transaction_ref', transactionRef.trim());
        formData.append('status', status);
        formData.append('notes', notes.trim());
        if (receiptQueue[0]?.file) {
          formData.append('receipt', receiptQueue[0].file);
        }

        const res = await api.payments.create(formData);
        revokeUploadItems(receiptQueue);
        setReceiptQueue([]);
        toast.success(`Recorded payment ${res.payment.receipt_number}.`);
        onSaved?.(res.payment);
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
      <div className="lux-modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <CreditCard size={18} className="text-gold" />
            <h6 className="mb-0 fw-semibold">
              {isEdit ? `Edit Payment — ${payment.receipt_number}` : 'Record Client Payment'}
            </h6>
          </div>
          <button type="button" className="btn btn-sm p-1 text-soft border-0" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="lux-modal-body d-flex flex-column gap-3">
            <div>
              <label className="form-label">Client Project *</label>
              <select
                className="form-select"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                disabled={isEdit || Boolean(defaultProjectId)}
                required
              >
                <option value="">Select Project...</option>
                {projectSummaries.map((p) => (
                  <option key={p.project_id} value={p.project_id}>
                    {p.client_name} — {p.project_name} ({p.project_code})
                  </option>
                ))}
              </select>
            </div>

            {activeSummary && (
              <div className="lux-surface p-3 row g-2 text-center">
                <div className="col-4">
                  <div className="text-muted-custom" style={{ fontSize: 11 }}>Total Project Fee</div>
                  <div className="fw-semibold tabular-nums">
                    {formatCurrency(activeSummary.total_amount, currencySymbol)}
                  </div>
                </div>
                <div className="col-4">
                  <div className="text-muted-custom" style={{ fontSize: 11 }}>Total Received</div>
                  <div className="fw-semibold tabular-nums" style={{ color: '#30b879' }}>
                    {formatCurrency(activeSummary.received_amount, currencySymbol)}
                  </div>
                </div>
                <div className="col-4">
                  <div className="text-muted-custom" style={{ fontSize: 11 }}>
                    {numericAmount > 0 ? 'Remaining After Save' : 'Remaining Balance'}
                  </div>
                  <div className="fw-semibold tabular-nums text-gold">
                    {formatCurrency(
                      numericAmount > 0 ? projectedPending : activeSummary.pending_amount,
                      currencySymbol
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label">Payment Type *</label>
                <select
                  className="form-select"
                  value={paymentType}
                  onChange={(e) => setPaymentType(e.target.value)}
                >
                  {PAYMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label">Amount ({currencySymbol}) *</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  className="form-control"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g., 500000"
                  required
                />
              </div>

              <div className="col-md-4">
                <label className="form-label">Payment Date *</label>
                <input
                  type="date"
                  className="form-control"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                />
              </div>
              <div className="col-md-4">
                <label className="form-label">Payment Method</label>
                <select
                  className="form-select"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label">Record Status</label>
                <select
                  className="form-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  {PAYMENT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className={isEdit ? 'col-12' : 'col-md-6'}>
                <label className="form-label">Transaction Reference / UTR (Optional)</label>
                <input
                  type="text"
                  className="form-control"
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder="e.g., HDFC9928174612"
                />
              </div>

              {!isEdit && (
                <div className="col-12">
                  <label className="form-label">Upload Receipt (Image or PDF)</label>
                  <UploadDropzone
                    items={receiptQueue}
                    profile="receipt"
                    maxMb={100}
                    maxFiles={1}
                    disabled={saving}
                    compact
                    onFilesSelected={(fileList) => {
                      const { nextItems, errors } = prepareQueuedFiles(fileList, receiptQueue, {
                        profile: 'receipt',
                        maxBytes: DEFAULT_MAX_UPLOAD_BYTES,
                        maxFiles: 1
                      });
                      if (errors.length > 0) toast.error(errors.join(' '));
                      setReceiptQueue(nextItems);
                    }}
                    onRemoveItem={() => {
                      revokeUploadItems(receiptQueue);
                      setReceiptQueue([]);
                    }}
                  />
                </div>
              )}

              <div className="col-12">
                <label className="form-label">Payment Notes</label>
                <textarea
                  className="form-control"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Advance or installment stage notes..."
                />
              </div>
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
              <span>{saving ? 'Saving...' : isEdit ? 'Update Payment Record' : 'Save Payment Entry'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
