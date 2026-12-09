import { getPool } from '../../core/config/db.js';
import { AppError } from '../../core/errors/AppError.js';
import { createNotificationSafe } from '../notifications/notification.service.js';
import { joinMatch } from './match.service.js';
import { runMatchJoinRequestMigration } from '../../scripts/migrate_match_join_requests.js';

/**
 * ============================================================================
 * [5.1] GỬI YÊU CẦU THAM GIA KÈO & CHỦ KÈO DUYỆT / TỪ CHỐI
 * - Người chơi gửi yêu cầu tham gia (kèm lời nhắn) thay vì vào kèo trực tiếp.
 * - Chủ kèo xem danh sách yêu cầu, duyệt (người chơi được thêm vào kèo) hoặc
 *   từ chối (kèm lý do) và người chơi nhận thông báo tương ứng.
 * ============================================================================
 */

let schemaReady = false;

async function ensureSchema(pool) {
  if (schemaReady) return;
  await runMatchJoinRequestMigration(pool);
  schemaReady = true;
}

function toInt(value, label) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new AppError(`${label} không hợp lệ.`, 400);
  }
  return n;
}

function mapRequestRow(row) {
  if (!row) return null;
  return {
    requestId: Number(row.request_id),
    matchId: Number(row.match_id),
    userId: Number(row.user_id),
    status: String(row.status || 'PENDING').toUpperCase(),
    note: row.note || '',
    responseNote: row.response_note || '',
    respondedBy: row.responded_by ? Number(row.responded_by) : null,
    respondedAt: row.responded_at || null,
    createdAt: row.created_at || null,
    fullName: row.full_name || null,
    email: row.email || null,
    avatarUrl: row.avatar_url || null,
    phone: row.phone || null,
    reputationScore: row.reputation_score != null ? Number(row.reputation_score) : null,
    reputationTier: row.reputation_tier || null,
  };
}

async function loadMatchWithHost(pool, matchId) {
  const res = await pool
    .request()
    .input('matchId', matchId)
    .query(`
      SELECT m.match_id, m.creator_id, m.title, m.status, m.max_players, m.current_players,
             m.start_time, m.booking_date, m.start_clock, m.court_id, m.facility_id
      FROM matches m
      WHERE m.match_id = @matchId
    `);
  return res.recordset[0] || null;
}

function matchStartDate(match) {
  if (match.booking_date && match.start_clock) {
    const d = new Date(match.booking_date);
    const [h, mi] = String(match.start_clock).split(':');
    d.setHours(Number(h) || 0, Number(mi) || 0, 0, 0);
    return d;
  }
  return match.start_time ? new Date(match.start_time) : null;
}

/**
 * [5.1] Người chơi gửi yêu cầu tham gia kèo đấu.
 * @param {number} matchId
 * @param {number} userId
 * @param {{ note?: string }} options
 */
