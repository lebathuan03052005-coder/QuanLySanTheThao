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
} from './match.controller.js';

const router = Router();

router.get('/available-courts', getAvailableCourtsForMatch);
router.post('/expire-holds', expireMatchHolds);
router.get('/', getMatches);
router.get('/:id', getMatchById);
router.post('/', verifyToken, createMatch);
router.post('/:id/join', verifyToken, joinMatch);
router.post('/:id/leave', verifyToken, leaveMatch);
router.post('/:id/cancel', verifyToken, cancelMatch);
router.delete('/:id', verifyToken, cancelMatch);

export default router;
