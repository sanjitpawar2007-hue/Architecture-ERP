import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Compass, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { api } from '../services/api.js';
import { getBrowserSupabaseClient } from '../services/supabaseClient.js';
import { useToast } from '../context/ToastContext.jsx';
import { ButtonSpinner } from '../components/common/ButtonSpinner.jsx';

function parseRecoveryHash() {
  if (typeof window === 'undefined') {
    return { accessToken: '', type: '', error: '' };
  }
  const rawHash = window.location.hash ? window.location.hash.replace(/^#/, '') : '';
  if (!rawHash) {
    return { accessToken: '', type: '', error: '' };
  }
  const params = new URLSearchParams(rawHash);
  return {
    accessToken: params.get('access_token') || '',
    type: params.get('type') || '',
    error: params.get('error_description') || params.get('error') || ''
  };
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [initialHash] = useState(() => parseRecoveryHash());
  const [token, setToken] = useState(searchParams.get('token') || '');
  const [recoveryAccessToken, setRecoveryAccessToken] = useState(() =>
    initialHash.accessToken && (!initialHash.type || initialHash.type === 'recovery')
      ? initialHash.accessToken
      : ''
  );
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState(initialHash.error || '');

  const isRecoveryHashMode = Boolean(recoveryAccessToken);

  useEffect(() => {
    const supabase = getBrowserSupabaseClient();
    if (!supabase) return undefined;

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && session?.access_token) {
        setRecoveryAccessToken(session.access_token);
        setErrorMsg('');
      }
    });

    if (initialHash.type === 'recovery' && !recoveryAccessToken) {
      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (data?.session?.access_token) {
            setRecoveryAccessToken(data.session.access_token);
          }
        })
        .catch(() => {});
    }

    return () => {
      sub?.subscription?.unsubscribe?.();
    };
  }, [initialHash.type, recoveryAccessToken]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!isRecoveryHashMode && !token.trim()) {
      setErrorMsg('Reset token is required.');
      return;
    }
    if (newPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = isRecoveryHashMode
        ? {
            supabase_access_token: recoveryAccessToken,
            new_password: newPassword,
            confirm_password: confirmPassword
          }
        : {
            token: token.trim(),
            new_password: newPassword,
            confirm_password: confirmPassword
          };

      const res = await api.auth.resetPassword(payload);

      if (isRecoveryHashMode) {
        const supabase = getBrowserSupabaseClient();
        if (supabase) {
          await supabase.auth.signOut().catch(() => {});
        }
        if (typeof window !== 'undefined' && window.location.hash) {
          window.history.replaceState(
            null,
            '',
            `${window.location.pathname}${window.location.search}`
          );
        }
      }

      toast.success(res.message || 'Password updated successfully.');
      navigate('/login');
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center p-3 marble-login-bg">
      <div className="w-100" style={{ maxWidth: 440 }}>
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
          <h4 className="fw-bold mb-1">Reset Studio Password</h4>
          <p className="text-soft small mb-0">ArchitectERP Security</p>
        </div>

        <div className="lux-card p-4 p-md-5">
          {isRecoveryHashMode && (
            <div
              className="p-3 rounded-3 mb-3 small d-flex align-items-center gap-2"
              style={{
                background: 'rgba(52, 194, 127, 0.12)',
                border: '1px solid rgba(52, 194, 127, 0.35)',
                color: '#7ee2b0'
              }}
            >
              <ShieldCheck size={16} className="flex-shrink-0" />
              <span>Verified Supabase recovery link active. Set your new studio password below.</span>
            </div>
          )}

          {errorMsg && (
            <div
              className="p-3 rounded-3 mb-3 small"
              style={{
                background: 'rgba(209, 91, 91, 0.14)',
                border: '1px solid rgba(209, 91, 91, 0.35)',
                color: '#f29f9f'
              }}
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="d-flex flex-column gap-3">
            {!isRecoveryHashMode && (
              <div>
                <label className="form-label">Reset Token *</label>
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
                    placeholder="Paste reset token"
                    required
                  />
                </div>
              </div>
            )}

            <div>
              <label className="form-label">New Password (min 8 chars) *</label>
              <div className="position-relative">
                <Lock
                  size={15}
                  className="position-absolute top-50 translate-middle-y text-muted-custom"
                  style={{ left: 13 }}
                />
                <input
                  type="password"
                  className="form-control ps-5"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  autoComplete="new-password"
                  required
                />
              </div>
            </div>

            <div>
              <label className="form-label">Confirm New Password *</label>
              <div className="position-relative">
                <Lock
                  size={15}
                  className="position-absolute top-50 translate-middle-y text-muted-custom"
                  style={{ left: 13 }}
                />
                <input
                  type="password"
                  className="form-control ps-5"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  autoComplete="new-password"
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
              <span>{submitting ? 'Updating Password...' : 'Save New Password'}</span>
            </button>
            <Link to="/login" className="btn btn-graphite btn-sm text-center">
              Return to Sign In
            </Link>
          </form>
        </div>
      </div>
    </div>
  );
}
