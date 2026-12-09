import { Router } from 'express';
import { verifyToken } from '../../core/middlewares/auth.js';
import {
  getAvailableCourtsForMatch,
  expireMatchHolds,
  getMatches,
  getMatchById,
  createMatch,
  joinMatch,
  leaveMatch,
  cancelMatch,
  getMyPenalties,
  payPenalty,
  requestJoinMatch,
  getMatchJoinRequests,
  getMyMatchJoinRequest,
  respondMatchJoinRequest,
} from './match.controller.js';

const router = Router();

router.get('/available-courts', getAvailableCourtsForMatch);
router.post('/expire-holds', expireMatchHolds);
router.get('/', getMatches);
router.get('/penalties', verifyToken, getMyPenalties);
router.post('/penalties/:id/pay', verifyToken, payPenalty);
router.get('/:id', getMatchById);
router.post('/', verifyToken, createMatch);
router.post('/:id/join', verifyToken, joinMatch);

// [5.1] Yêu cầu tham gia kèo & chủ kèo duyệt / từ chối
router.post('/:id/join-requests', verifyToken, requestJoinMatch);
router.get('/:id/join-requests/me', verifyToken, getMyMatchJoinRequest);
router.get('/:id/join-requests', verifyToken, getMatchJoinRequests);
router.patch('/:id/join-requests/:requestId', verifyToken, respondMatchJoinRequest);
router.post('/:id/leave', verifyToken, leaveMatch);
router.post('/:id/cancel', verifyToken, cancelMatch);
router.delete('/:id', verifyToken, cancelMatch);

export default router;
