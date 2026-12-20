import { Router } from 'express';
import {
  exportFinancialReportCsv,
  getReportsOverview
} from '../controllers/reportController.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/overview', getReportsOverview);
router.get(
  '/export',
  requirePermission(
    'canAccessFinancials',
    'Financial CSV exports are restricted to Studio Owners and Administrators.'
  ),
  exportFinancialReportCsv
);

export default router;
