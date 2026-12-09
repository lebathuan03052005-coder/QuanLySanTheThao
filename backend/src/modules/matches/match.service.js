import jwt from 'jsonwebtoken';
import sql, { getPool } from '../../core/config/db.js';
import { getJwtSecret } from '../../core/utils/crypto.js';
import { AppError } from '../../core/errors/AppError.js';
import {
  createNotificationSafe,
  createNotificationsForUsers,
  getCourtManagementRecipientIds,
} from '../notifications/notification.service.js';
import {
  BLOCKING_BOOKING_CONDITION,
  HOLD_DURATION_MINUTES,
  calculateDynamicPrice,
  cancelBookingWithRefund,
  expireStaleHolds,
  formatDateStr,
  formatTimeStr,
  getLocalDateStr,
  isVietnameseHoliday,
  timeToMinutes,
  withCourtLock,
} from '../bookings/booking.service.js';

/**
 * Thời gian giữ sân mặc định khi Tạo kèo cáp đấu (60 phút gom quân).
 */
export const DEFAULT_MATCH_HOLD_MINUTES = 60;

/**
 * Hàng đợi khóa đồng bộ theo từng Kèo đấu (Per-Match Concurrency Mutex)
 * kết hợp SQL Server Row Lock (UPDLOCK, HOLDLOCK) đảm bảo khi nhiều người chơi
 * cùng bấm "Tham gia kèo" ở 1 giây cuối cùng (TC03), chỉ đúng số suất còn thiếu
 * được duyệt, không bao giờ vượt max_players và chỉ kích hoạt xác nhận sân 1 lần duy nhất.
 */
const matchMutexMap = new Map();

async function withMatchLock(matchId, fn) {
  const key = String(matchId);
  const prev = matchMutexMap.get(key) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  matchMutexMap.set(
    key,
    prev.then(() => next)
  );
  try {
    await prev;
    return await fn();
  } finally {
    release();
    if (matchMutexMap.get(key) === next) {
      matchMutexMap.delete(key);
    }
  }
}

let matchSchemaEnsured = false;

/**
 * Tự động đồng bộ các cột mở rộng Sprint 4 cho bảng matches và match_participants (Self-healing DDL).
 */
export async function ensureMatchSchema(poolOrNull = null) {
  if (matchSchemaEnsured) return;
  try {
    const pool = poolOrNull || (await getPool());
    await pool.request().query(`
      IF EXISTS (SELECT * FROM sys.tables WHERE name = 'matches')
      BEGIN
        IF COL_LENGTH('dbo.matches', 'title') IS NULL
          ALTER TABLE [dbo].[matches] ADD [title] NVARCHAR(200) NULL;
        IF COL_LENGTH('dbo.matches', 'description') IS NULL
          ALTER TABLE [dbo].[matches] ADD [description] NVARCHAR(1000) NULL;
        IF COL_LENGTH('dbo.matches', 'booking_date') IS NULL
          ALTER TABLE [dbo].[matches] ADD [booking_date] DATE NULL;
        IF COL_LENGTH('dbo.matches', 'start_clock') IS NULL
          ALTER TABLE [dbo].[matches] ADD [start_clock] VARCHAR(8) NULL;
        IF COL_LENGTH('dbo.matches', 'end_clock') IS NULL
          ALTER TABLE [dbo].[matches] ADD [end_clock] VARCHAR(8) NULL;
        IF COL_LENGTH('dbo.matches', 'total_court_cost') IS NULL
          ALTER TABLE [dbo].[matches] ADD [total_court_cost] DECIMAL(18,2) NULL;
        IF COL_LENGTH('dbo.matches', 'cost_split_type') IS NULL
          ALTER TABLE [dbo].[matches] ADD [cost_split_type] VARCHAR(30) NOT NULL DEFAULT 'EQUAL';
        IF COL_LENGTH('dbo.matches', 'contact_phone') IS NULL
          ALTER TABLE [dbo].[matches] ADD [contact_phone] VARCHAR(20) NULL;
        IF COL_LENGTH('dbo.matches', 'team_name') IS NULL
          ALTER TABLE [dbo].[matches] ADD [team_name] NVARCHAR(120) NULL;
        IF COL_LENGTH('dbo.matches', 'opponent_team_name') IS NULL
          ALTER TABLE [dbo].[matches] ADD [opponent_team_name] NVARCHAR(120) NULL;
        IF COL_LENGTH('dbo.matches', 'hold_minutes') IS NULL
          ALTER TABLE [dbo].[matches] ADD [hold_minutes] INT NOT NULL DEFAULT 60;
        IF COL_LENGTH('dbo.matches', 'cancel_reason') IS NULL
          ALTER TABLE [dbo].[matches] ADD [cancel_reason] NVARCHAR(500) NULL;
        IF COL_LENGTH('dbo.matches', 'cancelled_at') IS NULL
          ALTER TABLE [dbo].[matches] ADD [cancelled_at] DATETIME NULL;
        IF COL_LENGTH('dbo.matches', 'confirmed_at') IS NULL
          ALTER TABLE [dbo].[matches] ADD [confirmed_at] DATETIME NULL;
        IF COL_LENGTH('dbo.matches', 'expired_at') IS NULL
          ALTER TABLE [dbo].[matches] ADD [expired_at] DATETIME NULL;
        IF COL_LENGTH('dbo.matches', 'updated_at') IS NULL
          ALTER TABLE [dbo].[matches] ADD [updated_at] DATETIME NULL DEFAULT GETDATE();
        IF COL_LENGTH('dbo.matches', 'facility_id') IS NULL
          ALTER TABLE [dbo].[matches] ADD [facility_id] INT NULL;

        IF EXISTS (
          SELECT 1 FROM sys.check_constraints
          WHERE parent_object_id = OBJECT_ID(N'[dbo].[matches]')
            AND definition LIKE N'%status%'
            AND definition NOT LIKE N'%EXPIRED%'
        )
        BEGIN
          DECLARE @dropChks NVARCHAR(MAX) = N'';
          SELECT @dropChks = @dropChks
            + N'ALTER TABLE [dbo].[matches] DROP CONSTRAINT [' + cc.name + N'];'
          FROM sys.check_constraints cc
          WHERE cc.parent_object_id = OBJECT_ID(N'[dbo].[matches]')
            AND cc.definition LIKE N'%status%';

          IF @dropChks <> N''
            EXEC sp_executesql @dropChks;

          ALTER TABLE [dbo].[matches] WITH CHECK ADD CONSTRAINT [CK_matches_status]
          CHECK ([status] IN ('OPEN', 'FULL', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'EXPIRED'));
        END
      END

      IF EXISTS (SELECT * FROM sys.tables WHERE name = 'transactions')
      BEGIN
        IF COL_LENGTH('dbo.transactions', 'match_id') IS NULL
          ALTER TABLE [dbo].[transactions] ADD [match_id] INT NULL;
      END

      IF EXISTS (SELECT * FROM sys.tables WHERE name = 'match_participants')
      BEGIN
        IF COL_LENGTH('dbo.match_participants', 'role') IS NULL
          ALTER TABLE [dbo].[match_participants] ADD [role] VARCHAR(20) NOT NULL DEFAULT 'PLAYER';
        IF COL_LENGTH('dbo.match_participants', 'slots_count') IS NULL
          ALTER TABLE [dbo].[match_participants] ADD [slots_count] INT NOT NULL DEFAULT 1;
        IF COL_LENGTH('dbo.match_participants', 'join_status') IS NULL
          ALTER TABLE [dbo].[match_participants] ADD [join_status] VARCHAR(20) NOT NULL DEFAULT 'JOINED';
        IF COL_LENGTH('dbo.match_participants', 'join_note') IS NULL
          ALTER TABLE [dbo].[match_participants] ADD [join_note] NVARCHAR(300) NULL;
      END
    `);
    matchSchemaEnsured = true;
  } catch {
    // ignore concurrent DDL
  }
}

function hasVal(v) {
  return v !== undefined && v !== null && v !== '' && !Number.isNaN(Number(v));
}

