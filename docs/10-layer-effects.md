# 10 · Lớp con trong layer: hiệu ứng và chỉnh sáng riêng một layer

Ngày 06/12/2026. Yêu cầu của Henry: mỗi layer cần các lớp con nhỏ để đánh sáng hoặc làm viền cho ảnh, đủ như phần mềm đối thủ.

## 1. Đối thủ làm thế nào

| Phần mềm | Lớp con dưới một layer | Chỉnh sáng chỉ cho một layer | Ghi chú |
|---|---|---|---|
| Photoshop | Layer Style (fx) hiện thành danh sách con, mỗi dòng có mắt tắt bật: Stroke, Drop Shadow, Outer Glow, Inner Glow, Inner Shadow, Bevel & Emboss, Color/Gradient/Pattern Overlay, Satin. | Adjustment layer (Brightness/Contrast, Curves, Levels, Hue/Saturation, Exposure…) kẹp (clipping mask) vào layer bên dưới, hiện thụt vào dưới layer đó. | Chuẩn của nghề. Thumbnail YouTube hay dùng: viền trắng quanh người đã tách nền, phát sáng, đổ bóng, đánh sáng viền (Inner Glow), sáng riêng mặt. |
| Photopea | Giống Photoshop: Layer Style và adjustment kẹp, đọc ghi PSD. | Có (clipping mask). | Chạy trên web, miễn phí. Gần nhất với ThumbDesk. |
| Canva | Không có danh sách con; mỗi phần tử có bảng Edit: Shadows (Glow, Drop, Outline, Curved), Duotone; chữ có Effects (Shadow, Lift, Hollow, Outline, Neon…). | Adjust riêng từng ảnh (Brightness, Contrast, Saturation, Temperature…). | Dễ dùng nhưng không tắt bật từng hiệu ứng, không xuất PSD có lớp. |
| Figma | Mỗi layer có danh sách Effects (Drop shadow, Inner shadow, Layer blur, Background blur) và nhiều Stroke, mỗi dòng có mắt. | Không có adjustment; dùng fill và blend. | Danh sách hiệu ứng gọn, thêm bằng nút "+". |
| Pixlr E | Layer Styles: Stroke, Shadow, Glow, Inner Glow. | Adjustment áp thẳng vào layer (sửa điểm ảnh). | Bản rẻ của Photoshop. |

Kết luận: chuẩn chung là **danh sách hiệu ứng con dưới mỗi layer, mỗi dòng tắt bật được, sửa lại được bất cứ lúc nào, không đụng vào ảnh gốc**, cộng với **chỉnh sáng/màu chỉ cho một layer**. Năm thứ thumbnail cần nhất: viền, đổ bóng, phát sáng ngoài, đánh sáng viền (Inner Glow), chỉnh sáng/màu riêng layer.

## 2. ThumbDesk làm gì (v1)

Mỗi layer ảnh, chữ, hình và nét vẽ có danh sách `effects` (tối đa 8 dòng). Mỗi dòng có `isVisible` (mắt), sửa được, xoá được, kéo thứ tự không cần.

| Loại | Tên trên màn hình | Thông số | PSD |
|---|---|---|---|
| `stroke` | Outline | màu, độ dày 1–60, độ đậm | Layer Style · Stroke (outside) |
| `shadow` | Drop shadow | màu, độ đậm, góc, khoảng cách 0–200, độ nhoè 0–100 | Layer Style · Drop Shadow |
| `glow` | Outer glow | màu, độ đậm, cỡ 1–100 | Layer Style · Outer Glow |
| `rimLight` | Rim light | màu, độ đậm, cỡ 1–100 | Layer Style · Inner Glow (edge) |
| `light` | Light and colour | sáng, tương phản, bão hoà, tông màu (như layer Adjust) | Adjustment layer kẹp vào layer (clipping), tắt bật được |
| `extrude` | 3D depth | màu gần, màu xa (không bắt buộc), góc -180–180 (45 là xuống bên phải), độ sâu 1–80 đơn vị, độ đậm | Layer ảnh riêng `<layer> · 3D depth` ngay dưới layer (docs/04) |

Thứ tự vẽ, giống Photoshop: chỉnh sáng/màu áp vào điểm ảnh của layer trước; rồi đổ bóng và phát sáng nằm dưới layer; viền nằm ngoài mép layer; đánh sáng viền nằm trong mép layer. Độ mờ (opacity) của layer áp lên cả hiệu ứng.

