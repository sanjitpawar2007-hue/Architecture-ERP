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
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { recordActivity } from '../services/activityService.js';
import { ensureDefaultSuggestionCategories } from '../controllers/suggestionController.js';

function setSessionCookie(res, token) {
  res.cookie(env.sessionCookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.nodeEnv === 'production',
    maxAge: env.tokenExpiresInHours * 3600 * 1000,
    path: '/'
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

export const login = asyncHandler(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    throw new AppError('Email and password are required.', 400);
  }

  const userResult = await query(
    `SELECT id, firm_id, full_name, email, password_hash, role, phone, avatar_initials, is_active
     FROM users WHERE LOWER(email) = $1`,
    [email]
  );

  const user = userResult.rows[0];
  if (!user) {
    throw new AppError('Invalid email or password.', 401);
  }
  if (!user.is_active) {
    throw new AppError('This architect account is deactivated. Contact your Principal Architect.', 403);
  }

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) {
    throw new AppError('Invalid email or password.', 401);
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
    user: {
      id: user.id,
      firm_id: user.firm_id,
      full_name: user.full_name,
      email: user.email,
      role: user.role,
      phone: user.phone,
      avatar_initials: user.avatar_initials
    },
    studio: firmRes.rows[0] || null
  });
});

/**
 * Authorized Architecture Firm Registration.
 * Strictly requires valid FIRM_REGISTRATION_KEY — no open public customer/vendor signup.
 */
export const registerAuthorizedFirm = asyncHandler(async (req, res) => {
  const authorizationCode = String(req.body?.authorization_code || '').trim();
  const firmName = String(req.body?.firm_name || '').trim();
  const fullName = String(req.body?.full_name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const password = String(req.body?.password || '');

  if (!authorizationCode || authorizationCode !== env.firmRegistrationKey) {
    throw new AppError(
      'Invalid Studio Authorization Code. Account registration is restricted to authorized architecture firms.',
      403
    );
  }
  if (!firmName) throw new AppError('Architecture firm name is required.', 400);
  if (!fullName) throw new AppError('Principal architect name is required.', 400);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Valid studio email address is required.', 400);
  }
  if (!password || password.length < 8) {
    throw new AppError('Password must be at least 8 characters.', 400);
  }

  const passwordHash = await hashPassword(password);
  const initials = buildAvatarInitials(fullName);
  const prefix = firmName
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
      `INSERT INTO users (firm_id, full_name, email, password_hash, role, phone, avatar_initials, is_active, last_login_at)
       VALUES ($1, $2, $3, $4, 'Principal Architect', $5, $6, TRUE, NOW())
       RETURNING id, firm_id, full_name, email, role, phone, avatar_initials`,
      [firm.id, fullName, email, passwordHash, phone, initials]
    );
    const user = userRes.rows[0];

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

    return { firm, user, token };
  });

  setSessionCookie(res, result.token);
  res.status(201).json({
    user: result.user,
    studio: result.firm
  });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Please enter a valid architect email address.', 400);
  }

  const userRes = await query('SELECT id, full_name, email, is_active FROM users WHERE LOWER(email) = $1', [
    email
  ]);
  const user = userRes.rows[0];

  let devResetToken = null;
  let devResetUrl = null;

  if (user && user.is_active) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    await query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, tokenHash, expiresAt.toISOString()]
    );

    if (env.allowDevResetPreview) {
      devResetToken = rawToken;
      devResetUrl = `/reset-password?token=${rawToken}`;
    }
    console.log(`[ArchitectERP Password Reset] ${user.email} token issued (expires in 30m): ${rawToken}`);
  }

  res.json({
    ok: true,
    message:
      'If an active architect account matches that email, a password reset link has been generated (valid for 30 minutes).',
    ...(devResetToken ? { devResetToken, devResetUrl } : {})
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const newPassword = String(req.body?.new_password || '');

  if (!token) throw new AppError('Reset token is required.', 400);
  if (!newPassword || newPassword.length < 8) {
    throw new AppError('New password must be at least 8 characters long.', 400);
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  const tokenRes = await query(
    `SELECT prt.id, prt.user_id, u.firm_id, u.full_name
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

  const row = tokenRes.rows[0];
  const nextHash = await hashPassword(newPassword);

  await withTransaction(async (tx) => {
    await tx.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
      nextHash,
      row.user_id
    ]);
    await tx.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [row.id]);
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
  res.clearCookie(env.sessionCookieName, { path: '/' });
  res.json({ ok: true });
});

export const getMe = asyncHandler(async (req, res) => {
  const firmRes = await query('SELECT * FROM firms WHERE id = $1', [req.user.firm_id]);
  res.json({
    user: req.user,
    studio: firmRes.rows[0] || null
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

  const initials = buildAvatarInitials(fullName);
  const updated = await query(
    `UPDATE users
     SET full_name = $1, email = $2, phone = $3, avatar_initials = $4, updated_at = NOW()
     WHERE id = $5 AND firm_id = $6
     RETURNING id, firm_id, full_name, email, role, phone, avatar_initials, is_active, last_login_at`,
    [fullName, email, phone, initials, req.user.id, req.user.firm_id]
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

  res.json({ user: updated.rows[0] });
});

export const changePassword = asyncHandler(async (req, res) => {
  const currentPassword = String(req.body?.current_password || '');
  const newPassword = String(req.body?.new_password || '');

  if (!currentPassword || !newPassword) {
    throw new AppError('Current password and new password are required.', 400);
  }
  if (newPassword.length < 8) {
    throw new AppError('New password must be at least 8 characters long.', 400);
  }

  const userRes = await query('SELECT id, password_hash FROM users WHERE id = $1 AND firm_id = $2', [
    req.user.id,
    req.user.firm_id
  ]);
  const valid = await verifyPassword(currentPassword, userRes.rows[0].password_hash);
  if (!valid) throw new AppError('Current password is incorrect.', 400);

  const nextHash = await hashPassword(newPassword);
  await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
    nextHash,
    req.user.id
  ]);

  await recordActivity({
    firmId: req.user.firm_id,
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'change_password',
    entityType: 'user',
    entityId: req.user.id,
    summary: `${req.user.full_name} updated account security password`
  });

  res.json({ ok: true, message: 'Password updated successfully.' });
});
