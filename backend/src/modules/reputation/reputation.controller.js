import * as reputationService from './reputation.service.js';

export async function getMyReputation(req, res, next) {
  try {
    const userId = req.user.user_id || req.user.id;
    const { page, limit } = req.query;
    const data = await reputationService.getUserReputation(userId, { page, limit });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getUserReputation(req, res, next) {
  try {
    const userId = Number(req.params.userId);
    const { page, limit } = req.query;
    const data = await reputationService.getUserReputation(userId, { page, limit });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function createPlayerReview(req, res, next) {
  try {
    const reviewerId = req.user.user_id || req.user.id;
    const { matchId, targetUserId, rating, tags, comment } = req.body;
    const review = await reputationService.createPlayerReview({
      matchId: Number(matchId),
      reviewerId,
      targetUserId: Number(targetUserId),
      rating: Number(rating),
      tags,
      comment,
    });
    res.status(201).json({
      success: true,
      message: 'Đánh giá người chơi thành công.',
      data: review,
    });
  } catch (err) {
    next(err);
  }
}

export async function getPlayerReviews(req, res, next) {
  try {
    const targetUserId = Number(req.params.userId);
    const { page, limit } = req.query;
    const data = await reputationService.getPlayerReviews(targetUserId, { page, limit });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function createFacilityReview(req, res, next) {
  try {
    const reviewerId = req.user.user_id || req.user.id;
    const { facilityId, rating, tags, comment } = req.body;
    const review = await reputationService.createFacilityReview({
      facilityId: Number(facilityId),
      reviewerId,
      rating: Number(rating),
      tags,
      comment,
    });
    res.status(201).json({
      success: true,
      message: review.updated
        ? 'Đã cập nhật đánh giá của bạn cho cơ sở sân này.'
        : 'Cảm ơn bạn đã đánh giá cơ sở sân.',
      data: review,
    });
  } catch (err) {
    next(err);
  }
}

export async function getFacilityReviews(req, res, next) {
  try {
    const facilityId = Number(req.params.facilityId);
    const { page, limit } = req.query;
    const data = await reputationService.getFacilityReviews(facilityId, { page, limit });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function createViolationReport(req, res, next) {
  try {
    const reporterId = req.user.user_id || req.user.id;
    const { reportedUserId, referenceType, referenceId, category, description } = req.body;
    const result = await reputationService.createViolationReport({
      reporterId,
      reportedUserId: Number(reportedUserId),
      referenceType,
      referenceId: referenceId ? Number(referenceId) : null,
      category,
      description,
    });
    res.status(201).json({
      success: true,
      message: result.autoPenalized
        ? 'Báo cáo đã được ghi nhận và hệ thống đã tự động xử lý vi phạm.'
        : 'Báo cáo vi phạm đã được ghi nhận.',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}
