import { Router } from 'express';
import {
  exportFinancialReportCsv,
  getReportsOverview
} from '../controllers/reportController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/overview', getReportsOverview);
router.get('/export', exportFinancialReportCsv);

export default router;
