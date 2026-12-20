import { Router } from 'express';
import {
  deleteFile,
  getFileSignedUrl,
  getFileStorageStatus,
  listGalleryImages,
  listPlansAndDesigns,
  streamFileContent,
  updateFile,
  uploadGalleryImages
} from '../controllers/fileController.js';
import {
  listFileRevisions,
  setCurrentRevision,
  streamRevisionContent,
  toggleApproveRevision,
  uploadNewRevision
} from '../controllers/revisionController.js';
import { requireAuth } from '../middleware/auth.js';
import {
  imageUploadMiddleware,
  MAX_BATCH_FILES,
  uploadMiddleware,
  wrapUploadMiddleware
} from '../middleware/upload.js';

const router = Router();
router.use(requireAuth);

router.get('/storage-status', getFileStorageStatus);
router.get('/gallery', listGalleryImages);
router.post(
  '/gallery/upload',
  wrapUploadMiddleware(imageUploadMiddleware.array('files', MAX_BATCH_FILES)),
  uploadGalleryImages
);
router.get('/plans-designs', listPlansAndDesigns);
router.get('/:id/signed-url', getFileSignedUrl);
router.get('/:id/content', streamFileContent);
router.patch('/:id', updateFile);
router.delete('/:id', deleteFile);

// Design Revision History endpoints
router.get('/:id/revisions', listFileRevisions);
router.post(
  '/:id/revisions',
  wrapUploadMiddleware(uploadMiddleware.single('file')),
  uploadNewRevision
);
router.get('/:id/revisions/:revId/content', streamRevisionContent);
router.post('/:id/revisions/:revId/restore', setCurrentRevision);
router.patch('/:id/revisions/:revId/approve', toggleApproveRevision);

export default router;
