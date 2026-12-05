import express from 'express';
import { verifyToken } from '../../core/middlewares/auth.js';
import * as reputationController from './reputation.controller.js';

const router = express.Router();

router.get('/me', verifyToken, reputationController.getMyReputation);
router.get('/users/:userId', verifyToken, reputationController.getUserReputation);

router.post('/reviews', verifyToken, reputationController.createPlayerReview);
router.get('/reviews/users/:userId', verifyToken, reputationController.getPlayerReviews);

// Đánh giá cơ sở sân: ai cũng xem được, chỉ người đã đăng nhập mới gửi được
router.get('/reviews/facilities/:facilityId', reputationController.getFacilityReviews);
router.post('/reviews/facilities', verifyToken, reputationController.createFacilityReview);

router.post('/reports', verifyToken, reputationController.createViolationReport);

export default router;