function extractLocalClock(dt) {
  const h = String(dt.getHours()).padStart(2, '0');
  const m = String(dt.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

/**
 * Thời điểm bắt đầu kèo theo giờ tường địa phương. Trả về null nếu thiếu dữ liệu.
 */
function getMatchStartAt(match) {
  const clock =
    match.start_clock ||
    (match.start_time ? extractLocalClock(new Date(match.start_time)) : null);
  const dateStr = match.booking_date
    ? formatDateStr(match.booking_date)
    : match.start_time
      ? formatDateStr(new Date(match.start_time))
      : null;
  if (!clock || !dateStr) return null;
  const dt = new Date(`${dateStr}T${clock}:00`);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/**
 * Số phút còn lại tới giờ bắt đầu kèo (âm nếu đã qua giờ).
 */
function minutesUntilMatchStart(match) {
  const startAt = getMatchStartAt(match);
  return startAt ? (startAt.getTime() - Date.now()) / 60000 : null;
}

/**
 * Chuyển mốc thời gian (Date của mssql hoặc chuỗi ISO) về chuỗi giờ tường địa phương
 * dạng "YYYY-MM-DDTHH:mm:00". Tránh việc Frontend cắt chuỗi ISO (UTC) làm lệch ngày/giờ.
 */
function toLocalWallClock(val) {
  if (!val) return null;
  const dt = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(dt.getTime())) return null;
  return `${formatDateStr(dt)}T${formatTimeStr(dt)}:00`;
}

/**
 * Giải mã tùy chọn Bearer Token từ Header (phục vụ cá nhân hóa trạng thái isJoined / Kèo của tôi).
 */
export function tryDecodeAuthHeader(authHeader) {
  if (!authHeader || !String(authHeader).startsWith('Bearer ')) return null;
  try {
    const token = String(authHeader).slice(7).trim();
    return jwt.verify(token, getJwtSecret());
  } catch {
    return null;
  }
}

/**
 * ============================================================================
 * [5.2.4 - S4-07] TỰ ĐỘNG GIẢI PHÓNG SÂN KHI KÈO HẾT HẠN GIỮ CHỖ
 * Quét các đơn giữ sân HOLD đã quá hạn của kèo OPEN (hoặc kèo OPEN đã quá giờ kết thúc)
 * -> Chuyển đơn đặt sân sang EXPIRED (mở khóa lịch sân tức thì), chuyển kèo sang EXPIRED
 * và gửi thông báo cho Chủ kèo, Thành viên tham gia cùng Chủ sân/Staff.
 * ============================================================================
 */
export async function expireStaleMatchHolds(poolOrNull = null, filter = {}) {
  const pool = poolOrNull || (await getPool());
  await ensureMatchSchema(pool);

  // Bước 1: Giải phóng các đơn HOLD quá hạn chung trong bảng bookings (đã tích hợp đồng bộ sang matches)
  await expireStaleHolds(pool, {
    courtId: filter.courtId,
    bookingDate: filter.bookingDate,
  });

  // Bước 2: Đồng bộ các kèo vẫn đang OPEN/FULL nhưng đơn giữ sân đã EXPIRED hoặc trận đấu đã qua giờ kết thúc
  const req = pool.request();
  let matchWhere = `UPPER(ISNULL(m.status, 'OPEN')) IN ('OPEN', 'FULL')`;
  if (hasVal(filter.matchId)) {
    req.input('matchId', sql.Int, Number(filter.matchId));
    matchWhere += ' AND m.match_id = @matchId';
  }

  const staleRes = await req.query(`
    SELECT m.match_id, m.creator_id, m.court_id, s.sport_name, c.court_name,
           b.booking_id, b.status AS booking_status, b.hold_expires_at,
           b.booking_date, b.start_time, b.end_time
    FROM matches m
    LEFT JOIN sports s ON m.sport_id = s.sport_id
    LEFT JOIN courts c ON m.court_id = c.court_id
    OUTER APPLY (
      SELECT TOP 1 booking_id, status, hold_expires_at, booking_date, start_time, end_time
      FROM bookings bk
      WHERE bk.match_id = m.match_id
      ORDER BY bk.booking_id DESC
    ) b
    WHERE ${matchWhere}
      AND (
        (b.booking_id IS NOT NULL AND UPPER(b.status) = 'HOLD' AND b.hold_expires_at IS NOT NULL AND b.hold_expires_at <= GETDATE())
        OR (b.booking_id IS NOT NULL AND UPPER(b.status) = 'EXPIRED')
        OR (b.booking_id IS NULL AND m.start_time IS NOT NULL AND DATEADD(MINUTE, -15, m.start_time) <= GETDATE())
        OR (m.end_time <= GETDATE())
      )
  `);

  const expiredMatches = [];

  for (const row of staleRes.recordset) {
    // Nếu đơn booking vẫn còn ở HOLD quá hạn -> giải phóng sang EXPIRED ngay
    if (row.booking_id && String(row.booking_status || '').toUpperCase() === 'HOLD') {
      await pool
        .request()
        .input('bid', sql.Int, row.booking_id)
        .query(`
          UPDATE bookings
          SET status = 'EXPIRED',
              hold_expires_at = NULL,
              cancel_reason = COALESCE(cancel_reason, N'Tự động giải phóng sân do kèo cáp đấu hết thời gian giữ chỗ'),
              updated_at = GETDATE()
          WHERE booking_id = @bid AND UPPER(status) = 'HOLD'
        `);
    }

      const upd = await pool
        .request()
        .input('mid', sql.Int, row.match_id)
        .query(`
          UPDATE matches
          SET status = 'EXPIRED',
              expired_at = GETDATE(),
              cancel_reason = COALESCE(cancel_reason, N'Kèo tự động đóng và giải phóng sân do hết hạn giữ chỗ / quá hạn đặt cọc'),
              updated_at = GETDATE()
          OUTPUT INSERTED.match_id
          WHERE match_id = @mid AND UPPER(ISNULL(status, 'OPEN')) IN ('OPEN', 'FULL')
        `);

    if (upd.recordset.length > 0) {
      expiredMatches.push({
        matchId: row.match_id,
        bookingId: row.booking_id || null,
        courtId: row.court_id || null,
      });

      const membersRes = await pool
        .request()
        .input('mid', sql.Int, row.match_id)
        .query(`
          SELECT user_id FROM match_participants
          WHERE match_id = @mid AND ISNULL(join_status, 'JOINED') <> 'LEFT'
        `);
      const memberIds = [
        row.creator_id,
        ...membersRes.recordset.map((r) => r.user_id),
      ].filter(Boolean);

      await createNotificationsForUsers(pool, memberIds, {
        type: 'MATCH',
        link: `/matches?matchId=${row.match_id}`,
        title: `⏰ Kèo đấu #M-${row.match_id} đã hết hạn giữ sân`,
        content: `Kèo ${row.sport_name || 'Thể thao'}${
          row.court_name ? ` tại sân "${row.court_name}"` : ''
        } chưa đủ người trước thời hạn giữ chỗ. Hệ thống đã tự động đóng kèo và giải phóng sân.`,
      });

      if (row.court_id && row.booking_id) {
        const mgmtIds = await getCourtManagementRecipientIds(pool, row.court_id, row.creator_id);
        if (mgmtIds.length > 0) {
          await createNotificationsForUsers(pool, mgmtIds, {
            type: 'BOOKING',
            link: `/owner/bookings?bookingId=${row.booking_id}${
              row.booking_date ? `&date=${formatDateStr(row.booking_date)}` : ''
            }`,
            title: `🔓 Đã giải phóng sân từ kèo #M-${row.match_id} hết hạn`,
            content: `Đơn giữ sân #SPL-${row.booking_id} của kèo #M-${row.match_id} đã hết hạn giữ chỗ. Khung giờ ${formatTimeStr(
              row.start_time
            )} - ${formatTimeStr(row.end_time)} đã mở lại để nhận khách mới.`,
          });
        }
      }
    }
  }

  return {
    expiredCount: expiredMatches.length,
    expiredMatches,
  };
}

/**
 * ============================================================================
 * [5.2.1 - S4-04] KIỂM TRA DANH SÁCH SÂN TRỐNG & TỰ ĐỘNG BÁO GIÁ CHIA TIỀN CHO KÈO
 * ============================================================================
 */
export async function getAvailableCourtsForMatch(query = {}) {
  const pool = await getPool();
  await ensureMatchSchema(pool);

  const date = String(query.date || query.bookingDate || getLocalDateStr()).slice(0, 10);
  const startTime = formatTimeStr(query.startTime || '18:00');
  const endTime = formatTimeStr(query.endTime || '19:30');
  const maxPlayers = Math.max(2, Number(query.maxPlayers || 4));
  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);

  if (endMin <= startMin) {
    throw new AppError('Giờ kết thúc phải lớn hơn giờ bắt đầu.', 400);
  }
  if (startMin < 6 * 60 || endMin > 23 * 60) {
    throw new AppError('Khung giờ cáp kèo phải nằm trong giờ mở cửa từ 06:00 đến 23:00.', 400);
  }

  await expireStaleMatchHolds(pool, { bookingDate: date });

  const req = pool.request();
  const where = [
    "UPPER(ISNULL(c.status, 'ACTIVE')) = 'ACTIVE'",
    "UPPER(ISNULL(f.status, 'ACTIVE')) = 'ACTIVE'",
  ];

  if (hasVal(query.sportId)) {
    req.input('sportId', sql.Int, Number(query.sportId));
    where.push('c.sport_id = @sportId');
  }
  if (hasVal(query.facilityId)) {
    req.input('facilityId', sql.Int, Number(query.facilityId));
    where.push('c.facility_id = @facilityId');
  }

  const courtsRes = await req.query(`
    SELECT c.court_id, c.court_name, c.sport_id, c.facility_id, c.capacity,
           c.images,
           s.sport_name,
           f.name AS facility_name, f.address AS facility_address
    FROM courts c
    LEFT JOIN facilities f ON c.facility_id = f.facility_id
    LEFT JOIN sports s ON c.sport_id = s.sport_id
    WHERE ${where.join(' AND ')}
    ORDER BY f.facility_id ASC, c.court_id ASC
  `);

  const courts = courtsRes.recordset;
  if (courts.length === 0) {
    return {
      date,
      startTime,
      endTime,
      totalCourts: 0,
      availableCount: 0,
      courts: [],
    };
  }

  const courtIds = courts.map((c) => c.court_id);
  const idListSql = courtIds.join(',');

  const [pricesRes, bookingsRes, maintRes] = await Promise.all([
    pool.request().query(`
      SELECT court_id, day_type, start_time, end_time, price
      FROM court_prices
      WHERE court_id IN (${idListSql})
      ORDER BY start_time ASC
    `),
    pool
      .request()
      .input('bDate', sql.VarChar(10), date)
      .query(`
        SELECT booking_id, court_id, match_id, start_time, end_time, status
        FROM bookings
        WHERE court_id IN (${idListSql})
          AND booking_date = @bDate
          AND ${BLOCKING_BOOKING_CONDITION}
      `),
    pool
      .request()
      .input('startDt', sql.VarChar(25), `${date}T00:00:00`)
      .input('endDt', sql.VarChar(25), `${date}T23:59:59`)
      .query(`
        SELECT maintenance_id, court_id, start_time, end_time, reason
        FROM court_maintenances
        WHERE court_id IN (${idListSql})
          AND start_time <= @endDt
          AND end_time >= @startDt
      `),
  ]);

  const priceMap = new Map();
  for (const p of pricesRes.recordset) {
    if (!priceMap.has(p.court_id)) priceMap.set(p.court_id, []);
    priceMap.get(p.court_id).push(p);
  }

  const isHoliday = isVietnameseHoliday(date);

  const items = courts.map((c) => {
    const rules = priceMap.get(c.court_id) || [];
    const fallbackRules =
      rules.length > 0
        ? rules
        : [
            {
              day_type: 'WEEKDAY',
              start_time: '06:00',
              end_time: '23:00',
              price: 200000,
            },
          ];

    const totalPrice = calculateDynamicPrice(fallbackRules, date, startTime, endTime, isHoliday);

    const conflictBk = bookingsRes.recordset.find(
      (b) =>
        b.court_id === c.court_id &&
        timeToMinutes(b.start_time) < endMin &&
        timeToMinutes(b.end_time) > startMin
    );
    const conflictMaint = maintRes.recordset.find(
      (m) =>
        m.court_id === c.court_id &&
        timeToMinutes(m.start_time) < endMin &&
        timeToMinutes(m.end_time) > startMin
    );

    const isAvailable = !conflictBk && !conflictMaint;
    let conflictReason = null;
    if (conflictBk) {
      conflictReason =
        String(conflictBk.status).toUpperCase() === 'HOLD'
          ? `Đang có đơn/kèo tạm giữ sân (${formatTimeStr(conflictBk.start_time)} - ${formatTimeStr(conflictBk.end_time)})`
          : `Đã có lịch đặt (${formatTimeStr(conflictBk.start_time)} - ${formatTimeStr(conflictBk.end_time)})`;
    } else if (conflictMaint) {
      conflictReason = `Khóa bảo trì (${conflictMaint.reason || 'Bảo trì sân'})`;
    }

    return {
      courtId: c.court_id,
      courtName: c.court_name,
      sportId: c.sport_id,
      sportName: c.sport_name || 'Thể thao',
      facilityId: c.facility_id,
      facilityName: c.facility_name || 'Cơ sở SportLink',
      facilityAddress: c.facility_address || '',
      capacity: c.capacity || 10,
      totalPrice,
      estimatedCostPerPerson: Math.round(totalPrice / maxPlayers),
      costPerTeam: Math.round(totalPrice / 2),
      isAvailable,
      conflictReason,
    };
  });

  return {
    date,
    startTime,
    endTime,
    totalCourts: items.length,
    availableCount: items.filter((i) => i.isAvailable).length,
    courts: items,
  };
}

/**
 * Chuẩn hóa bản ghi trận đấu trả về cho Frontend (S4-01, S4-02, S4-04, S4-05, S4-07).
 */
function mapMatchRecord(row, participants = [], viewerUserId = null) {
  const maxPlayers = Number(row.maxPlayers || 2);
  const currentPlayers = Number(row.currentPlayers ?? 1);
  const slots = Math.max(0, maxPlayers - currentPlayers);
  const bookingDate = row.bookingDate
    ? formatDateStr(row.bookingDate)
    : row.matchDate
      ? getLocalDateStr(new Date(row.matchDate))
      : '';
  const startClock =
    row.startClock ||
    (row.bookingStartTime ? formatTimeStr(row.bookingStartTime) : null) ||
    (row.matchDate ? extractLocalClock(new Date(row.matchDate)) : '18:00');
  const endClock =
    row.endClock ||
    (row.bookingEndTime ? formatTimeStr(row.bookingEndTime) : null) ||
    (row.endTime ? extractLocalClock(new Date(row.endTime)) : '19:30');

  let holdRemainingSeconds = 0;
  if (
    row.bookingStatus &&
    String(row.bookingStatus).toUpperCase() === 'HOLD' &&
    row.holdExpiresAt
  ) {
    const diffMs = new Date(row.holdExpiresAt).getTime() - Date.now();
    holdRemainingSeconds = Math.max(0, Math.floor(diffMs / 1000));
  }

  const activeParticipants = participants.filter(
    (p) => String(p.joinStatus || 'JOINED').toUpperCase() !== 'LEFT'
  );
  const isHost = viewerUserId != null && Number(row.hostId) === Number(viewerUserId);
  const isJoined =
    isHost ||
    (viewerUserId != null &&
      activeParticipants.some((p) => Number(p.userId) === Number(viewerUserId)));

  const defaultTitle =
    String(row.matchType || 'FIND_PLAYER').toUpperCase() === 'FIND_OPPONENT'
      ? `Tìm đối thủ giao hữu ${row.sport || 'Thể thao'}${row.teamName ? ` — ${row.teamName}` : ''}`
      : `Tuyển thêm ${slots > 0 ? `${slots} ` : ''}người chơi ${row.sport || 'Thể thao'}`;

  return {
    id: row.id,
    title: row.title || defaultTitle,
    description: row.description || '',
    hostId: row.hostId,
    hostName: row.hostName || 'Người chơi SportLink',
    hostPhone: row.contactPhone || row.hostUserPhone || '',
    hostAvatar: row.hostAvatar || null,
    hostReputation: Number(row.hostReputation ?? 5.0),
    sportId: row.sportId,
    sport: row.sport || 'Thể thao',
    courtId: row.courtId,
    courtName: row.courtName || null,
    facilityId: row.facilityId || null,
    facilityName: row.facilityName || null,
    facilityAddress: row.facilityAddress || row.courtAddress || null,
    bookingDate,
    startClock,
    endClock,
    matchDate: toLocalWallClock(row.matchDate),
    endTime: toLocalWallClock(row.endTime),
    slots,
    maxPlayers,
    currentPlayers,
    matchType: String(row.matchType || 'FIND_PLAYER').toUpperCase(),
    teamName: row.teamName || null,
    opponentTeamName: row.opponentTeamName || null,
    level: row.level || 'Mọi trình độ',
    costSplitType: row.costSplitType || 'EQUAL',
    totalCourtCost: row.totalCourtCost != null ? Number(row.totalCourtCost) : null,
    estimatedCostPerPerson:
      row.estimatedCostPerPerson != null ? Number(row.estimatedCostPerPerson) : null,
    holdMinutes: Number(row.holdMinutes || DEFAULT_MATCH_HOLD_MINUTES),
    status: String(row.status || 'OPEN').toLowerCase(),
    cancelReason: row.cancelReason || null,
    confirmedAt: row.confirmedAt || null,
    expiredAt: row.expiredAt || null,
    createdAt: row.createdAt || null,
    bookingId: row.bookingId || null,
    bookingStatus: row.bookingStatus ? String(row.bookingStatus).toUpperCase() : null,
    holdExpiresAt: row.holdExpiresAt || null,
    holdRemainingSeconds,
    isHost,
    isJoined,
    participants: activeParticipants,
  };
}

/**
 * ============================================================================
 * [5.1.2 - S4-02] LẤY BẢNG TIN KÈO, LỌC ĐA CHIỀU VÀ TÌM KIẾM KÈO
 * ============================================================================
 */
export async function getAllMatches(filters = {}, viewerUser = null) {
  const pool = await getPool();
  await ensureMatchSchema(pool);
  await expireStaleMatchHolds(pool);

  const viewerUserId = viewerUser?.id || (hasVal(filters.viewerId) ? Number(filters.viewerId) : null);
  const req = pool.request();
  const where = ['1 = 1'];

  const rawStatus = filters.status ? String(filters.status).toUpperCase() : 'OPEN';
  const myMatchesOnly =
    String(filters.myMatches || '').toLowerCase() === 'true' || String(filters.myMatches) === '1';

  if (myMatchesOnly && viewerUserId) {
    req.input('myUid', sql.Int, Number(viewerUserId));
    where.push(`(
      m.creator_id = @myUid
      OR EXISTS (
        SELECT 1 FROM match_participants mp
        WHERE mp.match_id = m.match_id
          AND mp.user_id = @myUid
          AND ISNULL(mp.join_status, 'JOINED') <> 'LEFT'
      )
    )`);
    if (rawStatus !== 'ALL' && filters.status) {
      req.input('status', sql.VarChar(20), rawStatus);
      where.push("UPPER(ISNULL(m.status, 'OPEN')) = @status");
    }
  } else if (rawStatus !== 'ALL') {
    if (rawStatus === 'FULL') {
      where.push("UPPER(ISNULL(m.status, 'OPEN')) IN ('FULL', 'CONFIRMED')");
    } else {
      req.input('status', sql.VarChar(20), rawStatus);
      where.push("UPPER(ISNULL(m.status, 'OPEN')) = @status");
    }
  }

  if (filters.matchType && String(filters.matchType).toUpperCase() !== 'ALL') {
    req.input('matchType', sql.VarChar(20), String(filters.matchType).toUpperCase());
    where.push('UPPER(m.match_type) = @matchType');
  }

  if (hasVal(filters.sportId) && String(filters.sportId).toUpperCase() !== 'ALL') {
    req.input('sportId', sql.Int, Number(filters.sportId));
    where.push('COALESCE(m.sport_id, c.sport_id) = @sportId');
  } else if (filters.sport && String(filters.sport).toUpperCase() !== 'ALL') {
    req.input('sportName', sql.NVarChar(100), `%${String(filters.sport).trim()}%`);
    where.push('s.sport_name LIKE @sportName');
  }

  if (hasVal(filters.facilityId) && String(filters.facilityId).toUpperCase() !== 'ALL') {
    req.input('facilityId', sql.Int, Number(filters.facilityId));
    where.push('c.facility_id = @facilityId');
  }

  if (filters.level && String(filters.level).toUpperCase() !== 'ALL') {
    req.input('level', sql.NVarChar(50), String(filters.level).trim());
    where.push('m.level = @level');
  }

  if (filters.date) {
    req.input('filterDate', sql.VarChar(10), String(filters.date).slice(0, 10));
    where.push(
      'COALESCE(CONVERT(VARCHAR(10), m.booking_date, 120), CONVERT(VARCHAR(10), m.start_time, 120)) = @filterDate'
    );
  }

  if (hasVal(filters.maxCost) && Number(filters.maxCost) > 0) {
    req.input('maxCost', sql.Decimal(18, 2), Number(filters.maxCost));
    where.push('ISNULL(m.estimated_cost_per_person, 0) <= @maxCost');
  }

  const kw = String(filters.keyword || filters.search || '').trim();
  if (kw) {
    const cleanIdMatch = kw.replace(/^#?m-?/i, '');
    req.input('kw', sql.NVarChar(200), `%${kw}%`);
    req.input('kwId', sql.Int, /^\d+$/.test(cleanIdMatch) ? Number(cleanIdMatch) : -1);
    where.push(`(
      m.match_id = @kwId
      OR m.title LIKE @kw
      OR m.description LIKE @kw
      OR m.team_name LIKE @kw
      OR c.court_name LIKE @kw
      OR f.name LIKE @kw
      OR f.address LIKE @kw
      OR u.full_name LIKE @kw
      OR s.sport_name LIKE @kw
    )`);
  }

  const result = await req.query(`
    SELECT
      m.match_id AS id,
      m.title,
      m.description,
      m.creator_id AS hostId,
      u.full_name AS hostName,
      u.phone AS hostUserPhone,
      u.avatar_url AS hostAvatar,
      u.reputation_score AS hostReputation,
      m.contact_phone AS contactPhone,
      m.court_id AS courtId,
      c.court_name AS courtName,
      c.address AS courtAddress,
      COALESCE(m.facility_id, c.facility_id) AS facilityId,
      f.name AS facilityName,
      f.address AS facilityAddress,
      COALESCE(m.sport_id, c.sport_id) AS sportId,
      COALESCE(s.sport_name, N'Thể thao') AS sport,
      m.booking_date AS bookingDate,
      m.start_clock AS startClock,
      m.end_clock AS endClock,
      m.start_time AS matchDate,
      m.end_time AS endTime,
      m.max_players AS maxPlayers,
      ISNULL(m.current_players, 1) AS currentPlayers,
      m.match_type AS matchType,
      m.team_name AS teamName,
      m.opponent_team_name AS opponentTeamName,
      m.level,
      m.cost_split_type AS costSplitType,
      COALESCE(m.total_court_cost, b.total_price) AS totalCourtCost,
      m.estimated_cost_per_person AS estimatedCostPerPerson,
      m.hold_minutes AS holdMinutes,
      m.cancel_reason AS cancelReason,
      m.confirmed_at AS confirmedAt,
      m.expired_at AS expiredAt,
      m.created_at AS createdAt,
      LOWER(ISNULL(m.status, 'OPEN')) AS status,
      b.booking_id AS bookingId,
      b.status AS bookingStatus,
      b.hold_expires_at AS holdExpiresAt,
      b.start_time AS bookingStartTime,
      b.end_time AS bookingEndTime
    FROM matches m
    LEFT JOIN courts c ON m.court_id = c.court_id
    LEFT JOIN facilities f ON COALESCE(m.facility_id, c.facility_id) = f.facility_id
    LEFT JOIN sports s ON COALESCE(m.sport_id, c.sport_id) = s.sport_id
    LEFT JOIN users u ON m.creator_id = u.user_id
    OUTER APPLY (
      SELECT TOP 1 booking_id, status, hold_expires_at, total_price, start_time, end_time
      FROM bookings bk
      WHERE bk.match_id = m.match_id
      ORDER BY bk.booking_id DESC
    ) b
    WHERE ${where.join(' AND ')}
    ORDER BY
      CASE WHEN UPPER(ISNULL(m.status, 'OPEN')) = 'OPEN' THEN 0
           WHEN UPPER(ISNULL(m.status, 'OPEN')) IN ('FULL', 'CONFIRMED') THEN 1
           ELSE 2 END ASC,
      m.start_time ASC,
      m.match_id DESC
  `);

  const rows = result.recordset;
  if (rows.length === 0) return [];

  const matchIds = rows.map((r) => r.id);
  const partRes = await pool.request().query(`
    SELECT mp.participant_id AS participantId,
           mp.match_id AS matchId,
           mp.user_id AS userId,
           u.full_name AS fullName,
           u.avatar_url AS avatarUrl,
           u.reputation_score AS reputationScore,
           mp.team_side AS teamSide,
           mp.role,
           ISNULL(mp.slots_count, 1) AS slotsCount,
           ISNULL(mp.join_status, 'JOINED') AS joinStatus,
           mp.join_note AS joinNote,
           mp.payment_status AS paymentStatus,
           mp.amount_to_pay AS amountToPay,
           mp.joined_at AS joinedAt
    FROM match_participants mp
    LEFT JOIN users u ON mp.user_id = u.user_id
    WHERE mp.match_id IN (${matchIds.join(',')})
    ORDER BY mp.participant_id ASC
  `);

  const partMap = new Map();
  for (const p of partRes.recordset) {
    if (!partMap.has(p.matchId)) partMap.set(p.matchId, []);
    partMap.get(p.matchId).push(p);
  }

  return rows.map((row) => mapMatchRecord(row, partMap.get(row.id) || [], viewerUserId));
}

/**
 * Lấy thông tin chi tiết một trận đấu theo ID kèm danh sách người tham gia & thông tin giữ sân.
 */
export async function getMatchById(matchId, viewerUser = null) {
  const cleanId = Number(matchId);
  if (!cleanId || Number.isNaN(cleanId)) return null;

  const pool = await getPool();
  await ensureMatchSchema(pool);
  await expireStaleMatchHolds(pool, { matchId: cleanId });

  const result = await pool
    .request()
    .input('id', sql.Int, cleanId)
    .query(`
      SELECT
        m.match_id AS id,
        m.title,
        m.description,
        m.creator_id AS hostId,
        u.full_name AS hostName,
        u.phone AS hostUserPhone,
        u.avatar_url AS hostAvatar,
        u.reputation_score AS hostReputation,
        m.contact_phone AS contactPhone,
        m.court_id AS courtId,
        c.court_name AS courtName,
        c.address AS courtAddress,
        COALESCE(m.facility_id, c.facility_id) AS facilityId,
        f.name AS facilityName,
        f.address AS facilityAddress,
        COALESCE(m.sport_id, c.sport_id) AS sportId,
        COALESCE(s.sport_name, N'Thể thao') AS sport,
        m.booking_date AS bookingDate,
        m.start_clock AS startClock,
        m.end_clock AS endClock,
        m.start_time AS matchDate,
        m.end_time AS endTime,
        m.max_players AS maxPlayers,
        ISNULL(m.current_players, 1) AS currentPlayers,
        m.match_type AS matchType,
        m.team_name AS teamName,
        m.opponent_team_name AS opponentTeamName,
        m.level,
        m.cost_split_type AS costSplitType,
        COALESCE(m.total_court_cost, b.total_price) AS totalCourtCost,
        m.estimated_cost_per_person AS estimatedCostPerPerson,
        m.hold_minutes AS holdMinutes,
        m.cancel_reason AS cancelReason,
        m.confirmed_at AS confirmedAt,
        m.expired_at AS expiredAt,
        m.created_at AS createdAt,
        LOWER(ISNULL(m.status, 'OPEN')) AS status,
        b.booking_id AS bookingId,
        b.status AS bookingStatus,
        b.hold_expires_at AS holdExpiresAt,
        b.start_time AS bookingStartTime,
        b.end_time AS bookingEndTime
      FROM matches m
      LEFT JOIN courts c ON m.court_id = c.court_id
      LEFT JOIN facilities f ON COALESCE(m.facility_id, c.facility_id) = f.facility_id
      LEFT JOIN sports s ON COALESCE(m.sport_id, c.sport_id) = s.sport_id
      LEFT JOIN users u ON m.creator_id = u.user_id
      OUTER APPLY (
        SELECT TOP 1 booking_id, status, hold_expires_at, total_price, start_time, end_time
        FROM bookings bk
        WHERE bk.match_id = m.match_id
        ORDER BY bk.booking_id DESC
      ) b
      WHERE m.match_id = @id
    `);

  const row = result.recordset[0];
  if (!row) return null;

  const partRes = await pool
    .request()
    .input('mid', sql.Int, cleanId)
    .query(`
      SELECT mp.participant_id AS participantId,
             mp.match_id AS matchId,
             mp.user_id AS userId,
             u.full_name AS fullName,
             u.phone,
             u.avatar_url AS avatarUrl,
             u.reputation_score AS reputationScore,
             mp.team_side AS teamSide,
             mp.role,
             ISNULL(mp.slots_count, 1) AS slotsCount,
             ISNULL(mp.join_status, 'JOINED') AS joinStatus,
             mp.join_note AS joinNote,
             mp.payment_status AS paymentStatus,
             mp.amount_to_pay AS amountToPay,
             mp.joined_at AS joinedAt
      FROM match_participants mp
      LEFT JOIN users u ON mp.user_id = u.user_id
      WHERE mp.match_id = @mid
      ORDER BY mp.participant_id ASC
    `);

  return mapMatchRecord(row, partRes.recordset, viewerUser?.id || null);
}

/**
 * ============================================================================
 * [5.1.1 - S4-01 & 5.2.1/5.2.2 - S4-04] TẠO KÈO MỚI (THIẾU NGƯỜI / TÌM ĐỐI THỦ)
 * KÈM KIỂM TRA SÂN TRỐNG TỰ ĐỘNG & KHÓA GIỮ SÂN (HOLD) TRANSACTION LOCK
 * ============================================================================
 */
export async function createMatch(data) {
  const {
    hostId,
    courtId = null,
    facilityId = null,
    sportId = null,
    sport = null,
    title = null,
    description = null,
    bookingDate: rawBookingDate = null,
    startClock: rawStartClock = null,
    endClock: rawEndClock = null,
    matchDate = null,
    startTime = null,
    endTime = null,
    slots = null,
    maxPlayers: rawMaxPlayers = null,
    initialPlayers: rawInitialPlayers = null,
    matchType = 'FIND_PLAYER',
    teamName = null,
    level = 'Mọi trình độ',
    costSplitType = 'EQUAL',
    estimatedCostPerPerson = null,
    contactPhone = null,
    holdMinutes: rawHoldMinutes = null,
    holdSeconds: rawHoldSeconds = null,
    autoHoldCourt = true,
  } = data;

  if (!hasVal(hostId)) {
    throw new AppError('Vui lòng đăng nhập để tạo kèo đấu.', 401);
  }

  const pool = await getPool();
  await ensureMatchSchema(pool);

  // 1. Xác định sport_id hợp lệ (xử lý an toàn cả khi sport_id = 0)
  let resolvedSportId = hasVal(sportId) ? Number(sportId) : null;
  let resolvedSportName = sport ? String(sport).trim() : '';

  if (resolvedSportId === null && hasVal(courtId)) {
    const courtRes = await pool
      .request()
      .input('courtId', sql.Int, Number(courtId))
      .query(`
        SELECT c.sport_id, s.sport_name
        FROM courts c
        LEFT JOIN sports s ON c.sport_id = s.sport_id
        WHERE c.court_id = @courtId
      `);
    if (courtRes.recordset[0]) {
      resolvedSportId = Number(courtRes.recordset[0].sport_id);
      if (!resolvedSportName) {
        resolvedSportName = courtRes.recordset[0].sport_name || '';
      }
    }
  }

  if (resolvedSportId === null && resolvedSportName) {
    const sportRes = await pool
      .request()
      .input('sportName', sql.NVarChar(100), `%${resolvedSportName}%`)
      .query('SELECT TOP 1 sport_id, sport_name FROM sports WHERE sport_name LIKE @sportName');
    if (sportRes.recordset[0]) {
      resolvedSportId = Number(sportRes.recordset[0].sport_id);
      resolvedSportName = sportRes.recordset[0].sport_name;
    }
  }

  if (resolvedSportId === null) {
    const anySportRes = await pool
      .request()
      .query("SELECT TOP 1 sport_id, sport_name FROM sports WHERE UPPER(ISNULL(status, 'ACTIVE')) = 'ACTIVE' ORDER BY sport_id ASC");
    if (anySportRes.recordset[0]) {
      resolvedSportId = Number(anySportRes.recordset[0].sport_id);
      if (!resolvedSportName) {
        resolvedSportName = anySportRes.recordset[0].sport_name || 'Thể thao';
      }
    }
  } else if (!resolvedSportName) {
    const spNameRes = await pool
      .request()
      .input('sid', sql.Int, resolvedSportId)
      .query('SELECT sport_name FROM sports WHERE sport_id = @sid');
    resolvedSportName = spNameRes.recordset[0]?.sport_name || 'Thể thao';
  }

  if (resolvedSportId === null || Number.isNaN(resolvedSportId)) {
    throw new AppError('Không tìm thấy môn thể thao hợp lệ để tạo trận đấu.', 400);
  }

  // 2. Chuẩn hóa loại kèo (S4-01: FIND_PLAYER Thiếu người / FIND_OPPONENT Tìm đối thủ)
  const cleanMatchType = ['FIND_OPPONENT', 'FIND_PLAYER'].includes(String(matchType).toUpperCase())
    ? String(matchType).toUpperCase()
    : 'FIND_PLAYER';

  let totalSlots;
  let initialPlayers;

  if (cleanMatchType === 'FIND_OPPONENT') {
    totalSlots = hasVal(rawMaxPlayers) ? Math.max(2, Number(rawMaxPlayers)) : 2;
    initialPlayers = hasVal(rawInitialPlayers)
      ? Math.max(1, Math.min(totalSlots - 1, Number(rawInitialPlayers)))
      : totalSlots === 2
        ? 1
        : Math.max(1, Math.floor(totalSlots / 2));
  } else {
    if (hasVal(rawMaxPlayers)) {
      totalSlots = Math.max(2, Number(rawMaxPlayers));
      initialPlayers = hasVal(rawInitialPlayers)
        ? Math.max(1, Math.min(totalSlots - 1, Number(rawInitialPlayers)))
        : hasVal(slots)
          ? Math.max(1, totalSlots - Number(slots))
          : 1;
    } else if (hasVal(slots)) {
      initialPlayers = hasVal(rawInitialPlayers) ? Math.max(1, Number(rawInitialPlayers)) : 1;
      totalSlots = Math.max(2, initialPlayers + Number(slots));
    } else {
      totalSlots = 4;
      initialPlayers = 1;
    }
  }

  if (initialPlayers >= totalSlots) {
    throw new AppError('Số lượng người hiện có phải nhỏ hơn tổng số người của kèo để tuyển thêm.', 400);
  }

  // 3. Chuẩn hóa ngày và khung giờ thi đấu
  const hasExplicitClock = Boolean(rawBookingDate || rawStartClock || rawEndClock);
  let cleanDate;
  let cleanStartClock;
  let cleanEndClock;
  let startDt;
  let endDt;

  if (hasExplicitClock) {
    cleanDate = String(rawBookingDate || matchDate || getLocalDateStr()).slice(0, 10);
    cleanStartClock = formatTimeStr(rawStartClock || startTime || '18:00');
    cleanEndClock = formatTimeStr(rawEndClock || endTime || '19:30');

    const sMin = timeToMinutes(cleanStartClock);
    const eMin = timeToMinutes(cleanEndClock);
    if (eMin <= sMin) {
      throw new AppError('Giờ kết thúc kèo đấu phải lớn hơn giờ bắt đầu.', 400);
    }
    if (sMin < 6 * 60 || eMin > 23 * 60) {
      throw new AppError('Khung giờ thi đấu phải nằm trong giờ hoạt động sân (06:00 – 23:00).', 400);
    }

    startDt = new Date(`${cleanDate}T${cleanStartClock}:00`);
    endDt = new Date(`${cleanDate}T${cleanEndClock}:00`);
    if (startDt.getTime() < Date.now() - 60 * 1000) {
      throw new AppError('Không thể tạo kèo đấu cho khung giờ đã qua trong quá khứ.', 400);
    }
  } else {
    startDt = startTime ? new Date(startTime) : matchDate ? new Date(matchDate) : new Date(Date.now() + 3600 * 1000);
    endDt = endTime ? new Date(endTime) : new Date(startDt.getTime() + 60 * 60 * 1000);
    if (endDt <= startDt) {
      endDt = new Date(startDt.getTime() + 60 * 60 * 1000);
    }
    cleanDate = getLocalDateStr(startDt);
    cleanStartClock = extractLocalClock(startDt);
    const rawEnd = extractLocalClock(endDt);
    cleanEndClock =
      timeToMinutes(rawEnd) > timeToMinutes(cleanStartClock) ? rawEnd : '23:59';
  }

  const kickoffCutoffMinutes = Math.floor((startDt.getTime() - 15 * 60 * 1000 - Date.now()) / 60000);
  const useBeforeKickoff = !hasVal(rawHoldMinutes) || Number(rawHoldMinutes) === 0;
  const holdMinutes = useBeforeKickoff
    ? Math.max(15, kickoffCutoffMinutes >= 5 ? kickoffCutoffMinutes : DEFAULT_MATCH_HOLD_MINUTES)
    : Math.max(1, Math.min(10080, Number(rawHoldMinutes)));

  const cleanCostSplit = ['EQUAL', '50_50', '70_30', 'HOST_FREE'].includes(
    String(costSplitType || 'EQUAL').toUpperCase()
  )
    ? String(costSplitType || 'EQUAL').toUpperCase()
    : 'EQUAL';

  const hostUserRes = await pool
    .request()
    .input('uid', sql.Int, Number(hostId))
    .query('SELECT full_name, phone FROM users WHERE user_id = @uid');
  const hostUser = hostUserRes.recordset[0] || {};
  const finalContactPhone = (contactPhone || hostUser.phone || '').trim() || null;

  let createdMatchId = null;
  let heldBookingId = null;
  let heldCourtName = null;

  const hasCourtToHold = hasVal(courtId) && autoHoldCourt !== false;

  // ==========================================================================
  // 4. [S4-04] TỰ ĐỘNG KIỂM TRA SÂN TRỐNG & KHÓA GIỮ SÂN (HOLD) TRONG TRANSACTION
  // ==========================================================================
  if (hasCourtToHold) {
    const targetCourtId = Number(courtId);
    await expireStaleMatchHolds(pool, { courtId: targetCourtId, bookingDate: cleanDate });

    await withCourtLock(targetCourtId, async () => {
      const transaction = new sql.Transaction(pool);
      await transaction.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);

      try {
        const courtRes = await new sql.Request(transaction)
          .input('courtId', sql.Int, targetCourtId)
          .query(`
            SELECT c.court_id, c.court_name, c.status, c.owner_id, c.facility_id,
                   f.name AS facility_name, f.status AS facility_status
            FROM courts c WITH (UPDLOCK, HOLDLOCK)
            LEFT JOIN facilities f ON c.facility_id = f.facility_id
            WHERE c.court_id = @courtId
          `);

        const court = courtRes.recordset[0];
        if (!court) {
          throw new AppError('Không tìm thấy sân thể thao được chọn.', 404);
        }
        if (String(court.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
          throw new AppError(
            `Sân "${court.court_name}" hiện đang bảo trì hoặc tạm ngừng nhận lịch. Vui lòng chọn sân khác.`,
            400
          );
        }
        if (court.facility_status && String(court.facility_status).toUpperCase() !== 'ACTIVE') {
          throw new AppError(
            `Cơ sở "${court.facility_name}" hiện đang tạm đóng. Vui lòng chọn cơ sở khác.`,
            400
          );
        }

        // Kiểm tra xung đột lịch đặt sân với khóa UPDLOCK, HOLDLOCK
        const conflictRes = await new sql.Request(transaction)
          .input('courtId', sql.Int, targetCourtId)
          .input('bookingDate', sql.VarChar(10), cleanDate)
          .input('startTime', sql.VarChar(8), `${cleanStartClock}:00`)
          .input('endTime', sql.VarChar(8), `${cleanEndClock}:00`)
          .query(`
            SELECT booking_id, match_id, start_time, end_time, status
            FROM bookings WITH (UPDLOCK, HOLDLOCK)
            WHERE court_id = @courtId
              AND booking_date = @bookingDate
              AND ${BLOCKING_BOOKING_CONDITION}
              AND start_time < CAST(@endTime AS TIME)
              AND end_time > CAST(@startTime AS TIME)
          `);

        if (conflictRes.recordset.length > 0) {
          const c = conflictRes.recordset[0];
          throw new AppError(
            `Sân "${court.court_name}" đã bận hoặc đang được giữ chỗ trong khung giờ ${formatTimeStr(
              c.start_time
            )} - ${formatTimeStr(c.end_time)} ngày ${cleanDate}. Vui lòng chọn sân hoặc khung giờ khác!`,
            409
          );
        }

        // Kiểm tra xung đột lịch bảo trì sân
        const maintRes = await new sql.Request(transaction)
          .input('courtId', sql.Int, targetCourtId)
          .input('startDt', sql.VarChar(25), `${cleanDate}T${cleanStartClock}:00`)
          .input('endDt', sql.VarChar(25), `${cleanDate}T${cleanEndClock}:00`)
          .query(`
            SELECT maintenance_id, reason
            FROM court_maintenances
            WHERE court_id = @courtId
              AND start_time < @endDt
              AND end_time > @startDt
          `);

        if (maintRes.recordset.length > 0) {
          throw new AppError(
            `Sân "${court.court_name}" có lịch bảo trì trong khung giờ này (${
              maintRes.recordset[0].reason || 'Bảo trì định kỳ'
            }).`,
            409
          );
        }

        // Tính tiền sân tự động theo bảng giá động (TC01)
        const pricesRes = await new sql.Request(transaction)
          .input('courtId', sql.Int, targetCourtId)
          .query('SELECT day_type, start_time, end_time, price FROM court_prices WHERE court_id = @courtId');

        let totalCourtCost = 0;
        const sMin = timeToMinutes(cleanStartClock);
        const eMin = timeToMinutes(cleanEndClock);
        if (sMin >= 6 * 60 && eMin <= 23 * 60 && eMin > sMin) {
          const rules =
            pricesRes.recordset.length > 0
              ? pricesRes.recordset
              : [
                  {
                    day_type: 'WEEKDAY',
                    start_time: '06:00',
                    end_time: '23:00',
                    price: 200000,
                  },
                ];
          totalCourtCost = calculateDynamicPrice(
            rules,
            cleanDate,
            cleanStartClock,
            cleanEndClock,
            isVietnameseHoliday(cleanDate)
          );
        } else {
          const hours = Math.max(0.5, (endDt.getTime() - startDt.getTime()) / 3600000);
          totalCourtCost = Math.round(hours * 200000);
        }

        const autoEstimatedCost =
          estimatedCostPerPerson != null && estimatedCostPerPerson !== ''
            ? Number(estimatedCostPerPerson)
            : cleanCostSplit === 'HOST_FREE'
              ? 0
              : cleanCostSplit === '50_50' && cleanMatchType === 'FIND_OPPONENT'
                ? Math.round(totalCourtCost / 2)
                : Math.round(totalCourtCost / totalSlots);

        const defaultTitle =
          title && String(title).trim()
            ? String(title).trim()
            : cleanMatchType === 'FIND_OPPONENT'
              ? `Tìm đối thủ ${resolvedSportName}${teamName ? ` — ${String(teamName).trim()}` : ''} (${cleanStartClock})`
              : `Tuyển thêm ${totalSlots - initialPlayers} người chơi ${resolvedSportName} (${cleanStartClock})`;

        // Tạo bản ghi Kèo đấu (matches)
        const matchIns = await new sql.Request(transaction)
          .input('creatorId', sql.Int, Number(hostId))
          .input('sportId', sql.Int, resolvedSportId)
          .input('courtId', sql.Int, targetCourtId)
          .input('facilityId', sql.Int, hasVal(court.facility_id) ? Number(court.facility_id) : (hasVal(facilityId) ? Number(facilityId) : null))
          .input('matchType', sql.VarChar(20), cleanMatchType)
          .input('title', sql.NVarChar(200), defaultTitle)
          .input('description', sql.NVarChar(1000), description ? String(description).trim() : null)
          .input('bookingDate', sql.Date, cleanDate)
          .input('startClock', sql.VarChar(8), cleanStartClock)
          .input('endClock', sql.VarChar(8), cleanEndClock)
          .input('startTime', sql.DateTime, startDt)
          .input('endTime', sql.DateTime, endDt)
          .input('maxPlayers', sql.Int, totalSlots)
          .input('currentPlayers', sql.Int, initialPlayers)
          .input('totalCourtCost', sql.Decimal(18, 2), totalCourtCost)
          .input('estimatedCost', sql.Decimal(18, 2), autoEstimatedCost)
          .input('costSplitType', sql.VarChar(30), cleanCostSplit)
          .input('level', sql.NVarChar(50), level ? String(level).trim() : 'Mọi trình độ')
          .input('contactPhone', sql.VarChar(20), finalContactPhone)
          .input('teamName', sql.NVarChar(120), teamName ? String(teamName).trim() : null)
          .input('holdMinutes', sql.Int, holdMinutes)
          .query(`
            INSERT INTO matches (
              creator_id, sport_id, court_id, facility_id, match_type, title, description,
              booking_date, start_clock, end_clock, start_time, end_time,
              max_players, current_players, total_court_cost, estimated_cost_per_person,
              cost_split_type, level, contact_phone, team_name, hold_minutes,
              status, created_at, updated_at
            )
            OUTPUT INSERTED.match_id
            VALUES (
              @creatorId, @sportId, @courtId, @facilityId, @matchType, @title, @description,
              @bookingDate, @startClock, @endClock, @startTime, @endTime,
              @maxPlayers, @currentPlayers, @totalCourtCost, @estimatedCost,
              @costSplitType, @level, @contactPhone, @teamName, @holdMinutes,
              'OPEN', GETDATE(), GETDATE()
            )
          `);

        createdMatchId = matchIns.recordset[0].match_id;
        heldCourtName = court.court_name;

        // Thêm Chủ kèo vào match_participants
        await new sql.Request(transaction)
          .input('matchId', sql.Int, createdMatchId)
          .input('userId', sql.Int, Number(hostId))
          .input('slotsCount', sql.Int, initialPlayers)
          .input('amountToPay', sql.Decimal(18, 2), autoEstimatedCost)
          .input(
            'joinNote',
            sql.NVarChar(300),
            cleanMatchType === 'FIND_OPPONENT'
              ? `Đội chủ kèo${teamName ? `: ${String(teamName).trim()}` : ''}`
              : initialPlayers > 1
                ? `Chủ kèo (nhóm ${initialPlayers} người)`
                : 'Chủ kèo'
          )
          .query(`
            INSERT INTO match_participants (
              match_id, user_id, team_side, role, slots_count, join_status, join_note,
              payment_status, amount_to_pay, joined_at
            )
            VALUES (
              @matchId, @userId, 'TEAM_A', 'HOST', @slotsCount, 'JOINED', @joinNote,
              'PENDING', @amountToPay, GETDATE()
            )
          `);

        // Tính hạn giữ sân (hold_expires_at): mặc định tới trước giờ đá 15 phút (thực tế)
        const kickoffCutoffSec = Math.floor((startDt.getTime() - 15 * 60 * 1000 - Date.now()) / 1000);
        const holdDurationSec = hasVal(rawHoldSeconds)
          ? Math.max(1, Number(rawHoldSeconds))
          : useBeforeKickoff
            ? kickoffCutoffSec >= 300
              ? kickoffCutoffSec
              : 15 * 60
            : holdMinutes * 60;

        const bookingIns = await new sql.Request(transaction)
          .input('courtId', sql.Int, targetCourtId)
          .input('userId', sql.Int, Number(hostId))
          .input('matchId', sql.Int, createdMatchId)
          .input('bookingDate', sql.VarChar(10), cleanDate)
          .input('startTime', sql.VarChar(8), `${cleanStartClock}:00`)
          .input('endTime', sql.VarChar(8), `${cleanEndClock}:00`)
          .input('totalPrice', sql.Decimal(18, 2), totalCourtCost)
          .input('holdSec', sql.Int, holdDurationSec)
          .query(`
            INSERT INTO bookings (
              court_id, user_id, match_id, booking_date, start_time, end_time,
              total_price, deposit_amount, status, payment_status,
              hold_expires_at, created_at, updated_at
            )
            OUTPUT INSERTED.booking_id
            VALUES (
              @courtId, @userId, @matchId, @bookingDate, @startTime, @endTime,
              @totalPrice, 0, 'HOLD', 'UNPAID',
              DATEADD(SECOND, @holdSec, GETDATE()), GETDATE(), GETDATE()
            )
          `);

        heldBookingId = bookingIns.recordset[0].booking_id;
        await transaction.commit();
      } catch (err) {
        try {
          await transaction.rollback();
        } catch {
          // ignore
        }
        throw err;
      }
    });
  } else {
    // Trường hợp tạo kèo tự do chưa chốt sân cụ thể (courtId = null)
    const autoEstimatedCost =
      estimatedCostPerPerson != null && estimatedCostPerPerson !== ''
        ? Number(estimatedCostPerPerson)
        : null;
    const defaultTitle =
      title && String(title).trim()
        ? String(title).trim()
        : cleanMatchType === 'FIND_OPPONENT'
          ? `Tìm đối thủ ${resolvedSportName}${teamName ? ` — ${String(teamName).trim()}` : ''}`
          : `Tuyển thêm ${totalSlots - initialPlayers} người chơi ${resolvedSportName}`;

    const result = await pool
      .request()
      .input('creatorId', sql.Int, Number(hostId))
      .input('sportId', sql.Int, resolvedSportId)
      .input('courtId', sql.Int, hasVal(courtId) ? Number(courtId) : null)
      .input('facilityId', sql.Int, hasVal(facilityId) ? Number(facilityId) : null)
      .input('matchType', sql.VarChar(20), cleanMatchType)
      .input('title', sql.NVarChar(200), defaultTitle)
      .input('description', sql.NVarChar(1000), description ? String(description).trim() : null)
      .input('bookingDate', sql.Date, cleanDate)
      .input('startClock', sql.VarChar(8), cleanStartClock)
      .input('endClock', sql.VarChar(8), cleanEndClock)
      .input('startTime', sql.DateTime, startDt)
      .input('endTime', sql.DateTime, endDt)
      .input('maxPlayers', sql.Int, totalSlots)
      .input('currentPlayers', sql.Int, initialPlayers)
      .input('estimatedCost', sql.Decimal(18, 2), autoEstimatedCost)
      .input('costSplitType', sql.VarChar(30), cleanCostSplit)
      .input('level', sql.NVarChar(50), level ? String(level).trim() : 'Mọi trình độ')
      .input('contactPhone', sql.VarChar(20), finalContactPhone)
      .input('teamName', sql.NVarChar(120), teamName ? String(teamName).trim() : null)
      .input('holdMinutes', sql.Int, holdMinutes)
      .query(`
        INSERT INTO matches (
          creator_id, sport_id, court_id, facility_id, match_type, title, description,
          booking_date, start_clock, end_clock, start_time, end_time,
          max_players, current_players, estimated_cost_per_person,
          cost_split_type, level, contact_phone, team_name, hold_minutes,
          status, created_at, updated_at
        )
        OUTPUT INSERTED.match_id
        VALUES (
          @creatorId, @sportId, @courtId, @facilityId, @matchType, @title, @description,
          @bookingDate, @startClock, @endClock, @startTime, @endTime,
          @maxPlayers, @currentPlayers, @estimatedCost,
          @costSplitType, @level, @contactPhone, @teamName, @holdMinutes,
          'OPEN', GETDATE(), GETDATE()
        )
      `);

    createdMatchId = result.recordset[0].match_id;

    await pool
      .request()
      .input('matchId', sql.Int, createdMatchId)
      .input('userId', sql.Int, Number(hostId))
      .input('slotsCount', sql.Int, initialPlayers)
      .input('amountToPay', sql.Decimal(18, 2), autoEstimatedCost)
      .query(`
        INSERT INTO match_participants (
          match_id, user_id, team_side, role, slots_count, join_status,
          payment_status, amount_to_pay, joined_at
        )
        VALUES (
          @matchId, @userId, 'TEAM_A', 'HOST', @slotsCount, 'JOINED',
          'PENDING', @amountToPay, GETDATE()
        )
      `);
  }

  // Thông báo cho Chủ kèo
  await createNotificationSafe(pool, {
    userId: Number(hostId),
    type: 'MATCH',
    link: `/matches?matchId=${createdMatchId}`,
    title: `Tạo kèo đấu #M-${createdMatchId} thành công`,
    content: heldBookingId
      ? `Kèo ${resolvedSportName} (${
          cleanMatchType === 'FIND_OPPONENT' ? 'Tìm đối thủ' : 'Tuyển thêm người'
        }) đã được mở và tự động giữ sân "${heldCourtName}" (Đơn #SPL-${heldBookingId}, khung ${cleanStartClock}-${cleanEndClock} ngày ${cleanDate}). Khi kèo đủ người, sân sẽ tự động được xác nhận!`
      : `Kèo đấu (${resolvedSportName}) đã được mở trên bảng tin Cáp kèo. Hệ thống sẽ báo ngay khi có người tham gia!`,
  });

  // Thông báo cho Chủ sân / Nhân viên khi có kèo tạm giữ sân
  if (heldBookingId && hasVal(courtId)) {
    const mgmtIds = await getCourtManagementRecipientIds(pool, Number(courtId), Number(hostId));
    if (mgmtIds.length > 0) {
      await createNotificationsForUsers(pool, mgmtIds, {
        type: 'BOOKING',
        link: `/owner/bookings?bookingId=${heldBookingId}&date=${cleanDate}`,
        title: `⏳ Kèo #M-${createdMatchId} đang tạm giữ sân (${heldCourtName})`,
        content: `${
          hostUser.full_name || 'Người chơi'
        } vừa tạo kèo #M-${createdMatchId} và giữ chỗ sân "${heldCourtName}" khung ${cleanStartClock} - ${cleanEndClock} ngày ${cleanDate} (Đơn #SPL-${heldBookingId}).`,
      });
    }
  }

  return getMatchById(createdMatchId, { id: Number(hostId) });
}

/**
 * ============================================================================
 * [5.2.3 - S4-05 / TC03] NGƯỜI CHƠI THAM GIA KÈO / NHẬN KÈO ĐỐI THỦ
 * Khi đủ số lượng: Tự động chuyển trạng thái kèo -> 'FULL',
 * Tự động nâng cấp đơn giữ sân 'HOLD' -> 'CONFIRMED' và bắn thông báo đa bên!
 * ============================================================================
 */
export async function joinMatch(matchId, userId, options = {}) {
  const cleanMatchId = Number(matchId);
  const cleanUserId = Number(userId);
  if (!cleanMatchId || Number.isNaN(cleanMatchId)) {
    throw new AppError('Mã trận đấu không hợp lệ.', 400);
  }

  const pool = await getPool();
  await ensureMatchSchema(pool);

  // Kiểm tra và giải phóng trước nếu kèo đã quá hạn giữ chỗ
  await expireStaleMatchHolds(pool, { matchId: cleanMatchId });

  let joinOutcome = null;

  await withMatchLock(cleanMatchId, async () => {
    const transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);

    try {
      const matchRes = await new sql.Request(transaction)
        .input('matchId', sql.Int, cleanMatchId)
        .query(`
          SELECT m.*, s.sport_name, c.court_name, c.owner_id AS court_owner_id
          FROM matches m WITH (UPDLOCK, HOLDLOCK)
          LEFT JOIN sports s ON m.sport_id = s.sport_id
          LEFT JOIN courts c ON m.court_id = c.court_id
          WHERE m.match_id = @matchId
        `);

      const match = matchRes.recordset[0];
      if (!match) {
        throw new AppError('Không tìm thấy trận đấu.', 404);
      }

      const curStatus = String(match.status || 'OPEN').toUpperCase();
      if (curStatus === 'EXPIRED') {
        throw new AppError('Kèo đấu này đã hết thời gian giữ sân và tự động đóng.', 400);
      }
      if (curStatus === 'CANCELLED') {
        throw new AppError('Kèo đấu này đã bị hủy bởi chủ kèo.', 400);
      }
      if (curStatus === 'FULL' || curStatus === 'CONFIRMED') {
        throw new AppError('Trận đấu đã đủ số lượng người chơi.', 409);
      }
      if (curStatus !== 'OPEN') {
        throw new AppError('Trận đấu này không còn mở nhận người chơi.', 400);
      }

      // Không cho tham gia kèo đã qua giờ bắt đầu
      const minutesToStart = minutesUntilMatchStart(match);
      if (minutesToStart != null && minutesToStart <= 0) {
        throw new AppError('Kèo đấu đã qua giờ bắt đầu, bạn không thể tham gia.', 400);
      }

      const existingRes = await new sql.Request(transaction)
        .input('matchId', sql.Int, cleanMatchId)
        .input('userId', sql.Int, cleanUserId)
        .query(`
          SELECT participant_id, join_status
          FROM match_participants WITH (UPDLOCK, HOLDLOCK)
          WHERE match_id = @matchId AND user_id = @userId
        `);

      const activeExisting = existingRes.recordset.find(
        (r) => String(r.join_status || 'JOINED').toUpperCase() !== 'LEFT'
      );
      if (activeExisting) {
        throw new AppError('Bạn đã tham gia trận đấu này rồi.', 409);
      }

      const currentCount = Number(match.current_players || 1);
      const maxPlayers = Number(match.max_players || 2);
      const remainingSlots = maxPlayers - currentCount;

      if (remainingSlots <= 0) {
        throw new AppError('Trận đấu đã đủ số lượng người chơi.', 409);
      }

      // Kiểm tra trùng khung giờ với kèo khác mà người chơi đã tham gia (OPEN/FULL/CONFIRMED)
      const matchDateStr = formatDateStr(match.booking_date || match.start_time);
      const matchStartClock = match.start_clock || extractLocalClock(new Date(match.start_time));
      const matchEndClock = match.end_clock || extractLocalClock(new Date(match.end_time));
      const overlapMatchRes = await new sql.Request(transaction)
        .input('uid', sql.Int, cleanUserId)
        .input('mid', sql.Int, cleanMatchId)
        .input('mDate', sql.VarChar(10), matchDateStr)
        .input('sClock', sql.VarChar(8), matchStartClock)
        .input('eClock', sql.VarChar(8), matchEndClock)
        .query(`
          SELECT TOP 1 m2.match_id, m2.title, m2.start_clock, m2.end_clock
          FROM matches m2
          WHERE m2.match_id <> @mid
            AND UPPER(ISNULL(m2.status, 'OPEN')) IN ('OPEN', 'FULL', 'CONFIRMED')
            AND COALESCE(CONVERT(VARCHAR(10), m2.booking_date, 120), CONVERT(VARCHAR(10), m2.start_time, 120)) = @mDate
            AND ISNULL(m2.start_clock, CONVERT(VARCHAR(5), m2.start_time, 108)) < @eClock
            AND ISNULL(m2.end_clock, CONVERT(VARCHAR(5), m2.end_time, 108)) > @sClock
            AND (
              m2.creator_id = @uid
              OR EXISTS (
                SELECT 1 FROM match_participants mp2
                WHERE mp2.match_id = m2.match_id
                  AND mp2.user_id = @uid
                  AND ISNULL(mp2.join_status, 'JOINED') <> 'LEFT'
              )
            )
        `);

      if (overlapMatchRes.recordset.length > 0) {
        const conflict = overlapMatchRes.recordset[0];
        throw new AppError(
          `Bạn đã tham gia kèo #M-${conflict.match_id} (${conflict.start_clock || ''}-${conflict.end_clock || ''}) bị trùng khung giờ trong ngày ${matchDateStr}.`,
          409
        );
      }

      const isFindOpponent = String(match.match_type || '').toUpperCase() === 'FIND_OPPONENT';
      const slotsToJoin = isFindOpponent
        ? hasVal(options.slotsCount)
          ? Math.min(remainingSlots, Math.max(1, Number(options.slotsCount)))
          : remainingSlots
        : hasVal(options.slotsCount)
          ? Math.max(1, Number(options.slotsCount))
          : 1;

      if (slotsToJoin > remainingSlots) {
        throw new AppError(
          `Kèo chỉ còn ${remainingSlots} chỗ trống, không đủ cho ${slotsToJoin} người.`,
          409
        );
      }

      const teamSide =
        options.teamSide && ['TEAM_A', 'TEAM_B'].includes(String(options.teamSide).toUpperCase())
          ? String(options.teamSide).toUpperCase()
          : 'TEAM_B';

      const opponentName = options.opponentTeamName || options.teamName
        ? String(options.opponentTeamName || options.teamName).trim()
        : null;

      const joinNote = options.note
        ? String(options.note).trim()
        : isFindOpponent
          ? `Đội đối thủ nhận kèo${opponentName ? `: ${opponentName}` : ''}`
          : slotsToJoin > 1
            ? `Đăng ký ${slotsToJoin} suất`
            : null;

      // Giá 50_50 của kèo tìm đối thủ là giá cho cả đội, các trường hợp khác là giá 1 người.
      const isTeamPrice =
        isFindOpponent && String(match.cost_split_type || '').toUpperCase() === '50_50';
      const amountToPay =
        match.estimated_cost_per_person != null
          ? Number(match.estimated_cost_per_person) * (isTeamPrice ? 1 : slotsToJoin)
          : null;

      let participantRecord;
      const leftExisting = existingRes.recordset[0];
      if (leftExisting) {
        const updPart = await new sql.Request(transaction)
          .input('pid', sql.Int, leftExisting.participant_id)
          .input('teamSide', sql.VarChar(20), teamSide)
          .input('role', sql.VarChar(20), isFindOpponent ? 'OPPONENT_CAPTAIN' : 'PLAYER')
          .input('slotsCount', sql.Int, slotsToJoin)
          .input('joinNote', sql.NVarChar(300), joinNote)
          .input('amountToPay', sql.Decimal(18, 2), amountToPay)
          .query(`
            UPDATE match_participants
            SET team_side = @teamSide,
                role = @role,
                slots_count = @slotsCount,
                join_status = 'JOINED',
                join_note = @joinNote,
                amount_to_pay = @amountToPay,
                joined_at = GETDATE()
            OUTPUT INSERTED.*
            WHERE participant_id = @pid
          `);
        participantRecord = updPart.recordset[0];
      } else {
        const insPart = await new sql.Request(transaction)
          .input('matchId', sql.Int, cleanMatchId)
          .input('userId', sql.Int, cleanUserId)
          .input('teamSide', sql.VarChar(20), teamSide)
          .input('role', sql.VarChar(20), isFindOpponent ? 'OPPONENT_CAPTAIN' : 'PLAYER')
          .input('slotsCount', sql.Int, slotsToJoin)
          .input('joinNote', sql.NVarChar(300), joinNote)
          .input('amountToPay', sql.Decimal(18, 2), amountToPay)
          .query(`
            INSERT INTO match_participants (
              match_id, user_id, team_side, role, slots_count, join_status,
              join_note, payment_status, amount_to_pay, joined_at
            )
            OUTPUT INSERTED.*
            VALUES (
              @matchId, @userId, @teamSide, @role, @slotsCount, 'JOINED',
              @joinNote, 'PENDING', @amountToPay, GETDATE()
            )
          `);
        participantRecord = insPart.recordset[0];
      }

      const nextPlayers = currentCount + slotsToJoin;
      const isNowFull = nextPlayers >= maxPlayers;
      const nextStatus = isNowFull ? 'FULL' : 'OPEN';

      await new sql.Request(transaction)
        .input('matchId', sql.Int, cleanMatchId)
        .input('currentPlayers', sql.Int, nextPlayers)
        .input('status', sql.VarChar(20), nextStatus)
        .input('oppTeam', sql.NVarChar(120), opponentName)
        .query(`
          UPDATE matches
          SET current_players = @currentPlayers,
              status = @status,
              opponent_team_name = COALESCE(@oppTeam, opponent_team_name),
              updated_at = GETDATE()
          WHERE match_id = @matchId
        `);

      // [S4-05] Khi kèo vừa ĐỦ NGƯỜI -> Tự động xếp sân & giữ chỗ HOLD (chờ chủ kèo thanh toán cọc như đặt sân thông thường)
      let confirmedBooking = null;
      if (isNowFull) {
        const bkRes = await new sql.Request(transaction)
          .input('matchId', sql.Int, cleanMatchId)
          .query(`
            SELECT TOP 1 booking_id, court_id, booking_date, start_time, end_time, status, hold_expires_at
            FROM bookings WITH (UPDLOCK, HOLDLOCK)
            WHERE match_id = @matchId
            ORDER BY booking_id DESC
          `);

        const linkedBk = bkRes.recordset[0];
        if (linkedBk) {
          const bkStatus = String(linkedBk.status || '').toUpperCase();
          const holdValid =
            bkStatus === 'CONFIRMED' ||
            bkStatus === 'PENDING' ||
            (bkStatus === 'HOLD' &&
              (!linkedBk.hold_expires_at || new Date(linkedBk.hold_expires_at) > new Date()));

          if (!holdValid) {
            throw new AppError(
              'Thời gian giữ sân của kèo vừa hết hạn. Không thể xếp lịch sân.',
              409
            );
          }

          if (bkStatus === 'HOLD') {
            const updBk = await new sql.Request(transaction)
              .input('bid', sql.Int, linkedBk.booking_id)
              .input('payHoldMin', sql.Int, HOLD_DURATION_MINUTES)
              .query(`
                UPDATE bookings
                SET status = 'HOLD',
                    hold_expires_at = DATEADD(MINUTE, @payHoldMin, GETDATE()),
                    updated_at = GETDATE()
                OUTPUT INSERTED.booking_id, INSERTED.court_id, INSERTED.booking_date,
                       INSERTED.start_time, INSERTED.end_time, INSERTED.status
                WHERE booking_id = @bid
              `);
            confirmedBooking = updBk.recordset[0];
          } else {
            confirmedBooking = linkedBk;
          }
        } else if (!hasVal(match.court_id) && hasVal(match.facility_id)) {
          // Chủ kèo chỉ chọn Cơ sở -> khi vừa ĐỦ NGƯỜI, tự động xếp 1 sân trống trong cơ sở đó ở trạng thái HOLD chờ đặt cọc!
          const bDateStr = formatDateStr(match.booking_date || match.start_time);
          const sClock = match.start_clock || extractLocalClock(new Date(match.start_time));
          const eClock = match.end_clock || extractLocalClock(new Date(match.end_time));

          const availCourtRes = await new sql.Request(transaction)
            .input('facId', sql.Int, Number(match.facility_id))
            .input('sportId', sql.Int, Number(match.sport_id))
            .input('bDate', sql.VarChar(10), bDateStr)
            .input('sTime', sql.VarChar(8), `${sClock}:00`)
            .input('eTime', sql.VarChar(8), `${eClock}:00`)
            .query(`
              SELECT TOP 1 c.court_id, c.court_name, c.owner_id
              FROM courts c WITH (UPDLOCK, HOLDLOCK)
              WHERE c.facility_id = @facId
                AND c.sport_id = @sportId
                AND UPPER(ISNULL(c.status, 'ACTIVE')) = 'ACTIVE'
                AND NOT EXISTS (
                  SELECT 1 FROM bookings bk WITH (UPDLOCK, HOLDLOCK)
                  WHERE bk.court_id = c.court_id
                    AND CAST(bk.booking_date AS DATE) = CAST(@bDate AS DATE)
                    AND (
                      UPPER(bk.status) IN ('CONFIRMED', 'PENDING')
                      OR (UPPER(bk.status) = 'HOLD' AND (bk.hold_expires_at IS NULL OR bk.hold_expires_at > GETDATE()))
                    )
                    AND bk.start_time < CAST(@eTime AS TIME)
                    AND bk.end_time > CAST(@sTime AS TIME)
                )
              ORDER BY c.court_id ASC
            `);

          const autoCourt = availCourtRes.recordset[0];
          if (autoCourt) {
            let totalCourtCost = 200000;
            try {
              const pricesRes = await new sql.Request(transaction)
                .input('cid', sql.Int, autoCourt.court_id)
                .query('SELECT day_type, start_time, end_time, price FROM court_prices WHERE court_id = @cid');
              const rules =
                pricesRes.recordset.length > 0
                  ? pricesRes.recordset
                  : [{ day_type: 'WEEKDAY', start_time: '06:00', end_time: '23:00', price: 200000 }];
              const calcCost = calculateDynamicPrice(
                rules,
                bDateStr,
                sClock,
                eClock,
                isVietnameseHoliday(bDateStr)
              );
              if (Number(calcCost) > 0) {
                totalCourtCost = Number(calcCost);
              }
            } catch {
              totalCourtCost = 200000;
            }

            const splitType = String(match.cost_split_type || 'EQUAL').toUpperCase();
            const estPerPerson =
              splitType === 'HOST_FREE'
                ? 0
                : splitType === '50_50' && String(match.match_type || '').toUpperCase() === 'FIND_OPPONENT'
                  ? Math.round(totalCourtCost / 2)
                  : Math.round(totalCourtCost / Math.max(2, maxPlayers));

            await new sql.Request(transaction)
              .input('matchId', sql.Int, cleanMatchId)
              .input('cid', sql.Int, autoCourt.court_id)
              .input('tCost', sql.Decimal(18, 2), totalCourtCost)
              .input('eCost', sql.Decimal(18, 2), estPerPerson)
              .query(`
                UPDATE matches
                SET court_id = @cid,
                    total_court_cost = @tCost,
                    estimated_cost_per_person = COALESCE(estimated_cost_per_person, @eCost),
                    updated_at = GETDATE()
                WHERE match_id = @matchId
              `);

            const insBk = await new sql.Request(transaction)
              .input('courtId', sql.Int, autoCourt.court_id)
              .input('userId', sql.Int, Number(match.creator_id))
              .input('matchId', sql.Int, cleanMatchId)
              .input('bookingDate', sql.VarChar(10), bDateStr)
              .input('startTime', sql.VarChar(8), `${sClock}:00`)
              .input('endTime', sql.VarChar(8), `${eClock}:00`)
              .input('totalPrice', sql.Decimal(18, 2), totalCourtCost)
              .input('payHoldMin', sql.Int, HOLD_DURATION_MINUTES)
              .query(`
                INSERT INTO bookings (
                  court_id, user_id, match_id, booking_date, start_time, end_time,
                  total_price, deposit_amount, status, payment_status,
                  hold_expires_at, created_at, updated_at
                )
                OUTPUT INSERTED.booking_id, INSERTED.court_id, INSERTED.booking_date,
                       INSERTED.start_time, INSERTED.end_time, INSERTED.status
                VALUES (
                  @courtId, @userId, @matchId, @bookingDate, @startTime, @endTime,
                  @totalPrice, 0, 'HOLD', 'UNPAID',
                  DATEADD(MINUTE, @payHoldMin, GETDATE()), GETDATE(), GETDATE()
                )
              `);

            confirmedBooking = insBk.recordset[0];
            match.court_id = autoCourt.court_id;
            match.court_name = autoCourt.court_name;
            match.court_owner_id = autoCourt.owner_id;
          }
        }
      }

      await transaction.commit();

      joinOutcome = {
        participant: participantRecord,
        match,
        nextPlayers,
        maxPlayers,
        nextStatus,
        isNowFull,
        confirmedBooking,
      };
    } catch (err) {
      try {
        await transaction.rollback();
      } catch {
        // ignore
      }
      throw err;
    }
  });

  // Gửi thông báo sau khi Transaction commit thành công
  const { match, nextPlayers, maxPlayers, isNowFull, confirmedBooking } = joinOutcome;
  const joinerRes = await pool
    .request()
    .input('uid', sql.Int, cleanUserId)
    .query('SELECT full_name FROM users WHERE user_id = @uid');
  const joinerName = joinerRes.recordset[0]?.full_name || 'Một người chơi';
  const sportLabel = match.sport_name || 'Thể thao';

  // 1. Thông báo cho Chủ kèo khi có người tham gia
  if (match.creator_id && Number(match.creator_id) !== cleanUserId) {
    await createNotificationSafe(pool, {
      userId: match.creator_id,
      type: 'MATCH',
      link: `/matches?matchId=${cleanMatchId}`,
      title: `Có người tham gia kèo #M-${cleanMatchId}`,
      content: `${joinerName} vừa tham gia kèo đấu ${sportLabel} của bạn (${nextPlayers}/${maxPlayers} người).`,
    });
  }

  // 2. Thông báo xác nhận cho người vừa tham gia
  await createNotificationSafe(pool, {
    userId: cleanUserId,
    type: 'MATCH',
    link: `/matches?matchId=${cleanMatchId}`,
    title: `Tham gia kèo #M-${cleanMatchId} thành công`,
    content: `Bạn đã tham gia kèo đấu ${sportLabel}${
      match.court_name ? ` tại ${match.court_name}` : ''
    }.`,
  });

  // 3. [S4-05 / TC03] Nếu kèo đã ĐỦ NGƯỜI -> Thông báo xác nhận sân cho toàn bộ thành viên & Chủ sân/Staff
  if (isNowFull) {
    const membersRes = await pool
      .request()
      .input('matchId', sql.Int, cleanMatchId)
      .query(`
        SELECT user_id FROM match_participants
        WHERE match_id = @matchId AND ISNULL(join_status, 'JOINED') <> 'LEFT'
      `);
    const memberIds = [match.creator_id, ...membersRes.recordset.map((r) => r.user_id)].filter(
      Boolean
    );

    const courtConfirmNote = confirmedBooking
      ? ` Hệ thống đã xếp sân "${match.court_name || 'Sân thể thao'}" (Đơn #SPL-${
          confirmedBooking.booking_id
        } — ${formatDateStr(confirmedBooking.booking_date)} ${formatTimeStr(
          confirmedBooking.start_time
        )}-${formatTimeStr(
          confirmedBooking.end_time
        )}). Chủ kèo vui lòng thanh toán cọc trong ${HOLD_DURATION_MINUTES} phút tại Lịch đặt sân để chốt lịch chính thức!`
      : ' Kèo đã đủ người nhưng hiện chưa xếp được sân trống. Chủ kèo vui lòng chọn sân và đặt cọc trong Lịch đặt sân để chốt lịch!';

    // Không tìm được sân trống để tự xếp -> nhắc chủ kèo chọn sân & đặt cọc thủ công
    if (!confirmedBooking && match.creator_id) {
      await createNotificationSafe(pool, {
        userId: Number(match.creator_id),
        type: 'MATCH',
        link: `/matches?matchId=${cleanMatchId}`,
        title: `Kèo #M-${cleanMatchId} đã đủ người — chưa xếp được sân`,
        content: `Hiện không còn sân trống phù hợp cho khung ${formatTimeStr(
          match.start_time
        )} - ${formatTimeStr(match.end_time)}. Vui lòng chọn sân khác và thanh toán cọc để chốt lịch.`,
      });
    }

    await createNotificationsForUsers(pool, memberIds, {
      type: 'MATCH',
      link: `/matches?matchId=${cleanMatchId}`,
      title: `Kèo đấu #M-${cleanMatchId} đã đủ quân!`,
      content: `Kèo ${sportLabel} đã đủ ${maxPlayers}/${maxPlayers} thành viên.${courtConfirmNote}`,
    });

    if (confirmedBooking && match.creator_id) {
      await createNotificationSafe(pool, {
        userId: Number(match.creator_id),
        type: 'BOOKING',
        link: `/bookings`,
        title: `💳 Thanh toán cọc giữ sân #SPL-${confirmedBooking.booking_id} (Kèo #M-${cleanMatchId})`,
        content: `Kèo #M-${cleanMatchId} đã đủ quân và được xếp sân "${
          match.court_name || 'Sân thể thao'
        }". Vui lòng thanh toán cọc (30% hoặc 100%) trong vòng ${HOLD_DURATION_MINUTES} phút để chốt sân.`,
      });
    }

    if (confirmedBooking && hasVal(confirmedBooking.court_id)) {
      const mgmtIds = await getCourtManagementRecipientIds(pool, confirmedBooking.court_id);
      if (hasVal(match.court_owner_id) && !mgmtIds.includes(Number(match.court_owner_id))) {
        mgmtIds.push(Number(match.court_owner_id));
      }
      const cleanMgmtIds = mgmtIds.filter((uid) => !memberIds.includes(uid));
      if (cleanMgmtIds.length > 0) {
        const bDateStr = formatDateStr(confirmedBooking.booking_date);
        await createNotificationsForUsers(pool, cleanMgmtIds, {
          type: 'BOOKING',
          link: `/owner/bookings?bookingId=${confirmedBooking.booking_id}&date=${bDateStr}`,
          title: `⏳ Kèo #M-${cleanMatchId} đã đủ người — Chờ đặt cọc #SPL-${confirmedBooking.booking_id}`,
          content: `Kèo ${sportLabel} tại sân "${match.court_name}" (${bDateStr} ${formatTimeStr(
            confirmedBooking.start_time
          )}-${formatTimeStr(
            confirmedBooking.end_time
          )}) đã gom đủ ${maxPlayers}/${maxPlayers} người. Đơn #SPL-${
            confirmedBooking.booking_id
          } đang giữ chỗ chờ chủ kèo thanh toán cọc.`,
        });
      }
    }
  }

  const updatedMatch = await getMatchById(cleanMatchId, { id: cleanUserId });
  return {
    ...joinOutcome.participant,
    match: updatedMatch,
    autoConfirmedBookingId: confirmedBooking?.booking_id || null,
    autoConfirmedBookingStatus: confirmedBooking?.status || null,
  };
}

/**
 * Người chơi rời khỏi kèo đấu.
 * - Kèo còn OPEN: rời tự do.
 * - Kèo đã đủ người / đã chốt sân (FULL, CONFIRMED): được rời, nhưng nếu rời trong
 *   vòng 90 phút trước giờ bắt đầu thì phải trả 50% giá trị suất chơi của mình.
 *   Suất trống được mở lại để người khác tham gia.
 */
export const LATE_LEAVE_WINDOW_MINUTES = 90;
export const LATE_LEAVE_FEE_RATE = 0.5;

export async function leaveMatch(matchId, userId) {
  const cleanMatchId = Number(matchId);
  const cleanUserId = Number(userId);
  const pool = await getPool();
  await ensureMatchSchema(pool);

  let outcome = null;
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);

  try {
    const matchRes = await new sql.Request(transaction)
      .input('mid', sql.Int, cleanMatchId)
      .query('SELECT * FROM matches WITH (UPDLOCK, HOLDLOCK) WHERE match_id = @mid');
    const match = matchRes.recordset[0];
    if (!match) {
      throw new AppError('Không tìm thấy trận đấu.', 404);
    }
    if (Number(match.creator_id) === cleanUserId) {
      throw new AppError('Chủ kèo không thể rời kèo. Bạn có thể chọn "Hủy kèo đấu" để giải phóng sân.', 400);
    }

    const curStatus = String(match.status || 'OPEN').toUpperCase();
    if (!['OPEN', 'FULL', 'CONFIRMED'].includes(curStatus)) {
      throw new AppError('Kèo đấu này không còn nhận thao tác rời kèo.', 400);
    }

    const partRes = await new sql.Request(transaction)
      .input('mid', sql.Int, cleanMatchId)
      .input('uid', sql.Int, cleanUserId)
      .query(`
        SELECT participant_id, ISNULL(slots_count, 1) AS slots_count, amount_to_pay, role
        FROM match_participants WITH (UPDLOCK, HOLDLOCK)
        WHERE match_id = @mid AND user_id = @uid AND ISNULL(join_status, 'JOINED') <> 'LEFT'
      `);
    const part = partRes.recordset[0];
    if (!part) {
      throw new AppError('Bạn chưa tham gia kèo đấu này.', 400);
    }

    // Thời điểm bắt đầu trận (giờ tường địa phương)
    const startClock =
      match.start_clock ||
      (match.start_time ? extractLocalClock(new Date(match.start_time)) : '18:00');
    const startDateStr = match.booking_date
      ? formatDateStr(match.booking_date)
      : match.start_time
        ? formatDateStr(new Date(match.start_time))
        : null;
    const minutesUntilStart = minutesUntilMatchStart(match);

    if (minutesUntilStart != null && minutesUntilStart <= 0) {
      throw new AppError('Trận đấu đã bắt đầu, bạn không thể rời kèo.', 400);
    }

    const slotsCount = Math.max(1, Number(part.slots_count || 1));
    // Giá 1 suất của 1 người = giá chia đều cho 1 người chơi (không phải tổng tiền sân).
    const isOpponentCaptain = String(part.role || '').toUpperCase() === 'OPPONENT_CAPTAIN';
    const perPersonValue =
      match.estimated_cost_per_person != null && Number(match.estimated_cost_per_person) > 0
        ? Number(match.estimated_cost_per_person)
        : part.amount_to_pay != null && Number(part.amount_to_pay) > 0
          ? isOpponentCaptain
            ? Number(part.amount_to_pay)
            : Number(part.amount_to_pay) / slotsCount
          : match.total_court_cost != null && Number(match.max_players) > 0
            ? Number(match.total_court_cost) / Number(match.max_players)
            : 0;

    const isLateLeave =
      (curStatus === 'FULL' || curStatus === 'CONFIRMED') &&
      minutesUntilStart != null &&
      minutesUntilStart <= LATE_LEAVE_WINDOW_MINUTES;
    // Mỗi suất là 1 người: phí = 50% giá 1 suất × số suất người này giữ.
    const leaveFee = isLateLeave
      ? Math.round(perPersonValue * slotsCount * LATE_LEAVE_FEE_RATE)
      : 0;

    const nextPlayers = Math.max(
      1,
      Number(match.current_players || 1) - slotsCount
    );

    await new sql.Request(transaction)
      .input('pid', sql.Int, part.participant_id)
      .query("UPDATE match_participants SET join_status = 'LEFT' WHERE participant_id = @pid");

    // Kèo đã chốt mà có người rời -> mở lại suất trống để người khác tham gia.
    // Chỉ đổi FULL/CONFIRMED sang OPEN, không ghi đè trạng thái CANCELLED/EXPIRED.
    await new sql.Request(transaction)
      .input('mid', sql.Int, cleanMatchId)
      .input('cur', sql.Int, nextPlayers)
      .query(`
        UPDATE matches
        SET current_players = @cur,
            status = CASE
              WHEN UPPER(ISNULL(status, 'OPEN')) IN ('FULL', 'CONFIRMED') THEN 'OPEN'
              ELSE status
            END,
            updated_at = GETDATE()
        WHERE match_id = @mid
      `);

    let feeTransaction = null;
    if (leaveFee > 0) {
      // Khoản phí này là nợ riêng của người chơi với chủ kèo, KHÔNG gắn vào đơn sân
      // (booking_id = NULL) để không lẫn vào biên lai của chủ kèo.
      const orderCode = `PEN-M${cleanMatchId}-U${cleanUserId}-${Date.now()}`;
      const feeRes = await new sql.Request(transaction)
        .input('matchId', sql.Int, cleanMatchId)
        .input('userId', sql.Int, cleanUserId)
        .input('amount', sql.Decimal(18, 2), leaveFee)
        .input('orderCode', sql.VarChar(100), orderCode)
        .input(
          'note',
          sql.NVarChar(500),
          `Phí hủy suất sát giờ kèo #M-${cleanMatchId} — ${match.court_name || 'Sân thể thao'} (${startDateStr || ''} ${startClock}): 50% × ${slotsCount} suất × ${Math.round(perPersonValue).toLocaleString(
            'vi-VN'
          )}đ/người`
        )
        .query(`
          INSERT INTO transactions (
            booking_id, match_id, user_id, amount, transaction_type, payment_method,
            status, order_code, note, created_at, updated_at
          )
          OUTPUT INSERTED.*
          VALUES (
            NULL, @matchId, @userId, @amount, 'PENALTY', 'VNPAY',
            'PENDING', @orderCode, @note, GETDATE(), GETDATE()
          )
        `);
      feeTransaction = feeRes.recordset[0];
    }

    await transaction.commit();
    outcome = { match, nextPlayers, leaveFee, minutesUntilStart, feeTransaction };
  } catch (err) {
    try {
      await transaction.rollback();
    } catch {
      // ignore
    }
    throw err;
  }

  const { match, nextPlayers, leaveFee, minutesUntilStart, feeTransaction } = outcome;

  // Thông báo cho người rời kèo
  await createNotificationSafe(pool, {
    userId: cleanUserId,
    type: 'MATCH',
    link: `/matches?matchId=${cleanMatchId}`,
    title: leaveFee > 0
      ? `⚠️ Rời kèo #M-${cleanMatchId} sát giờ — cần thanh toán ${leaveFee.toLocaleString('vi-VN')}đ`
      : `Đã rời kèo #M-${cleanMatchId}`,
    content:
      leaveFee > 0
        ? `Bạn đã rời kèo sát giờ (còn ${Math.max(
            0,
            Math.round(minutesUntilStart)
          )} phút). Theo quy định, bạn cần thanh toán 50% giá 1 suất của 1 người: ${leaveFee.toLocaleString(
            'vi-VN'
          )}đ cho chủ kèo. Vào mục "Lịch đặt sân" → "Phí hủy suất sát giờ" để thanh toán.`
        : `Bạn đã rời khỏi kèo đấu. Suất trống đã được mở lại cho người chơi khác.`,
  });

  // Thông báo cho chủ kèo
  if (match.creator_id) {
    await createNotificationSafe(pool, {
      userId: Number(match.creator_id),
      type: 'MATCH',
      link: `/matches?matchId=${cleanMatchId}`,
      title: leaveFee > 0
        ? `Thành viên rời kèo #M-${cleanMatchId} sát giờ — phí 50%`
        : `Thành viên rời kèo #M-${cleanMatchId}`,
      content: `Một thành viên đã rời kèo (${nextPlayers}/${Number(
        match.max_players || 2
      )} người).${
        leaveFee > 0
          ? ` Người này rời sát giờ nên phải trả 50% giá trị suất chơi: ${leaveFee.toLocaleString(
              'vi-VN'
            )}đ.`
          : ''
      } Suất trống đã được mở lại trên bảng tin.`,
    });
  }

  const updatedMatch = await getMatchById(cleanMatchId, { id: cleanUserId });
  return {
    ...updatedMatch,
    leaveFee,
    leaveFeeTransactionId: feeTransaction?.transaction_id || null,
    minutesUntilStart: minutesUntilStart != null ? Math.round(minutesUntilStart) : null,
  };
}

