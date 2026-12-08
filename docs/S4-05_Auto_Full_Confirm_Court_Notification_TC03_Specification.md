# ĐẶC TẢ KỸ THUẬT & BÁO CÁO KIỂM THỬ — S4-05 (TC03)
## [5.2] Tự động chuyển 'Đủ người', xác nhận sân và thông báo (TC03)

- **Dự án:** SportLink — Ứng dụng quản lý sân thể thao
- **Sprint:** Sprint 4 (02/12 – 15/12/2026)
- **Mã công việc:** `S4-05` (Module 5.2 — Test Case `TC03`)
- **Người thực hiện:** Trần Lê Quang Hữu (`@hutrn6`)
- **Nhánh Git:** `TranHuu_Sprint4`
- **Ngày hoàn thành:** 05/12/2026

---

## 1. Mục tiêu & Phạm vi (TC03)
Khi người chơi tham gia kèo đấu (`POST /api/matches/:id/join`) và số lượng thành viên chạm mốc `max_players`:
1. Xử lý đồng thời an toàn (`withMatchLock` + `UPDLOCK, HOLDLOCK`): nếu 2 người cùng bấm tham gia vào 1 suất cuối cùng, chỉ đúng **1 người thành công**, người còn lại nhận `HTTP 409 Conflict`.
2. Tự động chuyển trạng thái kèo từ `OPEN` → `FULL` (`confirmed_at = GETDATE()`).
3. Tự động chuyển đơn giữ sân liên kết (`bookings.match_id = @matchId`) từ `HOLD` → `CONFIRMED` và xóa `hold_expires_at = NULL` trong cùng Transaction.
4. Gửi thông báo đa chiều:
   - Thông báo `MATCH` ("Kèo đấu #M-{id} đã đủ quân!") tới chủ kèo và toàn bộ thành viên tham gia.
   - Thông báo `BOOKING` ("Kèo #M-{id} đã đủ người — Xác nhận sân #SPL-{bookingId}") tới Chủ sân (`owner_id`) và Nhân viên phụ trách sân (`court_staff`), kể cả tài khoản có `user_id = 0` (`IDENTITY(0, 1)`).

---

## 2. Chi tiết Triển khai
- **Backend:**
  - `backend/src/modules/matches/match.service.js`: `joinMatch(matchId, userId, options)` sử dụng khóa theo `matchId` (`withMatchLock`) kết hợp `sql.Transaction` + `UPDLOCK, HOLDLOCK` trên `matches`, `match_participants` và `bookings`.
  - `backend/src/modules/notifications/notification.service.js`: chuẩn hóa kiểm tra `userId >= 0` và `courtId >= 0` để hỗ trợ đầy đủ `IDENTITY(0, 1)` trong SQL Server.
- **Frontend:**
  - `app/src/features/matches/MatchListPage.tsx`: nút "Tham gia kèo" / "Nhận kèo thách đấu", hiển thị thông báo thành công kèm mã đơn sân đã được tự động xác nhận `#SPL-{id}`.

---

## 3. Kết quả Kiểm thử Tự động (TC03)
Chạy `npm run test:s4huu`:
- `S4-05.1`: Người thứ 2 tham gia, kèo vẫn `open`, sân còn `HOLD` — **PASS**
- `S4-05.2`: Chặn tham gia trùng (`HTTP 409`) — **PASS**
- `S4-05.3`: 2 người tranh 1 suất cuối đồng thời (`Promise.allSettled`), chỉ đúng 1 thành công — **PASS**
- `S4-05.4`: Kèo tự động `FULL` & đơn sân `HOLD` → `CONFIRMED` — **PASS**
- `S4-05.5`: Chủ kèo nhận thông báo đủ quân — **PASS**
- `S4-05.6`: Chủ sân nhận thông báo xác nhận sân — **PASS**
- Kiểm thử hồi quy hệ thống thông báo `npm run test:notifications`: **20/20 PASS**.
