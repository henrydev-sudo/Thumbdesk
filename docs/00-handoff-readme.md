# ThumbDesk — gói bàn giao cho code

Phần mềm thiết kế thumbnail YouTube của DIGINOVATE. Một cửa sổ, bốn bước:
**1 Resources → 2 Design → 3 Evaluate → 4 Export**. Đội AI Agent làm phần lớn thao tác,
người dùng đưa yêu cầu và duyệt.

Ngày đóng gói: 2026-12-04. Tên "ThumbDesk" là tên tạm, chưa tra nhãn hiệu chính thức.

## Trong gói có gì

| File | Dùng để làm gì |
|---|---|
| `CLAUDE.md` | Luật cho Claude Code / Cursor. Đặt ở gốc repo, công cụ tự đọc. Tiếng Anh. |
| `docs/01-product-spec.md` | Đặc tả 4 màn: việc của từng màn, vùng giao diện, trạng thái, tiêu chí nghiệm thu. |
| `docs/02-ai-agents.md` | 13 agent: đầu vào, đầu ra, lúc nào chạy, người duyệt ở đâu. |
| `docs/03-data-model-api.md` | Bảng dữ liệu, kiểu dữ liệu của file thiết kế, danh sách API. |
| `docs/04-psd-export.md` | Xuất PSD theo layer và bộ hồ sơ chứng minh quá trình thiết kế. |
| `docs/05-design-tokens.md` | Màu, chữ, khoảng cách, cấu hình Tailwind. |
| `docs/06-build-plan.md` | Thứ tự làm, prompt mở đầu cho từng giai đoạn, các việc còn phải quyết. |
| `prototype/` | Mã nguồn 4 màn bấm thử được và 2 thành phần dùng chung. Chỉ để tham khảo. |

## Cách dùng

1. Tạo repo `thumbdesk`, chép `CLAUDE.md` và thư mục `docs/` vào gốc repo.
2. Mở Claude Code tại repo, dán prompt "Giai đoạn 0" trong `docs/06-build-plan.md`.
3. Làm lần lượt từng giai đoạn. Mỗi giai đoạn có prompt riêng và tiêu chí xong việc.

Bản bấm thử chạy trực tiếp: https://claude.ai/artifact/UqFgsL73mCoPTqVDyLNYWH#page-simple
(trang "Thiết kế mới"). Trang "Bản cũ · 14 màn" là hướng đã bị loại, không code theo.

## Ba điều phải biết trước khi code

1. **Giữ phạm vi đơn giản.** Đây là một phần mềm thiết kế thumbnail, không phải hệ thống
   vận hành. Không thêm inbox, quản lý tranh chấp, cấu hình agent, phân quyền nhiều tầng.
2. **Bản bấm thử là giao diện giả lập.** Agent trong đó chỉ là hẹn giờ rồi đổi hình. Chưa có
   AI thật, chưa có file PSD thật, chưa nối YouTube hay TubeIQ.
3. **Hồ sơ phải ghi đúng sự thật.** Layer nào AI làm thì ghi AI làm. Không có tính năng nào
   đổi nhãn phần AI làm thành người làm. Xem `docs/04-psd-export.md`.

## Việc còn mở, cần anh Henry quyết

Danh sách đầy đủ ở cuối `docs/06-build-plan.md`. Ba việc chặn tiến độ:

- Xác nhận stack backend (Node + Fastify + PostgreSQL + Drizzle) và các thư viện mới
  (`react-konva`, `ag-psd`, `sharp`, `archiver`, `pdfkit`).
- Chọn nhà cung cấp AI cho tách nền, tạo ảnh và cho các agent ngôn ngữ.
- Tra nhãn hiệu cho tên ThumbDesk (dự phòng: HookFrame).