function mapPenaltyRow(row) {
  return {
    transaction_id: row.transaction_id,
    match_id: row.match_id,
    amount: Number(row.amount || 0),
    status: row.status,
    payment_method: row.payment_method,
    order_code: row.order_code,
    note: row.note,
    created_at: row.created_at,
    updated_at: row.updated_at,
    match_status: row.match_status,
    booking_date: row.booking_date ? formatDateStr(row.booking_date) : null,
    start_clock: row.start_clock,
    end_clock: row.end_clock,
    court_name: row.court_name,
    sport_name: row.sport_name,
    host_id: row.host_id,
    host_name: row.host_name,
    host_phone: row.host_phone,
  };
}

const PENALTY_SELECT = `
  SELECT t.transaction_id, t.match_id, t.amount, t.status, t.payment_method,
         t.order_code, t.note, t.created_at, t.updated_at,
         m.status AS match_status, m.booking_date, m.start_clock, m.end_clock,
         c.court_name, s.sport_name,
         m.creator_id AS host_id, u.full_name AS host_name, u.phone AS host_phone
  FROM transactions t
  LEFT JOIN matches m ON t.match_id = m.match_id
  LEFT JOIN courts c ON m.court_id = c.court_id
  LEFT JOIN sports s ON m.sport_id = s.sport_id
  LEFT JOIN users u ON m.creator_id = u.user_id
`;

