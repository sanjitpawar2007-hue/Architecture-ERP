import { Router } from 'express';
import {
  deleteMilestone,
  getCalendarData,
  updateMilestone
} from '../controllers/milestoneController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/calendar', getCalendarData);
router.patch('/:id', updateMilestone);
router.delete('/:id', deleteMilestone);

export default router;
