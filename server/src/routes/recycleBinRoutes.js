import { Router } from 'express';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import {
  bulkRestoreRecycleBinFiles,
  emptyRecycleBin,
  listRecycleBin,
  permanentlyDeleteRecycleBinClient,
  permanentlyDeleteRecycleBinFile,
  permanentlyDeleteRecycleBinProject,
  permanentlyDeleteRecycleBinRecord,
  restoreRecycleBinClient,
  restoreRecycleBinFile,
  restoreRecycleBinProject,
  restoreRecycleBinRecord,
  streamDeletedFileContent
} from '../controllers/recycleBinController.js';

const router = Router();
router.use(requireAuth);

const canPermanentDelete = requirePermission(
  'canDeleteRecords',
  'Permanent deletion is restricted to Studio Owners and Administrators.'
);

router.get('/', listRecycleBin);
router.get('/:id/content', streamDeletedFileContent);
router.post('/restore-bulk', bulkRestoreRecycleBinFiles);
router.post('/:id/restore', restoreRecycleBinFile);
router.delete('/:id', canPermanentDelete, permanentlyDeleteRecycleBinFile);

router.post('/clients/:id/restore', restoreRecycleBinClient);
router.delete('/clients/:id', canPermanentDelete, permanentlyDeleteRecycleBinClient);
router.post('/projects/:id/restore', restoreRecycleBinProject);
router.delete('/projects/:id', canPermanentDelete, permanentlyDeleteRecycleBinProject);
router.post('/records/:id/restore', restoreRecycleBinRecord);
router.delete('/records/:id', canPermanentDelete, permanentlyDeleteRecycleBinRecord);

router.delete(
  '/',
  requirePermission('canEmptyRecycleBin', 'Emptying the Recycle Bin is restricted to Studio Owners and Administrators.'),
  emptyRecycleBin
);

export default router;
