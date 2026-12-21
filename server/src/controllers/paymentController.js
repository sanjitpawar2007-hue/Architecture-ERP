import { query, withTransaction } from '../db/index.js';
import { PAYMENT_METHODS, PAYMENT_STATUSES, PAYMENT_TYPES } from '../config/constants.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { isValidUuid } from '../utils/formatters.js';
import { getStorageProvider } from '../services/storage/index.js';
import { recordActivity } from '../services/activityService.js';
import { persistPaymentReceiptFile } from '../services/uploadService.js';
import { sendStudioNotificationEmail } from '../services/emailService.js';
import { archiveDeletedRecord } from '../services/trashService.js';

async function generateReceiptNumber(dbClient, firmId) {
  const firmRes = await dbClient.query('SELECT invoice_prefix FROM firms WHERE id = $1', [firmId]);
  const prefix = firmRes.rows[0]?.invoice_prefix || 'ARC';
  const year = new Date().getFullYear();
  const cntRes = await dbClient.query(
    'SELECT COUNT(*)::int AS cnt FROM payments WHERE firm_id = $1',
    [firmId]
  );
  let seq = (cntRes.rows[0]?.cnt || 0) + 1;
  while (seq < 99999) {
    const candidate = `${prefix}-RCPT-${year}-${String(seq).padStart(4, '0')}`;
    const exists = await dbClient.query(
      'SELECT 1 FROM payments WHERE firm_id = $1 AND receipt_number = $2',
      [firmId, candidate]
    );
    if (exists.rowCount === 0) return candidate;
    seq += 1;
  }
  return `${prefix}-RCPT-${Date.now()}`;
}

export const listPayments = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const clientId = String(req.query?.client_id || '').trim();
  const projectId = String(req.query?.project_id || '').trim();
  const status = String(req.query?.status || '').trim();
  const search = String(req.query?.search || '').trim();

  const conditions = ['pay.firm_id = $1'];
  const params = [firmId];

  if (clientId && isValidUuid(clientId)) {
    params.push(clientId);
    conditions.push(`pay.client_id = $${params.length}`);
  }
  if (projectId && isValidUuid(projectId)) {
    params.push(projectId);
    conditions.push(`pay.project_id = $${params.length}`);
  }
  if (status && PAYMENT_STATUSES.includes(status)) {
    params.push(status);
    conditions.push(`pay.status = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(
      pay.receipt_number ILIKE $${params.length}
      OR pay.transaction_ref ILIKE $${params.length}
      OR pay.notes ILIKE $${params.length}
      OR c.display_name ILIKE $${params.length}
      OR p.name ILIKE $${params.length}
      OR p.project_code ILIKE $${params.length}
    )`);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const [paymentsRes, projectSummariesRes] = await Promise.all([
    query(
      `SELECT
        pay.*,
        c.display_name AS client_name,
        c.phone AS client_phone,
        c.email AS client_email,
        c.address AS client_address,
        p.name AS project_name,
        p.project_code,
        p.total_amount AS project_total_amount,
        f.original_name AS receipt_file_name
      FROM payments pay
      JOIN clients c ON c.id = pay.client_id AND c.deleted_at IS NULL
      JOIN projects p ON p.id = pay.project_id AND p.deleted_at IS NULL
      LEFT JOIN files f ON f.id = pay.receipt_file_id
      ${whereClause}
      ORDER BY pay.payment_date DESC, pay.created_at DESC`,
      params
    ),
    query(
      `SELECT
        p.id AS project_id,
        p.project_code,
        p.name AS project_name,
        p.status AS project_status,
        p.total_amount,
        c.id AS client_id,
        c.display_name AS client_name,
        c.phone AS client_phone,
        c.email AS client_email,
        c.address AS client_address,
        COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received' AND pay.payment_type = 'Advance'), 0)::numeric(14,2) AS advance_amount,
        COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received' AND pay.payment_type <> 'Advance'), 0)::numeric(14,2) AS installment_amount,
        COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received'), 0)::numeric(14,2) AS received_amount,
        GREATEST(p.total_amount - COALESCE(SUM(pay.amount) FILTER (WHERE pay.status = 'Received'), 0), 0)::numeric(14,2) AS pending_amount,
        COUNT(pay.id)::int AS payment_count
      FROM projects p
      JOIN clients c ON c.id = p.client_id
      LEFT JOIN payments pay ON pay.project_id = p.id AND pay.firm_id = $1
      WHERE p.firm_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL
      GROUP BY p.id, c.id
      ORDER BY p.created_at DESC`,
      [firmId]
    )
  ]);

  const summaries = projectSummariesRes.rows.map((row) => {
    const total = Number(row.total_amount || 0);
    const received = Number(row.received_amount || 0);
    const pending = Math.max(total - received, 0);
    let payment_status = 'Unpaid';
    if (total > 0 && pending <= 0) payment_status = 'Paid in Full';
    else if (received > 0) payment_status = 'Partial';
    return {
      ...row,
      pending_amount: pending,
      payment_status
    };
  });

  const totals = summaries.reduce(
    (acc, s) => {
      acc.totalContracted += Number(s.total_amount || 0);
      acc.totalReceived += Number(s.received_amount || 0);
      acc.totalAdvance += Number(s.advance_amount || 0);
      acc.totalInstallments += Number(s.installment_amount || 0);
      acc.totalPending += Number(s.pending_amount || 0);
      return acc;
    },
    {
      totalContracted: 0,
      totalReceived: 0,
      totalAdvance: 0,
      totalInstallments: 0,
      totalPending: 0
    }
  );

  res.json({
    payments: paymentsRes.rows,
    projectSummaries: summaries,
    totals
  });
});

