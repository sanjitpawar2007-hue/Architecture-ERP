import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Compass, KeyRound, MailCheck, ShieldAlert } from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { ButtonSpinner } from '../components/common/ButtonSpinner.jsx';

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const tokenFromUrl = searchParams.get('token') || '';
  const { user, refreshSession } = useAuth();
  const toast = useToast();

  const [token, setToken] = useState(tokenFromUrl);
  const [status, setStatus] = useState(tokenFromUrl ? 'verifying' : 'idle'); // 'idle' | 'verifying' | 'verified' | 'error'
  const [message, setMessage] = useState('');
  const [resendEmail, setResendEmail] = useState(user?.email || '');
  const [resending, setResending] = useState(false);

  const runVerification = async (verifyToken) => {
    if (!verifyToken) return;
    setStatus('verifying');
    setMessage('');
    try {
      const res = await api.auth.verifyEmail({ token: verifyToken });
      setStatus('verified');
      setMessage(res.message || 'Your studio email address is now verified.');
      await refreshSession();
      toast.success('Email address verified!');
    } catch (err) {
      setStatus('error');
      setMessage(err.message || 'Verification token is invalid or expired.');
    }
  };

  useEffect(() => {
    if (tokenFromUrl) {
      runVerification(tokenFromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenFromUrl]);

  const handleManualSubmit = (e) => {
    e.preventDefault();
    runVerification(token.trim());
  };

  const handleResend = async (e) => {
    e.preventDefault();
    setResending(true);
    try {
      const res = await api.auth.resendVerification({ email: resendEmail.trim() });
      toast.success(res.message);
      if (res.devVerifyToken) {
        setToken(res.devVerifyToken);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center p-3 marble-login-bg">
      <div className="w-100" style={{ maxWidth: 460 }}>
        <div className="text-center mb-4">
          <div
            className="mx-auto mb-3 d-flex align-items-center justify-content-center"
            style={{
              width: 52,
              height: 52,
              borderRadius: 15,
              background: 'rgba(201, 169, 110, 0.14)',
              border: '1px solid rgba(201, 169, 110, 0.35)',
              color: '#c9a96e'
            }}
          >
            <Compass size={26} />
          </div>
          <h4 className="fw-bold mb-1">Studio Email Verification</h4>
          <p className="text-soft small mb-0">ArchitectERP Security</p>
        </div>

        <div className="lux-card p-4 p-md-5 d-flex flex-column gap-3">
          {status === 'verifying' && (
            <div className="text-center py-4 d-flex flex-column align-items-center gap-3">
              <ButtonSpinner size={24} />
              <div className="small text-soft">Confirming studio verification token...</div>
            </div>
          )}

          {status === 'verified' && (
            <div className="text-center py-2 d-flex flex-column align-items-center gap-3">
              <CheckCircle2 size={44} className="text-success" />
              <div className="fw-semibold text-white">Studio Email Verified</div>
              <p className="small text-soft mb-0">{message}</p>
              <Link to={user ? '/dashboard' : '/login'} className="btn btn-gold w-100 mt-2">
                {user ? 'Continue to Studio Dashboard' : 'Proceed to Studio Sign In'}
              </Link>
            </div>
          )}

          {status === 'error' && (
            <div
              className="p-3 rounded-3 small d-flex align-items-start gap-2"
              style={{
                background: 'rgba(209, 91, 91, 0.14)',
                border: '1px solid rgba(209, 91, 91, 0.35)',
                color: '#f29f9f'
              }}
            >
              <ShieldAlert size={18} className="flex-shrink-0 mt-1" />
              <div>{message}</div>
            </div>
          )}

          {status !== 'verified' && status !== 'verifying' && (
            <>
              <form onSubmit={handleManualSubmit} className="d-flex flex-column gap-3">
                <div>
                  <label className="form-label">Verification Token</label>
                  <div className="position-relative">
                    <KeyRound
                      size={15}
                      className="position-absolute top-50 translate-middle-y text-muted-custom"
                      style={{ left: 13 }}
                    />
                    <input
                      type="text"
                      className="form-control ps-5"
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder="Paste verification token from your email"
                      required
                    />
                  </div>
                </div>
                <button type="submit" className="btn btn-gold w-100">
                  Confirm Email Verification
                </button>
              </form>

              <hr className="my-2" style={{ borderColor: 'rgba(255,255,255,0.08)' }} />

              <form onSubmit={handleResend} className="d-flex flex-column gap-2">
                <label className="form-label small text-soft mb-0">
                  Need a fresh verification link?
                </label>
                <div className="d-flex gap-2">
                  <input
                    type="email"
                    className="form-control form-control-sm"
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                    placeholder="architect@studio.in"
                    required
                  />
                  <button
                    type="submit"
                    className="btn btn-graphite btn-sm flex-shrink-0 d-inline-flex align-items-center gap-1"
                    disabled={resending}
                  >
                    <MailCheck size={14} />
                    <span>{resending ? 'Sending...' : 'Resend'}</span>
                  </button>
                </div>
              </form>
            </>
          )}

          <div className="text-center mt-2">
            <Link to="/login" className="small text-muted-custom text-decoration-none">
              Back to Studio Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
