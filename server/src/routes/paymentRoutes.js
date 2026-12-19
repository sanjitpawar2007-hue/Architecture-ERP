import { Router } from 'express';
import {
  createPayment,
  deletePayment,
  listPayments,
  updatePayment
} from '../controllers/paymentController.js';
import { requireAuth } from '../middleware/auth.js';
import { uploadMiddleware, wrapUploadMiddleware } from '../middleware/upload.js';

const router = Router();
router.use(requireAuth);

// Manual payment record management only (no online payment collection)
router.get('/', listPayments);
router.post('/', wrapUploadMiddleware(uploadMiddleware.single('receipt')), createPayment);
router.patch('/:id', updatePayment);
router.delete('/:id', deletePayment);

export default router;
