import { Router } from 'express';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import {
  bulkRestoreRecycleBinFiles,
  emptyRecycleBin,
  listRecycleBin,
  permanentlyDeleteRecycleBinFile,
  restoreRecycleBinFile,
  streamDeletedFileContent
} from '../controllers/recycleBinController.js';

const router = Router();
router.use(requireAuth);

router.get('/', listRecycleBin);
router.get('/:id/content', streamDeletedFileContent);
router.post('/restore-bulk', bulkRestoreRecycleBinFiles);
router.post('/:id/restore', restoreRecycleBinFile);
router.delete(
  '/:id',
  requirePermission('canDeleteRecords', 'Permanent deletion is restricted to Studio Owners and Administrators.'),
  permanentlyDeleteRecycleBinFile
);
router.delete(
  '/',
  requirePermission('canEmptyRecycleBin', 'Emptying the Recycle Bin is restricted to Studio Owners and Administrators.'),
  emptyRecycleBin
);

export default router;