/**
 * Danh sách phí hủy suất sát giờ (PENALTY) của người chơi, kèm kèo và chủ kèo liên quan.
 */
export async function getMyPenalties(userId) {
  const cleanUserId = Number(userId);
  const pool = await getPool();
  await ensureMatchSchema(pool);

  const res = await pool
    .request()
    .input('uid', sql.Int, cleanUserId)
    .query(`${PENALTY_SELECT}
      WHERE t.user_id = @uid AND t.transaction_type = 'PENALTY'
      ORDER BY t.created_at DESC, t.transaction_id DESC`);

  return res.recordset.map(mapPenaltyRow);
}

/**
 * Người chơi ghi nhận đã trả phí hủy suất sát giờ cho chủ kèo.
 * Đây là ghi nhận thủ công, KHÔNG đi qua cổng thanh toán nào.
 */
export async function payPenalty(transactionId, userId) {
  const cleanTxId = Number(transactionId);
  const cleanUserId = Number(userId);
  if (!cleanTxId || Number.isNaN(cleanTxId)) {
    throw new AppError('Mã giao dịch phí không hợp lệ.', 400);
  }

  const pool = await getPool();
  await ensureMatchSchema(pool);

  const res = await pool
    .request()
    .input('tid', sql.Int, cleanTxId)
    .input('uid', sql.Int, cleanUserId)
    .query(`${PENALTY_SELECT}
      WHERE t.transaction_id = @tid AND t.user_id = @uid AND t.transaction_type = 'PENALTY'`);
  const penalty = res.recordset[0];
  if (!penalty) {
    throw new AppError('Không tìm thấy khoản phí hủy sát giờ của bạn.', 404);
  }

  if (String(penalty.status || '').toUpperCase() === 'SUCCESS') {
    return { alreadyPaid: true, penalty: mapPenaltyRow(penalty) };
  }

  // Chỉ có 1 cách: người chơi trả trực tiếp cho chủ kèo, hệ thống ghi nhận lại.
  const manualRef = `MANUAL-${Date.now()}`;

  const updated = await pool
    .request()
    .input('tid', sql.Int, cleanTxId)
    .input('gw', sql.VarChar(100), manualRef)
    .query(`
      UPDATE transactions
      SET status = 'SUCCESS',
          payment_method = 'CASH',
          gateway_trans_id = @gw,
          updated_at = GETDATE()
      OUTPUT INSERTED.*
      WHERE transaction_id = @tid
    `);

  const paidAmount = Number(penalty.amount || 0);

  if (penalty.host_id) {
    await createNotificationSafe(pool, {
      userId: Number(penalty.host_id),
      type: 'MATCH',
      link: `/matches?matchId=${penalty.match_id}`,
      title: `Người chơi đã trả phí hủy sát giờ kèo #M-${penalty.match_id}`,
      content: `Người chơi xác nhận đã trả ${paidAmount.toLocaleString(
        'vi-VN'
      )}đ trực tiếp cho bạn. Đây là ghi nhận thủ công, không qua cổng thanh toán.`,
    });
  }

  return {
    alreadyPaid: false,
    penalty: mapPenaltyRow({ ...penalty, ...updated.recordset[0] }),
  };
}

