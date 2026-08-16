# Article2Video

Article2Video là ứng dụng local biến URL bài báo thành video dọc có lời dẫn tiếng Việt, phụ đề, hình ảnh/B-roll và file MP4 thật. Ứng dụng chạy trên Windows, không cần API key trả phí.

## Tính năng

- Trích xuất bài viết và ảnh bằng Cheerio, có retry, timeout và bảo vệ SSRF.
- Kịch bản kể chuyện liền mạch, scene editor, 14 bố cục, crop/focus, B-roll và timeline.
- Giọng nam Nam Minh (`vi-VN-NamMinhNeural`) qua Edge TTS, chuẩn hóa 48 kHz, nhạc nền và ducking.
- Phụ đề động, khóa cảnh, Undo/Redo, Quality Score, preflight và hàng đợi render.
- Preview và export dùng chung Remotion composition 1080×1920, 30 FPS, H.264 + AAC.
- Dự án gần đây lưu bền vững bằng JSON local; hỗ trợ đổi tên, nhân bản, xóa, nhập/xuất và snapshot.
- Production local một server, tự dò cổng 3001–3020, diagnostics và Error Boundary.

## Yêu cầu

- Windows 10/11.
- Node.js 20 trở lên (khuyến nghị bản LTS).
- Python có lệnh `py` hoặc `python` để Edge TTS tự cài trong môi trường local.
- Internet khi lấy bài, ảnh và tạo giọng Nam Minh.
- Khoảng 1 GB dung lượng trống cho dependency, Chromium, cache và video.

FFmpeg/FFprobe và Chromium tương thích được Remotion quản lý trong project; không cần API key.

## Cài đặt

```powershell
npm.cmd install
```

## Chạy nhanh

Nhấp đúp [start.bat](./start.bat). Script sẽ kiểm tra Node.js, cài dependency nếu thiếu, build khi cần, tự chọn cổng trống và mở trình duyệt.

## Development

```powershell
npm.cmd run dev
```

Frontend: `http://localhost:5173`; backend mặc định: `http://localhost:3001`.

## Production local

```powershell
npm.cmd run build
npm.cmd start
```

Express phục vụ cả API, media, output và frontend build trên một cổng. Health check: `/api/health`; diagnostics: `/api/diagnostics`.

## Deploy Cloudflare Containers

Yêu cầu Workers Paid, Docker-compatible engine và Wrangler 4. Worker dùng một Durable Object/Container singleton để giữ generation job, render job và file MP4 trên cùng instance.

```powershell
npm.cmd run cf:types
npm.cmd run cf:dev
npm.cmd run cf:deploy
```

Trên Windows, local Containers của Wrangler cần chạy trong WSL theo giới hạn hiện tại của Wrangler. `wrangler deploy` tự build [Dockerfile](./Dockerfile), đẩy image lên Cloudflare Registry và triển khai Worker. Container nghe `0.0.0.0:8080`; Worker proxy toàn bộ request qua binding `ARTICLE_VIDEO_CONTAINER`.

Disk Cloudflare Container là tạm thời. Bản deploy đầu giữ JSON/media/output trên filesystem để tương thích đầy đủ và cho tải MP4 ngay sau render. Boundary `server/services/storage/project-storage.js` đã tách storage driver để chuyển metadata sang D1 và binary sang R2 ở bước tiếp theo; chưa nên xem filesystem container là nơi lưu dự án dài hạn.

### CI fallback khi Docker local không hoạt động

Workflow `.github/workflows/deploy-cloudflare.yml` chạy khi push lên `main`: kiểm tra source, build Docker image thật trên GitHub runner, sau đó deploy Worker và Container bằng Wrangler. Tạo hai GitHub Actions repository secrets, không ghi giá trị vào source:

- `CLOUDFLARE_API_TOKEN`: token có quyền Workers Scripts và Containers write.
- `CLOUDFLARE_ACCOUNT_ID`: Account ID của tài khoản Cloudflare đích.

Có thể chạy lại thủ công từ tab **Actions → Test and deploy Cloudflare Container → Run workflow**. Khi workflow xanh, mở URL `workers.dev` Wrangler in trong log và kiểm tra `https://<worker-url>/api/health` trả `{"status":"ok"}`.

Nếu local deploy báo Docker API/daemon không truy cập được, không cần đổi source: khởi động Docker Desktop/engine rồi chạy lại `npm.cmd run cf:deploy`, hoặc dùng workflow CI phía trên. Nếu Wrangler báo sai tài khoản/quyền, chạy `npx.cmd wrangler whoami` và cập nhật đúng hai GitHub Secrets.

## Kiểm thử

```powershell
npm.cmd run check
npm.cmd test
npm.cmd run test:render
```

`test:render` tạo MP4 smoke test 3 giây và xác nhận có cả video stream lẫn audio stream.

## Cách sử dụng

1. Dán URL bài báo và chọn **Tạo video**.
2. Chỉnh kịch bản, cảnh, ảnh, crop, bố cục, phụ đề và âm thanh.
3. Chọn **Tạo lại video**, xem preflight rồi **Xuất MP4**.
4. Dự án tự lưu vào `projects/` và xuất hiện trong **Dự án gần đây**.

## Lưu trữ

- `projects/`: project JSON bền vững.
- `projects/snapshots/`: tối đa 10 phiên bản gần nhất mỗi project.
- `cache/`: ảnh, TTS và media local.
- `output/`: MP4 đã xuất.
- `temp/`: file tạm và kết quả kiểm thử.

Các thư mục sinh dữ liệu được bỏ qua bởi Git. Import/export project JSON không nhúng binary hoặc base64.

## Cấu trúc project

- `src/`: React UI, editor, Remotion composition và utilities.
- `server/`: Express API, extractor, TTS, project store, generation và render queue.
- `scripts/`: tiện ích Windows/local và render smoke test.
- `tests/`: unit test và fixture bài báo ổn định.

## Xử lý sự cố

- Mở **Kiểm tra hệ thống** để kiểm tra Node, FFmpeg, FFprobe, TTS, Remotion, Chromium và storage.
- Nếu cổng 3001 bận, `start.bat` tự dùng cổng kế tiếp.
- Nếu trang báo chặn crawler, thử URL công khai khác; ứng dụng không vượt CAPTCHA/paywall.
- Nếu giọng đọc lỗi, kiểm tra Python và Internet; ứng dụng không âm thầm đổi sang giọng nữ.
- Nếu asset project cũ đã bị xóa thủ công, chọn lại ảnh/nhạc rồi tạo lại video.

## Ollama tùy chọn

Nếu Ollama và model phù hợp đã có trên máy, Content Engine có thể dùng để trau chuốt kịch bản. Không có Ollama, heuristic local vẫn hoạt động.

## Giới hạn đã biết

- Edge TTS cần Internet và phụ thuộc dịch vụ miễn phí của Microsoft; đây không phải TTS offline.
- Website render JavaScript nặng, paywall hoặc chống bot có thể không trích xuất đầy đủ.
- Dữ liệu project là JSON local, phù hợp một người dùng/một máy, không có đồng bộ cloud.
- Batch generation, watermark/brand-template nâng cao và hủy TTS chưa được đưa vào bản ổn định cuối.