export async function requestToJoinMatch(matchId, userId, options = {}) {
  const cleanMatchId = toInt(matchId, 'Mã trận đấu');
  const cleanUserId = toInt(userId, 'Mã người dùng');
  const note = options.note != null ? String(options.note).trim().slice(0, 300) : null;

  const pool = await getPool();
  await ensureSchema(pool);

  const match = await loadMatchWithHost(pool, cleanMatchId);
  if (!match) throw new AppError('Không tìm thấy trận đấu.', 404);

  if (Number(match.creator_id) === cleanUserId) {
    throw new AppError('Bạn là chủ kèo này nên không cần gửi yêu cầu tham gia.', 400);
  }

  const status = String(match.status || 'OPEN').toUpperCase();
  if (status === 'FULL' || status === 'CONFIRMED') {
    throw new AppError('Kèo đấu đã đủ số lượng người chơi.', 409);
  }
  if (status !== 'OPEN') {
    throw new AppError('Kèo đấu này không còn mở nhận người chơi.', 400);
  }

  const startAt = matchStartDate(match);
  if (startAt && startAt.getTime() <= Date.now()) {
    throw new AppError('Kèo đấu đã qua giờ bắt đầu, bạn không thể gửi yêu cầu tham gia.', 400);
  }

  // Đã là thành viên (hoặc đang trong kèo) thì không gửi yêu cầu
  const memberRes = await pool
    .request()
    .input('matchId', cleanMatchId)
    .input('userId', cleanUserId)
    .query(`
      SELECT TOP 1 participant_id, join_status
      FROM match_participants
      WHERE match_id = @matchId AND user_id = @userId
        AND ISNULL(join_status, 'JOINED') <> 'LEFT'
    `);
  if (memberRes.recordset.length > 0) {
    throw new AppError('Bạn đã là thành viên của kèo đấu này.', 409);
  }

  const pendingRes = await pool
    .request()
    .input('matchId', cleanMatchId)
    .input('userId', cleanUserId)
    .query(`
      SELECT TOP 1 request_id FROM match_join_requests
      WHERE match_id = @matchId AND user_id = @userId AND status = 'PENDING'
    `);
  if (pendingRes.recordset.length > 0) {
    throw new AppError('Bạn đã gửi yêu cầu tham gia kèo này, vui lòng chờ chủ kèo duyệt.', 409);
  }

  const insert = await pool
    .request()
    .input('matchId', cleanMatchId)
    .input('userId', cleanUserId)
    .input('note', note)
    .query(`
      INSERT INTO match_join_requests (match_id, user_id, status, note, created_at)
      OUTPUT INSERTED.*
      VALUES (@matchId, @userId, 'PENDING', @note, GETDATE())
    `);

  const request = insert.recordset[0];

  // Thông báo cho chủ kèo
  const requesterRes = await pool
    .request()
    .input('userId', cleanUserId)
    .query('SELECT full_name FROM users WHERE user_id = @userId');
  const requesterName = requesterRes.recordset[0]?.full_name || 'Một người chơi';

  await createNotificationSafe(pool, {
    userId: Number(match.creator_id),
    title: 'Có yêu cầu tham gia kèo mới',
    content: `${requesterName} muốn tham gia kèo "${match.title || `#${cleanMatchId}`}"${note ? ` với lời nhắn: ${note}` : ''}. Vào mục Cáp kèo để duyệt hoặc từ chối.`,
    type: 'MATCH',
    link: '/matches',
  });

  return mapRequestRow({
    ...request,
    full_name: requesterName,
  });
}

/**
 * [5.1] Danh sách yêu cầu tham gia của một kèo (chỉ chủ kèo xem được).
 */
export async function getJoinRequestsForHost(matchId, viewerUserId) {
  const cleanMatchId = toInt(matchId, 'Mã trận đấu');
  const cleanViewerId = toInt(viewerUserId, 'Mã người dùng');

  const pool = await getPool();
  await ensureSchema(pool);

  const match = await loadMatchWithHost(pool, cleanMatchId);
  if (!match) throw new AppError('Không tìm thấy trận đấu.', 404);
  if (Number(match.creator_id) !== cleanViewerId) {
    throw new AppError('Chỉ chủ kèo mới xem được danh sách yêu cầu tham gia.', 403);
  }

  const res = await pool
    .request()
    .input('matchId', cleanMatchId)
    .query(`
      SELECT r.*, u.full_name, u.email, u.avatar_url, u.phone,
             u.reputation_score, u.reputation_tier
      FROM match_join_requests r
      JOIN users u ON u.user_id = r.user_id
      WHERE r.match_id = @matchId
      ORDER BY CASE WHEN r.status = 'PENDING' THEN 0 ELSE 1 END, r.created_at DESC
    `);

  const items = res.recordset.map(mapRequestRow);
  return {
    matchId: cleanMatchId,
    pendingCount: items.filter((i) => i.status === 'PENDING').length,
    requests: items,
  };
}

/**
 * [5.1] Chủ kèo duyệt hoặc từ chối yêu cầu tham gia.
 * @param {number} matchId
 * @param {number} requestId
 * @param {{ id: number, role?: string }} viewer
 * @param {{ action: 'approve' | 'reject', note?: string }} payload
 */
