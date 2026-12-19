import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Database,
  HardDrive,
  KeyRound,
  ShieldCheck,
  UserCheck,
  UserPlus
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { FIRM_ROLES } from '../utils/constants.js';
import { formatDateTime } from '../utils/format.js';
import { ButtonSpinner } from '../components/common/ButtonSpinner.jsx';

export function SettingsPage() {
  const { user, setUser, setStudio } = useAuth();
  const toast = useToast();

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);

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
  const [studioForm, setStudioForm] = useState({
    firm_name: '',
    tagline: '',
    registration_number: '',
    gstin: '',
    email: '',
    phone: '',
    address: '',
    currency_symbol: '₹',
    invoice_prefix: 'ARC'
  });
  const [teamForm, setTeamForm] = useState({
    full_name: '',
    email: '',
    password: '',
    role: 'Project Architect',
    phone: ''
  });

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingStudio, setSavingStudio] = useState(false);
  const [addingUser, setAddingUser] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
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
    setAddingUser(true);
    try {
      await api.settings.addTeamMember(teamForm);
      toast.success(`Added internal architect ${teamForm.full_name}.`);
      setTeamForm({
        full_name: '',
        email: '',
        password: '',
        role: 'Project Architect',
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

  if (loading) {
    return <div className="py-5 text-center text-soft">Loading studio settings...</div>;
  }

  const canManageTeam = ['Principal Architect', 'Studio Admin'].includes(user?.role);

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

            <hr className="my-4" style={{ borderColor: 'rgba(255,255,255,0.08)' }} />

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
                <button
                  type="submit"
                  className="btn btn-gold btn-sm d-inline-flex align-items-center gap-2"
                  disabled={savingStudio}
                >
                  {savingStudio && <ButtonSpinner size={13} />}
                  <span>{savingStudio ? 'Saving...' : 'Save Studio Details'}</span>
                </button>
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
        </div>

        <div className="table-responsive mb-4">
          <table className="lux-table">
            <thead>
              <tr>
                <th>Architect</th>
                <th>Email</th>
                <th>Role</th>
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
                  <td className="text-soft">{m.email}</td>
                  <td className="text-beige">{m.role}</td>
                  <td className="small text-soft">{formatDateTime(m.last_login_at)}</td>
                  <td>
                    <span className={`status-pill ${m.is_active ? 'status-completed' : 'status-failed'}`}>
                      <span className="status-pill-dot" />
                      {m.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  {canManageTeam && (
                    <td className="text-end">
                      {m.id !== user?.id && (
                        <button
                          type="button"
                          className="btn btn-graphite btn-sm"
                          onClick={() => handleToggleUser(m)}
                        >
                          {m.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {canManageTeam && (
          <form onSubmit={handleAddTeamMember} className="lux-surface p-3 p-md-4">
            <div className="d-flex align-items-center gap-2 small text-gold fw-semibold mb-3">
              <UserPlus size={15} />
              <span>Authorize New Internal Architect</span>
            </div>
            <div className="row g-2 align-items-end">
              <div className="col-md-3">
                <label className="form-label">Full Name *</label>
                <input
                  type="text"
                  className="form-control"
                  value={teamForm.full_name}
                  onChange={(e) => setTeamForm((t) => ({ ...t, full_name: e.target.value }))}
                  placeholder="Ar. Kabir Rao"
                  required
                />
              </div>
              <div className="col-md-3">
                <label className="form-label">Work Email *</label>
                <input
                  type="email"
                  className="form-control"
                  value={teamForm.email}
                  onChange={(e) => setTeamForm((t) => ({ ...t, email: e.target.value }))}
                  placeholder="kabir@studioatelier.in"
                  required
                />
              </div>
              <div className="col-md-2">
                <label className="form-label">Role</label>
                <select
                  className="form-select"
                  value={teamForm.role}
                  onChange={(e) => setTeamForm((t) => ({ ...t, role: e.target.value }))}
                >
                  {FIRM_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-2">
                <label className="form-label">Temp Password *</label>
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
                <button type="submit" className="btn btn-gold w-100" disabled={addingUser}>
                  {addingUser ? 'Adding...' : 'Add Architect'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* System Infrastructure Readiness */}
      <div className="row g-3">
        <div className="col-md-4">
          <div className="lux-card p-3 h-100">
            <div className="d-flex align-items-center gap-2 text-gold small fw-semibold mb-2">
              <Database size={15} /> PostgreSQL Persistence
            </div>
            <div className="small text-white">{overview?.system?.database?.engine}</div>
            <div className="text-muted-custom mt-1" style={{ fontSize: 11.5 }}>
              Strict relational isolation triggers active
            </div>
          </div>
        </div>
        <div className="col-md-4">
          <div className="lux-card p-3 h-100">
            <div className="d-flex align-items-center gap-2 text-gold small fw-semibold mb-2">
              <HardDrive size={15} /> Persistent File Storage
            </div>
            <div className="small text-white">
              Active Provider:{' '}
              <strong className="text-gold text-uppercase">
                {overview?.system?.storage?.activeProvider}
              </strong>
              {' · '}Max {overview?.system?.storage?.maxUploadSizeMb || 100} MB/file
            </div>
            <div className="text-muted-custom mt-1" style={{ fontSize: 11.5 }}>
              {overview?.system?.storage?.cloudConfigured
                ? 'Cloud object storage credentials configured'
                : 'Using persistent disk storage. Set STORAGE_PROVIDER=cloudinary (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) or s3 (S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY) in .env for cloud object storage.'}
            </div>
          </div>
        </div>
        <div className="col-md-4">
          <div className="lux-card p-3 h-100">
            <div className="d-flex align-items-center gap-2 text-gold small fw-semibold mb-2">
              <ShieldCheck size={15} /> Financial Record Mode
            </div>
            <div className="small text-white">
              Mode: <strong className="text-gold">Manual Studio Ledger</strong>
            </div>
            <div className="text-muted-custom mt-1" style={{ fontSize: 11.5 }}>
              Tracks advance & installment payment records, receipts & balances internally
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
