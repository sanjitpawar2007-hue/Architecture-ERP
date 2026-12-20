import crypto from 'node:crypto';
import { query, withTransaction } from '../db/index.js';
import { env } from '../config/env.js';
import {
  buildAvatarInitials,
  hashPassword,
  signAuthToken,
  verifyAuthToken,
  verifyPassword
} from '../utils/crypto.js';
import { getRolePermissions, OWNER_ROLES } from '../utils/roles.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { recordActivity } from '../services/activityService.js';
import { ensureDefaultSuggestionCategories } from '../controllers/suggestionController.js';
import {
  confirmSupabaseEmailByAuthId,
  getSupabaseStatus,
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
  signInSupabaseUser,
  syncUserWithSupabaseAuth,
  updateSupabasePasswordByAuthId,
  verifySupabaseAccessToken
} from '../services/supabaseClient.js';
import {
  buildPublicAppUrl,
  getEmailServiceStatus,
  sendPasswordResetEmail,
  sendSecurityNotificationEmail,
  sendVerificationEmail,
  sendWelcomeEmail
} from '../services/emailService.js';

const SINGLE_OWNER_ACCESS_DENIED =
  'Access restricted. This private ArchitectERP workspace is authorized for a single studio account only.';

function assertAllowedLoginEmail(email) {
  if (env.allowedLoginEmail && String(email || '').trim().toLowerCase() !== env.allowedLoginEmail) {
    throw new AppError(SINGLE_OWNER_ACCESS_DENIED, 403);
  }
}

function getSessionCookieOptions() {
  const isCrossSite = Boolean(env.crossSiteCookies);
  return {
    httpOnly: true,
    sameSite: isCrossSite ? 'none' : 'lax',
    secure: isCrossSite ? true : env.nodeEnv === 'production',
    path: '/'
  };
}

function setSessionCookie(res, token) {
  res.cookie(env.sessionCookieName, token, {
    ...getSessionCookieOptions(),
    maxAge: env.tokenExpiresInHours * 3600 * 1000
  });
}

async function createPersistentSession(dbExec, user, req) {
  const expiresAt = new Date(Date.now() + env.tokenExpiresInHours * 3600 * 1000);
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 240);
  const sessRes = await dbExec.query(
    `INSERT INTO user_sessions (user_id, firm_id, expires_at, user_agent)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [user.id, user.firm_id, expiresAt.toISOString(), userAgent]
  );
  const sessionId = sessRes.rows[0].id;
  const token = signAuthToken({
    sub: user.id,
    sid: sessionId,
    firmId: user.firm_id,
    role: user.role
  });
  return { sessionId, token };
}

export async function issueEmailVerificationToken(dbExec, userId) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);

  await dbExec.query(
    `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, tokenHash, expiresAt.toISOString()]
  );

  return {
    rawToken,
    verifyUrl: buildPublicAppUrl(`/verify-email?token=${rawToken}`),
    verifyPath: `/verify-email?token=${rawToken}`
  };
}

function formatSafeUser(user) {
  return {
    id: user.id,
    firm_id: user.firm_id,
    auth_user_id: user.auth_user_id || null,
    full_name: user.full_name,
    email: user.email,
    role: user.role,
    phone: user.phone || '',
    avatar_initials: user.avatar_initials,
    email_verified: Boolean(user.email_verified),
    permissions: getRolePermissions(user.role)
  };
}

export const getAuthConfig = asyncHandler(async (_req, res) => {
  const supa = getSupabaseStatus();
  const email = getEmailServiceStatus();
  res.json({
    authProvider: env.authProvider,
    supabaseEnabled: supa.configured,
    supabaseAnonConfigured: supa.anonConfigured,
    resendConfigured: email.configured,
    requireEmailVerification: env.requireEmailVerification,
    architectOnly: true,
    publicSignupEnabled: false,
    singleUserMode: Boolean(env.allowedLoginEmail)
  });
});

