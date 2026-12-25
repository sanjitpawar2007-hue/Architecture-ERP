import { useEffect, useRef, useState } from 'react';
import { Building2, UserPlus, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { PROJECT_STATUSES } from '../../utils/constants.js';
import { ButtonSpinner } from '../common/ButtonSpinner.jsx';

export function ClientFormModal({ open, client = null, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(client);
  const nameInputRef = useRef(null);
  const prefixWrapRef = useRef(null);

  const PREFIX_OPTIONS = ['Mr.', 'Mrs.', 'Ms.', 'Dr.', 'Prof.', 'Ar.', 'None'];
  const [selectedPrefix, setSelectedPrefix] = useState('');
  const [prefixSelected, setPrefixSelected] = useState(false);
  const [isPrefixDropdownOpen, setIsPrefixDropdownOpen] = useState(false);
  const [highlightedPrefix, setHighlightedPrefix] = useState(0);

  const [createInitialProject, setCreateInitialProject] = useState(true);
  const [form, setForm] = useState({
    full_name: '',
    phone: '',
    email: '',
    address: '',
    company: '',
    notes: '',
    project_name: '',
    project_location: '',
    start_date: new Date().toISOString().slice(0, 10),
    expected_completion_date: '',
    project_status: 'Planning',
    total_amount: ''
  });
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    if (!open) return;
    setFieldErrors({});
    if (client) {
      setCreateInitialProject(false);
      setSelectedPrefix(client.name_prefix || '');
      setPrefixSelected(Boolean(client.name_prefix));
      setIsPrefixDropdownOpen(false);
      setForm({
        full_name: client.full_name || '',
        phone: client.phone || '',
        email: client.email || '',
        address: client.address || '',
        company: client.company || '',
        notes: client.notes || '',
        project_name: '',
        project_location: '',
        start_date: new Date().toISOString().slice(0, 10),
        expected_completion_date: '',
        project_status: 'Planning',
        total_amount: ''
      });
    } else {
      setCreateInitialProject(true);
      setSelectedPrefix('');
      setPrefixSelected(false);
      setIsPrefixDropdownOpen(false);
      setForm({
        full_name: '',
        phone: '',
        email: '',
        address: '',
        company: '',
        notes: '',
        project_name: '',
        project_location: '',
        start_date: new Date().toISOString().slice(0, 10),
        expected_completion_date: '',
        project_status: 'Planning',
        total_amount: ''
      });
    }
  }, [open, client]);

  useEffect(() => {
    if (!open || !isPrefixDropdownOpen) return undefined;
    const handleOutside = (e) => {
      if (prefixWrapRef.current && !prefixWrapRef.current.contains(e.target)) {
        setIsPrefixDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open, isPrefixDropdownOpen]);

  if (!open) return null;

  const setField = (k, v) => {
    setForm((prev) => ({ ...prev, [k]: v }));
    setFieldErrors((prev) => {
      if (!prev[k]) return prev;
      const next = { ...prev };
      delete next[k];
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const errors = {};
    if (!form.full_name.trim()) {
      errors.full_name = 'Client full name is required.';
    }
    if (!form.phone.trim()) {
      errors.phone = 'Phone number is required.';
    }
    if (!isEdit && createInitialProject && !form.project_name.trim()) {
      errors.project_name = 'Project name is required when initializing a workspace.';
    }
    if (
      !isEdit &&
      createInitialProject &&
      form.expected_completion_date &&
      form.start_date &&
      new Date(form.expected_completion_date) < new Date(form.start_date)
    ) {
      errors.expected_completion_date =
        'Expected completion date cannot be earlier than starting date.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      toast.error(Object.values(errors)[0]);
      return;
    }

    setSaving(true);
    try {
      if (isEdit) {
        const res = await api.clients.update(client.id, {
          full_name: form.full_name.trim(),
          name_prefix: selectedPrefix,
          phone: form.phone.trim(),
          email: form.email.trim(),
          address: form.address.trim(),
          company: form.company.trim(),
          notes: form.notes.trim()
        });
        toast.success('Client profile updated.');
        onSaved?.(res);
      } else {
        const res = await api.clients.create({
          ...form,
          full_name: form.full_name.trim(),
          name_prefix: selectedPrefix,
          phone: form.phone.trim(),
          email: form.email.trim(),
          address: form.address.trim(),
          company: form.company.trim(),
          notes: form.notes.trim(),
          project_name: createInitialProject ? form.project_name.trim() : '',
          project_location: createInitialProject ? (form.project_location || form.address).trim() : '',
          total_amount: createInitialProject ? Number(form.total_amount || 0) : 0
        });
        toast.success(
          res.project
            ? `Added ${res.client.display_name || res.client.full_name} and created "${res.project.name}" with 10 default folders.`
            : `Added client ${res.client.display_name || res.client.full_name}.`
        );
        onSaved?.(res);
      }
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lux-modal-backdrop" onClick={onClose}>
      <div className="lux-modal-dialog lux-modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="lux-modal-header">
          <div className="d-flex align-items-center gap-2">
            <UserPlus size={18} className="text-gold" />
            <h6 className="mb-0 fw-semibold">
              {isEdit ? `Edit Client — ${client.full_name}` : 'Add New Client & Project Workspace'}
            </h6>
          </div>
          <button
            type="button"
            className="btn btn-sm p-1 text-soft border-0"
            onClick={onClose}
            disabled={saving}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="lux-modal-body d-flex flex-column gap-4">
            <div>
              <div className="small text-gold fw-semibold text-uppercase mb-2">
                1. Client Details
              </div>
              <div className="row g-3">
                <div className="col-md-6">
                  <label className="form-label">Full Name *</label>
                  <div ref={prefixWrapRef} style={{ position: 'relative' }}>
                    <input
                      ref={nameInputRef}
                      type="text"
                      className={`form-control ${fieldErrors.full_name ? 'is-invalid' : ''}`}
                      value={selectedPrefix ? `${selectedPrefix} ${form.full_name}` : form.full_name}
                      onChange={(e) => {
                        const value = e.target.value;
                        if (!selectedPrefix) {
                          setField('full_name', value);
                          setIsPrefixDropdownOpen(false);
                          return;
                        }
                        const prefixWithSpace = `${selectedPrefix} `;
                        if (value.startsWith(prefixWithSpace)) {
                          setField('full_name', value.slice(prefixWithSpace.length));
                        } else if (value === selectedPrefix) {
                          setField('full_name', '');
                        } else if (value.startsWith(selectedPrefix)) {
                          setField('full_name', value.slice(selectedPrefix.length).trimStart());
                        } else {
                          // Keep the selected prefix visible if the prefix text was edited away.
                          setField('full_name', form.full_name);
                        }
                        setIsPrefixDropdownOpen(false);
                      }}
                      onFocus={() => {
                        // Do not reopen automatically on focus.
                      }}
                      onClick={() => {
                        setIsPrefixDropdownOpen(true);
                        setHighlightedPrefix(Math.max(0, PREFIX_OPTIONS.indexOf(selectedPrefix || 'None')));
                      }}
                      onKeyDown={(e) => {
                        if (selectedPrefix) {
                          const prefixWithSpace = `${selectedPrefix} `;
                          const start = e.target.selectionStart ?? 0;
                          const end = e.target.selectionEnd ?? 0;
                          if (e.key === 'Backspace') {
                            // Remove the prefix only at the boundary before the actual name.
                            if (start === prefixWithSpace.length && end === start) {
                              e.preventDefault();
                              setSelectedPrefix('');
                              setPrefixSelected(false);
                              setIsPrefixDropdownOpen(false);
                              window.setTimeout(() => {
                                const input = nameInputRef.current;
                                if (input) {
                                  input.focus();
                                  input.setSelectionRange(0, 0);
                                }
                              }, 0);
                              return;
                            }
                            // Do not allow editing or deleting the prefix text itself.
                            if (start <= prefixWithSpace.length || end <= prefixWithSpace.length) {
                              e.preventDefault();
                              return;
                            }
                          }
                        }
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setIsPrefixDropdownOpen(true);
                          setHighlightedPrefix((prev) => (prev + 1) % PREFIX_OPTIONS.length);
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setIsPrefixDropdownOpen(true);
                          setHighlightedPrefix((prev) => (prev - 1 + PREFIX_OPTIONS.length) % PREFIX_OPTIONS.length);
                        } else if (e.key === 'Enter' && isPrefixDropdownOpen) {
                          e.preventDefault();
                          const selected = PREFIX_OPTIONS[highlightedPrefix];
                          if (selected === 'None') {
                            setSelectedPrefix('');
                            setPrefixSelected(false);
                          } else {
                            setSelectedPrefix(selected);
                            setPrefixSelected(true);
                          }
                          setIsPrefixDropdownOpen(false);
                          window.setTimeout(() => {
                            const input = nameInputRef.current;
                            if (input) {
                              input.focus();
                              const len = input.value.length;
                              input.setSelectionRange(len, len);
                            }
                          }, 0);
                        } else if (e.key === 'Escape') {
                          setIsPrefixDropdownOpen(false);
                        }
                      }}
                      placeholder="e.g., Client Full Name"
                      required
                    />
                    {isPrefixDropdownOpen && (
                      <div
                        className="archi-client-prefix-dropdown"
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 4px)',
                          left: 0,
                          zIndex: 1080,
                          minWidth: '120px',
                          padding: '6px',
                          borderRadius: '10px',
                          background: 'rgba(255, 255, 255, 0.92)',
                          border: '1px solid rgba(201, 164, 92, 0.35)',
                          boxShadow: '0 12px 30px rgba(0, 0, 0, 0.18)',
                          backdropFilter: 'blur(10px)',
                          animation: 'archiPrefixDrop 140ms ease-out'
                        }}
                      >
                        {PREFIX_OPTIONS.map((option, index) => (
                          <button
                            key={option}
                            type="button"
                            className="btn btn-sm border-0 text-start w-100 d-flex align-items-center px-2 py-1"
                            style={{
                              borderRadius: '6px',
                              background: index === highlightedPrefix ? 'rgba(201, 164, 92, 0.18)' : 'transparent',
                              color: '#1f1a12'
                            }}
                            onMouseEnter={() => setHighlightedPrefix(index)}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setSelectedPrefix(option === 'None' ? '' : option);
                              setPrefixSelected(option !== 'None');
                              setIsPrefixDropdownOpen(false);
                              window.setTimeout(() => {
                                const input = nameInputRef.current;
                                if (input) {
                                  input.focus();
                                  const len = input.value.length;
                                  input.setSelectionRange(len, len);
                                }
                              }, 0);
                            }}
                          >
                            {option}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {fieldErrors.full_name && (
                    <div className="invalid-feedback d-block">{fieldErrors.full_name}</div>
                  )}
                </div>
                <div className="col-md-6">
                  <label className="form-label">Phone Number *</label>
                  <input
                    type="text"
                    className={`form-control ${fieldErrors.phone ? 'is-invalid' : ''}`}
                    value={form.phone}
                    onChange={(e) => setField('phone', e.target.value)}
                    placeholder="Primary contact number"
                    required
                  />
                  {fieldErrors.phone && (
                    <div className="invalid-feedback d-block">{fieldErrors.phone}</div>
                  )}
                </div>
                <div className="col-md-6">
                  <label className="form-label">Email Address <span className="text-muted-custom">(Optional)</span></label>
                  <input
                    type="email"
                    className="form-control"
                    value={form.email}
                    onChange={(e) => setField('email', e.target.value)}
                    placeholder="client@domain.com"
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label">Company / Family Entity <span className="text-muted-custom">(Optional)</span></label>
                  <input
                    type="text"
                    className="form-control"
                    value={form.company}
                    onChange={(e) => setField('company', e.target.value)}
                    placeholder="Optional"
                  />
                </div>
                <div className="col-12">
                  <label className="form-label">Client Address <span className="text-muted-custom">(Optional)</span></label>
                  <input
                    type="text"
                    className="form-control"
                    value={form.address}
                    onChange={(e) => setField('address', e.target.value)}
                    placeholder="Street, Area, City, PIN"
                  />
                </div>
              </div>
            </div>

            {!isEdit && (
              <div className="lux-surface p-3 p-md-4">
                <div className="d-flex align-items-center justify-content-between mb-3">
                  <div className="d-flex align-items-center gap-2 small text-gold fw-semibold text-uppercase">
                    <Building2 size={15} />
                    <span>2. Initial Project Workspace (Auto-creates 10 Folders)</span>
                  </div>
                  <div className="form-check form-switch mb-0">
                    <input
                      id="toggleInitialProject"
                      type="checkbox"
                      className="form-check-input"
                      checked={createInitialProject}
                      onChange={(e) => setCreateInitialProject(e.target.checked)}
                    />
                    <label htmlFor="toggleInitialProject" className="form-check-label small text-soft">
                      Create now
                    </label>
                  </div>
                </div>

                {createInitialProject && (
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label">Project Name *</label>
                    <input
                      type="text"
                      className={`form-control ${fieldErrors.project_name ? 'is-invalid' : ''}`}
                      value={form.project_name}
                      onChange={(e) => setField('project_name', e.target.value)}
                      placeholder="e.g., Residence Villa Project"
                      required={createInitialProject}
                    />
                    {fieldErrors.project_name && (
                      <div className="invalid-feedback d-block">{fieldErrors.project_name}</div>
                    )}
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Project Site Location <span className="text-muted-custom">(Optional)</span></label>
                    <input
                      type="text"
                      className="form-control"
                      value={form.project_location}
                      onChange={(e) => setField('project_location', e.target.value)}
                      placeholder="Site city or address"
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Project Starting Date *</label>
                    <input
                      type="date"
                      className="form-control"
                      value={form.start_date}
                      onChange={(e) => setField('start_date', e.target.value)}
                      required={createInitialProject}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Expected Completion <span className="text-muted-custom">(Optional)</span></label>
                    <input
                      type="date"
                      className={`form-control ${fieldErrors.expected_completion_date ? 'is-invalid' : ''}`}
                      value={form.expected_completion_date}
                      onChange={(e) => setField('expected_completion_date', e.target.value)}
                    />
                    {fieldErrors.expected_completion_date && (
                      <div className="invalid-feedback d-block">
                        {fieldErrors.expected_completion_date}
                      </div>
                    )}
                  </div>
                  <div className="col-md-4">
                    <label className="form-label">Project Status</label>
                    <select
                      className="form-select"
                      value={form.project_status}
                      onChange={(e) => setField('project_status', e.target.value)}
                    >
                      {PROJECT_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Total Project Fee / Amount (₹) <span className="text-muted-custom">(Optional)</span></label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      className="form-control"
                      value={form.total_amount}
                      onChange={(e) => setField('total_amount', e.target.value)}
                      placeholder="e.g., 4500000"
                    />
                  </div>
                </div>
                )}
              </div>
            )}

            <div>
              <div className="small text-gold fw-semibold text-uppercase mb-2">
                {isEdit ? '2. Architect Brief & Notes' : '3. Architect Brief & Notes'}{' '}
                <span className="text-muted-custom text-capitalize fw-normal">(Optional)</span>
              </div>
              <textarea
                className="form-control"
                rows={3}
                value={form.notes}
                onChange={(e) => setField('notes', e.target.value)}
                placeholder="Design preferences, Vastu requirements, material constraints, consultation notes..."
              />
            </div>
          </div>

          <div className="lux-modal-footer">
            <button type="button" className="btn btn-graphite" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-gold d-inline-flex align-items-center gap-2"
              disabled={saving}
            >
              {saving && <ButtonSpinner size={14} />}
              <span>{saving ? 'Saving...' : isEdit ? 'Save Client Changes' : 'Create Client & Workspace'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
