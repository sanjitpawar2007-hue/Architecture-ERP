import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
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
router.delete('/:id', permanentlyDeleteRecycleBinFile);
router.delete('/', emptyRecycleBin);

export default router;