export const login = asyncHandler(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    throw new AppError('Email and password are required.', 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Please enter a valid work email address.', 400);
  }
  assertAllowedLoginEmail(email);

  const userResult = await query(
    `SELECT id, firm_id, auth_user_id, full_name, email, password_hash, role, phone,
            avatar_initials, is_active, email_verified
     FROM users WHERE LOWER(email) = $1`,
    [email]
  );

  const user = userResult.rows[0];
  if (!user) {
    throw new AppError('Invalid email or password.', 401);
  }
  if (!user.is_active) {
    throw new AppError(
      'This architect account is deactivated. Contact your Studio Owner or Administrator.',
      403
    );
  }

  let authenticated = false;
  let supabaseSession = null;

  if (env.authProvider === 'supabase' && isSupabaseConfigured()) {
    const supaRes = await signInSupabaseUser(email, password);
    if (supaRes.signedIn) {
      authenticated = true;
      supabaseSession = supaRes.session
        ? {
            access_token: supaRes.session.access_token,
            refresh_token: supaRes.session.refresh_token,
            expires_at: supaRes.session.expires_at
          }
        : null;
      if (!user.auth_user_id && supaRes.user?.id) {
        await query('UPDATE users SET auth_user_id = $1 WHERE id = $2', [supaRes.user.id, user.id]);
        user.auth_user_id = supaRes.user.id;
      }
      if (supaRes.user?.email_confirmed_at && !user.email_verified) {
        await query('UPDATE users SET email_verified = TRUE WHERE id = $1', [user.id]);
        user.email_verified = true;
      }
    }
  }

  if (!authenticated && user.password_hash) {
    authenticated = await verifyPassword(password, user.password_hash);
  }

  if (!authenticated) {
    throw new AppError('Invalid email or password.', 401);
  }

  if (env.requireEmailVerification && !user.email_verified) {
    throw new AppError(
      'Your email address is not yet verified. Please verify your email or request a new verification link.',
      403,
      { code: 'EMAIL_NOT_VERIFIED' }
    );
  }

  // In hybrid mode, ensure Supabase Auth user stays synced cleanly when admin client is configured
  if (env.authProvider !== 'local' && isSupabaseAdminConfigured() && !user.auth_user_id) {
    const syncRes = await syncUserWithSupabaseAuth({
      email: user.email,
      password,
      fullName: user.full_name,
      firmId: user.firm_id,
      role: user.role,
      emailConfirmed: Boolean(user.email_verified)
    });
    if (syncRes.authUserId) {
      await query('UPDATE users SET auth_user_id = $1 WHERE id = $2', [syncRes.authUserId, user.id]);
      user.auth_user_id = syncRes.authUserId;
    }
  }

  if (!supabaseSession && env.authProvider === 'hybrid' && isSupabaseConfigured()) {
    const supaRes = await signInSupabaseUser(email, password);
    if (supaRes.signedIn && supaRes.session) {
      supabaseSession = {
        access_token: supaRes.session.access_token,
        refresh_token: supaRes.session.refresh_token,
        expires_at: supaRes.session.expires_at
      };
    }
  }

  await query('UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1', [user.id]);

  const { token } = await createPersistentSession({ query }, user, req);
  setSessionCookie(res, token);

  await recordActivity({
    firmId: user.firm_id,
    userId: user.id,
    userName: user.full_name,
    action: 'login',
    entityType: 'user',
    entityId: user.id,
    summary: `${user.full_name} signed in to ArchitectERP`
  });

  const firmRes = await query('SELECT * FROM firms WHERE id = $1', [user.firm_id]);

  res.json({
    user: formatSafeUser(user),
    studio: firmRes.rows[0] || null,
    ...(supabaseSession ? { supabaseSession } : {})
  });
});

/**
 * Authorized Architecture Firm Registration.
 * Strictly requires valid FIRM_REGISTRATION_KEY — no open public customer/vendor signup.
 */