export const createPayment = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const projectId = String(req.body?.project_id || '').trim();
  const paymentType = String(req.body?.payment_type || 'Installment').trim();
  const amount = Number(req.body?.amount);
  const paymentDate = req.body?.payment_date || new Date().toISOString().slice(0, 10);
  const paymentMethod = String(req.body?.payment_method || 'Bank Transfer (NEFT/RTGS)').trim();
  const transactionRef = String(req.body?.transaction_ref || '').trim();
  const status = String(req.body?.status || 'Received').trim();
  const notes = String(req.body?.notes || '').trim();

  if (!isValidUuid(projectId)) throw new AppError('Valid project_id is required.', 400);
  if (!PAYMENT_TYPES.includes(paymentType)) throw new AppError('Invalid payment type.', 400);
  if (!PAYMENT_METHODS.includes(paymentMethod)) throw new AppError('Invalid payment method.', 400);
  if (!PAYMENT_STATUSES.includes(status)) throw new AppError('Invalid payment status.', 400);
  if (Number.isNaN(amount) || amount <= 0) {
    throw new AppError('Payment amount must be greater than zero.', 400);
  }

  const projRes = await query(
    `SELECT p.*, c.display_name AS client_name
     FROM projects p
     JOIN clients c ON c.id = p.client_id
     WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL AND c.deleted_at IS NULL`,
    [projectId, firmId]
  );
  if (projRes.rowCount === 0) throw new AppError('Project not found.', 404);
  const project = projRes.rows[0];

  const storage = getStorageProvider();
  let savedReceipt = null;

  try {
    const payment = await withTransaction(async (tx) => {
      let receiptFileId = null;

      if (req.file) {
        const saved = await persistPaymentReceiptFile(tx, {
          firmId,
          userId: req.user.id,
          clientId: project.client_id,
          projectId,
          rawFile: req.file,
          paymentType
        });
        receiptFileId = saved.receiptFileId;
        savedReceipt = saved.storedArtifact;
      }

      const receiptNumber = await generateReceiptNumber(tx, firmId);
      const inserted = await tx.query(
        `INSERT INTO payments
         (firm_id, client_id, project_id, receipt_number, payment_type, amount, payment_date, payment_method, transaction_ref, status, receipt_file_id, notes, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        [
          firmId,
          project.client_id,
          projectId,
          receiptNumber,
          paymentType,
          amount,
          paymentDate,
          paymentMethod,
          transactionRef,
          status,
          receiptFileId,
          notes,
          req.user.id
        ]
      );

      await recordActivity(
        {
          firmId,
          userId: req.user.id,
          userName: req.user.full_name,
          action: 'record_payment',
          entityType: 'payment',
          entityId: inserted.rows[0].id,
          clientId: project.client_id,
          projectId,
          summary: `Recorded ${paymentType} payment (${receiptNumber}) of ${amount} for ${project.name}`
        },
        tx
      );

      return inserted.rows[0];
    });

    if (req.body?.notify_studio_email === true || req.body?.notify_studio_email === 'true') {
      const firmRes = await query('SELECT email, firm_name, currency_symbol FROM firms WHERE id = $1', [
        firmId
      ]);
      const firm = firmRes.rows[0];
      if (firm?.email) {
        const cur = firm.currency_symbol || '₹';
        await sendStudioNotificationEmail({
          firmId,
          userId: req.user.id,
          to: firm.email,
          recipientName: firm.firm_name || 'Studio Owner',
          category: 'LEDGER ENTRY',
          subject: `Payment Recorded: ${payment.receipt_number} (${cur}${amount.toLocaleString('en-IN')})`,
          headline: `Manual Payment Ledger Entry Recorded`,
          summary: `${req.user.full_name} recorded a ${paymentType} ledger entry for ${project.name}.`,
          detailRows: [
            { label: 'Receipt Number', value: payment.receipt_number },
            { label: 'Client', value: project.client_name },
            { label: 'Project', value: `${project.name} (${project.project_code})` },
            { label: 'Amount', value: `${cur}${amount.toLocaleString('en-IN')}` },
            { label: 'Status', value: status }
          ],
          actionPath: '/payments',
          actionLabel: 'Open Payment Ledger'
        });
      }
    }

    res.status(201).json({ payment });
  } catch (err) {
    if (savedReceipt) {
      await storage
        .deleteFile(savedReceipt.storageKey, { storage_meta: savedReceipt.storageMeta })
        .catch(() => {});
    }
    throw err;
  }
});

export const updatePayment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid payment ID.', 400);

  const existingRes = await query('SELECT * FROM payments WHERE id = $1 AND firm_id = $2', [
    id,
    firmId
  ]);
  if (existingRes.rowCount === 0) throw new AppError('Payment record not found.', 404);
  const existing = existingRes.rows[0];

  const paymentType = String(req.body?.payment_type ?? existing.payment_type).trim();
  const amount = req.body?.amount !== undefined ? Number(req.body.amount) : Number(existing.amount);
  const paymentDate = req.body?.payment_date ?? existing.payment_date;
  const paymentMethod = String(req.body?.payment_method ?? existing.payment_method).trim();
  const transactionRef = String(req.body?.transaction_ref ?? existing.transaction_ref).trim();
  const status = String(req.body?.status ?? existing.status).trim();
  const notes = String(req.body?.notes ?? existing.notes).trim();

  if (!PAYMENT_TYPES.includes(paymentType)) throw new AppError('Invalid payment type.', 400);
  if (!PAYMENT_METHODS.includes(paymentMethod)) throw new AppError('Invalid payment method.', 400);
  if (!PAYMENT_STATUSES.includes(status)) throw new AppError('Invalid payment status.', 400);
  if (Number.isNaN(amount) || amount <= 0) {
    throw new AppError('Payment amount must be greater than zero.', 400);
  }

  const updated = await query(
    `UPDATE payments
     SET payment_type = $1, amount = $2, payment_date = $3, payment_method = $4,
         transaction_ref = $5, status = $6, notes = $7, updated_at = NOW()
     WHERE id = $8 AND firm_id = $9
     RETURNING *`,
    [paymentType, amount, paymentDate, paymentMethod, transactionRef, status, notes, id, firmId]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'update_payment',
    entityType: 'payment',
    entityId: id,
    clientId: existing.client_id,
    projectId: existing.project_id,
    summary: `Updated payment record ${existing.receipt_number} (${status})`
  });

  res.json({ payment: updated.rows[0] });
});

export const deletePayment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid payment ID.', 400);

  const existingRes = await query('SELECT * FROM payments WHERE id = $1 AND firm_id = $2', [
    id,
    firmId
  ]);
  if (existingRes.rowCount === 0) throw new AppError('Payment record not found.', 404);
  const existing = existingRes.rows[0];

  // Move the record to Recycle Bin so an authorised user can restore or permanently delete it.
  await withTransaction(async (tx) => {
    await archiveDeletedRecord(
      {
        firmId,
        entityType: 'payment',
        entityId: id,
        label: `Payment ${existing.receipt_number}`,
        payload: { row: existing },
        clientId: existing.client_id,
        projectId: existing.project_id,
        deletedBy: req.user.id
      },
      tx
    );
    await tx.query('DELETE FROM payments WHERE id = $1 AND firm_id = $2', [id, firmId]);
  });

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'delete_payment',
    entityType: 'payment',
    clientId: existing.client_id,
    projectId: existing.project_id,
    summary: `Moved payment record ${existing.receipt_number} to Recycle Bin`
  });

  res.json({ ok: true, trashedPaymentId: id, recoverable: true });
});
