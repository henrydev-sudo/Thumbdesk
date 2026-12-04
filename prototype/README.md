# prototype/ — bản bấm thử, chỉ để tham khảo

Sáu file này là mã nguồn của bản bấm thử trên Claude Design.

| File | Là gì |
|---|---|
| `S1-Resources.dc.html` | Màn 1 |
| `S2-Design.dc.html` | Màn 2 |
| `S3-Evaluate.dc.html` | Màn 3 |
| `S4-Export.dc.html` | Màn 4 |
| `AppBar.dc.html` | Thanh trên cùng, dùng chung |
| `Thumb.dc.html` | Hình thumbnail giả lập vẽ bằng SVG |

## Cách đọc

- Phần trong `<x-dc>` là bố cục: lấy kích thước, màu, khoảng cách, chữ trên giao diện từ đây.
- Phần `class Component` ở cuối là hành vi: `state` là dữ liệu của màn, `renderVals()` là
  cách tính giao diện từ dữ liệu. Đọc để hiểu luồng bấm, không chép nguyên.
- `{{tên}}` là chỗ điền giá trị từ `renderVals()`. `<sc-for>` là vòng lặp, `<sc-if>` là
  điều kiện, `<dc-import>` là nhúng thành phần khác.

## Giới hạn

- Các file cần bộ chạy của Claude Design (`support.js`) nên không mở trực tiếp bằng trình
  duyệt được. Xem bản chạy tại:
  https://claude.ai/artifact/UqFgsL73mCoPTqVDyLNYWH#page-simple
- Agent là giả: hẹn giờ rồi đổi hình. Điểm số, số liệu A/B, dung lượng file là dữ liệu mẫu.
- Bản thử chưa được soát lại trên trình duyệt sau lần sửa cuối. Chỗ nào bản thử khác với
  `docs/01-product-spec.md` thì làm theo tài liệu.
- Kiểu viết style thẳng trong thẻ là quy ước của Claude Design. Bản thật dùng Tailwind và
  shadcn/ui theo `CLAUDE.md`.
