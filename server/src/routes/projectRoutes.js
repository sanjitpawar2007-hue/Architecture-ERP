import { Router } from 'express';
import {
  createProject,
  deleteProject,
  generateProjectReport,
  getProject,
  getProjectDeleteImpact,
  listProjects,
  updateProject
} from '../controllers/projectController.js';
import {
  createPresentation,
  deletePresentation,
  getPresentationCandidates,
  listPresentations
} from '../controllers/presentationController.js';
import {
  createCustomFolder,
  deleteFolder,
  listProjectFolders,
  renameFolder
} from '../controllers/folderController.js';
import { listProjectFiles, uploadFiles } from '../controllers/fileController.js';
import { createMilestone } from '../controllers/milestoneController.js';
import {
  listProjectSuggestions,
  unlinkProjectSuggestion,
  updateProjectSuggestion
} from '../controllers/suggestionController.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import {
  MAX_BATCH_FILES,
  uploadMiddleware,
  wrapUploadMiddleware
} from '../middleware/upload.js';

const router = Router();
router.use(requireAuth);

router.get('/', listProjects);
router.post('/', createProject);
router.get('/:id/delete-impact', getProjectDeleteImpact);
router.get('/:id', getProject);
router.patch('/:id', updateProject);
router.delete(
  '/:id',
  requirePermission('canDeleteRecords', 'Deleting project workspaces is restricted to Studio Owners and Administrators.'),
  deleteProject
);

// Project-isolated folder management
router.get('/:projectId/folders', listProjectFolders);
router.post('/:projectId/folders', createCustomFolder);
router.patch('/:projectId/folders/:folderId', renameFolder);
router.delete(
  '/:projectId/folders/:folderId',
  requirePermission('canDeleteRecords', 'Deleting project folders is restricted to Studio Owners and Administrators.'),
  deleteFolder
);

// Project-isolated file operations
router.get('/:projectId/files', listProjectFiles);
router.post(
  '/:projectId/folders/:folderId/files',
  wrapUploadMiddleware(uploadMiddleware.array('files', MAX_BATCH_FILES)),
  uploadFiles
);

// Project milestones
router.post('/:projectId/milestones', createMilestone);

// Client presentation mode (architect-only, strictly scoped)
router.get('/:projectId/presentation-candidates', getPresentationCandidates);
router.get('/:projectId/presentations', listPresentations);
router.post('/:projectId/presentations', createPresentation);
router.delete(
  '/:projectId/presentations/:presId',
  requirePermission('canDeleteRecords', 'Deleting presentations is restricted to Studio Owners and Administrators.'),
  deletePresentation
);

// Downloadable PDF project report generator
router.post('/:id/report-pdf', generateProjectReport);

// Client-project design suggestions
router.get('/:projectId/suggestions', listProjectSuggestions);
router.patch('/:projectId/suggestions/:linkId', updateProjectSuggestion);
router.delete('/:projectId/suggestions/:linkId', unlinkProjectSuggestion);

export default router;
