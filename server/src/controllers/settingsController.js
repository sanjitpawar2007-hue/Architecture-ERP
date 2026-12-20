import { query, withTransaction } from '../db/index.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { buildAvatarInitials, hashPassword } from '../utils/crypto.js';
import { isValidUuid } from '../utils/formatters.js';
import { getStorageStatus } from '../services/storage/index.js';
import { recordActivity } from '../services/activityService.js';
import {
  ALL_FIRM_ROLES,
  canModifyTargetUser,
  getRolePermissions,
  OWNER_ROLES
} from '../utils/roles.js';
import { getSupabaseStatus, isSupabaseAdminConfigured, syncUserWithSupabaseAuth } from '../services/supabaseClient.js';
import {
  getEmailServiceStatus,
  sendSecurityNotificationEmail,
  sendStaffInvitationEmail
} from '../services/emailService.js';
import { issueEmailVerificationToken } from './authController.js';
import { env } from '../config/env.js';

export const getSettingsOverview = asyncHandler(async (req, res) => {
  const firmId = req.user.firm_id;
  const canManageUsers = Boolean(req.user.permissions?.canManageUsers);

  const [firmRes, teamRes, dbInfo, storageStatus, emailLogsRes] = await Promise.all([
    query('SELECT * FROM firms WHERE id = $1', [firmId]),
    query(
      `SELECT id, firm_id, auth_user_id, full_name, email, role, phone, avatar_initials,
              is_active, email_verified, invited_at, last_login_at, created_at
       FROM users
       WHERE firm_id = $1
       ORDER BY created_at ASC`,
      [firmId]
    ),
    import('../db/index.js').then((m) => m.getDbInfo()),
    getStorageStatus(),
    canManageUsers
      ? query(
        `SELECT id, recipient_email, template_type, subject, status, provider_message_id, error_message, created_at
           FROM email_logs
           WHERE firm_id = $1
           ORDER BY created_at DESC
           LIMIT 20`,
        [firmId]
      )
      : Promise.resolve({ rows: [] })
  ]);

  res.json({
    studio: firmRes.rows[0] || null,
    team: teamRes.rows.map((u) => ({
      ...u,
      permissions: getRolePermissions(u.role)
    })),
    emailLogs: emailLogsRes.rows,
    system: {
      singleUserMode: Boolean(env.allowedLoginEmail),
      allowedLoginEmail: env.allowedLoginEmail ? env.allowedLoginEmail : null,
      database: dbInfo,
      storage: storageStatus,
      supabase: getSupabaseStatus(),
      email: getEmailServiceStatus(),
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
  if (env.allowedLoginEmail) {
    throw new AppError(
      'Team member invitations are disabled in single-owner exclusive mode.',
      403
    );
  }
  const firmId = req.user.firm_id;
  const fullName = String(req.body?.full_name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const confirmPassword = req.body?.confirm_password;
  const role = String(req.body?.role || 'Architect').trim();
  const phone = String(req.body?.phone || '').trim();

  if (!fullName) throw new AppError('Architect full name is required.', 400);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Valid work email is required.', 400);
  }
  if (!password || password.length < 8) {
    throw new AppError('Initial password must be at least 8 characters.', 400);
  }
  if (confirmPassword !== undefined && password !== String(confirmPassword)) {
    throw new AppError('Password and confirmation password do not match.', 400);
  }
  if (!ALL_FIRM_ROLES.includes(role)) {
    throw new AppError('Invalid architect firm role.', 400);
  }
  if (OWNER_ROLES.includes(role) && !req.user.permissions?.canAssignOwnerRole) {
    throw new AppError(
      'Only a Studio Owner / Principal Architect can create or promote another Studio Owner account.',
      403
    );
  }

  const passwordHash = await hashPassword(password);
  const initials = buildAvatarInitials(fullName);

  const { user, firmName, verifyTokenInfo } = await withTransaction(async (tx) => {
    const firmRes = await tx.query('SELECT firm_name FROM firms WHERE id = $1', [firmId]);
    const created = await tx.query(
      `INSERT INTO users
       (firm_id, full_name, email, password_hash, role, phone, avatar_initials, is_active, email_verified, invited_by, invited_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, FALSE, $8, NOW())
       RETURNING id, firm_id, auth_user_id, full_name, email, role, phone, avatar_initials, is_active, email_verified, invited_at, created_at`,
      [firmId, fullName, email, passwordHash, role, phone, initials, req.user.id]
    );
    const tokenInfo = await issueEmailVerificationToken(tx, created.rows[0].id);

    await recordActivity(
      {
        firmId,
        userId: req.user.id,
        userName: req.user.full_name,
        action: 'add_architect_user',
        entityType: 'user',
        entityId: created.rows[0].id,
        summary: `Invited internal architect ${fullName} (${role})`
      },
      tx
    );

    return {
      user: created.rows[0],
      firmName: firmRes.rows[0]?.firm_name || 'Your Architecture Studio',
      verifyTokenInfo: tokenInfo
    };
  });

  if (isSupabaseAdminConfigured()) {
    const syncRes = await syncUserWithSupabaseAuth({
      email,
      password,
      fullName,
      firmId,
      role,
      emailConfirmed: false
    });
    if (syncRes.authUserId) {
      await query('UPDATE users SET auth_user_id = $1 WHERE id = $2', [syncRes.authUserId, user.id]);
      user.auth_user_id = syncRes.authUserId;
    }
  }

  const emailDispatch = await sendStaffInvitationEmail({
    firmId,
    userId: user.id,
    to: email,
    fullName,
    firmName,
    role,
    invitedByName: req.user.full_name,
    setupUrl: verifyTokenInfo.verifyUrl,
    temporaryPasswordProvided: true
  });

  res.status(201).json({
    user: {
      ...user,
      permissions: getRolePermissions(user.role)
    },
    invitationEmailSent: Boolean(emailDispatch.sent),
    ...(env.allowDevResetPreview
      ? {
        devVerifyToken: verifyTokenInfo.rawToken,
        devVerifyUrl: verifyTokenInfo.verifyPath
      }
      : {})
  });
});

export const updateFirmUserRole = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  const nextRole = String(req.body?.role || '').trim();

  if (!isValidUuid(id)) throw new AppError('Invalid user ID.', 400);
  if (!ALL_FIRM_ROLES.includes(nextRole)) throw new AppError('Invalid role specified.', 400);
  if (id === req.user.id) {
    throw new AppError('You cannot change your own active role from this control.', 400);
  }

  const existingRes = await query('SELECT * FROM users WHERE id = $1 AND firm_id = $2', [
    id,
    firmId
  ]);
  if (existingRes.rowCount === 0) {
    throw new AppError('Architect account not found in your firm.', 404);
  }
  const target = existingRes.rows[0];
  if (env.allowedLoginEmail && String(target.email || '').toLowerCase() !== env.allowedLoginEmail) {
    throw new AppError(
      'Access restricted. Only the authorized studio owner account can be managed in single-owner mode.',
      403
    );
  }

  if (!canModifyTargetUser(req.user.role, target.role)) {
    throw new AppError('Only a Studio Owner can modify an Owner-level architect account.', 403);
  }
  if (OWNER_ROLES.includes(nextRole) && !req.user.permissions?.canAssignOwnerRole) {
    throw new AppError('Only a Studio Owner can promote another team member to Studio Owner.', 403);
  }

  const updated = await query(
    `UPDATE users
     SET role = $1, updated_at = NOW()
     WHERE id = $2 AND firm_id = $3
     RETURNING id, firm_id, auth_user_id, full_name, email, role, phone, avatar_initials,
               is_active, email_verified, invited_at, last_login_at`,
    [nextRole, id, firmId]
  );

  if (target.auth_user_id && isSupabaseAdminConfigured()) {
    await syncUserWithSupabaseAuth({
      authUserId: target.auth_user_id,
      email: target.email,
      fullName: target.full_name,
      firmId,
      role: nextRole,
      emailConfirmed: Boolean(target.email_verified)
    });
  }

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'update_user_role',
    entityType: 'user',
    entityId: id,
    summary: `Updated role for ${target.full_name} from ${target.role} to ${nextRole}`
  });

  await sendSecurityNotificationEmail({
    firmId,
    userId: id,
    to: target.email,
    fullName: target.full_name,
    eventTitle: 'Studio Role Updated',
    eventDetails: `Your ArchitectERP permissions were updated by ${req.user.full_name}.`,
    detailRows: [
      { label: 'Previous Role', value: target.role },
      { label: 'New Role', value: nextRole }
    ]
  });

  res.json({
    user: {
      ...updated.rows[0],
      permissions: getRolePermissions(updated.rows[0].role)
    }
  });
});