/**
 * Hoàn phí hủy sát giờ khi chủ kèo hủy kèo.
 * - Phí đã trả: tạo 1 giao dịch REFUND, rồi đánh dấu khoản phí là REFUNDED.
 * - Phí còn nợ: chuyển CANCELLED để người chơi không bị đòi nữa.
 * - Mã REFUND cố định theo khoản phí, nên chạy lại không tạo giao dịch trùng.
 */
async function refundMatchPenalties(pool, { matchId, hostId }) {
  const penaltyRes = await pool
    .request()
    .input('mid', sql.Int, matchId)
    .query(`
      SELECT transaction_id, user_id, amount, status, payment_method
      FROM transactions
      WHERE match_id = @mid AND transaction_type = 'PENALTY'
    `);

  const refunded = [];
  let total = 0;

  for (const pen of penaltyRes.recordset) {
    const penStatus = String(pen.status || '').toUpperCase();
    try {
      if (penStatus === 'SUCCESS') {
        const amount = Number(pen.amount || 0);
        const orderCode = `RFP-M${matchId}-P${pen.transaction_id}`;

        // Mã REFUND cố định + WHERE NOT EXISTS: chạy lại không tạo giao dịch trùng
        await pool
          .request()
          .input('mid', sql.Int, matchId)
          .input('uid', sql.Int, Number(pen.user_id))
          .input('amount', sql.Decimal(18, 2), amount)
          .input('method', sql.VarChar(30), pen.payment_method || 'CASH')
          .input('orderCode', sql.VarChar(100), orderCode)
          .input(
            'note',
            sql.NVarChar(500),
            `Hoàn phí hủy sát giờ kèo #M-${matchId} do chủ kèo hủy kèo`
          )
          .query(`
            INSERT INTO transactions (
              booking_id, match_id, user_id, amount, transaction_type, payment_method,
              status, order_code, note, created_at, updated_at
            )
            SELECT NULL, @mid, @uid, @amount, 'REFUND', @method,
                   'SUCCESS', @orderCode, @note, GETDATE(), GETDATE()
            WHERE NOT EXISTS (SELECT 1 FROM transactions WHERE order_code = @orderCode)
          `);

        await pool
          .request()
          .input('tid', sql.Int, pen.transaction_id)
          .query(
            "UPDATE transactions SET status = 'REFUNDED', updated_at = GETDATE() " +
              "WHERE transaction_id = @tid AND UPPER(ISNULL(status, '')) = 'SUCCESS'"
          );

        refunded.push({ userId: Number(pen.user_id), amount });
        total += amount;
      } else if (penStatus === 'PENDING') {
        await pool
          .request()
          .input('tid', sql.Int, pen.transaction_id)
          .query(
            "UPDATE transactions SET status = 'CANCELLED', updated_at = GETDATE() " +
              "WHERE transaction_id = @tid AND UPPER(ISNULL(status, '')) = 'PENDING'"
          );
      }
    } catch (err) {
      // Một khoản lỗi không được chặn các khoản còn lại
      console.error(
        `Không hoàn được phí #${pen.transaction_id} của kèo #M-${matchId}:`,
        err?.message || err
      );
    }
  }

  for (const item of refunded) {
    await createNotificationSafe(pool, {
      userId: item.userId,
      type: 'MATCH',
      link: `/matches?matchId=${matchId}`,
      title: `Chủ kèo hủy kèo #M-${matchId} — đã hoàn phí hủy sát giờ`,
      content: `Bạn đã trả ${item.amount.toLocaleString(
        'vi-VN'
      )}đ phí hủy sát giờ. Chủ kèo đã hủy kèo nên khoản phí này được hoàn lại cho bạn.`,
    });
  }

  if (total > 0 && hostId) {
    await createNotificationSafe(pool, {
      userId: hostId,
      type: 'MATCH',
      link: `/matches?matchId=${matchId}`,
      title: `Đã hoàn phí hủy sát giờ khi hủy kèo #M-${matchId}`,
      content: `Hệ thống đã hoàn ${total.toLocaleString(
        'vi-VN'
      )}đ phí hủy sát giờ cho ${refunded.length} người chơi.`,
    });
  }

  return { refundedCount: refunded.length, refundedTotal: total };
}