export async function respondToJoinRequest(matchId, requestId, viewer, payload = {}) {
  const cleanMatchId = toInt(matchId, 'Mã trận đấu');
  const cleanRequestId = toInt(requestId, 'Mã yêu cầu');
  const action = String(payload.action || '').toLowerCase();
  if (!['approve', 'reject'].includes(action)) {
    throw new AppError("Hành động không hợp lệ. Chỉ chấp nhận 'approve' hoặc 'reject'.", 400);
  }
  const responseNote = payload.note != null ? String(payload.note).trim().slice(0, 300) : null;

  const pool = await getPool();
  await ensureSchema(pool);

  const match = await loadMatchWithHost(pool, cleanMatchId);
  if (!match) throw new AppError('Không tìm thấy trận đấu.', 404);

  const isHost = Number(match.creator_id) === Number(viewer?.id);
  const isAdmin = String(viewer?.role || '').toLowerCase() === 'admin';
  if (!isHost && !isAdmin) {
    throw new AppError('Chỉ chủ kèo mới có quyền duyệt hoặc từ chối yêu cầu tham gia.', 403);
  }

  const reqRes = await pool
    .request()
    .input('requestId', cleanRequestId)
    .input('matchId', cleanMatchId)
    .query(`
      SELECT r.*, u.full_name
      FROM match_join_requests r
      JOIN users u ON u.user_id = r.user_id
      WHERE r.request_id = @requestId AND r.match_id = @matchId
    `);

  const request = reqRes.recordset[0];
  if (!request) throw new AppError('Không tìm thấy yêu cầu tham gia.', 404);

  const currentStatus = String(request.status || 'PENDING').toUpperCase();
  if (currentStatus !== 'PENDING') {
    throw new AppError(`Yêu cầu này đã được xử lý (${currentStatus.toLowerCase()}).`, 409);
  }

  const requesterId = Number(request.user_id);

  if (action === 'reject') {
    await pool
      .request()
      .input('requestId', cleanRequestId)
      .input('respondedBy', Number(viewer.id))
      .input('responseNote', responseNote)
      .query(`
        UPDATE match_join_requests
        SET status = 'REJECTED', responded_by = @respondedBy, responded_at = GETDATE(),
            response_note = @responseNote
        WHERE request_id = @requestId
      `);

    await createNotificationSafe(pool, {
      userId: requesterId,
      title: 'Yêu cầu tham gia kèo bị từ chối',
      content: `Chủ kèo "${match.title || `#${cleanMatchId}`}" đã từ chối yêu cầu tham gia của bạn${responseNote ? `. Lý do: ${responseNote}` : '.'}`,
      type: 'MATCH',
      link: '/matches',
    });

    return {
      requestId: cleanRequestId,
      status: 'REJECTED',
      message: 'Đã từ chối yêu cầu tham gia và gửi thông báo cho người chơi.',
    };
  }

  // Duyệt: thêm người chơi vào kèo bằng đúng luồng joinMatch hiện có
  try {
    await joinMatch(cleanMatchId, requesterId, {});
  } catch (err) {
    // Kèo đã đủ người / đã đóng → yêu cầu không còn hiệu lực
    if (err?.statusCode === 400 || err?.statusCode === 409) {
      await pool
        .request()
        .input('requestId', cleanRequestId)
        .query("UPDATE match_join_requests SET status = 'EXPIRED', responded_at = GETDATE() WHERE request_id = @requestId");
    }
    throw err;
  }

  await pool
    .request()
    .input('requestId', cleanRequestId)
    .input('respondedBy', Number(viewer.id))
    .input('responseNote', responseNote)
    .query(`
      UPDATE match_join_requests
      SET status = 'APPROVED', responded_by = @respondedBy, responded_at = GETDATE(),
          response_note = @responseNote
      WHERE request_id = @requestId
    `);

  await createNotificationSafe(pool, {
    userId: requesterId,
    title: 'Yêu cầu tham gia kèo được duyệt',
    content: `Chủ kèo "${match.title || `#${cleanMatchId}`}" đã duyệt yêu cầu tham gia của bạn. Bạn đã có mặt trong kèo!`,
    type: 'MATCH',
    link: '/matches',
  });

  return {
    requestId: cleanRequestId,
    status: 'APPROVED',
    message: 'Đã duyệt yêu cầu tham gia, người chơi đã được thêm vào kèo.',
  };
}

/**
 * [5.1] Trạng thái yêu cầu tham gia của chính người dùng trong 1 kèo.
 */
export async function getMyJoinRequest(matchId, userId) {
  const cleanMatchId = toInt(matchId, 'Mã trận đấu');
  const cleanUserId = toInt(userId, 'Mã người dùng');

  const pool = await getPool();
  await ensureSchema(pool);

  const res = await pool
    .request()
    .input('matchId', cleanMatchId)
    .input('userId', cleanUserId)
    .query(`
      SELECT TOP 1 * FROM match_join_requests
      WHERE match_id = @matchId AND user_id = @userId
      ORDER BY created_at DESC
    `);

  return mapRequestRow(res.recordset[0]) || null;
}
