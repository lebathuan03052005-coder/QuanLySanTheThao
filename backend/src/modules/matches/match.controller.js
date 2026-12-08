import * as matchService from './match.service.js';

export async function getAvailableCourtsForMatch(req, res, next) {
  try {
    const data = await matchService.getAvailableCourtsForMatch(req.query);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function expireMatchHolds(req, res, next) {
  try {
    const data = await matchService.expireStaleMatchHolds(null, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getMatches(req, res, next) {
  try {
    const viewer = req.user || matchService.tryDecodeAuthHeader(req.headers.authorization);
    const matches = await matchService.getAllMatches(req.query, viewer);
    res.json({ success: true, data: matches });
  } catch (err) {
    next(err);
  }
}

export async function getMatchById(req, res, next) {
  try {
    const viewer = req.user || matchService.tryDecodeAuthHeader(req.headers.authorization);
    const match = await matchService.getMatchById(req.params.id, viewer);
    if (!match) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy trận đấu.' });
    }
    res.json({ success: true, data: match });
  } catch (err) {
    next(err);
  }
}

export async function createMatch(req, res, next) {
  try {
    const match = await matchService.createMatch({ ...req.body, hostId: req.user.id });
    res.status(201).json({
      success: true,
      message: match?.bookingId
        ? `Tạo kèo #M-${match.id} và tự động giữ sân (#SPL-${match.bookingId}) thành công!`
        : `Tạo kèo #M-${match?.id} thành công!`,
      data: match,
    });
  } catch (err) {
    next(err);
  }
}

export async function joinMatch(req, res, next) {
  try {
    const result = await matchService.joinMatch(req.params.id, req.user.id, req.body || {});
    res.json({
      success: true,
      message: result?.autoConfirmedBookingId
        ? `Tham gia thành công! Kèo đã ĐỦ NGƯỜI và tự động xác nhận sân (#SPL-${result.autoConfirmedBookingId})!`
        : 'Tham gia kèo đấu thành công!',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function leaveMatch(req, res, next) {
  try {
    const result = await matchService.leaveMatch(req.params.id, req.user.id);
    res.json({
      success: true,
      message: 'Đã rời khỏi kèo đấu.',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function cancelMatch(req, res, next) {
  try {
    const result = await matchService.cancelMatch(req.params.id, req.user.id, req.body || {});
    res.json({
      success: true,
      message: result?.releasedBookingId
        ? `Đã hủy kèo đấu và giải phóng lịch giữ sân (#SPL-${result.releasedBookingId}) ngay lập tức.`
        : 'Đã hủy trận đấu.',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}