export const toggleFirmUserStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid user ID.', 400);
  if (id === req.user.id) {
    throw new AppError('You cannot deactivate your own currently signed-in account.', 400);
  }

  const targetRes = await query('SELECT * FROM users WHERE id = $1 AND firm_id = $2', [
    id,
    firmId
  ]);
  if (targetRes.rowCount === 0) {
    throw new AppError('Architect account not found in your firm.', 404);
  }
  const target = targetRes.rows[0];
  if (env.allowedLoginEmail && String(target.email || '').toLowerCase() !== env.allowedLoginEmail) {
    throw new AppError(
      'Access restricted. Only the authorized studio owner account can be managed in single-owner mode.',
      403
    );
  }
  if (!canModifyTargetUser(req.user.role, target.role)) {
    throw new AppError('Only a Studio Owner can deactivate another Owner-level account.', 403);
  }

  const updated = await query(
    `UPDATE users
     SET is_active = NOT is_active, updated_at = NOW()
     WHERE id = $1 AND firm_id = $2
     RETURNING id, firm_id, auth_user_id, full_name, email, role, phone, avatar_initials,
               is_active, email_verified, invited_at, last_login_at`,
    [id, firmId]
  );

  const row = updated.rows[0];
  if (!row.is_active) {
    await query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
      id
    ]);
  }

  await recordActivity({
    firmId,
    userId: req.user.id,
    userName: req.user.full_name,
    action: row.is_active ? 'activate_user' : 'deactivate_user',
    entityType: 'user',
    entityId: id,
    summary: `${row.is_active ? 'Activated' : 'Deactivated'} studio member ${row.full_name}`
  });

  await sendSecurityNotificationEmail({
    firmId,
    userId: id,
    to: row.email,
    fullName: row.full_name,
    eventTitle: row.is_active ? 'Studio Account Activated' : 'Studio Account Deactivated',
    eventDetails: row.is_active
      ? `Your ArchitectERP studio access was re-activated by ${req.user.full_name}.`
      : `Your ArchitectERP studio access was suspended by ${req.user.full_name}.`,
    detailRows: [{ label: 'Status', value: row.is_active ? 'Active' : 'Suspended' }]
  });

  res.json({
    user: {
      ...row,
      permissions: getRolePermissions(row.role)
    }
  });
});

