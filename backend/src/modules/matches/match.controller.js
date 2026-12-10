import * as matchService from './match.service.js';
import * as matchRequestService from './matchRequest.service.js';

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
    const bookingAlreadyConfirmed =
      String(result?.autoConfirmedBookingStatus || '').toUpperCase() === 'CONFIRMED';
    res.json({
      success: true,
      message: result?.autoConfirmedBookingId
        ? bookingAlreadyConfirmed
          ? `Tham gia thành công! Kèo đã ĐỦ NGƯỜI và sân đã được chốt (#SPL-${result.autoConfirmedBookingId}).`
          : `Tham gia thành công! Kèo đã ĐỦ NGƯỜI và sân đã được xếp/giữ chỗ (#SPL-${result.autoConfirmedBookingId}). Chủ kèo vui lòng thanh toán cọc trong vòng 10 phút tại Lịch đặt sân để chốt lịch.`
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
      message:
        result?.leaveFee > 0
          ? `Đã rời kèo. Bạn rời sát giờ nên cần thanh toán 50% giá trị suất chơi: ${Number(
              result.leaveFee
            ).toLocaleString('vi-VN')}đ.`
          : 'Đã rời khỏi kèo đấu.',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMyPenalties(req, res, next) {
  try {
    const data = await matchService.getMyPenalties(req.user.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function payPenalty(req, res, next) {
  try {
    const result = await matchService.payPenalty(req.params.id, req.user.id);
    res.json({
      success: true,
      message: result?.alreadyPaid
        ? 'Khoản phí này đã được ghi nhận trả trước đó.'
        : `Đã ghi nhận bạn trả ${Number(
            result?.penalty?.amount || 0
          ).toLocaleString('vi-VN')}đ phí hủy sát giờ trực tiếp cho chủ kèo.`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function cancelMatch(req, res, next) {
  try {
    const result = await matchService.cancelMatch(req.params.id, req.user.id, req.body || {});
    const refundNote =
      Number(result?.refundedPenaltyTotal || 0) > 0
        ? ` Đã hoàn ${Number(result.refundedPenaltyTotal).toLocaleString(
            'vi-VN'
          )}đ phí hủy sát giờ cho người chơi.`
        : '';
    res.json({
      success: true,
      message: result?.releasedBookingId
        ? `Đã hủy kèo đấu và giải phóng lịch giữ sân (#SPL-${result.releasedBookingId}) ngay lập tức.${refundNote}`
        : `Đã hủy trận đấu.${refundNote}`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
}


/* ============================================================================
 * [5.1] YÊU CẦU THAM GIA KÈO & CHỦ KÈO DUYỆT / TỪ CHỐI
 * ========================================================================== */

export async function requestJoinMatch(req, res, next) {
  try {
    const data = await matchRequestService.requestToJoinMatch(req.params.id, req.user.id, req.body || {});
    res.status(201).json({
      success: true,
      message: 'Đã gửi yêu cầu tham gia kèo, vui lòng chờ chủ kèo duyệt.',
      data,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMatchJoinRequests(req, res, next) {
  try {
    const data = await matchRequestService.getJoinRequestsForHost(req.params.id, req.user.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getMyMatchJoinRequest(req, res, next) {
  try {
    const data = await matchRequestService.getMyJoinRequest(req.params.id, req.user.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function respondMatchJoinRequest(req, res, next) {
  try {
    const data = await matchRequestService.respondToJoinRequest(
      req.params.id,
      req.params.requestId,
      req.user,
      req.body || {}
    );
    res.json({ success: true, message: data.message, data });
  } catch (err) {
    next(err);
  }
}
