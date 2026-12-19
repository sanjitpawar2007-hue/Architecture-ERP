import { query } from '../db/index.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { buildAvatarInitials, hashPassword } from '../utils/crypto.js';
import { isValidUuid } from '../utils/formatters.js';
import { getStorageStatus } from '../services/storage/index.js';
import { recordActivity } from '../services/activityService.js';

const FIRM_ROLES = [
  'Principal Architect',
  'Senior Architect',
  'Project Architect',
  'Interior Lead',
  'Studio Admin'
];

export const getSettingsOverview = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;

  const [firmRes, teamRes, dbInfo, storageStatus] = await Promise.all([
    query('SELECT * FROM firms WHERE id = $1', [firmId]),
    query(
      `SELECT id, firm_id, full_name, email, role, phone, avatar_initials, is_active, last_login_at, created_at
       FROM users
       WHERE firm_id = $1
       ORDER BY created_at ASC`,
      [firmId]
    ),
    import('../db/index.js').then((m) => m.getDbInfo()),
    getStorageStatus()
  ]);

  res.json({
    studio: firmRes.rows[0] || null,
    team: teamRes.rows,
    system: {
      database: dbInfo,
      storage: storageStatus,
      paymentMode: 'manual-records-only'
    }
  });
});

export const updateStudioSettings = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const existingRes = await query('SELECT * FROM firms WHERE id = $1', [firmId]);
  const existing = existingRes.rows[0];
  if (!existing) throw new AppError('Firm record not found.', 404);

  const firmName = String(req.body?.firm_name ?? existing.firm_name ?? '').trim();
  const tagline = String(req.body?.tagline ?? existing.tagline ?? '').trim();
  const registrationNumber = String(
    req.body?.registration_number ?? existing.registration_number ?? ''
  ).trim();
  const gstin = String(req.body?.gstin ?? existing.gstin ?? '').trim();
  const email = String(req.body?.email ?? existing.email ?? '').trim();
  const phone = String(req.body?.phone ?? existing.phone ?? '').trim();
  const address = String(req.body?.address ?? existing.address ?? '').trim();
  const currencySymbol = String(req.body?.currency_symbol ?? existing.currency_symbol ?? '₹').trim();
  const currencyCode = String(req.body?.currency_code ?? existing.currency_code ?? 'INR').trim();
  const invoicePrefix = String(req.body?.invoice_prefix ?? existing.invoice_prefix ?? 'ARC')
    .trim()
    .toUpperCase();

  if (!firmName) throw new AppError('Studio / Firm name is required.', 400);
  if (!email) throw new AppError('Studio contact email is required.', 400);

  const updated = await query(
    `UPDATE firms
     SET firm_name = $1, tagline = $2, registration_number = $3, gstin = $4,
         email = $5, phone = $6, address = $7, currency_symbol = $8, currency_code = $9,
         invoice_prefix = $10, updated_at = NOW()
     WHERE id = $11
     RETURNING *`,
    [
      firmName,
      tagline,
      registrationNumber,
      gstin,
      email,
      phone,
      address,
      currencySymbol,
      currencyCode,
      invoicePrefix,
      firmId
    ]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'update_studio_settings',
    entityType: 'settings',
    summary: `${req.user.full_name} updated studio configuration (${firmName})`
  });

  res.json({ studio: updated.rows[0] });
});

export const createFirmUser = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const fullName = String(req.body?.full_name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const role = String(req.body?.role || 'Project Architect').trim();
  const phone = String(req.body?.phone || '').trim();

  if (!fullName) throw new AppError('Architect full name is required.', 400);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Valid work email is required.', 400);
  }
  if (!password || password.length < 8) {
    throw new AppError('Initial password must be at least 8 characters.', 400);
  }
  if (!FIRM_ROLES.includes(role)) {
    throw new AppError('Invalid architect firm role.', 400);
  }

  const passwordHash = await hashPassword(password);
  const initials = buildAvatarInitials(fullName);

  const created = await query(
    `INSERT INTO users (firm_id, full_name, email, password_hash, role, phone, avatar_initials, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
     RETURNING id, firm_id, full_name, email, role, phone, avatar_initials, is_active, created_at`,
    [firmId, fullName, email, passwordHash, role, phone, initials]
  );

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'add_architect_user',
    entityType: 'user',
    entityId: created.rows[0].id,
    summary: `Added internal architect ${fullName} (${role})`
  });

  res.status(201).json({ user: created.rows[0] });
});

export const toggleFirmUserStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid user ID.', 400);
  if (id === req.user.id) {
    throw new AppError('You cannot deactivate your own currently signed-in account.', 400);
  }

  const updated = await query(
    `UPDATE users
     SET is_active = NOT is_active, updated_at = NOW()
     WHERE id = $1 AND firm_id = $2
     RETURNING id, firm_id, full_name, email, role, phone, avatar_initials, is_active, last_login_at`,
    [id, firmId]
  );
  if (updated.rowCount === 0) throw new AppError('Architect account not found in your firm.', 404);

  res.json({ user: updated.rows[0] });
});