export const resendStaffInvitation = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const firmId = req.user.firm_id;
  if (!isValidUuid(id)) throw new AppError('Invalid user ID.', 400);

  const targetRes = await query(
    `SELECT u.*, f.firm_name
     FROM users u
     JOIN firms f ON f.id = u.firm_id
     WHERE u.id = $1 AND u.firm_id = $2`,
    [id, firmId]
  );
  if (targetRes.rowCount === 0) {
    throw new AppError('Architect account not found in your firm.', 404);
  }
  const target = targetRes.rows[0];
  if (env.allowedLoginEmail && String(target.email || '').toLowerCase() !== env.allowedLoginEmail) {
    throw new AppError(
      'Access restricted. Only the authorized studio owner account can be managed in single-owner mode.',
      403
    );
  }
  const tokenInfo = await issueEmailVerificationToken({ query }, target.id);
  const dispatch = await sendStaffInvitationEmail({
    firmId,
    userId: target.id,
    to: target.email,
    fullName: target.full_name,
    firmName: target.firm_name,
    role: target.role,
    invitedByName: req.user.full_name,
    setupUrl: tokenInfo.verifyUrl,
    temporaryPasswordProvided: true
  });

  res.json({
    ok: true,
    emailSent: Boolean(dispatch.sent),
    message: dispatch.sent
      ? `Invitation email dispatched to ${target.email}.`
      : `Verification link generated (${dispatch.reason || 'Email provider awaiting setup'}).`,
    ...(env.allowDevResetPreview
      ? {
        devVerifyToken: tokenInfo.rawToken,
        devVerifyUrl: tokenInfo.verifyPath
      }
      : {})
  });
});
