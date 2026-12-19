import { Router } from 'express';
import {
  createFirmUser,
  getSettingsOverview,
  toggleFirmUserStatus,
  updateStudioSettings
} from '../controllers/settingsController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', getSettingsOverview);
router.patch('/studio', updateStudioSettings);
router.post('/team', requireRole('Principal Architect', 'Studio Admin'), createFirmUser);
router.patch(
  '/team/:id/toggle',
  requireRole('Principal Architect', 'Studio Admin'),
  toggleFirmUserStatus
);

export default router;
