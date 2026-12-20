import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock3,
  Database,
  HardDrive,
  KeyRound,
  Mail,
  Send,
  ShieldCheck,
  UserCheck,
  UserPlus
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { TEAM_ROLE_OPTIONS } from '../utils/roles.js';
import { formatDateTime } from '../utils/format.js';
import { ButtonSpinner } from '../components/common/ButtonSpinner.jsx';

export function SettingsPage() {
  const { user, permissions, setUser, setStudio } = useAuth();
  const toast = useToast();

  const [overview, setOverview] = useState(() => api.peek.settings() || null);
  const [loading, setLoading] = useState(() => api.peek.settings() === undefined);

  const [profileForm, setProfileForm] = useState({
    full_name: user?.full_name || '',
    email: user?.email || '',
    phone: user?.phone || ''
  });
  const [passwordForm, setPasswordForm] = useState({
    current_password: '',
    new_password: '',
    confirm_password: ''
  });
  const [studioForm, setStudioForm] = useState(() => {
    const studio = api.peek.settings()?.studio;
    return {
      firm_name: studio?.firm_name || '',
      tagline: studio?.tagline || '',
      registration_number: studio?.registration_number || '',
      gstin: studio?.gstin || '',
      email: studio?.email || '',
      phone: studio?.phone || '',
      address: studio?.address || '',
      currency_symbol: studio?.currency_symbol || '₹',
      invoice_prefix: studio?.invoice_prefix || 'ARC'
    };
  });
  const [teamForm, setTeamForm] = useState({
    full_name: '',
    email: '',
    password: '',
    confirm_password: '',
    role: 'Architect',
    phone: ''
  });

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingStudio, setSavingStudio] = useState(false);
  const [addingUser, setAddingUser] = useState(false);

  const loadSettings = useCallback(async () => {
    if (api.peek.settings() === undefined) setLoading(true);
    try {
      const res = await api.settings.overview();
      setOverview(res);
      if (res.studio) {
        setStudioForm({
          firm_name: res.studio.firm_name || '',
          tagline: res.studio.tagline || '',
          registration_number: res.studio.registration_number || '',
          gstin: res.studio.gstin || '',
          email: res.studio.email || '',
          phone: res.studio.phone || '',
          address: res.studio.address || '',
          currency_symbol: res.studio.currency_symbol || '₹',
          invoice_prefix: res.studio.invoice_prefix || 'ARC'
        });
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await api.auth.updateProfile(profileForm);
      setUser(res.user);
      toast.success('Architect profile updated.');
      loadSettings();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (passwordForm.new_password !== passwordForm.confirm_password) {
      toast.error('New password and confirmation do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await api.auth.changePassword({
        current_password: passwordForm.current_password,
        new_password: passwordForm.new_password
      });
      toast.success('Password updated successfully.');
      setPasswordForm({ current_password: '', new_password: '', confirm_password: '' });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSaveStudio = async (e) => {
    e.preventDefault();
    setSavingStudio(true);
    try {
      const res = await api.settings.updateStudio(studioForm);
      setStudio(res.studio);
      toast.success('Studio configuration saved.');
      loadSettings();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingStudio(false);
    }
  };

  const handleAddTeamMember = async (e) => {
    e.preventDefault();
    if (teamForm.password !== teamForm.confirm_password) {
      toast.error('Initial password and confirmation password do not match.');
      return;
    }
    setAddingUser(true);
    try {
      const res = await api.settings.addTeamMember(teamForm);
      toast.success(
        res.invitationEmailSent
          ? `Added ${teamForm.full_name} and sent studio invitation email.`
          : `Added internal architect ${teamForm.full_name}.`
      );
      setTeamForm({
        full_name: '',
        email: '',
        password: '',
        confirm_password: '',
        role: 'Architect',
        phone: ''
      });
      loadSettings();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAddingUser(false);
    }
  };

  const handleToggleUser = async (member) => {
    try {
      await api.settings.toggleTeamMember(member.id);
      toast.success(
        `${member.full_name} ${member.is_active ? 'deactivated' : 'reactivated'}.`
      );
      loadSettings();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleRoleChange = async (member, nextRole) => {
    if (!nextRole || nextRole === member.role) return;
    try {
      await api.settings.updateTeamRole(member.id, nextRole);
      toast.success(`Updated ${member.full_name} role to ${nextRole}.`);
      loadSettings();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleResendInvite = async (member) => {
    try {
      const res = await api.settings.resendInvite(member.id);
      toast.success(res.message);
      loadSettings();
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (loading) {
    return <div className="py-5 text-center text-soft">Loading studio settings...</div>;
  }

  const canManageTeam = Boolean(permissions?.canManageUsers);
  const canManageStudio = Boolean(permissions?.canManageStudio);
  const canAssignOwnerRole = Boolean(permissions?.canAssignOwnerRole);
  const singleUserMode = Boolean(overview?.system?.singleUserMode);
  const availableTeamRoles = TEAM_ROLE_OPTIONS.filter((opt) =>
    canAssignOwnerRole ? true : !['Studio Owner', 'Super Admin', 'Principal Architect'].includes(opt.value)
  );

  return (
    <div className="d-flex flex-column gap-4">
      <div className="row g-4">
        {/* Architect Profile */}
        <div className="col-12 col-lg-6">
          <div className="lux-card p-4 h-100">
            <div className="d-flex align-items-center gap-2 text-gold fw-semibold mb-3">
              <UserCheck size={17} />
              <span>Your Architect Profile</span>
            </div>
            <form onSubmit={handleSaveProfile} className="d-flex flex-column gap-3">
              <div>
                <label className="form-label">Full Name</label>
                <input
                  type="text"
                  className="form-control"
                  value={profileForm.full_name}
                  onChange={(e) => setProfileForm((p) => ({ ...p, full_name: e.target.value }))}
                  required
                />
              </div>
              <div className="row g-3">
                <div className="col-md-6">
                  <label className="form-label">Email Address</label>
                  <input
                    type="email"
                    className="form-control"
                    value={profileForm.email}
                    onChange={(e) => setProfileForm((p) => ({ ...p, email: e.target.value }))}
                    required
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label">Direct Phone</label>
                  <input
                    type="text"
                    className="form-control"
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
                  />
                </div>
              </div>
              <div className="d-flex justify-content-between align-items-center pt-2">
                <span className="small text-muted-custom">Role: {user?.role}</span>
                <button
                  type="submit"
                  className="btn btn-gold btn-sm d-inline-flex align-items-center gap-2"
                  disabled={savingProfile}
                >
                  {savingProfile && <ButtonSpinner size={13} />}
                  <span>{savingProfile ? 'Saving...' : 'Update Profile'}</span>
                </button>
              </div>
            </form>

            <hr className="my-4" style={{ borderColor: 'rgba(150,120,75,0.20)' }} />

            <div className="d-flex align-items-center gap-2 text-gold fw-semibold mb-3">
              <KeyRound size={16} />
              <span>Change Security Password</span>
            </div>
            <form onSubmit={handleChangePassword} className="row g-2">
              <div className="col-12">
                <input
                  type="password"
                  className="form-control"
                  placeholder="Current Password"
                  value={passwordForm.current_password}
                  onChange={(e) =>
                    setPasswordForm((p) => ({ ...p, current_password: e.target.value }))
                  }
                  required
                />
              </div>
              <div className="col-md-6">
                <input
                  type="password"
                  className="form-control"
                  placeholder="New Password (min 8 chars)"
                  value={passwordForm.new_password}
                  onChange={(e) =>
                    setPasswordForm((p) => ({ ...p, new_password: e.target.value }))
                  }
                  required
                />
              </div>
              <div className="col-md-6">
                <input
                  type="password"
                  className="form-control"
                  placeholder="Confirm New Password"
                  value={passwordForm.confirm_password}
                  onChange={(e) =>
                    setPasswordForm((p) => ({ ...p, confirm_password: e.target.value }))
                  }
                  required
                />
              </div>
              <div className="col-12 text-end mt-2">
                <button
                  type="submit"
                  className="btn btn-graphite btn-sm d-inline-flex align-items-center gap-2"
                  disabled={savingPassword}
                >
                  {savingPassword && <ButtonSpinner size={13} />}
                  <span>{savingPassword ? 'Updating...' : 'Update Password'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Firm / Studio Details */}
        <div className="col-12 col-lg-6">
          <div className="lux-card p-4 h-100">
            <div className="d-flex align-items-center gap-2 text-gold fw-semibold mb-3">
              <Building2 size={17} />
              <span>Architecture Studio & Invoice Details</span>
            </div>
            <form onSubmit={handleSaveStudio} className="row g-3">
              {!canManageStudio && (
                <div className="col-12">
                  <div className="lux-surface p-2 small text-muted-custom">
                    Studio details are read-only for Architect / Staff accounts. Only Studio Owners or Administrators may edit them.
                  </div>
                </div>
              )}
              <div className="col-12">
                <label className="form-label">Firm / Studio Name</label>
                <input
                  type="text"
                  className="form-control"
                  value={studioForm.firm_name}
                  onChange={(e) => setStudioForm((s) => ({ ...s, firm_name: e.target.value }))}
                  required
                />
              </div>
              <div className="col-12">
                <label className="form-label">Practice Tagline</label>
                <input
                  type="text"
                  className="form-control"
                  value={studioForm.tagline}
                  onChange={(e) => setStudioForm((s) => ({ ...s, tagline: e.target.value }))}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">COA / Registration Number</label>
                <input
                  type="text"
                  className="form-control"
                  value={studioForm.registration_number}
                  onChange={(e) =>
                    setStudioForm((s) => ({ ...s, registration_number: e.target.value }))
                  }
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">GSTIN / Tax ID</label>
                <input
                  type="text"
                  className="form-control"
                  value={studioForm.gstin}
                  onChange={(e) => setStudioForm((s) => ({ ...s, gstin: e.target.value }))}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">Studio Contact Email</label>
                <input
                  type="email"
                  className="form-control"
                  value={studioForm.email}
                  onChange={(e) => setStudioForm((s) => ({ ...s, email: e.target.value }))}
                  required
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">Studio Phone</label>
                <input
                  type="text"
                  className="form-control"
                  value={studioForm.phone}
                  onChange={(e) => setStudioForm((s) => ({ ...s, phone: e.target.value }))}
                />
              </div>
              <div className="col-12">
                <label className="form-label">Studio Address</label>
                <input
                  type="text"
                  className="form-control"
                  value={studioForm.address}
                  onChange={(e) => setStudioForm((s) => ({ ...s, address: e.target.value }))}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">Currency Symbol</label>
                <select
                  className="form-select"
                  value={studioForm.currency_symbol}
                  onChange={(e) =>
                    setStudioForm((s) => ({ ...s, currency_symbol: e.target.value }))
                  }
                >
                  <option value="₹">₹ (INR)</option>
                  <option value="$">$ (USD)</option>
                  <option value="€">€ (EUR)</option>
                  <option value="£">£ (GBP)</option>
                  <option value="AED ">AED</option>
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label">Receipt / Invoice Prefix</label>
                <input
                  type="text"
                  maxLength={8}
                  className="form-control"
                  value={studioForm.invoice_prefix}
                  onChange={(e) =>
                    setStudioForm((s) => ({ ...s, invoice_prefix: e.target.value }))
                  }
                />
              </div>
              <div className="col-12 text-end">
                {canManageStudio && (
                  <button
                    type="submit"
                    className="btn btn-gold btn-sm d-inline-flex align-items-center gap-2"
                    disabled={savingStudio}
                  >
                    {savingStudio && <ButtonSpinner size={13} />}
                    <span>{savingStudio ? 'Saving...' : 'Save Studio Details'}</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* Authorized Internal Architects Only */}
      <div className="lux-card p-4">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
          <div>
            <div className="d-flex align-items-center gap-2 text-gold fw-semibold">
              <ShieldCheck size={17} />
              <span>Authorized Firm Architects (Internal Access Only)</span>
            </div>
            <div className="text-muted-custom small">
              Clients and vendors do not have accounts or portal access. Only firm architects sign in here.
            </div>
          </div>
          {singleUserMode && (
            <span
              className="status-pill"
              style={{
                background: 'rgba(201, 169, 110, 0.14)',
                border: '1px solid rgba(201, 169, 110, 0.45)',
                color: '#d8b875'
              }}
            >
              <ShieldCheck size={12} /> Single-Owner Exclusive Access
            </span>
          )}
        </div>

        <div className="table-responsive mb-4">
          <table className="lux-table">
            <thead>
              <tr>
                <th>Architect</th>
                <th>Email &amp; Verification</th>
                <th>Role Tier</th>
                <th>Last Login</th>
                <th>Status</th>
                {canManageTeam && <th className="text-end">Action</th>}
              </tr>
            </thead>
            <tbody>
              {(overview?.team || []).map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="d-flex align-items-center gap-2">
                      <div className="avatar-badge">{m.avatar_initials}</div>
                      <div>
                        <div className="fw-medium text-white">{m.full_name}</div>
                        <div className="small text-muted-custom">{m.phone || '—'}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="text-soft">{m.email}</div>
                    <div className="mt-1">
                      {m.email_verified ? (
                        <span className="small text-success d-inline-flex align-items-center gap-1">
                          <CheckCircle2 size={12} /> Verified
                        </span>
                      ) : (
                        <span className="small text-warning d-inline-flex align-items-center gap-1">
                          <Clock3 size={12} /> Verification Pending
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    {canManageTeam && m.id !== user?.id ? (
                      <select
                        className="form-select form-select-sm"
                        style={{ minWidth: 165 }}
                        value={m.role}
                        disabled={
                          !canAssignOwnerRole &&
                          ['Studio Owner', 'Super Admin', 'Principal Architect'].includes(m.role)
                        }
                        onChange={(e) => handleRoleChange(m, e.target.value)}
                      >
                        {TEAM_ROLE_OPTIONS.map((opt) => (
                          <option
                            key={opt.value}
                            value={opt.value}
                            disabled={
                              !canAssignOwnerRole &&
                              ['Studio Owner', 'Super Admin', 'Principal Architect'].includes(opt.value)
                            }
                          >
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-beige">{m.role}</span>
                    )}
                  </td>
                  <td className="small text-soft">{formatDateTime(m.last_login_at)}</td>
                  <td>
                    <span className={`status-pill ${m.is_active ? 'status-completed' : 'status-failed'}`}>
                      <span className="status-pill-dot" />
                      {m.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  {canManageTeam && (
                    <td className="text-end">
                      <div className="d-inline-flex align-items-center gap-2">
                        {!m.email_verified && (
                          <button
                            type="button"
                            className="btn btn-gold-outline btn-sm d-inline-flex align-items-center gap-1"
                            onClick={() => handleResendInvite(m)}
                            title="Resend studio invitation / verification email"
                          >
                            <Send size={12} />
                            <span>Invite</span>
                          </button>
                        )}
                        {m.id !== user?.id && (
                          <button
                            type="button"
                            className="btn btn-graphite btn-sm"
                            onClick={() => handleToggleUser(m)}
                          >
                            {m.is_active ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {canManageTeam && (
          <form onSubmit={handleAddTeamMember} className="lux-surface p-3 p-md-4">
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
              <div className="d-flex align-items-center gap-2 small text-gold fw-semibold">
                <UserPlus size={15} />
                <span>Authorize &amp; Invite Internal Studio Staff (Resend + Supabase Sync)</span>
              </div>
              {singleUserMode && (
                <span className="small text-warning">
                  Disabled in Single-Owner Exclusive Access mode
                </span>
              )}
            </div>
            {singleUserMode && (
              <div
                className="p-3 rounded-3 mb-3 small text-soft"
                style={{
                  background: 'rgba(201, 169, 110, 0.08)',
                  border: '1px solid rgba(201, 169, 110, 0.25)'
                }}
              >
                Team invitations are disabled because this workspace is locked to a single authorized Studio Owner email (<strong className="text-white">{user?.email}</strong>). Remove <code>ALLOWED_LOGIN_EMAIL</code> in server configuration to enable multi-user staff invites.
              </div>
            )}
            <fieldset disabled={singleUserMode || addingUser} className="border-0 p-0 m-0">
              <div className="row g-2 align-items-end">
                <div className="col-md-2">
                  <label className="form-label">Full Name *</label>
                  <input
                    type="text"
                    className="form-control"
                    value={teamForm.full_name}
                    onChange={(e) => setTeamForm((t) => ({ ...t, full_name: e.target.value }))}
                    placeholder="Architect Full Name"
                    required
                  />
                </div>
                <div className="col-md-2">
                  <label className="form-label">Work Email *</label>
                  <input
                    type="email"
                    className="form-control"
                    value={teamForm.email}
                    onChange={(e) => setTeamForm((t) => ({ ...t, email: e.target.value }))}
                    placeholder="architect@studio.com"
                    required
                  />
                </div>
                <div className="col-md-2">
                  <label className="form-label">Role Tier</label>
                  <select
                    className="form-select"
                    value={teamForm.role}
                    onChange={(e) => setTeamForm((t) => ({ ...t, role: e.target.value }))}
                  >
                    {availableTeamRoles.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-md-2">
                  <label className="form-label">Initial Password *</label>
                  <input
                    type="password"
                    className="form-control"
                    value={teamForm.password}
                    onChange={(e) => setTeamForm((t) => ({ ...t, password: e.target.value }))}
                    placeholder="Min 8 chars"
                    required
                  />
                </div>
                <div className="col-md-2">
                  <label className="form-label">Confirm Password *</label>
                  <input
                    type="password"
                    className="form-control"
                    value={teamForm.confirm_password}
                    onChange={(e) => setTeamForm((t) => ({ ...t, confirm_password: e.target.value }))}
                    placeholder="Re-enter"
                    required
                  />
                </div>
                <div className="col-md-2">
                  <button type="submit" className="btn btn-gold w-100" disabled={singleUserMode || addingUser}>
                    {addingUser ? 'Inviting...' : 'Invite Staff'}
                  </button>
                </div>
              </div>
            </fieldset>
          </form>
        )}
      </div>

      {/* System Infrastructure Readiness */}
      <div className="row g-3">
        <div className="col-md-3">
          <div className="lux-card p-3 h-100">
            <div className="d-flex align-items-center gap-2 text-gold small fw-semibold mb-2">
              <Database size={15} /> PostgreSQL &amp; Supabase
            </div>
            <div className="small text-white">{overview?.system?.database?.engine}</div>
            <div className="text-muted-custom mt-1" style={{ fontSize: 11.5 }}>
              {overview?.system?.supabase?.configured
                ? `Supabase connected (${overview.system.supabase.authProvider} auth)`
                : 'Awaiting SUPABASE_URL & service keys for Supabase Auth/RLS'}
            </div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="lux-card p-3 h-100">
            <div className="d-flex align-items-center gap-2 text-gold small fw-semibold mb-2">
              <HardDrive size={15} /> Persistent Storage
            </div>
            <div className="small text-white">
              Provider:{' '}
              <strong className="text-gold text-uppercase">
                {overview?.system?.storage?.activeProvider}
              </strong>
              {' · '}Max {overview?.system?.storage?.maxUploadSizeMb || 50} MB
            </div>
            <div className="text-muted-custom mt-1" style={{ fontSize: 11.5 }}>
              {overview?.system?.storage?.supabaseConfigured
                ? `Private bucket: ${overview.system.storage.supabaseBucket}`
                : overview?.system?.storage?.cloudConfigured
                  ? 'Cloud object storage active'
                  : 'Local disk storage active. Set STORAGE_PROVIDER=supabase and SUPABASE_SERVICE_ROLE_KEY for private cloud bucket.'}
            </div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="lux-card p-3 h-100">
            <div className="d-flex align-items-center gap-2 text-gold small fw-semibold mb-2">
              <Mail size={15} /> Resend Transactional Email
            </div>
            <div className="small text-white">
              Status:{' '}
              <strong className={overview?.system?.email?.configured ? 'text-success' : 'text-warning'}>
                {overview?.system?.email?.configured ? 'Configured' : 'Awaiting API Key'}
              </strong>
            </div>
            <div className="text-muted-custom mt-1" style={{ fontSize: 11.5 }}>
              {overview?.system?.email?.configured
                ? `Sender: ${overview.system.email.fromEmail}`
                : `Missing: ${(overview?.system?.email?.missingEnvVars || []).join(', ')}`}
            </div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="lux-card p-3 h-100">
            <div className="d-flex align-items-center gap-2 text-gold small fw-semibold mb-2">
              <ShieldCheck size={15} /> Financial Ledger Mode
            </div>
            <div className="small text-white">
              Mode: <strong className="text-gold">Manual Studio Ledger</strong>
            </div>
            <div className="text-muted-custom mt-1" style={{ fontSize: 11.5 }}>
              Tracks advance &amp; installment payment records internally (no client login)
            </div>
          </div>
        </div>
      </div>

      {canManageTeam && overview?.emailLogs?.length > 0 && (
        <div className="lux-card p-4">
          <div className="d-flex align-items-center gap-2 text-gold fw-semibold mb-3">
            <Mail size={16} />
            <span>Recent Studio Email Dispatch Log</span>
          </div>
          <div className="table-responsive">
            <table className="lux-table">
              <thead>
                <tr>
                  <th>Recipient</th>
                  <th>Template</th>
                  <th>Subject</th>
                  <th>Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {overview.emailLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="text-white small">{log.recipient_email}</td>
                    <td className="text-gold small text-capitalize">{log.template_type.replace(/_/g, ' ')}</td>
                    <td className="text-soft small">{log.subject}</td>
                    <td>
                      <span
                        className={`status-pill ${
                          log.status === 'sent'
                            ? 'status-completed'
                            : log.status === 'skipped'
                              ? 'status-planning'
                              : 'status-failed'
                        }`}
                      >
                        <span className="status-pill-dot" />
                        {log.status}
                      </span>
                    </td>
                    <td className="small text-muted-custom">{formatDateTime(log.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