export const registerAuthorizedFirm = asyncHandler(async (req, res) => {
  if (env.allowedLoginEmail) {
    throw new AppError(
      'New studio registration is disabled on this single-owner private deployment.',
      403
    );
  }
  const authorizationCode = String(req.body?.authorization_code || '').trim();
  const firmName = String(req.body?.firm_name || '').trim();
  const fullName = String(req.body?.full_name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const password = String(req.body?.password || '');
  const confirmPassword = req.body?.confirm_password;
  const requestedRole = String(req.body?.role || 'Principal Architect').trim();

  if (!authorizationCode || authorizationCode !== env.firmRegistrationKey) {
    throw new AppError(
      'Invalid Studio Authorization Code. Account registration is restricted to authorized architecture firms.',
      403
    );
  }
  if (!firmName) throw new AppError('Architecture firm name is required.', 400);
  if (!fullName) throw new AppError('Studio owner / principal architect name is required.', 400);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Valid studio email address is required.', 400);
  }
  if (!password || password.length < 8) {
    throw new AppError('Password must be at least 8 characters.', 400);
  }
  if (confirmPassword !== undefined && password !== String(confirmPassword)) {
    throw new AppError('Password and confirmation password do not match.', 400);
  }

  const assignedRole = OWNER_ROLES.includes(requestedRole) ? requestedRole : 'Principal Architect';
  const passwordHash = await hashPassword(password);
  const initials = buildAvatarInitials(fullName);
  const prefix =
    firmName
      .replace(/[^a-zA-Z]/g, '')
      .slice(0, 3)
      .toUpperCase() || 'ARC';

  const result = await withTransaction(async (tx) => {
    const firmRes = await tx.query(
      `INSERT INTO firms (firm_name, email, phone, invoice_prefix)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [firmName, email, phone, prefix]
    );
    const firm = firmRes.rows[0];

    const userRes = await tx.query(
      `INSERT INTO users
       (firm_id, full_name, email, password_hash, role, phone, avatar_initials, is_active, email_verified, last_login_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, FALSE, NOW())
       RETURNING id, firm_id, auth_user_id, full_name, email, role, phone, avatar_initials, email_verified`,
      [firm.id, fullName, email, passwordHash, assignedRole, phone, initials]
    );
    const user = userRes.rows[0];

    const verifyTokenInfo = await issueEmailVerificationToken(tx, user.id);
    const { token } = await createPersistentSession(tx, user, req);
    await ensureDefaultSuggestionCategories(firm.id, tx);

    await recordActivity(
      {
        firmId: firm.id,
        userId: user.id,
        userName: user.full_name,
        action: 'register_firm',
        entityType: 'firm',
        entityId: firm.id,
        summary: `Initialized authorized studio workspace for ${firm.firm_name}`
      },
      tx
    );

    return { firm, user, token, verifyTokenInfo };
  });

  // Sync user into Supabase Auth (server-side Admin SDK)
  if (isSupabaseAdminConfigured()) {
    const syncRes = await syncUserWithSupabaseAuth({
      email,
      password,
      fullName,
      firmId: result.firm.id,
      role: assignedRole,
      emailConfirmed: false
    });
    if (syncRes.authUserId) {
      await query('UPDATE users SET auth_user_id = $1 WHERE id = $2', [
        syncRes.authUserId,
        result.user.id
      ]);
      result.user.auth_user_id = syncRes.authUserId;
    }
  }

  const emailDispatch = await sendWelcomeEmail({
    firmId: result.firm.id,
    userId: result.user.id,
    to: email,
    fullName,
    firmName: result.firm.firm_name,
    role: assignedRole,
    verifyUrl: result.verifyTokenInfo.verifyUrl
  });

  setSessionCookie(res, result.token);
  res.status(201).json({
    user: formatSafeUser(result.user),
    studio: result.firm,
    welcomeEmailSent: Boolean(emailDispatch.sent),
    ...(env.allowDevResetPreview
      ? {
          devVerifyToken: result.verifyTokenInfo.rawToken,
          devVerifyUrl: result.verifyTokenInfo.verifyPath
        }
      : {})
  });
});

export const verifyEmail = asyncHandler(async (req, res) => {
  const token = String(req.body?.token || req.query?.token || '').trim();
  if (!token) throw new AppError('Verification token is required.', 400);

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const tokenRes = await query(
    `SELECT evt.id, evt.user_id, u.firm_id, u.auth_user_id, u.full_name, u.email
     FROM email_verification_tokens evt
     JOIN users u ON u.id = evt.user_id
     WHERE evt.token_hash = $1
       AND evt.verified_at IS NULL
       AND evt.expires_at > NOW()`,
    [tokenHash]
  );

  if (tokenRes.rowCount === 0) {
    throw new AppError('Email verification link is invalid or has expired.', 400);
  }

  const row = tokenRes.rows[0];
  assertAllowedLoginEmail(row.email);

  await withTransaction(async (tx) => {
    await tx.query('UPDATE users SET email_verified = TRUE, updated_at = NOW() WHERE id = $1', [
      row.user_id
    ]);
    await tx.query('UPDATE email_verification_tokens SET verified_at = NOW() WHERE id = $1', [
      row.id
    ]);
    await recordActivity(
      {
        firmId: row.firm_id,
        userId: row.user_id,
        userName: row.full_name,
        action: 'verify_email',
        entityType: 'user',
        entityId: row.user_id,
        summary: `${row.full_name} verified studio email address (${row.email})`
      },
      tx
    );
  });

  if (row.auth_user_id) {
    await confirmSupabaseEmailByAuthId(row.auth_user_id);
  }

  await sendSecurityNotificationEmail({
    firmId: row.firm_id,
    userId: row.user_id,
    to: row.email,
    fullName: row.full_name,
    eventTitle: 'Studio Email Verified',
    eventDetails:
      'Your ArchitectERP email address has been verified and security notifications are active.',
    detailRows: [{ label: 'Verified Account', value: row.email }]
  });

  res.json({
    ok: true,
    message: 'Your studio email address has been verified.'
  });
});

export const resendVerificationEmail = asyncHandler(async (req, res) => {
  const email = String(req.body?.email || req.user?.email || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Valid work email address is required.', 400);
  }
  assertAllowedLoginEmail(email);

  const userRes = await query(
    `SELECT u.id, u.firm_id, u.full_name, u.email, u.is_active, u.email_verified, f.firm_name
     FROM users u
     JOIN firms f ON f.id = u.firm_id
     WHERE LOWER(u.email) = $1`,
    [email]
  );
  const user = userRes.rows[0];

  let devPreview = {};
  let emailSent = false;

  if (user && user.is_active && !user.email_verified) {
    const tokenInfo = await issueEmailVerificationToken({ query }, user.id);
    const dispatch = await sendVerificationEmail({
      firmId: user.firm_id,
      userId: user.id,
      to: user.email,
      fullName: user.full_name,
      firmName: user.firm_name,
      verifyUrl: tokenInfo.verifyUrl
    });
    emailSent = Boolean(dispatch.sent);
    if (env.allowDevResetPreview) {
      devPreview = {
        devVerifyToken: tokenInfo.rawToken,
        devVerifyUrl: tokenInfo.verifyPath
      };
    }
  }

  res.json({
    ok: true,
    emailSent,
    message:
      'If an active unverified architect account matches that email, a fresh verification link has been sent.',
    ...devPreview
  });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Please enter a valid architect email address.', 400);
  }
  assertAllowedLoginEmail(email);

  const userRes = await query(
    'SELECT id, firm_id, full_name, email, is_active FROM users WHERE LOWER(email) = $1',
    [email]
  );
  const user = userRes.rows[0];

  let devResetToken = null;
  let devResetUrl = null;
  let emailSent = false;

  if (user && user.is_active) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    await query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, tokenHash, expiresAt.toISOString()]
    );

    const publicResetUrl = buildPublicAppUrl(`/reset-password?token=${rawToken}`);
    const dispatch = await sendPasswordResetEmail({
      firmId: user.firm_id,
      userId: user.id,
      to: user.email,
      fullName: user.full_name,
      resetUrl: publicResetUrl,
      expiresMinutes: 30
    });
    emailSent = Boolean(dispatch.sent);

    if (env.allowDevResetPreview) {
      devResetToken = rawToken;
      devResetUrl = `/reset-password?token=${rawToken}`;
    }
  }

  res.json({
    ok: true,
    emailSent,
    message:
      'If an active architect account matches that email, password reset instructions have been dispatched (valid for 30 minutes).',
    ...(devResetToken ? { devResetToken, devResetUrl } : {})
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const bearerHeader = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : '';
  const token = String(req.body?.token || '').trim();
  const supabaseAccessToken = String(
    req.body?.supabase_access_token || (!token ? bearerHeader : '') || ''
  ).trim();
  const newPassword = String(req.body?.new_password || '');
  const confirmPassword = req.body?.confirm_password;

  if (!token && !supabaseAccessToken) {
    throw new AppError('Reset token is required.', 400);
  }
  if (!newPassword || newPassword.length < 8) {
    throw new AppError('New password must be at least 8 characters long.', 400);
  }
  if (confirmPassword !== undefined && newPassword !== String(confirmPassword)) {
    throw new AppError('New password and confirmation password do not match.', 400);
  }

  let row = null;
  let resetTokenId = null;
  let resolvedAuthUserId = null;

  if (supabaseAccessToken) {
    const supaUser = await verifySupabaseAccessToken(supabaseAccessToken);
    if (!supaUser || !supaUser.email) {
      throw new AppError('Supabase recovery token is invalid or has expired.', 403);
    }
    assertAllowedLoginEmail(supaUser.email);

    const userRes = await query(
      `SELECT id, firm_id, auth_user_id, full_name, email, is_active
       FROM users
       WHERE (auth_user_id = $1 OR LOWER(email) = LOWER($2))
       LIMIT 1`,
      [supaUser.id, supaUser.email]
    );
    const matched = userRes.rows[0];
    if (!matched || !matched.is_active) {
      throw new AppError(
        'Your Supabase account is not linked to an active ArchitectERP studio member.',
        403
      );
    }
    assertAllowedLoginEmail(matched.email);
    row = {
      user_id: matched.id,
      firm_id: matched.firm_id,
      auth_user_id: matched.auth_user_id || supaUser.id,
      full_name: matched.full_name,
      email: matched.email
    };
    resolvedAuthUserId = row.auth_user_id;
  } else {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const tokenRes = await query(
      `SELECT prt.id, prt.user_id, u.firm_id, u.auth_user_id, u.full_name, u.email
       FROM password_reset_tokens prt
       JOIN users u ON u.id = prt.user_id
       WHERE prt.token_hash = $1
         AND prt.used_at IS NULL
         AND prt.expires_at > NOW()`,
      [tokenHash]
    );

    if (tokenRes.rowCount === 0) {
      throw new AppError('Password reset token is invalid or has expired.', 400);
    }

    row = tokenRes.rows[0];
    assertAllowedLoginEmail(row.email);
    resetTokenId = row.id;
    resolvedAuthUserId = row.auth_user_id;
  }

  const nextHash = await hashPassword(newPassword);

  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE users
       SET password_hash = $1,
           password_changed_at = NOW(),
           auth_user_id = COALESCE(auth_user_id, $2),
           email_verified = CASE WHEN $3 THEN TRUE ELSE email_verified END,
           updated_at = NOW()
       WHERE id = $4`,
      [nextHash, resolvedAuthUserId, Boolean(supabaseAccessToken), row.user_id]
    );
    if (resetTokenId) {
      await tx.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [
        resetTokenId
      ]);
    }
    await tx.query(
      'UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
      [row.user_id]
    );
    await recordActivity(
      {
        firmId: row.firm_id,
        userId: row.user_id,
        userName: row.full_name,
        action: 'reset_password',
        entityType: 'user',
        entityId: row.user_id,
        summary: `${row.full_name} completed password reset`
      },
      tx
    );
  });

  if (resolvedAuthUserId) {
    await updateSupabasePasswordByAuthId(resolvedAuthUserId, newPassword);
  }

  await sendSecurityNotificationEmail({
    firmId: row.firm_id,
    userId: row.user_id,
    to: row.email,
    fullName: row.full_name,
    eventTitle: 'Password Reset Completed',
    eventDetails:
      'Your ArchitectERP account password was successfully reset and all prior active sessions were signed out.',
    detailRows: [{ label: 'Account', value: row.email }]
  });

  res.json({ ok: true, message: 'Password has been reset successfully. You can now sign in.' });
});

