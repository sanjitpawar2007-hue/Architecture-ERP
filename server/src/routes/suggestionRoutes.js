import { Router } from 'express';
import {
  assignSuggestionToProject,
  createCategory,
  createSuggestion,
  deleteSuggestion,
  deleteSuggestionImage,
  listCategories,
  listSuggestions,
  streamSuggestionImage,
  updateSuggestion
} from '../controllers/suggestionController.js';
import { requireAuth } from '../middleware/auth.js';
import {
  MAX_BATCH_FILES,
  suggestionUploadMiddleware,
  wrapUploadMiddleware
} from '../middleware/upload.js';

const router = Router();
router.use(requireAuth);

router.get('/categories', listCategories);
router.post('/categories', createCategory);
router.get('/images/:imageId/content', streamSuggestionImage);

router.get('/', listSuggestions);
router.post(
  '/',
  wrapUploadMiddleware(suggestionUploadMiddleware.array('images', MAX_BATCH_FILES)),
  createSuggestion
);
router.patch(
  '/:id',
  wrapUploadMiddleware(suggestionUploadMiddleware.array('images', MAX_BATCH_FILES)),
  updateSuggestion
);
router.delete('/:id', deleteSuggestion);
router.delete('/:id/images/:imageId', deleteSuggestionImage);
router.post('/:id/assign', assignSuggestionToProject);

export default router;
