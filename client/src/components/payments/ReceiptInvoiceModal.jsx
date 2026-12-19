import { Printer, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { formatCurrency, formatDate } from '../../utils/format.js';

export function ReceiptInvoiceModal({
  open,
  mode = 'receipt', // 'receipt' | 'invoice'
  payment = null,
  summary = null,
  onClose
}) {
  const { studio, currencySymbol } = useAuth();

  if (!open || (!payment && !summary)) return null;

  const isInvoice = mode === 'invoice';
  const docTitle = isInvoice ? 'ARCHITECTURAL FEE INVOICE' : 'OFFICIAL PAYMENT RECEIPT';
  const docNumber = isInvoice
    ? `${studio?.invoice_prefix || 'ARC'}-INV-${summary?.project_code?.split('-').pop() || '001'}`
    : payment?.receipt_number;

  const clientName = payment?.client_name || summary?.client_name;
  const clientPhone = payment?.client_phone || summary?.client_phone;
  const clientEmail = payment?.client_email || summary?.client_email;
  const clientAddress = payment?.client_address || summary?.client_address;
  const projectName = payment?.project_name || summary?.project_name;
  const projectCode = payment?.project_code || summary?.project_code;

  return (
    <div className="lux-modal-backdrop" onClick={onClose}>
      <div className="lux-modal-dialog lux-modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="lux-modal-header no-print">
          <h6 className="mb-0 fw-semibold">{docTitle}</h6>
          <div className="d-flex align-items-center gap-2">
            <button
              type="button"
              className="btn btn-gold btn-sm d-inline-flex align-items-center gap-2"
              onClick={() => window.print()}
            >
              <Printer size={15} />
              Print / Save PDF
            </button>
            <button type="button" className="btn btn-sm p-1 text-soft border-0" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="lux-modal-body print-sheet p-4 p-md-5">
          {/* Firm Letterhead */}
          <div className="d-flex flex-wrap justify-content-between gap-3 pb-4 border-bottom" style={{ borderColor: 'rgba(255,255,255,0.12)' }}>
            <div>
              <h4 className="fw-bold mb-1 print-accent text-gold">
                {studio?.firm_name || 'Atelier Malhotra Architects'}
              </h4>
              <div className="small text-soft">{studio?.tagline}</div>
              <div className="small text-soft mt-1">{studio?.address}</div>
              <div className="small text-soft">
                {studio?.email} · {studio?.phone}
                {studio?.registration_number ? ` · COA: ${studio.registration_number}` : ''}
                {studio?.gstin ? ` · GSTIN: ${studio.gstin}` : ''}
              </div>
            </div>
            <div className="text-md-end">
              <div className="small text-uppercase fw-bold text-gold print-accent">{docTitle}</div>
              <div className="fs-5 fw-bold tabular-nums mt-1">{docNumber}</div>
              <div className="small text-soft">
                Date: {formatDate(payment?.payment_date || new Date().toISOString())}
              </div>
            </div>
          </div>

          {/* Client & Project Block */}
          <div className="row g-3 my-3">
            <div className="col-md-6">
              <div className="text-muted-custom small text-uppercase fw-semibold mb-1">Billed To Client</div>
              <div className="fw-semibold">{clientName}</div>
              {clientAddress && <div className="small text-soft">{clientAddress}</div>}
              <div className="small text-soft">
                {clientPhone}
                {clientEmail ? ` · ${clientEmail}` : ''}
              </div>
            </div>
            <div className="col-md-6 text-md-end">
              <div className="text-muted-custom small text-uppercase fw-semibold mb-1">Project Workspace</div>
              <div className="fw-semibold">{projectName}</div>
              <div className="small text-soft">Code: {projectCode}</div>
              {payment?.transaction_ref && (
                <div className="small text-soft">Ref: {payment.transaction_ref}</div>
              )}
            </div>
          </div>

          {/* Financial Table */}
          <div className="table-responsive my-4">
            <table className="lux-table">
              <thead>
                <tr>
                  <th>Description</th>
                  <th>Method / Reference</th>
                  <th className="text-end">Amount</th>
                </tr>
              </thead>
              <tbody>
                {isInvoice && summary ? (
                  <>
                    <tr>
                      <td>
                        <div className="fw-medium">Architectural Design, Planning & Supervision Fee</div>
                        <div className="small text-soft">Contracted scope for {projectName}</div>
                      </td>
                      <td className="small text-soft">Project Contract</td>
                      <td className="text-end fw-semibold tabular-nums">
                        {formatCurrency(summary.total_amount, currencySymbol)}
                      </td>
                    </tr>
                    <tr>
                      <td>Less: Total Fee Received to Date</td>
                      <td className="small text-soft">{summary.payment_count} payment(s)</td>
                      <td className="text-end tabular-nums" style={{ color: '#30b879' }}>
                        - {formatCurrency(summary.received_amount, currencySymbol)}
                      </td>
                    </tr>
                    <tr>
                      <td className="fw-bold">Net Balance Payable</td>
                      <td className="small text-soft">{summary.payment_status}</td>
                      <td className="text-end fw-bold fs-5 tabular-nums text-gold print-accent">
                        {formatCurrency(summary.pending_amount, currencySymbol)}
                      </td>
                    </tr>
                  </>
                ) : (
                  <>
                    <tr>
                      <td>
                        <div className="fw-medium">
                          {payment.payment_type} Architectural Fee Payment
                        </div>
                        <div className="small text-soft">{payment.notes || projectName}</div>
                      </td>
                      <td className="small text-soft">
                        {payment.payment_method}
                        {payment.transaction_ref ? ` (${payment.transaction_ref})` : ''}
                      </td>
                      <td className="text-end fw-bold fs-5 tabular-nums text-gold print-accent">
                        {formatCurrency(payment.amount, currencySymbol)}
                      </td>
                    </tr>
                    {summary && (
                      <tr>
                        <td className="small text-soft">Remaining Project Balance After Receipt</td>
                        <td className="small text-soft">
                          Contract: {formatCurrency(summary.total_amount, currencySymbol)}
                        </td>
                        <td className="text-end fw-semibold tabular-nums">
                          {formatCurrency(summary.pending_amount, currencySymbol)}
                        </td>
                      </tr>
                    )}
                  </>
                )}
              </tbody>
            </table>
          </div>

          {/* Signature Footer */}
          <div className="d-flex justify-content-between align-items-end pt-4 mt-4 border-top" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
            <div className="small text-soft">
              Generated by ArchitectERP · Official Studio Financial Record
            </div>
            <div className="text-end">
              <div className="small fw-semibold">Authorized Signatory</div>
              <div className="small text-soft mt-1">{studio?.firm_name}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
