# ĐẶC TẢ KỸ THUẬT & BÁO CÁO KIỂM THỬ — S4-07
## [5.2] Giải phóng sân khi kèo hủy hoặc hết hạn giữ chỗ

- **Dự án:** SportLink — Ứng dụng quản lý sân thể thao
- **Sprint:** Sprint 4 (02/12 – 15/12/2026)
- **Mã công việc:** `S4-07` (Module 5.2)
- **Người thực hiện:** Trần Lê Quang Hữu (`@hutrn6`)
- **Nhánh Git:** `TranHuu_Sprint4`
- **Ngày hoàn thành:** 05/12/2026

---

## 1. Mục tiêu & Phạm vi
Đảm bảo không bao giờ xảy ra tình trạng "kẹt lịch sân" (ghost hold) khi kèo đấu bị hủy hoặc hết thời gian giữ chỗ:
1. **Hủy kèo (`POST /api/matches/:id/cancel` & `DELETE /api/matches/:id`):**
   - Chủ kèo (hoặc Admin) hủy kèo đang `OPEN`/`FULL` → cập nhật `matches.status = 'CANCELLED'`, lưu `cancel_reason` và `cancelled_at`.
   - Tự động chuyển đơn sân liên kết (`HOLD` / `PENDING` / `CONFIRMED`) sang `CANCELLED` và giải phóng khung giờ ngay lập tức.
   - Gửi thông báo hủy kèo tới các thành viên đã tham gia và thông báo giải phóng sân tới Chủ sân/Nhân viên.
2. **Hết hạn giữ chỗ (`expireStaleMatchHolds` & `POST /api/matches/expire-holds`):**
   - Đồng bộ hai chiều giữa `booking.service.js` (`expireStaleHolds`) và `match.service.js` (`expireStaleMatchHolds`): khi `bookings.hold_expires_at <= GETDATE()`, tự động cập nhật `bookings.status = 'EXPIRED'` và `matches.status = 'EXPIRED'`, `expired_at = GETDATE()`.
   - Khung giờ lập tức trống trở lại cho người chơi khác đặt sân hoặc tạo kèo mới.
   - Chặn thao tác tham gia vào kèo đã `EXPIRED` (`HTTP 400`) và gửi thông báo hết hạn tới chủ kèo/thành viên.

---

## 2. Kết quả Kiểm thử Tự động
Chạy `npm run test:s4huu`:
- `S4-07.1`: Hủy kèo giải phóng đơn giữ sân (`releasedBookingId` khớp) — **PASS**
- `S4-07.2`: Đơn sân liên kết chuyển sang `CANCELLED` — **PASS**
- `S4-07.3`: Khung giờ trống lại ngay sau khi hủy kèo (`isAvailable = true`) — **PASS**
- `S4-07.4`: Kèo hết hạn giữ chỗ tự động chuyển `EXPIRED` — **PASS**
- `S4-07.5`: Đơn giữ sân chuyển `EXPIRED`, mở lại lịch sân — **PASS**
- `S4-07.6`: Không thể tham gia kèo đã hết hạn (`HTTP 400`) — **PASS**
- Tổng kết bộ test Sprint 4 (`npm run test:s4huu`): **23/23 PASS (0 FAIL)**.
