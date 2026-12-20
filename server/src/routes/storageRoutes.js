import { Router } from 'express';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import {
  createBackupHandler,
  deleteBackupHandler,
  downloadBackupHandler,
  getStorageOverview,
  restoreBackupHandler
} from '../controllers/storageController.js';

const router = Router();
router.use(requireAuth);

router.get('/overview', getStorageOverview);
router.post(
  '/backups',
  requirePermission('canManageBackups', 'Creating system backups is restricted to Studio Owners and Administrators.'),
  createBackupHandler
);
router.get(
  '/backups/:id/download',
  requirePermission('canManageBackups', 'Downloading backups is restricted to Studio Owners and Administrators.'),
  downloadBackupHandler
);
router.post(
  '/backups/:id/restore',
  requirePermission('canManageBackups', 'Restoring backups is restricted to Studio Owners and Administrators.'),
  restoreBackupHandler
);
router.delete(
  '/backups/:id',
  requirePermission('canManageBackups', 'Deleting backup archives is restricted to Studio Owners and Administrators.'),
  deleteBackupHandler
);

export default router;
