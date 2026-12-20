import { Router } from 'express';
import {
  createClient,
  deleteClient,
  getClient,
  getClientDeleteImpact,
  listClients,
  updateClient
} from '../controllers/clientController.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', listClients);
router.post('/', createClient);
router.get('/:id/delete-impact', getClientDeleteImpact);
router.get('/:id', getClient);
router.patch('/:id', updateClient);
router.delete(
  '/:id',
  requirePermission('canDeleteRecords', 'Deleting client profiles is restricted to Studio Owners and Administrators.'),
  deleteClient
);

export default router;
