import { Router } from 'express';
import { getDashboardOverview, globalSearch } from '../controllers/dashboardController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/overview', getDashboardOverview);
router.get('/search', globalSearch);

export default router;
