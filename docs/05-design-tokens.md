# 05 · Design tokens

ThumbDesk dùng chung khung thiết kế của hệ sinh thái DIGINOVATE; chỉ khác màu nhấn.
Bản đầu chỉ có giao diện tối.

## 1. Màu

| Token | Giá trị | Dùng cho |
|---|---|---|
| `bg` | `#0F1419` | Nền ứng dụng |
| `surface` | `#171D24` | Thẻ, cột bên, thanh công cụ |
| `surface-2` | `#1E2630` | Nền ô nhập, nút gợi ý |
| `border` | `#2A323C` | Viền, đường kẻ |
| `border-strong` | `#3A4552` | Viền ô nhập, viền nút phụ |
| `text` | `#E8ECF1` | Chữ chính |
| `text-2` | `#8B96A5` | Chữ phụ, chú thích |
| `text-3` | `#5B6472` | Vô hiệu, placeholder |
| `accent` | `#E040C8` | Nút chính, bước đang mở, công cụ đang chọn, agent đang chạy |
| `accent-soft` | `rgba(224,64,200,0.12)` | Nền mục đang chọn, nút Keep |
| `on-accent` | `#0F1419` | Chữ trên nền màu nhấn |
| `canvas-ground` | `#222222` | Nền quanh canvas (xám trung tính, không ám màu) |
| `canvas-panel` | `#1B1B1B` | Dải phương án dưới canvas |
| `success` | `#30A46C` | Done, Pass, thanh điểm đạt |
| `warning` | `#F0B429` | Thanh điểm chưa đạt, cảnh báo thiếu PSD |
| `danger` | `#E5484D` | Below 75, Failed |
| `info` | `#4E80EE` | Chấm "ảnh gốc của bạn" |

Màu nhấn magenta được chọn vì không trùng màu cảnh báo và ít trùng tông thumbnail ô tô
(đỏ, cam, vàng). Cần đăng ký màu này vào bảng màu nhấn của hệ sinh thái.

**Màu chỉ nguồn gốc** (dùng ở Layers, History, Inside the PSD):

| Nguồn gốc | Màu chấm hoặc vạch | Nhãn chữ đi kèm |
|---|---|---|
| Ảnh gốc của người dùng | `#4E80EE` | Your photo |
| Người làm | `#E8ECF1` | You |
| AI làm, người duyệt | `#E040C8` | AI · you approved |

Luôn có nhãn chữ đi kèm, không dùng riêng màu.

## 2. Chữ

| Vai trò | Font | Cỡ / dòng | Đậm |
|---|---|---|---|
| Tiêu đề màn | Inter | 20 / 28 | 600 |
| Tiêu đề thẻ | Inter | 16 / 24 | 600 |
| Ô nhập mô tả | Inter | 14 / 20 | 400 |
| Giao diện mặc định | Inter | 13 / 18 | 400 |
| Chú thích | Inter | 12 / 16 | 400 |
| Số liệu, kích thước, dung lượng, giờ | JetBrains Mono | 13 / 18 | 400 |

Không dùng cỡ chữ trên 20 px trong giao diện. Chữ trên thumbnail là nội dung thiết kế,
không tính.

## 3. Khoảng cách và hình khối

- Lưới 4 px: 4, 8, 12, 16, 24.
- Lề màn 24 px. Khoảng cách giữa các thẻ 16 px. Đệm trong thẻ 16 px.
- Nút và ô nhập cao 32 px (gọn) hoặc 36 px; nút nhỏ trong thẻ 28 px; nút công cụ 36 × 36.
- Bo góc 6 px cho nút, ô nhập, nhãn; 10 px cho thẻ. Tròn hẳn chỉ dùng cho chấm trạng thái.
- Dùng viền thay cho bóng đổ.
- Vòng focus: 2 px màu nhấn, độ đậm 60%, lệch 1 px, trên mọi phần tử bấm được.

## 4. Kích thước khung

| Phần | Kích thước |
|---|---|
| AppBar | cao 52 px |
| Dải công cụ ngang (màn Design) | cao tối thiểu 44 px |
| Thanh công cụ dọc | rộng 48 px |
| Cột Layers | 220–250 px |
| Khung History (kéo được) | 200–520 px, mặc định 260 px |
| Cột AI team (màn Design) | 300–348 px |
| Cột đội agent (màn Resources) | 300–340 px |
| Canvas | 1280 × 720 logic, hiển thị tối đa 720 px bề ngang ở màn 1440 |

## 5. Tailwind

```js
// tailwind.config.js — DIGINOVATE shared tokens, ThumbDesk accent
extend: {
  colors: {
    bg: '#0F1419', surface: '#171D24', 'surface-2': '#1E2630',
    border: { DEFAULT: '#2A323C', strong: '#3A4552' },
    text: { DEFAULT: '#E8ECF1', 2: '#8B96A5', 3: '#5B6472' },
    accent: { DEFAULT: '#E040C8', hover: '#E65AD1', soft: 'rgba(224,64,200,0.12)' },
    'on-accent': '#0F1419',
    canvas: { ground: '#222222', panel: '#1B1B1B' },
    success: '#30A46C', warning: '#F0B429', danger: '#E5484D', info: '#4E80EE',
  },
  fontFamily: { sans: ['Inter', 'sans-serif'], mono: ['JetBrains Mono', 'monospace'] },
  borderRadius: { DEFAULT: '6px', card: '10px' },
}
```

## 6. Chữ trên giao diện

- Nhãn và nút: tiếng Anh, chỉ viết hoa chữ đầu câu.
- Chú thích và hướng dẫn: tiếng Việt, xưng "bạn", không dùng dấu chấm than.
- Không trộn hai ngôn ngữ trong cùng một nhãn.
- Nút nói rõ việc sẽ xảy ra và kèm số: "Export 7 files · 39.3 MB".
- Cùng một động từ suốt luồng: nút "Export" thì thông báo là "Exported".
- Trạng thái agent: Ready, Working, Done, Failed.