export const logout = asyncHandler(async (req, res) => {
  let sessionId = req.sessionId || null;
  if (!sessionId) {
    let token = req.cookies?.[env.sessionCookieName] || null;
    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7).trim();
    }
    const decoded = verifyAuthToken(token);
    if (decoded?.sid) {
      sessionId = decoded.sid;
    }
  }

  if (sessionId) {
    await query('UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1', [sessionId]).catch(
      () => {}
    );
  }
  res.clearCookie(env.sessionCookieName, getSessionCookieOptions());
  res.json({ ok: true });
});

export const getMe = asyncHandler(async (req, res) => {
  const firmRes = await query('SELECT * FROM firms WHERE id = $1', [req.user.firm_id]);
  res.json({
    user: formatSafeUser(req.user),
    studio: firmRes.rows[0] || null,
    integrations: {
      supabaseConfigured: getSupabaseStatus().configured,
      resendConfigured: getEmailServiceStatus().configured
    }
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const fullName = String(req.body?.full_name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();

  if (!fullName) throw new AppError('Full name is required.', 400);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('A valid email address is required.', 400);
  }
  assertAllowedLoginEmail(email);

  const emailChanged = email !== String(req.user.email || '').toLowerCase();
  const initials = buildAvatarInitials(fullName);

  const updated = await query(
    `UPDATE users
     SET full_name = $1, email = $2, phone = $3, avatar_initials = $4,
         email_verified = CASE WHEN $7 THEN FALSE ELSE email_verified END,
         updated_at = NOW()
     WHERE id = $5 AND firm_id = $6
     RETURNING id, firm_id, auth_user_id, full_name, email, role, phone, avatar_initials,
               is_active, email_verified, last_login_at`,
    [fullName, email, phone, initials, req.user.id, req.user.firm_id, emailChanged]
  );

  await recordActivity({
    firmId: req.user.firm_id,
    userId: req.user.id,
    userName: fullName,
    action: 'update_profile',
    entityType: 'user',
    entityId: req.user.id,
    summary: `${fullName} updated their architect profile`
  });

  if (emailChanged) {
    const firmRes = await query('SELECT firm_name FROM firms WHERE id = $1', [req.user.firm_id]);
    const tokenInfo = await issueEmailVerificationToken({ query }, req.user.id);
    await sendVerificationEmail({
      firmId: req.user.firm_id,
      userId: req.user.id,
      to: email,
      fullName,
      firmName: firmRes.rows[0]?.firm_name || 'Your Studio',
      verifyUrl: tokenInfo.verifyUrl
    });
  }

  res.json({ user: formatSafeUser(updated.rows[0]) });
});

export const changePassword = asyncHandler(async (req, res) => {
  const currentPassword = String(req.body?.current_password || '');
  const newPassword = String(req.body?.new_password || '');
  const confirmPassword = req.body?.confirm_password;

  if (!currentPassword || !newPassword) {
    throw new AppError('Current password and new password are required.', 400);
  }
  if (newPassword.length < 8) {
    throw new AppError('New password must be at least 8 characters long.', 400);
  }
  if (confirmPassword !== undefined && newPassword !== String(confirmPassword)) {
    throw new AppError('New password and confirmation password do not match.', 400);
  }

  const userRes = await query(
    'SELECT id, firm_id, auth_user_id, full_name, email, password_hash FROM users WHERE id = $1 AND firm_id = $2',
    [req.user.id, req.user.firm_id]
  );
  const targetUser = userRes.rows[0];
  const valid = await verifyPassword(currentPassword, targetUser.password_hash);
  if (!valid) throw new AppError('Current password is incorrect.', 400);

  const nextHash = await hashPassword(newPassword);
  await query(
    'UPDATE users SET password_hash = $1, password_changed_at = NOW(), updated_at = NOW() WHERE id = $2',
    [nextHash, req.user.id]
  );

  if (targetUser.auth_user_id) {
    await updateSupabasePasswordByAuthId(targetUser.auth_user_id, newPassword);
  }

  await recordActivity({
    firmId: req.user.firm_id,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'change_password',
    entityType: 'user',
    entityId: req.user.id,
    summary: `${req.user.full_name} updated account security password`
  });

  await sendSecurityNotificationEmail({
    firmId: req.user.firm_id,
    userId: req.user.id,
    to: targetUser.email,
    fullName: targetUser.full_name,
    eventTitle: 'Account Password Changed',
    eventDetails: 'Your ArchitectERP login password was updated from Account Settings.',
    detailRows: [{ label: 'Changed By', value: targetUser.full_name }]
  });

  res.json({ ok: true, message: 'Password updated successfully.' });
});
