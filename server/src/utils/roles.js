/**
 * ArchitectERP Role-Based Access Control (RBAC)
 * Strictly exclusively for internal architecture studio personnel.
 * Zero client/vendor login tiers.
 */

export const OWNER_ROLES = ['Studio Owner', 'Super Admin', 'Principal Architect'];
export const ADMIN_ROLES = ['Administrator', 'Studio Admin'];
export const ARCHITECT_STAFF_ROLES = [
  'Architect',
  'Staff',
  'Senior Architect',
  'Project Architect',
  'Interior Lead'
];

export const ALL_FIRM_ROLES = [...OWNER_ROLES, ...ADMIN_ROLES, ...ARCHITECT_STAFF_ROLES];

export const INVITABLE_ROLES = [
  { value: 'Architect', label: 'Architect / Staff', tier: 'staff' },
  { value: 'Administrator', label: 'Administrator', tier: 'admin' },
  { value: 'Studio Owner', label: 'Studio Owner / Super Admin', tier: 'owner' },
  { value: 'Principal Architect', label: 'Principal Architect (Owner)', tier: 'owner' },
  { value: 'Senior Architect', label: 'Senior Architect (Staff)', tier: 'staff' },
  { value: 'Project Architect', label: 'Project Architect (Staff)', tier: 'staff' },
  { value: 'Interior Lead', label: 'Interior Lead (Staff)', tier: 'staff' },
  { value: 'Studio Admin', label: 'Studio Admin (Administrator)', tier: 'admin' }
];

export function getRoleTier(role) {
  if (OWNER_ROLES.includes(role)) return 'owner';
  if (ADMIN_ROLES.includes(role)) return 'admin';
  return 'staff';
}

export function getRoleLabel(role) {
  if (role === 'Studio Owner' || role === 'Super Admin') return `${role} (Full Authority)`;
  if (role === 'Principal Architect') return 'Principal Architect (Studio Owner)';
  if (role === 'Administrator' || role === 'Studio Admin') return `${role} (Studio Admin)`;
  return `${role || 'Architect'} (Architect / Staff)`;
}

export function getRolePermissions(role) {
  const tier = getRoleTier(role);
  const isOwner = tier === 'owner';
  const isAdmin = tier === 'admin';
  const isPrivileged = isOwner || isAdmin;

  return {
    tier,
    displayRole: getRoleLabel(role),
    isOwner,
    isAdminOrOwner: isPrivileged,
    canManageUsers: isPrivileged,
    canManageStudio: isPrivileged,
    canAccessFinancials: isPrivileged,
    canDeleteRecords: isPrivileged,
    canManageBackups: isPrivileged,
    canEmptyRecycleBin: isPrivileged,
    canAssignOwnerRole: isOwner
  };
}

export function canModifyTargetUser(actorRole, targetRole) {
  const actorTier = getRoleTier(actorRole);
  const targetTier = getRoleTier(targetRole);
  if (actorTier === 'owner') return true;
  if (actorTier === 'admin') {
    return targetTier !== 'owner';
  }
  return false;
}
