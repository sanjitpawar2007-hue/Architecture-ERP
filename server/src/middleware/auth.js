import { query } from '../db/index.js';
import { env } from '../config/env.js';
import { verifyAuthToken } from '../utils/crypto.js';
import { getRolePermissions } from '../utils/roles.js';
import { isSupabaseConfigured, verifySupabaseAccessToken } from '../services/supabaseClient.js';

export async function requireAuth(req, res, next) {
  try {
    let token = req.cookies?.[env.sessionCookieName] || null;
    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7).trim();
    }

    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const decoded = verifyAuthToken(token);
    if (decoded?.sub && decoded?.sid) {
      const result = await query(
        `SELECT
          u.id, u.firm_id, u.auth_user_id, u.full_name, u.email, u.role, u.phone,
          u.avatar_initials, u.is_active, u.email_verified, u.last_login_at, u.created_at,
          f.firm_name, f.currency_symbol, f.currency_code
         FROM user_sessions s
         JOIN users u ON u.id = s.user_id
         JOIN firms f ON f.id = u.firm_id
         WHERE s.id = $1
           AND s.user_id = $2
           AND s.revoked_at IS NULL
           AND s.expires_at > NOW()`,
        [decoded.sid, decoded.sub]
      );

      const user = result.rows[0];
      if (!user || !user.is_active) {
        return res
          .status(401)
          .json({ error: 'Session is expired, revoked, or account is inactive.' });
      }
      if (env.allowedLoginEmail && String(user.email || '').toLowerCase() !== env.allowedLoginEmail) {
        return res.status(403).json({
          error: 'Access restricted. This private ArchitectERP workspace is authorized for a single studio account only.'
        });
      }

      req.user = {
        ...user,
        permissions: getRolePermissions(user.role)
      };
      req.sessionId = decoded.sid;
      req.authSource = 'session';
      return next();
    }

    // Fallback: verify Supabase Auth JWT when token is a Bearer JWT issued by Supabase
    if (isSupabaseConfigured() && token.split('.').length === 3) {
      const supaUser = await verifySupabaseAccessToken(token);
      if (supaUser) {
        if (
          env.allowedLoginEmail &&
          String(supaUser.email || '').trim().toLowerCase() !== env.allowedLoginEmail
        ) {
          return res.status(403).json({
            error: 'Access restricted. This private ArchitectERP workspace is authorized for a single studio account only.'
          });
        }

        const result = await query(
          `SELECT
            u.id, u.firm_id, u.auth_user_id, u.full_name, u.email, u.role, u.phone,
            u.avatar_initials, u.is_active, u.email_verified, u.last_login_at, u.created_at,
            f.firm_name, f.currency_symbol, f.currency_code
           FROM users u
           JOIN firms f ON f.id = u.firm_id
           WHERE (u.auth_user_id = $1 OR LOWER(u.email) = LOWER($2))
           LIMIT 1`,
          [supaUser.id, supaUser.email || '']
        );

        const user = result.rows[0];
        if (!user || !user.is_active) {
          return res.status(403).json({
            error:
              'Your Supabase account is not linked to an active ArchitectERP studio member. Only authorized studio personnel can sign in.'
          });
        }
        if (env.allowedLoginEmail && String(user.email || '').toLowerCase() !== env.allowedLoginEmail) {
          return res.status(403).json({
            error: 'Access restricted. This private ArchitectERP workspace is authorized for a single studio account only.'
          });
        }

        const verified = Boolean(user.email_verified || supaUser.email_confirmed_at);
        if (verified && !user.email_verified) {
          await query(
            'UPDATE users SET email_verified = TRUE, auth_user_id = COALESCE(auth_user_id, $1) WHERE id = $2',
            [supaUser.id, user.id]
          ).catch(() => {});
        }

        req.user = {
          ...user,
          email_verified: verified,
          permissions: getRolePermissions(user.role)
        };
        req.authSource = 'supabase';
        return next();
      }
    }

    return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  } catch (err) {
    return next(err);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access restricted. Requires one of: ${allowedRoles.join(', ')}`
      });
    }
    return next();
  };
}

export function requirePermission(permissionKey, message = '') {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const perms = req.user.permissions || getRolePermissions(req.user.role);
    if (!perms[permissionKey]) {
      return res.status(403).json({
        error:
          message ||
          `Access restricted for role "${req.user.role}". Contact your Studio Owner or Administrator.`
      });
    }
    return next();
  };
}
