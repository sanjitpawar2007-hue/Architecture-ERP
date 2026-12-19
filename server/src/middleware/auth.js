import { query } from '../db/index.js';
import { env } from '../config/env.js';
import { verifyAuthToken } from '../utils/crypto.js';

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
    if (!decoded?.sub || !decoded?.sid) {
      return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    }

    const result = await query(
      `SELECT
        u.id, u.firm_id, u.full_name, u.email, u.role, u.phone, u.avatar_initials, u.is_active,
        u.last_login_at, u.created_at,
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
      return res.status(401).json({ error: 'Session is expired, revoked, or account is inactive.' });
    }

    req.user = user;
    req.sessionId = decoded.sid;
    return next();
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
