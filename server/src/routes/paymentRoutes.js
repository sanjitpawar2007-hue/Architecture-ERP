import { Router } from 'express';
import {
  createPayment,
  deletePayment,
  listPayments,
  updatePayment
} from '../controllers/paymentController.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { uploadMiddleware, wrapUploadMiddleware } from '../middleware/upload.js';

const router = Router();
router.use(requireAuth);
router.use(
  requirePermission(
    'canAccessFinancials',
    'Financial ledgers and payment records are restricted to Studio Owners and Administrators.'
  )
);

// Manual payment record management only (no online payment collection)
router.get('/', listPayments);
router.post('/', wrapUploadMiddleware(uploadMiddleware.single('receipt')), createPayment);
router.patch('/:id', updatePayment);
router.delete('/:id', deletePayment);

export default router;
