# ĐẶC TẢ KỸ THUẬT & BÁO CÁO KIỂM THỬ — S4-04
## [5.2] Tự động kiểm tra sân trống và giữ sân (Hold) khi tạo kèo

- **Dự án:** SportLink — Ứng dụng quản lý sân thể thao
- **Sprint:** Sprint 4 (02/12 – 15/12/2026)
- **Mã công việc:** `S4-04` (Module 5.2)
- **Người thực hiện:** Trần Lê Quang Hữu (`@hutrn6`)
- **Nhánh Git:** `TranHuu_Sprint4`
- **Ngày hoàn thành:** 05/12/2026

---

## 1. Mục tiêu & Phạm vi
Đảm bảo khi người chơi tạo kèo đấu có chọn sân, hệ thống tự động:
1. Kiểm tra tính khả dụng của sân theo ngày và khung giờ (loại trừ các đơn `CONFIRMED`, `PENDING`, và các đơn `HOLD` chưa hết hạn).
2. Tính tổng tiền sân theo bảng giá động (`court_prices`) và chia chi phí dự kiến theo từng người/đội.
3. Tạo đơn giữ sân `bookings` ở trạng thái `HOLD` gắn `match_id` với thời hạn giữ chỗ (`hold_expires_at`, mặc định 15 phút) trong cùng một giao dịch nguyên tử có khóa đồng thời (`withCourtLock` + `UPDLOCK, HOLDLOCK`) để chống đặt trùng lịch (double-booking).

---

## 2. Thiết kế Kỹ thuật
- **API kiểm tra sân trống & báo giá:** `GET /api/matches/available-courts?sportId=&date=&startTime=&endTime=&maxPlayers=&matchType=&costSplitType=`
  - Trả về danh sách các sân `ACTIVE` kèm cờ `isAvailable`, lý do bận (`conflictReason`), tổng tiền sân (`totalCourtCost`), và chi phí ước tính mỗi người (`estimatedCostPerPerson`).
- **Khóa giao dịch chống tranh chấp (`withCourtLock`):**
  - Export `withCourtLock` từ `backend/src/modules/bookings/booking.service.js` và dùng chung trong `match.service.js`.
  - Khi `createMatch` chạy với `courtId`, toàn bộ bước kiểm tra trùng lịch (`bookings WITH (UPDLOCK, HOLDLOCK)`), chèn `matches`, chèn `match_participants`, và chèn `bookings` (`status = 'HOLD'`, `match_id = @matchId`, `hold_expires_at = DATEADD(SECOND, @holdSec, GETDATE())`) nằm trong cùng `sql.Transaction`.
  - Nếu khung giờ đã bị giữ bởi đơn đặt sân thường hoặc kèo khác, trả về `HTTP 409 Conflict`.

---

## 3. Kết quả Kiểm thử Tự động
Chạy `npm run test:s4huu`:
- `S4-04.1`: Danh sách sân trống kèm giá động & chia tiền mỗi người — **PASS**
- `S4-04.2`: Tự động tạo đơn giữ sân `HOLD` gắn `match_id` — **PASS**
- `S4-04.3`: Tự động tính tổng tiền sân & chia mỗi người — **PASS**
- `S4-04.4`: Chặn tạo kèo thứ 2 trùng khung giờ đang `HOLD` (`HTTP 409`) — **PASS**
- `S4-04.5`: Sân đang `HOLD` hiển thị không còn trống trong API `available-courts` — **PASS**
- Kiểm thử hồi quy đặt sân `npm run test:tc02`: **7/7 PASS**.
