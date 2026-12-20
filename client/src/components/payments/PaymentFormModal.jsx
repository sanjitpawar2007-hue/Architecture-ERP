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
  DEFAULT_MAX_UPLOAD_MB,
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
  const [storageStatus, setStorageStatus] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const receiptQueueRef = useRef([]);
  receiptQueueRef.current = receiptQueue;

  const maxUploadBytes = storageStatus?.maxUploadSizeBytes || DEFAULT_MAX_UPLOAD_BYTES;
  const maxUploadMb = storageStatus?.maxUploadSizeMb || DEFAULT_MAX_UPLOAD_MB;

  useEffect(() => {
    return () => {
      revokeUploadItems(receiptQueueRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setFieldErrors({});
    revokeUploadItems(receiptQueueRef.current);
    setReceiptQueue([]);
    api.files
      .storageStatus()
      .then((res) => setStorageStatus(res))
      .catch(() => {});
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
    const errors = {};
    if (!projectId) {
      errors.projectId = 'Please select a client project.';
    }
    if (!numericAmount || numericAmount <= 0) {
      errors.amount = 'Payment amount must be greater than zero.';
    }
    if (!paymentDate) {
      errors.paymentDate = 'Payment date is required.';
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      toast.error(Object.values(errors)[0]);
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

        <form onSubmit={handleSubmit} noValidate>
          <div className="lux-modal-body d-flex flex-column gap-3">
            <div>
              <div className="small text-gold fw-semibold text-uppercase mb-2">
                1. Client Project &amp; Balance
              </div>
              <label className="form-label">Client Project *</label>
              <select
                className={`form-select ${fieldErrors.projectId ? 'is-invalid' : ''}`}
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, projectId: undefined }));
                }}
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
              {fieldErrors.projectId && (
                <div className="invalid-feedback d-block">{fieldErrors.projectId}</div>
              )}
            </div>

            {activeSummary && (
              <div className="lux-surface p-3 d-flex flex-column gap-2">
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-2 border-bottom" style={{ borderColor: 'rgba(255,255,255,0.08)' }}>
                  <div className="small">
                    <span className="text-muted-custom">Client: </span>
                    <strong className="text-white">{activeSummary.client_name}</strong>
                    <span className="text-muted-custom"> · Project: </span>
                    <strong className="text-gold">{activeSummary.project_name}</strong>
                  </div>
                  <span className="small text-muted-custom tabular-nums">{activeSummary.project_code}</span>
                </div>
                <div className="row g-2 text-center">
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
              </div>
            )}

            <div className="small text-gold fw-semibold text-uppercase mt-1">
              2. Payment Details
            </div>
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
                  className={`form-control ${fieldErrors.amount ? 'is-invalid' : ''}`}
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, amount: undefined }));
                  }}
                  placeholder="e.g., 500000"
                  required
                />
                {fieldErrors.amount && (
                  <div className="invalid-feedback d-block">{fieldErrors.amount}</div>
                )}
              </div>

              <div className="col-md-4">
                <label className="form-label">Payment Date *</label>
                <input
                  type="date"
                  className={`form-control ${fieldErrors.paymentDate ? 'is-invalid' : ''}`}
                  value={paymentDate}
                  onChange={(e) => {
                    setPaymentDate(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, paymentDate: undefined }));
                  }}
                  required
                />
                {fieldErrors.paymentDate && (
                  <div className="invalid-feedback d-block">{fieldErrors.paymentDate}</div>
                )}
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
                <label className="form-label">Transaction Reference / UTR <span className="text-muted-custom">(Optional)</span></label>
                <input
                  type="text"
                  className="form-control"
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder="Reference or UTR number"
                />
              </div>

              {!isEdit && (
                <div className="col-12">
                  <label className="form-label">3. Upload Receipt (Image or PDF) <span className="text-muted-custom">(Optional)</span></label>
                  <UploadDropzone
                    items={receiptQueue}
                    profile="receipt"
                    maxMb={maxUploadMb}
                    maxFiles={1}
                    disabled={saving}
                    compact
                    onFilesSelected={(fileList) => {
                      const { nextItems, errors } = prepareQueuedFiles(fileList, receiptQueue, {
                        profile: 'receipt',
                        maxBytes: maxUploadBytes,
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
                <label className="form-label">Payment Notes <span className="text-muted-custom">(Optional)</span></label>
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