**3D depth (`extrude`, 07/12/2026, docs/12 #8):** khối chữ 3D cho chữ và hình. Mặt khối là hình của layer cộng viền Outline đang bật. Mặt đó được chồng từng lớp một điểm ảnh theo góc, dài bằng độ sâu. Lớp xa vẽ trước, lớp gần vẽ sau, vào một bộ đệm riêng, nên các lớp không lộ qua nhau. Có màu xa thì màu đổi dần từ màu gần (sát chữ) tới màu xa (cuối khối). Cả khối đặt dưới layer với độ đậm của nó. Thêm từ "Add effect" thì khối nằm dưới viền và phát sáng, màu là màu chữ tối hơn 45%. Ô sửa có nút "Darker shade of the fill" và "Add second shade". Text agent đề xuất được khối 3D, độ sâu bị kẹp 2–40 (docs/02).

Trust rules: ảnh gốc không bị sửa (hiệu ứng vẽ lại mỗi lần render). Hiệu ứng do agent đề xuất đi qua Keep/Discard như mọi thay đổi; lịch sử ghi người thêm.

Ba nơi vẽ cho ra cùng một ảnh: trình duyệt, máy chủ (chấm điểm, xuất PNG/JPG) dùng chung một hàm điểm ảnh trong `packages/shared` (`lib/layer-effects.ts`); PSD ghi thành Layer Style và adjustment kẹp, Photoshop tự vẽ.

## 3. Màn hình

- Layers: dưới mỗi layer có hiệu ứng là các dòng con thụt vào (biểu tượng fx), mỗi dòng có mắt và nút xoá. Bấm dòng con để sửa.
- Properties: mục "Effects" với nút "Add effect" (Outline, Drop shadow, Outer glow, Rim light, Light and colour, 3D depth) và các ô thông số của dòng đang chọn.
- Có mẫu nhanh cho thumbnail: "Sticker outline" (viền trắng 12 + bóng) cho người đã tách nền.

## 4. Chưa làm ở v1

Bevel & Emboss, Satin, Pattern/Gradient Overlay, Inner Shadow, nhiều viền chồng nhau, layer mask vẽ tay, Curves/Levels. Mở PSD có Layer Style: chưa đọc (xem mục 5).

## 5. Đã làm và đã kiểm tra (06/12/2026)

- Dữ liệu: `effects` trên layer ảnh, chữ, hình, Drawing; API kiểm bằng Zod (màu `#RRGGBB`, tối đa 8, loại đã biết).
- Điểm ảnh: `packages/shared/src/lib/layer-effects.ts`. Viền đo khoảng cách chính xác (distance transform), dày đúng số điểm ảnh; bóng và phát sáng làm mềm bằng ba lần box blur (gần Gauss).
- Trình duyệt (`canvas/render.ts`) và máy chủ (`render-document.ts`) gọi cùng hàm. So hai bản vẽ một thiết kế thật có viền, bóng, sáng viền, chỉnh sáng và phát sáng chữ: lệch thêm chỉ ở mép chữ, vốn đã lệch khi không có hiệu ứng.
- PSD: Layer Style và layer chỉnh màu kẹp, đọc lại bằng `ag-psd`.
- Giao diện: dòng con ở Layers, mục Effects ở Properties, mẫu "Add sticker outline", lịch sử ghi từng thao tác.
- Test: 8 test điểm ảnh và kế hoạch PSD (shared), 1 test vẽ máy chủ, 1 test API (lưu, từ chối giá trị sai, ẩn thì không vẽ, file ảnh gốc không đổi).

Chưa làm: mở PSD có Layer Style vẫn bỏ qua hiệu ứng (trừ Stroke của chữ như trước); agent chưa đề xuất hiệu ứng (trừ 3D depth của Text agent).

## 6. 3D depth đã kiểm tra (07/12/2026)

- Hàm điểm ảnh chung: khối đi đúng góc, đúng độ sâu, đổi màu tới màu xa, bắt đầu từ viền; bản vẽ riêng cho PSD (`extrudePixels`) trùng từng điểm ảnh với bản vẽ trực tiếp (3 test shared).
- Máy chủ vẽ khối dưới hình và dưới chữ, khớp hàm chung (1 test).
- So trình duyệt Chromium với máy chủ trên một thiết kế có hai chữ và một hình mang khối 3D (một khối có màu xa, một khối có viền và bóng): lệch trung bình 0,21/255.
- PSD dựng trên trình duyệt, đọc lại bằng `ag-psd`: mỗi khối là một layer ngay dưới layer của nó.
