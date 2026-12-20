import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  FileText,
  IndianRupee,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  Trash2,
  Wallet
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { PAYMENT_STATUSES } from '../utils/constants.js';
import { formatCurrency, formatDate, getFileContentUrl } from '../utils/format.js';
import { StatCard } from '../components/common/StatCard.jsx';
import { SearchInput } from '../components/common/SearchInput.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { PaymentFormModal } from '../components/payments/PaymentFormModal.jsx';
import { ReceiptInvoiceModal } from '../components/payments/ReceiptInvoiceModal.jsx';

export function PaymentsPage() {
  const { currencySymbol } = useAuth();
  const toast = useToast();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [viewTab, setViewTab] = useState('history'); // 'history' | 'summaries'
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [clientFilter, setClientFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState(null);
  const [defaultProjectId, setDefaultProjectId] = useState('');
  const [deletingPayment, setDeletingPayment] = useState(null);
  const [receiptModal, setReceiptModal] = useState({
    open: false,
    mode: 'receipt',
    payment: null,
    summary: null
  });

  const loadPayments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.payments.list({
        search,
        status: statusFilter,
        client_id: clientFilter
      });
      setData(res);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, clientFilter, toast]);

  useEffect(() => {
    const t = setTimeout(loadPayments, 180);
    return () => clearTimeout(t);
  }, [loadPayments]);

  const handleMarkReceived = async (pay) => {
    try {
      await api.payments.update(pay.id, { status: 'Received' });
      toast.success(`Marked ${pay.receipt_number} as Received.`);
      loadPayments();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeletePayment = async () => {
    if (!deletingPayment) return;
    try {
      await api.payments.remove(deletingPayment.id);
      toast.success(`Deleted payment record ${deletingPayment.receipt_number}.`);
      setDeletingPayment(null);
      loadPayments();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const totals = data?.totals || {
    totalContracted: 0,
    totalReceived: 0,
    totalAdvance: 0,
    totalInstallments: 0,
    totalPending: 0
  };
  const summaries = data?.projectSummaries || [];
  const payments = data?.payments || [];

  const uniqueClients = Array.from(
    new Map(summaries.map((s) => [s.client_id, { id: s.client_id, name: s.client_name }])).values()
  );

  return (
    <div className="d-flex flex-column gap-4">
      {/* Financial KPIs */}
      <div className="row g-3">
        <div className="col-md-4">
          <StatCard
            label="Total Contracted Value"
            value={formatCurrency(totals.totalContracted, currencySymbol)}
            subtitle={`${summaries.length} client project contracts`}
            icon={CreditCard}
            accent="gold"
          />
        </div>
        <div className="col-md-4">
          <StatCard
            label="Total Amount Received"
            value={formatCurrency(totals.totalReceived, currencySymbol)}
            subtitle={`Advance: ${formatCurrency(totals.totalAdvance, currencySymbol)} · Installments: ${formatCurrency(totals.totalInstallments, currencySymbol)}`}
            icon={IndianRupee}
            accent="green"
          />
        </div>
        <div className="col-md-4">
          <StatCard
            label="Remaining Balance"
            value={formatCurrency(totals.totalPending, currencySymbol)}
            subtitle="Total Project Amount - Total Amount Received"
            icon={Wallet}
            accent="amber"
          />
        </div>
      </div>

      {/* Controls */}
      <div className="lux-card marble-section-header p-3 p-md-4 d-flex flex-column gap-3">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div className="d-flex gap-2">
            <button
              type="button"
              className={`btn btn-sm ${viewTab === 'history' ? 'btn-gold' : 'btn-graphite'}`}
              onClick={() => setViewTab('history')}
            >
              Payment History ({payments.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${viewTab === 'summaries' ? 'btn-gold' : 'btn-graphite'}`}
              onClick={() => setViewTab('summaries')}
            >
              Project Payment Summaries ({summaries.length})
            </button>
          </div>

          <div className="d-flex align-items-center gap-2">
            <span
              className="status-pill d-none d-xl-inline-flex"
              style={{
                background: 'rgba(201,169,110,0.08)',
                border: '1px solid rgba(201,169,110,0.22)',
                color: '#e5d9c5'
              }}
            >
              Manual Financial Ledger Only
            </span>
            <button
              type="button"
              className="btn btn-gold d-inline-flex align-items-center gap-2"
              onClick={() => {
                setEditingPayment(null);
                setDefaultProjectId('');
                setModalOpen(true);
              }}
              disabled={summaries.length === 0}
            >
              <Plus size={16} /> Record Payment
            </button>
          </div>
        </div>

        {viewTab === 'history' && (
          <div className="row g-2">
            <div className="col-md-5">
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Search receipt #, client, project, transaction ref..."
              />
            </div>
            <div className="col-sm-6 col-md-4">
              <select
                className="form-select"
                value={clientFilter}
                onChange={(e) => setClientFilter(e.target.value)}
              >
                <option value="">All Clients</option>
                {uniqueClients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-sm-6 col-md-3">
              <select
                className="form-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All Record Statuses</option>
                {PAYMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Table Area */}
      {loading ? (
        <div className="py-5 text-center text-soft">Loading financial ledger...</div>
      ) : viewTab === 'history' ? (
        <div className="lux-card overflow-hidden">
          <div className="table-responsive">
            <table className="lux-table">
              <thead>
                <tr>
                  <th>Receipt #</th>
                  <th>Client & Project</th>
                  <th>Type</th>
                  <th>Date</th>
                  <th>Method & Ref</th>
                  <th>Status</th>
                  <th className="text-end">Amount</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center text-soft py-5">
                      No payment records found.
                    </td>
                  </tr>
                ) : (
                  payments.map((pay) => {
                    const summary = summaries.find((s) => s.project_id === pay.project_id) || null;
                    return (
                      <tr key={pay.id}>
                        <td className="fw-semibold text-gold tabular-nums">{pay.receipt_number}</td>
                        <td>
                          <div className="fw-medium text-white">{pay.client_name}</div>
                          <div className="text-muted-custom small">{pay.project_name}</div>
                        </td>
                        <td>{pay.payment_type}</td>
                        <td className="tabular-nums">{formatDate(pay.payment_date)}</td>
                        <td className="small text-soft">
                          <div>{pay.payment_method}</div>
                          {pay.transaction_ref && (
                            <div className="text-muted-custom">{pay.transaction_ref}</div>
                          )}
                        </td>
                        <td>
                          <StatusBadge status={pay.status} />
                        </td>
                        <td className="text-end fw-bold tabular-nums">
                          {formatCurrency(pay.amount, currencySymbol)}
                        </td>
                        <td className="text-end">
                          <div className="d-inline-flex align-items-center gap-1">
                            {pay.status !== 'Received' && (
                              <button
                                type="button"
                                className="btn btn-graphite btn-sm p-2"
                                onClick={() => handleMarkReceived(pay)}
                                title="Mark Received"
                              >
                                <CheckCircle2 size={14} style={{ color: '#30b879' }} />
                              </button>
                            )}
                            {pay.receipt_file_id && (
                              <button
                                type="button"
                                onClick={() =>
                                  api.files
                                    .openAuthenticatedBlob(getFileContentUrl(pay.receipt_file_id))
                                    .catch((err) => toast.error(err.message || 'Unable to open receipt.'))
                                }
                                className="btn btn-graphite btn-sm p-2"
                                title={`View uploaded receipt (${pay.receipt_file_name})`}
                              >
                                <Paperclip size={14} className="text-gold" />
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-graphite btn-sm p-2"
                              onClick={() => {
                                setEditingPayment(pay);
                                setDefaultProjectId(pay.project_id);
                                setModalOpen(true);
                              }}
                              title="Edit Payment Record"
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-graphite btn-sm p-2"
                              onClick={() =>
                                setReceiptModal({
                                  open: true,
                                  mode: 'receipt',
                                  payment: pay,
                                  summary
                                })
                              }
                              title="Print Payment Receipt"
                            >
                              <Printer size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost-danger btn-sm p-2"
                              onClick={() => setDeletingPayment(pay)}
                              title="Delete Payment"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="lux-card overflow-hidden">
          <div className="table-responsive">
            <table className="lux-table">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Client</th>
                  <th>Status</th>
                  <th className="text-end">Total Fee</th>
                  <th className="text-end">Advance</th>
                  <th className="text-end">Installments</th>
                  <th className="text-end">Total Received</th>
                  <th className="text-end">Remaining</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((s) => (
                  <tr key={s.project_id}>
                    <td>
                      <div className="fw-semibold text-white">{s.project_name}</div>
                      <div className="text-gold small">{s.project_code}</div>
                    </td>
                    <td>{s.client_name}</td>
                    <td>
                      <StatusBadge status={s.payment_status} />
                    </td>
                    <td className="text-end tabular-nums">
                      {formatCurrency(s.total_amount, currencySymbol)}
                    </td>
                    <td className="text-end tabular-nums text-soft">
                      {formatCurrency(s.advance_amount, currencySymbol)}
                    </td>
                    <td className="text-end tabular-nums text-soft">
                      {formatCurrency(s.installment_amount, currencySymbol)}
                    </td>
                    <td className="text-end tabular-nums" style={{ color: '#30b879' }}>
                      {formatCurrency(s.received_amount, currencySymbol)}
                    </td>
                    <td className="text-end fw-bold tabular-nums text-gold">
                      {formatCurrency(s.pending_amount, currencySymbol)}
                    </td>
                    <td className="text-end">
                      <div className="d-inline-flex gap-1">
                        <button
                          type="button"
                          className="btn btn-graphite btn-sm d-inline-flex align-items-center gap-1"
                          onClick={() =>
                            setReceiptModal({
                              open: true,
                              mode: 'invoice',
                              payment: null,
                              summary: s
                            })
                          }
                        >
                          <FileText size={13} /> Invoice
                        </button>
                        <button
                          type="button"
                          className="btn btn-gold btn-sm d-inline-flex align-items-center gap-1"
                          onClick={() => {
                            setEditingPayment(null);
                            setDefaultProjectId(s.project_id);
                            setModalOpen(true);
                          }}
                        >
                          <Plus size={13} /> Add
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <PaymentFormModal
        open={modalOpen}
        payment={editingPayment}
        projectSummaries={summaries}
        defaultProjectId={defaultProjectId}
        onClose={() => {
          setModalOpen(false);
          setEditingPayment(null);
        }}
        onSaved={loadPayments}
      />

      <ReceiptInvoiceModal
        open={receiptModal.open}
        mode={receiptModal.mode}
        payment={receiptModal.payment}
        summary={receiptModal.summary}
        onClose={() =>
          setReceiptModal({ open: false, mode: 'receipt', payment: null, summary: null })
        }
      />

      <ConfirmModal
        open={Boolean(deletingPayment)}
        title="Delete Payment Record"
        message={
          deletingPayment
            ? `Delete payment entry ${deletingPayment.receipt_number} (${formatCurrency(
                deletingPayment.amount,
                currencySymbol
              )})? Project remaining balance will recalculate automatically.`
            : ''
        }
        onConfirm={handleDeletePayment}
        onClose={() => setDeletingPayment(null)}
      />
    </div>
  );
}
