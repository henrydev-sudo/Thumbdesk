# Bật cắt nền thật bằng fal.ai

Mặc định agent cutout là agent giả: nó vẽ một mặt nạ gần đúng và layer ghi "Simulated
cut-out". Làm theo các bước dưới đây để ThumbDesk gửi ảnh nhân vật và đạo cụ tới mô hình
tách nền BiRefNet v2 trên fal.ai (`fal-ai/birefnet/v2`). Layer sẽ ghi "AI cut-out".

Ảnh gốc không bị sửa. Mặt nạ và ảnh đã tách là file mới, trỏ về ảnh gốc. Ảnh nền không
bao giờ bị cắt.

Đường dẫn bên dưới là thư mục cài trên máy Mac của bạn:
`/Volumes/MacSSD1/Claude_CODE/THUMBDESK`. Đổi lại nếu bạn cài ở chỗ khác.

## 1. Tạo tài khoản và key fal.ai

1. Vào fal.ai, đăng ký hoặc đăng nhập.
2. Vào mục Billing của tài khoản và nạp credit. Mỗi ảnh tách nền tốn tiền theo bảng giá
   trên trang mô hình `fal-ai/birefnet/v2`; xem giá ở đó trước khi nạp.
3. Vào mục API Keys trong dashboard, tạo một key mới với quyền gọi API. Chép key ngay: fal.ai
   chỉ hiện key một lần.

Tên các mục trong dashboard fal.ai có thể đã đổi so với lúc viết; tìm mục Billing và Keys.

Key là bí mật. Không dán key vào chat, email hay vào code. Chỉ dán vào file `.env` trên máy
bạn. File này đã nằm trong `.gitignore` nên không bị đưa lên GitHub.

## 2. Thêm key vào `.env`

Mở file `.env` bằng TextEdit:

```bash
open -e /Volumes/MacSSD1/Claude_CODE/THUMBDESK/.env
```

Tìm dòng `FAL_KEY=` và dán key ngay sau dấu `=`, không có dấu cách hay dấu ngoặc:

```
FAL_KEY=<key fal.ai của bạn>
```

Để nguyên dòng `FAL_CUTOUT_MODEL=fal-ai/birefnet/v2`. Lưu file.

## 3. Thử key trước khi bật

Lệnh này gửi một ảnh thử nhỏ tới fal.ai và báo kết quả. Nó tốn đúng một lượt tách nền.

```bash
cd /Volumes/MacSSD1/Claude_CODE/THUMBDESK && export PATH="$HOME/.thumbdesk/bin:$(brew --prefix node@22)/bin:$PATH" && pnpm check:fal
```

- `Key dùng được.`: sang bước 4.
- `Unauthorized` (401): key sai hoặc chép thiếu. Tạo key mới rồi dán lại.
- `Forbidden` (403) hoặc báo hết số dư: tài khoản chưa có credit. Nạp thêm ở Billing.
- Lỗi mạng: kiểm tra Internet rồi chạy lại.

## 4. Bật agent cutout thật

Trong `.env`, thêm `cutout` vào dòng `REAL_AGENTS`. Ví dụ:

```
REAL_AGENTS=brief,cutout,research,idea,layout,text,retouch,color,critic,coach,chat
```

Lưu file. Ở cửa sổ Terminal đang chạy ThumbDesk, bấm Ctrl+C để tắt, rồi chạy lại script
cài đặt như mọi lần:

```bash
curl -fsSL https://raw.githubusercontent.com/henrydev-sudo/Thumbdesk/claude/compassionate-edison-3jiib4/scripts/setup-mac.sh -o /tmp/thumbdesk-setup.sh && bash /tmp/thumbdesk-setup.sh /Volumes/MacSSD1/Claude_CODE/THUMBDESK
```

Nếu thiếu key mà `cutout` đã có trong `REAL_AGENTS`, ThumbDesk dừng ngay khi khởi động với
lỗi `FAL_KEY: required when REAL_AGENTS includes cutout`. Khi đó quay lại bước 2.

## 5. Cắt nền trong ThumbDesk

- Dự án mới: tải ảnh lên thẻ 2 rồi bấm "Create with AI". Cutout agent tách nền bằng fal.ai.
- Dự án đã có ảnh cắt bằng agent giả: ở Resources, bấm "Run again" trên thẻ Cutout agent.
  Ảnh nào đang là "Simulated cut-out" được cắt lại bằng fal.ai; ảnh đã cắt bằng mô hình thì
  giữ nguyên. Các phương án thiết kế đã có vẫn giữ layer cũ. Bấm "Create again with AI"
  để dựng lại 3 phương án với ảnh đã tách nền thật.

Kiểm tra: trong Design, layer nhân vật và đạo cụ ghi "AI cut-out". Thẻ Cutout agent ghi số
ảnh đã cắt. Trong lịch sử thiết kế có dòng "Cut out N photos with the background-removal
model".

## 6. Vẽ ảnh mới bằng Image agent

Cùng key fal.ai này bật luôn Image agent ở màn Design: bạn mô tả ảnh cần có (ảnh nền, hoặc
một vật, người, con vật), agent vẽ ảnh mới và đưa ra một layer để bạn Keep hoặc Discard.

1. Kiểm tra dòng `REAL_AGENTS` trong `.env` có chữ `image`. Bản cài mới đã có sẵn; bản cài cũ
   đang để danh sách mặc định cũng được thêm tự động khi ThumbDesk tự cập nhật. Nếu bạn đã
   tự sửa dòng này, thêm `,image` vào cuối.
2. Để nguyên `FAL_IMAGE_MODEL=fal-ai/flux/dev` (mô hình FLUX trên fal.ai). Mỗi ảnh vẽ tốn
   tiền theo bảng giá trên trang mô hình đó; vẽ một vật còn tốn thêm một lượt tách nền. Xem
   giá trước khi dùng nhiều.
3. Bật lại ThumbDesk. Trong Design, bấm nút Run trên thẻ Image, gõ mô tả, chọn Background,
   Object hoặc Let AI decide, rồi bấm "Draw picture". Hoặc gõ vào ô chat, ví dụ "vẽ ảnh nền
   nhà kho lúc hoàng hôn".

Không có `FAL_KEY`, Image agent là bản giả: nó vẽ ảnh mẫu có dòng "Simulated picture" để bạn
xem chỗ đặt và cỡ, và layer ghi "Simulated AI picture".

Mô tả của bạn được mô hình chữ viết lại thành prompt tiếng Anh rồi gửi lên fal.ai; ảnh thiết
kế hiện tại chỉ gửi cho mô hình chữ, không gửi lên fal.ai. Bộ lọc nội dung của fal.ai luôn
bật.

## Lưu ý

- Ảnh nhân vật và đạo cụ được gửi lên máy chủ fal.ai để tách nền. ThumbDesk gửi ảnh trực
  tiếp trong yêu cầu, không qua link, và bật `sync_mode` để kết quả không lưu trong lịch sử
  yêu cầu của fal.ai. Nếu dự án có ảnh không được phép đưa ra ngoài công ty, đừng bật
  cutout thật cho dự án đó.
- Khi tách nền lỗi, Terminal đang chạy ThumbDesk in dòng `fal.ai cutout failed` kèm mã lỗi
  của fal.ai. Thẻ Cutout agent báo lỗi bằng tiếng Việt, và ảnh gốc không bị ảnh hưởng.
- Muốn tắt: bỏ `cutout` khỏi `REAL_AGENTS` rồi bật lại ThumbDesk.
