import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  createReminder,
  deleteReminder,
  listNotifications,
  listReminders,
  markAllNotificationsRead,
  markNotificationRead,
  updateReminder
} from '../controllers/reminderController.js';

const router = Router();
router.use(requireAuth);

router.get('/notifications', listNotifications);
router.patch('/notifications/:id/read', markNotificationRead);
router.post('/notifications/read-all', markAllNotificationsRead);

router.get('/', listReminders);
router.post('/', createReminder);
router.patch('/:id', updateReminder);
router.delete('/:id', deleteReminder);

export default router;
