/**
 * SPORTLINK — AUTOMATED TEST SUITE SPRINT 4 (Hữu): S4-01, S4-02, S4-04, S4-05 (TC03), S4-07
 */
import { getPool } from '../core/config/db.js';
import { runSprint2Migration } from './migrate_sprint2.js';
import * as matchService from '../modules/matches/match.service.js';
import * as bookingService from '../modules/bookings/booking.service.js';

let passed = 0;
let failed = 0;
function assert(cond, name, detail = '') {
  if (cond) {
    passed++;
    console.log(`  ✅ [PASS] ${name}`);
  } else {
    failed++;
    console.error(`  ❌ [FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
  }
}
function futureDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return bookingService.getLocalDateStr(d);
}

async function run() {
  console.log('🚀 KIỂM THỬ SPRINT 4 (S4-01, S4-02, S4-04, S4-05/TC03, S4-07)\n');
  await runSprint2Migration();
  const pool = await getPool();
  const ts = Date.now();

  const courtRes = await pool.request().query(`
    SELECT TOP 1 court_id, owner_id, sport_id, facility_id FROM courts WHERE status = 'ACTIVE' AND owner_id IS NOT NULL AND facility_id IS NOT NULL ORDER BY court_id`);
  const court = courtRes.recordset[0];
  if (!court) throw new Error('Không có sân ACTIVE để test.');
  const courtId = Number(court.court_id);
  const sportId = Number(court.sport_id);

  const userIds = [];
  const matchIds = [];
  async function mkUser(tag) {
    const r = await pool.request()
      .input('n', `Player S4 ${tag}`)
      .input('e', `s4_${tag}_${ts}@test.vn`)
      .input('p', `09${String(ts).slice(-7)}${tag === 'a' ? 1 : tag === 'b' ? 2 : tag === 'c' ? 3 : 4}`.slice(0, 11))
      .query(`INSERT INTO users (full_name, phone, email, password_hash, role, status)
              OUTPUT INSERTED.user_id VALUES (@n, @p, @e, 'x', 'PLAYER', 'ACTIVE')`);
    userIds.push(r.recordset[0].user_id);
    return r.recordset[0].user_id;
  }

  try {
    const host = await mkUser('a');
    const p2 = await mkUser('b');
    const p3 = await mkUser('c');

    // ---------- S4-04: kiểm tra sân trống ----------
    console.log('--- S4-04: Kiểm tra sân trống & báo giá ---');
    const date1 = futureDate(25);
    const avail = await matchService.getAvailableCourtsForMatch({
      sportId, date: date1, startTime: '09:00', endTime: '10:30', maxPlayers: 4,
    });
    const ac = avail.courts.find((c) => c.courtId === courtId);
    assert(ac && ac.isAvailable && ac.totalPrice > 0 && ac.estimatedCostPerPerson > 0,
      'S4-04.1: Danh sách sân trống kèm giá động & chia tiền mỗi người');

    // ---------- S4-01 + S4-04: tạo kèo thiếu người & giữ sân ----------
    console.log('\n--- S4-01: Tạo kèo thiếu người + giữ sân HOLD ---');
    const m1 = await matchService.createMatch({
      hostId: host, courtId, sportId, matchType: 'FIND_PLAYER',
      bookingDate: date1, startClock: '09:00', endClock: '10:30',
      maxPlayers: 3, initialPlayers: 1, level: 'Trung bình',
    });
    matchIds.push(m1.id);
    assert(m1.matchType === 'FIND_PLAYER' && m1.slots === 2 && m1.status === 'open',
      'S4-01.1: Tạo kèo FIND_PLAYER (thiếu 2 người) trạng thái open');
    assert(m1.bookingId && m1.bookingStatus === 'HOLD' && m1.holdRemainingSeconds > 0,
      'S4-04.2: Tự động tạo đơn giữ sân HOLD gắn match_id');
    assert(m1.estimatedCostPerPerson > 0 && m1.totalCourtCost > 0,
      'S4-04.3: Tự động tính tổng tiền sân & chia mỗi người');

    // Sân đã bị giữ -> kèo thứ 2 trùng giờ bị chặn
    let conflictBlocked = false;
    try {
      await matchService.createMatch({
        hostId: p2, courtId, sportId, matchType: 'FIND_PLAYER',
        bookingDate: date1, startClock: '09:30', endClock: '10:00', maxPlayers: 4,
      });
    } catch (e) { conflictBlocked = e.statusCode === 409; }
    assert(conflictBlocked, 'S4-04.4: Chặn tạo kèo thứ 2 trùng khung giờ đang HOLD (HTTP 409)');

    const avail2 = await matchService.getAvailableCourtsForMatch({
      sportId, date: date1, startTime: '09:00', endTime: '10:30',
    });
    assert(!avail2.courts.find((c) => c.courtId === courtId)?.isAvailable,
      'S4-04.5: Sân đang HOLD hiển thị không còn trống');

    // ---------- S4-02: bảng tin, lọc & tìm kiếm ----------
    console.log('\n--- S4-02: Bảng tin, lọc, tìm kiếm ---');
    const byKw = await matchService.getAllMatches({ keyword: `#M-${m1.id}`, status: 'ALL' });
    assert(byKw.some((x) => x.id === m1.id), 'S4-02.1: Tìm kiếm theo mã kèo #M-id');
    const byType = await matchService.getAllMatches({ matchType: 'FIND_OPPONENT', status: 'OPEN' });
    assert(!byType.some((x) => x.id === m1.id), 'S4-02.2: Lọc theo hình thức kèo loại bỏ kèo không khớp');
    const bySport = await matchService.getAllMatches({ sportId, date: date1, status: 'OPEN' });
    assert(bySport.some((x) => x.id === m1.id), 'S4-02.3: Lọc theo môn thể thao & ngày đấu');
    const mine = await matchService.getAllMatches({ myMatches: 'true', status: 'ALL' }, { id: host });
    assert(mine.some((x) => x.id === m1.id && x.isHost), 'S4-02.4: Tab "Kèo của tôi" trả về kèo của host (isHost)');

    // ---------- S4-05 / TC03: đủ người -> tự động xác nhận sân ----------
    console.log('\n--- S4-05 (TC03): Đủ người -> tự động xác nhận sân ---');
    const j1 = await matchService.joinMatch(m1.id, p2);
    assert(j1.match.status === 'open' && j1.match.currentPlayers === 2 && !j1.autoConfirmedBookingId,
      'S4-05.1: Người thứ 2 tham gia, kèo vẫn open, sân còn HOLD');
    let dupBlocked = false;
    try { await matchService.joinMatch(m1.id, p2); } catch (e) { dupBlocked = e.statusCode === 409; }
    assert(dupBlocked, 'S4-05.2: Chặn tham gia trùng (HTTP 409)');

    // Concurrency: p3 và host-không-thể; dùng p3 + 1 user nữa tranh 1 suất cuối
    const p4 = await mkUser('d');
    const results = await Promise.allSettled([
      matchService.joinMatch(m1.id, p3),
      matchService.joinMatch(m1.id, p4),
    ]);
    const okCount = results.filter((r) => r.status === 'fulfilled').length;
    assert(okCount === 1, `S4-05.3: 2 người tranh 1 suất cuối chỉ 1 thành công (${okCount})`);

    const full = await matchService.getMatchById(m1.id, { id: host });
    assert(full.status === 'full' && full.currentPlayers === 3 && full.bookingStatus === 'CONFIRMED',
      'S4-05.4: Kèo tự động FULL & đơn sân HOLD -> CONFIRMED');

    const notif = await pool.request().input('uid', host).query(
      `SELECT title FROM notifications WHERE user_id = @uid AND title LIKE N'%đã đủ quân%'`);
    assert(notif.recordset.length >= 1, 'S4-05.5: Chủ kèo nhận thông báo đủ quân');
    const ownerNotif = await pool.request().input('oid', court.owner_id).input('bid', full.bookingId).query(
      `SELECT notification_id FROM notifications WHERE user_id = @oid AND link LIKE '%bookingId=' + CAST(@bid AS VARCHAR) + '%'`);
    assert(ownerNotif.recordset.length >= 1, 'S4-05.6: Chủ sân nhận thông báo xác nhận sân');

    // ---------- S4-07: hủy kèo giải phóng sân ----------
    console.log('\n--- S4-07: Giải phóng sân ---');
    const date2 = futureDate(26);
    const m2 = await matchService.createMatch({
      hostId: host, courtId, sportId, matchType: 'FIND_OPPONENT', teamName: 'FC Test',
      bookingDate: date2, startClock: '14:00', endClock: '15:00', maxPlayers: 2,
    });
    matchIds.push(m2.id);
    assert(m2.matchType === 'FIND_OPPONENT' && m2.slots === 1 && m2.bookingStatus === 'HOLD',
      'S4-01.2: Tạo kèo FIND_OPPONENT giữ sân HOLD');

    const cancelRes = await matchService.cancelMatch(m2.id, host, { reason: 'Test hủy' });
    assert(cancelRes.cancelled && cancelRes.releasedBookingId === m2.bookingId,
      'S4-07.1: Hủy kèo giải phóng đơn giữ sân');
    const bk = await pool.request().input('b', m2.bookingId).query('SELECT status FROM bookings WHERE booking_id=@b');
    assert(bk.recordset[0].status === 'CANCELLED', 'S4-07.2: Đơn sân chuyển CANCELLED');
    const reAvail = await matchService.getAvailableCourtsForMatch({
      sportId, date: date2, startTime: '14:00', endTime: '15:00',
    });
    assert(reAvail.courts.find((c) => c.courtId === courtId)?.isAvailable,
      'S4-07.3: Khung giờ trống lại ngay sau khi hủy kèo');

    // Hết hạn giữ chỗ
    const date3 = futureDate(27);
    const m3 = await matchService.createMatch({
      hostId: host, courtId, sportId, matchType: 'FIND_PLAYER',
      bookingDate: date3, startClock: '16:00', endClock: '17:00',
      maxPlayers: 4, initialPlayers: 1, holdSeconds: 1,
    });
    matchIds.push(m3.id);
    await pool.request().input('b', m3.bookingId).query(
      `UPDATE bookings SET hold_expires_at = DATEADD(SECOND, -5, GETDATE()) WHERE booking_id=@b`);
    const exp = await matchService.expireStaleMatchHolds(null, { matchId: m3.id });
    const m3After = await matchService.getMatchById(m3.id, { id: host });
    assert(exp.expiredCount >= 0 && m3After.status === 'expired',
      'S4-07.4: Kèo hết hạn giữ chỗ tự chuyển EXPIRED');
    const bk3 = await pool.request().input('b', m3.bookingId).query('SELECT status FROM bookings WHERE booking_id=@b');
    assert(bk3.recordset[0].status === 'EXPIRED', 'S4-07.5: Đơn giữ sân chuyển EXPIRED, mở lại lịch sân');

    let joinExpiredBlocked = false;
    try { await matchService.joinMatch(m3.id, p3); } catch (e) { joinExpiredBlocked = e.statusCode === 400; }
    assert(joinExpiredBlocked, 'S4-07.6: Không thể tham gia kèo đã hết hạn (HTTP 400)');

    // ---------- Chế độ thực tế: Chỉ chọn Cơ sở -> Đủ quân tự động xếp sân trống ----------
    console.log('\n--- Facility-First: Chỉ chọn cơ sở -> Đủ quân tự động xếp sân ---');
    const date4 = futureDate(28);
    const m4 = await matchService.createMatch({
      hostId: host,
      courtId: null,
      facilityId: Number(court.facility_id),
      sportId,
      matchType: 'FIND_OPPONENT',
      teamName: 'FC Hiệp Phú',
      bookingDate: date4,
      startClock: '19:00',
      endClock: '20:30',
      maxPlayers: 2,
      autoHoldCourt: false,
    });
    matchIds.push(m4.id);
    assert(
      m4.courtId === null && Number(m4.facilityId) === Number(court.facility_id) && !m4.bookingId,
      'S4-01.3: Tạo kèo chỉ chọn Cơ sở (chưa chốt sân cụ thể, chưa tạo đơn đặt sân)'
    );

    const j4 = await matchService.joinMatch(m4.id, p2, { opponentTeamName: 'FC Thủ Đức' });
    assert(
      j4.match.status === 'full' &&
        j4.match.courtId !== null &&
        j4.match.bookingStatus === 'CONFIRMED' &&
        Boolean(j4.autoConfirmedBookingId),
      'S4-05.7: Kèo chọn Cơ sở khi đủ quân tự động xếp sân trống & chốt đơn CONFIRMED'
    );
  } finally {
    for (const mid of matchIds) {
      await pool.request().input('m', mid).query(`
        DELETE FROM transactions WHERE booking_id IN (SELECT booking_id FROM bookings WHERE match_id=@m);
        DELETE FROM bookings WHERE match_id=@m;
        DELETE FROM match_participants WHERE match_id=@m;
        DELETE FROM matches WHERE match_id=@m;`);
    }
    for (const uid of userIds) {
      await pool.request().input('u', uid).query(`
        DELETE FROM notifications WHERE user_id=@u;
        DELETE FROM customers WHERE user_id=@u;
        DELETE FROM users WHERE user_id=@u;`);
    }
  }

  console.log(`\n📊 KẾT QUẢ SPRINT 4: ${passed} PASSED / ${failed} FAILED`);
  process.exit(failed > 0 ? 1 : 0);
}
run().catch((e) => { console.error('❌ Lỗi:', e); process.exit(1); });
