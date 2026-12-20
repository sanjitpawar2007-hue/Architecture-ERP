import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Building2, Compass, KeyRound, Lock, Mail, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../services/api.js';
import { ButtonSpinner } from '../components/common/ButtonSpinner.jsx';

export function LoginPage() {
  const { user, login, registerFirm, loading } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [mode, setMode] = useState('login'); // 'login' | 'forgot' | 'register'
  const [singleUserMode, setSingleUserMode] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotResult, setForgotResult] = useState(null);

  // Authorized firm setup state
  const [firmForm, setFirmForm] = useState({
    authorization_code: '',
    firm_name: '',
    full_name: '',
    email: '',
    phone: '',
    password: '',
    confirm_password: ''
  });
  const [needsVerifyEmail, setNeedsVerifyEmail] = useState(false);
  const [resendingVerify, setResendingVerify] = useState(false);
  const loginCardRef = useRef(null);

  // Soft gold glow behind the sign-in card that follows the cursor when it is near or on the card.
  useEffect(() => {
    const el = loginCardRef.current;
    if (!el || typeof window === 'undefined') return undefined;
    const noHover = window.matchMedia('(hover: none), (pointer: coarse)').matches;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (noHover || reducedMotion) return undefined;

    let rafId = null;
    let lastX = 0;
    let lastY = 0;

    const apply = () => {
      rafId = null;
      const rect = el.getBoundingClientRect();
      const outsideX = Math.max(rect.left - lastX, 0, lastX - rect.right);
      const outsideY = Math.max(rect.top - lastY, 0, lastY - rect.bottom);
      const dist = Math.hypot(outsideX, outsideY);
      const strength = dist === 0 ? 1 : Math.max(0, 1 - dist / 220);
      el.style.setProperty('--glow-x', `${lastX - rect.left}px`);
      el.style.setProperty('--glow-y', `${lastY - rect.top}px`);
      el.style.setProperty('--glow-o', strength.toFixed(3));
    };

    const onMove = (event) => {
      lastX = event.clientX;
      lastY = event.clientY;
      if (rafId === null) rafId = window.requestAnimationFrame(apply);
    };
    const onLeave = () => {
      el.style.setProperty('--glow-o', '0');
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('blur', onLeave);
    document.documentElement.addEventListener('mouseleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('blur', onLeave);
      document.documentElement.removeEventListener('mouseleave', onLeave);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    let active = true;
    api.auth
      .config()
      .then((cfg) => {
        if (!active) return;
        const isSingle = Boolean(cfg?.singleUserMode);
        setSingleUserMode(isSingle);
        if (isSingle) {
          setMode((prev) => (prev === 'register' ? 'login' : prev));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!loading && user) {
    return <Navigate to="/dashboard" replace />;
  }

  const switchMode = (nextMode) => {
    if (nextMode === 'register' && singleUserMode) return;
    setMode(nextMode);
    setErrorMsg('');
    setForgotResult(null);
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setNeedsVerifyEmail(false);
    if (!email.trim() || !password) {
      setErrorMsg('Enter your email and password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await login(email.trim(), password);
      toast.success(`Welcome back, ${res.user.full_name}.`);
      navigate('/dashboard');
    } catch (err) {
      if (err?.details?.code === 'EMAIL_NOT_VERIFIED' || /not yet verified/i.test(err.message || '')) {
        setNeedsVerifyEmail(true);
      }
      setErrorMsg(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!email.trim()) return;
    setResendingVerify(true);
    try {
      const res = await api.auth.resendVerification({ email: email.trim() });
      toast.success(res.message);
      if (res.devVerifyUrl) {
        navigate(res.devVerifyUrl);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setResendingVerify(false);
    }
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setForgotResult(null);
    if (!forgotEmail.trim()) {
      setErrorMsg('Enter your email.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.auth.forgotPassword({ email: forgotEmail.trim() });
      setForgotResult(res);
      toast.success('Password reset request processed.');
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFirmRegister = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!firmForm.authorization_code.trim() || !firmForm.firm_name.trim() || !firmForm.full_name.trim()) {
      setErrorMsg('Authorization code, firm name, and principal architect name are required.');
      return;
    }
    if (firmForm.password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }
    if (firmForm.password !== firmForm.confirm_password) {
      setErrorMsg('Password and confirmation password do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await registerFirm(firmForm);
      toast.success(`Studio "${res.studio.firm_name}" created and authorized.`);
      navigate('/dashboard');
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center p-3 p-md-4 marble-login-bg">
      <div className="w-100" style={{ maxWidth: 460 }}>
        {/* Brand Header */}
        <div className="text-center mb-4">
          <img
            src="/shivakar-logo-login.webp"
            alt="Shivakar Architects"
            className="mx-auto d-block login-brand-logo"
            style={{ width: 360, maxWidth: '100%', height: 'auto' }}
          />
        </div>

        {/* Auth Card */}
        <div ref={loginCardRef} className="login-card-wrap">
        <div className="login-card-glow" aria-hidden="true" />
        <div className="lux-card p-4 p-md-5">
              <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
            <div className="d-flex align-items-center gap-2 small text-gold fw-semibold">
              <ShieldCheck size={16} />
              <span>
                {singleUserMode
                  ? 'Single owner access'
                  : 'Authorized users only'}
              </span>
            </div>
          </div>

          {errorMsg && (
            <div
              className="p-3 rounded-3 mb-3 small"
              style={{
                background: 'rgba(209, 91, 91, 0.14)',
                border: '1px solid rgba(209, 91, 91, 0.35)',
                color: '#f29f9f'
              }}
            >
              <div>{errorMsg}</div>
              {needsVerifyEmail && (
                <div className="mt-2 pt-2 border-top border-danger border-opacity-25 d-flex align-items-center justify-content-between gap-2">
                  <span>Email verification required.</span>
                  <button
                    type="button"
                    className="btn btn-gold btn-sm py-1 px-2"
                    onClick={handleResendVerification}
                    disabled={resendingVerify}
                  >
                    {resendingVerify ? 'Sending...' : 'Resend Link'}
                  </button>
                </div>
              )}
            </div>
          )}

          {mode === 'login' && (
            <>
              <form onSubmit={handleLogin} className="d-flex flex-column gap-3">
                <div>
                  <label className="form-label">Studio Email</label>
                  <div className="position-relative">
                    <Mail
                      size={16}
                      className="position-absolute top-50 translate-middle-y text-muted-custom"
                      style={{ left: 13 }}
                    />
                    <input
                      type="email"
                      className="form-control ps-5"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@studio.com"
                      autoComplete="email"
                      required
                    />
                  </div>
                </div>

                <div>
                  <div className="d-flex justify-content-between align-items-center mb-1">
                    <label className="form-label mb-0">Password</label>
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-0 text-gold text-decoration-none"
                      onClick={() => switchMode('forgot')}
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="position-relative">
                    <Lock
                      size={16}
                      className="position-absolute top-50 translate-middle-y text-muted-custom"
                      style={{ left: 13 }}
                    />
                    <input
                      type="password"
                      className="form-control ps-5"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      autoComplete="current-password"
                      required
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="btn btn-gold py-2 fw-semibold mt-2 d-inline-flex align-items-center justify-content-center gap-2"
                  disabled={submitting}
                >
                  {submitting && <ButtonSpinner size={15} />}
                  <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
                </button>
              </form>
            </>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="d-flex flex-column gap-3">
              <div className="small text-soft">
                Enter your email to reset your password.
              </div>
              <div>
                <label className="form-label">Email</label>
                <input
                  type="email"
                  className="form-control"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="name@studio.com"
                  required
                />
              </div>

              {forgotResult && (
                <div className="lux-surface p-3 small">
                  <div className="text-white mb-2">{forgotResult.message}</div>
                  {forgotResult.devResetUrl && (
                    <Link to={forgotResult.devResetUrl} className="btn btn-gold btn-sm w-100">
                      Open Password Reset Form
                    </Link>
                  )}
                </div>
              )}

              <button
                type="submit"
                className="btn btn-gold py-2 fw-semibold d-inline-flex align-items-center justify-content-center gap-2"
                disabled={submitting}
              >
                {submitting && <ButtonSpinner size={15} />}
                <span>{submitting ? 'Sending...' : 'Send Reset Link'}</span>
              </button>
              <button
                type="button"
                className="btn btn-graphite btn-sm"
                onClick={() => switchMode('login')}
              >
                Back to Sign In
              </button>
            </form>
          )}

          {mode === 'register' && !singleUserMode && (
            <form onSubmit={handleFirmRegister} className="d-flex flex-column gap-3">
              <div className="small text-soft">
                Create your firm account with your authorization code.
              </div>
              <div>
                <label className="form-label">Studio Authorization Code *</label>
                <div className="position-relative">
                  <KeyRound
                    size={15}
                    className="position-absolute top-50 translate-middle-y text-muted-custom"
                    style={{ left: 13 }}
                  />
                  <input
                    type="text"
                    className="form-control ps-5"
                    value={firmForm.authorization_code}
                    onChange={(e) =>
                      setFirmForm((f) => ({ ...f, authorization_code: e.target.value }))
                    }
                    placeholder="Authorization code"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="form-label">Architecture Firm Name *</label>
                <div className="position-relative">
                  <Building2
                    size={15}
                    className="position-absolute top-50 translate-middle-y text-muted-custom"
                    style={{ left: 13 }}
                  />
                  <input
                    type="text"
                    className="form-control ps-5"
                    value={firmForm.firm_name}
                    onChange={(e) => setFirmForm((f) => ({ ...f, firm_name: e.target.value }))}
                    placeholder="Firm name"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="form-label">Principal Architect Name *</label>
                <div className="position-relative">
                  <User
                    size={15}
                    className="position-absolute top-50 translate-middle-y text-muted-custom"
                    style={{ left: 13 }}
                  />
                  <input
                    type="text"
                    className="form-control ps-5"
                    value={firmForm.full_name}
                    onChange={(e) => setFirmForm((f) => ({ ...f, full_name: e.target.value }))}
                    placeholder="Principal Architect Name"
                    required
                  />
                </div>
              </div>
              <div className="row g-2">
                <div className="col-md-6">
                  <label className="form-label">Work Email *</label>
                  <input
                    type="email"
                    className="form-control"
                    value={firmForm.email}
                    onChange={(e) => setFirmForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="owner@studio.com"
                    required
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label">Phone</label>
                  <input
                    type="text"
                    className="form-control"
                    value={firmForm.phone}
                    onChange={(e) => setFirmForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="Phone"
                  />
                </div>
              </div>
              <div className="row g-2">
                <div className="col-md-6">
                  <label className="form-label">Password (min 8) *</label>
                  <input
                    type="password"
                    className="form-control"
                    value={firmForm.password}
                    onChange={(e) => setFirmForm((f) => ({ ...f, password: e.target.value }))}
                    placeholder="Create password"
                    required
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label">Confirm Password *</label>
                  <input
                    type="password"
                    className="form-control"
                    value={firmForm.confirm_password}
                    onChange={(e) =>
                      setFirmForm((f) => ({ ...f, confirm_password: e.target.value }))
                    }
                    placeholder="Confirm password"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-gold py-2 fw-semibold d-inline-flex align-items-center justify-content-center gap-2"
                disabled={submitting}
              >
                {submitting && <ButtonSpinner size={15} />}
                <span>{submitting ? 'Creating account...' : 'Create Account'}</span>
              </button>
              <button
                type="button"
                className="btn btn-graphite btn-sm"
                onClick={() => switchMode('login')}
              >
                Back to Sign In
              </button>
            </form>
          )}

          {/* Switch between Sign In & Authorized Firm Setup */}
          {mode !== 'register' && !singleUserMode && (
            <div className="text-center mt-3 pt-3 border-top" style={{ borderColor: 'rgba(150,120,75,0.16)' }}>
              <button
                type="button"
                className="btn btn-link btn-sm text-soft text-decoration-none"
                onClick={() => switchMode('register')}
              >
                New firm? <span className="text-gold">Create account</span>
              </button>
            </div>
          )}
        </div>
        </div>

      </div>
    </div>
  );
}
