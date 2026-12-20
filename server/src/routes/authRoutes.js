import { Router } from 'express';
import {
  changePassword,
  forgotPassword,
  getAuthConfig,
  getMe,
  login,
  logout,
  registerAuthorizedFirm,
  resendVerificationEmail,
  resetPassword,
  updateProfile,
  verifyEmail
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { env } from '../config/env.js';

const router = Router();

const WINDOW_MS = 15 * 60 * 1000;

const loginRateLimiter = createRateLimiter({
  windowMs: WINDOW_MS,
  max: () => env.authLoginRateLimitMax,
  keyPrefix: 'auth-login',
  message: 'Too many sign-in attempts. Please wait 15 minutes before trying again.'
});

const sensitiveAuthRateLimiter = createRateLimiter({
  windowMs: WINDOW_MS,
  max: () => env.authSensitiveRateLimitMax,
  keyPrefix: 'auth-sensitive',
  message: 'Too many authentication requests from this IP. Please wait 15 minutes and try again.'
});

// Architect & Authorized Firm authentication only (no public client/vendor login or signup)
router.get('/config', getAuthConfig);
router.post('/login', loginRateLimiter, login);
router.post('/register-firm', sensitiveAuthRateLimiter, registerAuthorizedFirm);
router.post('/forgot-password', sensitiveAuthRateLimiter, forgotPassword);
router.post('/reset-password', sensitiveAuthRateLimiter, resetPassword);
router.post('/verify-email', sensitiveAuthRateLimiter, verifyEmail);
router.get('/verify-email', sensitiveAuthRateLimiter, verifyEmail);
router.post('/resend-verification', sensitiveAuthRateLimiter, resendVerificationEmail);
router.post('/logout', logout);

router.get('/me', requireAuth, getMe);
router.patch('/profile', requireAuth, updateProfile);
router.patch('/password', requireAuth, changePassword);

export default router;