/**
 * ============================================================================
 * [5.2.4 - S4-07] HỦY KÈO ĐẤU & TỰ ĐỘNG GIẢI PHÓNG SÂN ĐANG GIỮ / ĐÃ ĐẶT
 * ============================================================================
 */
export async function cancelMatch(matchId, userId, options = {}) {
  const cleanMatchId = Number(matchId);
  const cleanUserId = Number(userId);
  const pool = await getPool();
  await ensureMatchSchema(pool);

  const matchRes = await pool
    .request()
    .input('id', sql.Int, cleanMatchId)
    .query(`
      SELECT m.*, s.sport_name, c.court_name
      FROM matches m
      LEFT JOIN sports s ON m.sport_id = s.sport_id
      LEFT JOIN courts c ON m.court_id = c.court_id
      WHERE m.match_id = @id
    `);
  const match = matchRes.recordset[0];
  if (!match) {
    throw new AppError('Không tìm thấy trận đấu.', 404);
  }
  if (Number(match.creator_id) !== cleanUserId) {
    throw new AppError('Chỉ chủ kèo mới được phép hủy trận đấu này.', 403);
  }
  const curStatus = String(match.status || 'OPEN').toUpperCase();
  if (curStatus === 'CANCELLED') {
    throw new AppError('Kèo đấu này đã được hủy trước đó.', 400);
  }
  if (!['OPEN', 'FULL', 'CONFIRMED'].includes(curStatus)) {
    throw new AppError('Kèo đấu này không thể hủy ở trạng thái hiện tại.', 400);
  }

  // Không cho hủy kèo đã qua giờ bắt đầu
  const minutesToStart = minutesUntilMatchStart(match);
  if (minutesToStart != null && minutesToStart <= 0) {
    throw new AppError('Trận đấu đã bắt đầu, bạn không thể hủy kèo.', 400);
  }

  const cancelReason =
    (options.reason || options.cancelReason || '').trim() ||
    'Chủ kèo chủ động hủy kèo đấu và giải phóng sân';

  // Cập nhật có điều kiện để 2 lần hủy cùng lúc không cùng chạy tiếp
  const cancelUpd = await pool
    .request()
    .input('id', sql.Int, cleanMatchId)
    .input('reason', sql.NVarChar(500), cancelReason)
    .query(`
      UPDATE matches
      SET status = 'CANCELLED',
          cancel_reason = @reason,
          cancelled_at = GETDATE(),
          updated_at = GETDATE()
      WHERE match_id = @id
        AND UPPER(ISNULL(status, 'OPEN')) IN ('OPEN', 'FULL', 'CONFIRMED')
    `);
  if (!cancelUpd.rowsAffected[0]) {
    throw new AppError('Kèo đấu này không thể hủy ở trạng thái hiện tại.', 409);
  }

  // Tự động hủy và giải phóng toàn bộ đơn giữ sân / đặt sân gắn với kèo này
  const linkedBookingsRes = await pool
    .request()
    .input('mid', sql.Int, cleanMatchId)
    .query(`
      SELECT booking_id, court_id, booking_date, start_time, end_time, status, deposit_amount
      FROM bookings
      WHERE match_id = @mid
        AND UPPER(status) IN ('HOLD', 'PENDING', 'CONFIRMED')
    `);

  let releasedBookingId = null;
  for (const bk of linkedBookingsRes.recordset) {
    try {
      const txCheck = await pool
        .request()
        .input('bid', sql.Int, bk.booking_id)
        .query(
          "SELECT ISNULL(SUM(amount), 0) AS paid FROM transactions WHERE booking_id = @bid AND status = 'SUCCESS' AND transaction_type <> 'REFUND'"
        );
      const hasPaidMoney =
        Number(txCheck.recordset[0]?.paid || 0) > 0 || Number(bk.deposit_amount || 0) > 0;

      if (hasPaidMoney) {
        await cancelBookingWithRefund(
          bk.booking_id,
          { cancelReason: `[Hủy kèo #M-${cleanMatchId}] ${cancelReason}` },
          { id: cleanUserId, role: 'OWNER' }
        );
      } else {
        await pool
          .request()
          .input('bid', sql.Int, bk.booking_id)
          .input('reason', sql.NVarChar(500), `[Hủy kèo #M-${cleanMatchId}] ${cancelReason}`)
          .query(`
            UPDATE bookings
            SET status = 'CANCELLED',
                hold_expires_at = NULL,
                cancel_reason = @reason,
                cancelled_at = GETDATE(),
                updated_at = GETDATE()
            WHERE booking_id = @bid
          `);

        if (bk.court_id) {
          const mgmtIds = await getCourtManagementRecipientIds(pool, bk.court_id, cleanUserId);
          if (mgmtIds.length > 0) {
            const bDateStr = formatDateStr(bk.booking_date);
            await createNotificationsForUsers(pool, mgmtIds, {
              type: 'BOOKING',
              link: `/owner/bookings?bookingId=${bk.booking_id}&date=${bDateStr}`,
              title: `🔓 Đã giải phóng sân từ kèo #M-${cleanMatchId} bị hủy`,
              content: `Chủ kèo đã hủy kèo #M-${cleanMatchId} (${cancelReason}). Khung giờ ${formatTimeStr(
                bk.start_time
              )} - ${formatTimeStr(bk.end_time)} ngày ${bDateStr} tại sân "${
                match.court_name || ''
              }" đã được mở lại.`,
            });
          }
        }
      }

      releasedBookingId = bk.booking_id;
    } catch (err) {
      // Một đơn lỗi không được làm hỏng cả thao tác hủy kèo
      console.error(
        `Không hủy được đơn #SPL-${bk.booking_id} của kèo #M-${cleanMatchId}:`,
        err?.message || err
      );
    }
  }

  // Hoàn phí hủy sát giờ đã trả, hủy khoản phí còn nợ
  const { refundedCount, refundedTotal } = await refundMatchPenalties(pool, {
    matchId: cleanMatchId,
    hostId: cleanUserId,
  });

  // Thông báo cho tất cả thành viên đã tham gia kèo
  const membersRes = await pool
    .request()
    .input('matchId', sql.Int, cleanMatchId)
    .query(`
      SELECT user_id FROM match_participants
      WHERE match_id = @matchId AND ISNULL(join_status, 'JOINED') <> 'LEFT'
    `);
  const otherMemberIds = membersRes.recordset
    .map((r) => Number(r.user_id))
    .filter((uid) => uid !== cleanUserId);

  if (otherMemberIds.length > 0) {
    await createNotificationsForUsers(pool, otherMemberIds, {
      type: 'MATCH',
      link: `/matches?matchId=${cleanMatchId}`,
      title: `Kèo đấu #M-${cleanMatchId} đã bị hủy`,
      content: `Chủ kèo đã hủy trận đấu ${match.sport_name || 'Thể thao'}${
        match.court_name ? ` tại ${match.court_name}` : ''
      }. Lý do: ${cancelReason}.`,
    });
  }

  return {
    cancelled: true,
    matchId: cleanMatchId,
    releasedBookingId,
    reason: cancelReason,
    refundedPenaltyTotal: refundedTotal,
    refundedPenaltyCount: refundedCount,
  };
}
