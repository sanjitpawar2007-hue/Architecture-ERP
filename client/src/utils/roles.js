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

export const TEAM_ROLE_OPTIONS = [
  { value: 'Architect', label: 'Architect / Staff' },
  { value: 'Administrator', label: 'Administrator' },
  { value: 'Studio Owner', label: 'Studio Owner / Super Admin' },
  { value: 'Principal Architect', label: 'Principal Architect (Owner)' },
  { value: 'Senior Architect', label: 'Senior Architect (Staff)' },
  { value: 'Project Architect', label: 'Project Architect (Staff)' },
  { value: 'Interior Lead', label: 'Interior Lead (Staff)' },
  { value: 'Studio Admin', label: 'Studio Admin (Administrator)' }
];

export function getRoleTier(role) {
  if (OWNER_ROLES.includes(role)) return 'owner';
  if (ADMIN_ROLES.includes(role)) return 'admin';
  return 'staff';
}

export function getRolePermissions(userOrRole) {
  if (userOrRole && typeof userOrRole === 'object' && userOrRole.permissions) {
    return userOrRole.permissions;
  }
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role;
  const tier = getRoleTier(role);
  const isOwner = tier === 'owner';
  const isPrivileged = tier === 'owner' || tier === 'admin';

  return {
    tier,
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
