# ĐẶC TẢ KỸ THUẬT & BÁO CÁO KIỂM THỬ — S4-02
## [5.1] Bảng tin kèo, lọc và tìm kiếm kèo

- **Dự án:** SportLink — Ứng dụng quản lý sân thể thao
- **Sprint:** Sprint 4 (02/12 – 15/12/2026)
- **Mã công việc:** `S4-02` (Module 5.1)
- **Người thực hiện:** Trần Lê Quang Hữu (`@hutrn6`)
- **Nhánh Git:** `TranHuu_Sprint4`
- **Ngày hoàn thành:** 05/12/2026

---

## 1. Mục tiêu & Phạm vi
Xây dựng bảng tin kèo đấu (Match Feed) trực quan, cho phép người chơi duyệt, lọc đa tiêu chí, tìm kiếm nhanh theo từ khóa và theo dõi các kèo của bản thân theo thời gian thực.

---

## 2. API Backend
- **Endpoints:**
  - `GET /api/matches` (`optionalAuthMiddleware`) — Danh sách kèo kèm bộ lọc đa tiêu chí
  - `GET /api/matches/:id` (`optionalAuthMiddleware`) — Chi tiết kèo, danh sách thành viên, thông tin giữ sân & đếm ngược
- **Tham số lọc & tìm kiếm hỗ trợ:**
  - `keyword` / `search`: tìm kiếm theo mã kèo (`#M-{id}`), tiêu đề kèo, tên sân, địa chỉ sân, tên đội, tên chủ kèo.
  - `sportId` / `sport`: lọc theo môn thể thao.
  - `matchType`: `FIND_PLAYER` / `FIND_OPPONENT`.
  - `level`: lọc theo trình độ (`Mọi trình độ`, `Cơ bản`, `Trung bình`, `Khá - Giỏi`, `Bán chuyên`).
  - `date`: lọc theo ngày thi đấu (`YYYY-MM-DD`).
  - `status`: `OPEN`, `FULL`, `EXPIRED`, `CANCELLED`, `ALL`.
  - `myMatches=true`: lọc các kèo mà người dùng hiện tại là chủ kèo (`isHost`) hoặc đã tham gia (`isJoined`).
  - `sortBy`: sắp xếp theo mới nhất, giờ thi đấu gần nhất hoặc còn ít chỗ nhất.
- **Tự động dọn kèo hết hạn trước khi trả kết quả:** mỗi lần tải bảng tin, hệ thống tự động gọi `expireStaleMatchHolds` để đồng bộ trạng thái kèo/sân chính xác.

---

## 3. Giao diện Frontend (`MatchListPage.tsx`)
- **4 thẻ KPI tổng quan:** Kèo đang mở, Tìm người ghép, Tìm đối thủ, Kèo của tôi.
- **5 Tab lọc nhanh:** Tất cả kèo mở, Tìm người ghép, Tìm đối thủ, Kèo của tôi, Đã đủ người / Đã đóng.
- **Thanh lọc & tìm kiếm nâng cao:** ô tìm kiếm từ khóa, dropdown môn thể thao, trình độ, ngày đấu, nút xóa bộ lọc.
- **Thẻ kèo (Match Card):** hiển thị badge hình thức kèo, môn thể thao, trạng thái giữ sân (`HOLD`/`CONFIRMED`), đồng hồ đếm ngược thời gian giữ sân cập nhật mỗi 1 giây, thanh tiến độ số người (`currentPlayers/maxPlayers`), chi phí dự kiến/người và nút xem chi tiết / tham gia nhanh.

---

## 4. Kết quả Kiểm thử Tự động
Chạy `npm run test:s4huu`:
- `S4-02.1`: Tìm kiếm theo mã kèo `#M-id` — **PASS**
- `S4-02.2`: Lọc theo hình thức kèo loại bỏ kèo không khớp — **PASS**
- `S4-02.3`: Lọc theo môn thể thao & ngày đấu — **PASS**
- `S4-02.4`: Tab "Kèo của tôi" trả về kèo của host (`isHost = true`) — **PASS**
- Build Frontend (`tsc -b && vite build`): **PASS (0 lỗi)**.
