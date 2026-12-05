# ĐẶC TẢ KỸ THUẬT & BÁO CÁO KIỂM THỬ — S4-01
## [5.1] Tạo kèo (Thiếu người / Tìm đối thủ)

- **Dự án:** SportLink — Ứng dụng quản lý sân thể thao
- **Sprint:** Sprint 4 (02/12 – 15/12/2026)
- **Mã công việc:** `S4-01` (Module 5.1)
- **Người thực hiện:** Trần Lê Quang Hữu (`@hutrn6`)
- **Nhánh Git:** `TranHuu_Sprint4`
- **Ngày hoàn thành:** 05/12/2026

---

## 1. Mục tiêu & Phạm vi
Xây dựng đầy đủ chức năng tạo kèo đấu (Matchmaking) cho người chơi trên SportLink, hỗ trợ 2 hình thức chính:
1. **Tìm người ghép (`FIND_PLAYER`):** Chủ kèo tạo trận đấu, chọn tổng số người cần (`maxPlayers`) và số người hiện có (`initialPlayers`, mặc định 1). Hệ thống tự động tính số suất còn thiếu và chi phí ước tính mỗi người.
2. **Tìm đối thủ (`FIND_OPPONENT`):** Chủ đội nhập tên đội (`teamName`) và đăng lời thách đấu cho 1 đội đối thủ (`maxPlayers = 2`, `slots = 1`). Hỗ trợ hình thức chia tiền sân đều (`EQUAL`), 50/50 theo đội (`TEAM_50_50`) hoặc thỏa thuận (`NEGOTIABLE`).

---

## 2. Thiết kế Cơ sở dữ liệu (SQL Server)
Cập nhật trong `backend/src/scripts/migrate_sprint2.js` (Mục 7 — Sprint 4 DDL):
- Bảng `matches`: bổ sung các cột `title`, `description`, `booking_date`, `start_clock`, `end_clock`, `total_court_cost`, `cost_split_type`, `contact_phone`, `team_name`, `opponent_team_name`, `hold_minutes`, `cancel_reason`, `cancelled_at`, `confirmed_at`, `expired_at`, `updated_at`; mở rộng ràng buộc `CK_matches_status` hỗ trợ `OPEN`, `FULL`, `CONFIRMED`, `CANCELLED`, `EXPIRED`.
- Bảng `match_participants`: bổ sung các cột `role` (`HOST`/`PLAYER`/`OPPONENT_CAPTAIN`), `slots_count`, `join_status` (`JOINED`/`LEFT`), `join_note`.

---

## 3. API Backend
- **Endpoint:** `POST /api/matches` (yêu cầu JWT `authMiddleware`)
- **File triển khai:**
  - `backend/src/modules/matches/match.route.js`
  - `backend/src/modules/matches/match.controller.js`
  - `backend/src/modules/matches/match.service.js` (`createMatch`)
- **Luồng xử lý:**
  1. Xác thực `hostId`, môn thể thao (`sportId`), hình thức kèo (`FIND_PLAYER` / `FIND_OPPONENT`), thời gian thi đấu (`bookingDate`, `startClock`, `endClock`).
  2. Tự động kiểm tra khung giờ trống và khóa giữ sân (`HOLD`) thông qua `withCourtLock` (liên kết `S4-04`).
  3. Tính tổng tiền sân theo bảng giá động `court_prices` và chia chi phí ước tính mỗi người/mỗi đội.
  4. Lưu bản ghi `matches`, bản ghi `match_participants` cho chủ kèo (`role = 'HOST'`), và gửi thông báo `MATCH` cho chủ kèo.

---

## 4. Giao diện Frontend
- **File triển khai:**
  - `app/src/features/matches/match.api.ts`
  - `app/src/features/matches/MatchListPage.tsx` (Modal tạo kèo)
  - `app/src/App.tsx` (Route `/matches` và `/matches/create`)
- **Tính năng UI:**
  - Chọn nhanh hình thức kèo (`Tìm người ghép` / `Tìm đối thủ`).
  - Chọn môn thể thao, ngày đấu, giờ bắt đầu – kết thúc, tự động tải danh sách sân trống kèm giá động.
  - Nhập trình độ, hình thức chia tiền, số điện thoại liên hệ, mô tả kèo, và xem trước chi phí ước tính mỗi người.

---

## 5. Kết quả Kiểm thử Tự động
Chạy `npm run test:s4huu` (`backend/src/scripts/test_sprint4_huu.js`):
- `S4-01.1`: Tạo kèo `FIND_PLAYER` (thiếu 2 người) trạng thái `open` — **PASS**
- `S4-01.2`: Tạo kèo `FIND_OPPONENT` giữ sân `HOLD` — **PASS**
- Build Frontend (`npm --prefix app run build` — `tsc -b && vite build`): **PASS (0 lỗi)**.
