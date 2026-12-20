import { Router } from 'express';
import {
  createFirmUser,
  getSettingsOverview,
  resendStaffInvitation,
  toggleFirmUserStatus,
  updateFirmUserRole,
  updateStudioSettings
} from '../controllers/settingsController.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', getSettingsOverview);
router.patch(
  '/studio',
  requirePermission('canManageStudio', 'Studio settings may only be modified by Studio Owners or Administrators.'),
  updateStudioSettings
);
router.post(
  '/team',
  requirePermission('canManageUsers', 'Only Studio Owners or Administrators may invite internal architect accounts.'),
  createFirmUser
);
router.patch(
  '/team/:id/role',
  requirePermission('canManageUsers', 'Only Studio Owners or Administrators may change team roles.'),
  updateFirmUserRole
);
router.patch(
  '/team/:id/toggle',
  requirePermission('canManageUsers', 'Only Studio Owners or Administrators may activate or suspend team accounts.'),
  toggleFirmUserStatus
);
router.post(
  '/team/:id/resend-invite',
  requirePermission('canManageUsers', 'Only Studio Owners or Administrators may resend staff invitations.'),
  resendStaffInvitation
);

export default router;
