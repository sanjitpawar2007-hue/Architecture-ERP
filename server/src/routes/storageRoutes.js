import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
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
router.post('/backups', createBackupHandler);
router.get('/backups/:id/download', downloadBackupHandler);
router.post('/backups/:id/restore', restoreBackupHandler);
router.delete('/backups/:id', deleteBackupHandler);

export default router;
