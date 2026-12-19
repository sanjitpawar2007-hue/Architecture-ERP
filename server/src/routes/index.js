import { Router } from 'express';
import authRoutes from './authRoutes.js';
import dashboardRoutes from './dashboardRoutes.js';
import clientRoutes from './clientRoutes.js';
import projectRoutes from './projectRoutes.js';
import fileRoutes from './fileRoutes.js';
import paymentRoutes from './paymentRoutes.js';
import milestoneRoutes from './milestoneRoutes.js';
import reportRoutes from './reportRoutes.js';
import settingsRoutes from './settingsRoutes.js';
import suggestionRoutes from './suggestionRoutes.js';
import recycleBinRoutes from './recycleBinRoutes.js';
import storageRoutes from './storageRoutes.js';
import reminderRoutes from './reminderRoutes.js';

const router = Router();

router.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'ArchitectERP API' });
});

router.use('/auth', authRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/clients', clientRoutes);
router.use('/projects', projectRoutes);
router.use('/files', fileRoutes);
router.use('/payments', paymentRoutes);
router.use('/milestones', milestoneRoutes);
router.use('/reports', reportRoutes);
router.use('/settings', settingsRoutes);
router.use('/suggestions', suggestionRoutes);
router.use('/recycle-bin', recycleBinRoutes);
router.use('/storage', storageRoutes);
router.use('/reminders', reminderRoutes);

export default router;
