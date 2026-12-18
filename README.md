# 🐦 Flappy Hand — Điều khiển bằng cử chỉ bàn tay (AI v3)

Phiên bản web viết lại hoàn toàn cho **Đồ án 2 — CSC00006 Giới thiệu ngành Trí tuệ nhân tạo**, chạy trực tiếp 2 tầng AI do nhóm tự huấn luyện ngay trên trình duyệt (WebGPU / WebAssembly, không cần server backend):

- **Tầng 1 (`models/best_v3.onnx`)**: YOLO11n-pose (416×416) phát hiện bàn tay và 21 khớp xương.
- **Tầng 2 (`models/gesture_v3_weights.json`)**: Mạng MLP (57 đặc trưng hình học → 128 → 64 → 3 lớp) phân loại 3 cử chỉ:
  - 👌 **Chụm tay (`Chum_tay`)**: Vỗ cánh nhảy lên (mỗi lần chụm = 1 cú nhảy, hoặc bật giữ liên tục trong Cài đặt).
  - 🖐️ **Mở tay (`Mo_tay`)**: Trạng thái bình thường / nhả để chuẩn bị lần nhảy tiếp theo.
  - ✊ **Nắm đấm (`Nam_dam`)**: **Rocket Dash — Tăng tốc giữ độ cao**, phóng vèo qua ống với hiệu ứng lửa & **điểm ×2**!

---

## 1. Chạy thử ngay trên máy (Laptop thuyết trình)

> **Lưu ý:** Camera trên trình duyệt bắt buộc chạy qua `http://localhost` hoặc `https://` (không mở trực tiếp file `index.html` dạng `file://`).

- **Cách nhanh nhất (Windows):** Nhấp đúp file **`chay-game.bat`** trong thư mục `web/`. Trình duyệt sẽ tự mở tại `http://localhost:8088`.
- **Hoặc dùng VS Code:** Cài extension *Live Server* → chuột phải `web/index.html` → **Open with Live Server**.
- **Hoặc dùng dòng lệnh:**
  ```powershell
  python -m http.server 8088 --directory web
  ```
  Sau đó mở `http://localhost:8088`.

---

## 2. Đưa lên Web miễn phí (cho cả lớp dùng thử bằng điện thoại — Điểm cộng Đồ án 2)

Toàn bộ thư mục `web/` chỉ gồm file tĩnh (~12,4 MB, dưới giới hạn 25 MB/file của GitHub), nên triển khai cực dễ:

### Cách A: GitHub Pages (khuyên dùng — đúng hướng dẫn Phụ lục Đồ án 2)
1. Đăng nhập GitHub → tạo repository mới (chọn **Public**), ví dụ `flappy-hand`.
2. Vào **Add file → Upload files** → kéo thả **toàn bộ nội dung bên trong thư mục `web/`** (`index.html`, `coi-sw.js`, `css/`, `js/`, `models/`) vào thư mục gốc của repo → bấm **Commit changes**.
   *(Không cần upload file `chay-game.bat`.)*
3. Vào **Settings → Pages**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` · thư mục `/ (root)` → bấm **Save**.
4. Chờ 1–2 phút, trang web sẽ chạy tại `https://<ten-github>.github.io/flappy-hand/` (có sẵn **HTTPS** để bật camera trên điện thoại iOS & Android!).
5. Dán link đó vào file `links.txt` nộp bài và tạo mã QR dán lên Poster A1 cho khách quét chơi thử!

### Cách B: Netlify Drop (không cần Git, xong trong 30 giây)
1. Vào [https://app.netlify.com/drop](https://app.netlify.com/drop).
2. Kéo thả nguyên thư mục **`web/`** vào trang web.
3. Nhận ngay link `https://...netlify.app` có sẵn HTTPS để dùng trên điện thoại.

---

## 3. Mẹo khi trình bày Poster tại lớp

- Nếu khu vực đặt poster bị **ngược sáng / tối**, vào biểu tượng ⚙️ **Cài đặt** → bật **Tăng sáng ngược đèn (Gamma)**.
- Nếu muốn khách chơi nhanh không cần mở/chụm nhiều lần, có thể bật **Giữ chụm tay = vỗ cánh liên tục** hoặc hạ **Độ nhạy cử chỉ** xuống `50–55%`.
- Khi thua game, khách chỉ cần chờ ~1 giây rồi **👌 chụm tay** là tự chơi lại ván mới — hoàn toàn không cần chạm vào laptop!
