# 04 · Xuất PSD và bộ hồ sơ

## 1. Mục tiêu

Khi YouTube hoặc bên thứ ba hỏi "thumbnail này ai làm, làm thế nào", DIGINOVATE đưa ra
được một bộ file cho thấy: ảnh gốc là của mình, thumbnail được dựng qua từng layer và
từng bước, có người thật ra yêu cầu, chỉnh tay và quyết định.

Phần quan trọng nhất là **file PSD mở được bằng Photoshop, còn nguyên layer**.

## 2. Nguyên tắc trung thực

Hồ sơ ghi đúng ai làm từng layer và từng bước. Phần AI làm ghi là AI làm, kèm người đã
duyệt. Không có tuỳ chọn nào ẩn hay đổi nhãn phần AI làm.

Lý do: một hồ sơ ghi sai sẽ mất giá trị ngay khi bị kiểm tra, và kéo theo nghi ngờ với
mọi hồ sơ khác của công ty. Bằng chứng mạnh đến từ phần người có thật: ảnh gốc tự chụp,
thao tác tay, câu yêu cầu, quyết định giữ hoặc bỏ. Phần mềm ghi lại đầy đủ những thứ đó.

Chưa tra cứu YouTube chấp nhận loại bằng chứng nào trong từng loại khiếu nại. Cần người
phụ trách chính sách kênh xác nhận trước khi coi bộ hồ sơ này là đủ.

## 3. Bộ file xuất ra

Một file zip, tên theo dự án:

```
barn-first-start/
├── thumbnail-1280x720.jpg     ảnh cho YouTube: mỗi kích thước × định dạng đã chọn,
├── thumbnail-1920x1080.png    nén vừa mức dung lượng đã chọn (mặc định dưới 2 MB)
├── thumbnail.png              không nén
├── design.psd                 file thiết kế theo layer
├── originals/                 ảnh gốc chưa chỉnh, giữ tên file ban đầu
│   ├── IMG_2033.jpg
│   └── …
├── edit-history.pdf           lịch sử cho người đọc
├── edit-history.json          lịch sử cho máy đọc, có chuỗi hash
├── ownership-statement.pdf    chủ sở hữu, người thiết kế, ngày tạo
├── reference-note.pdf         đã học gì từ thumbnail mẫu
└── manifest.json              danh sách file, sha256, thời điểm, tóm tắt
```

Người dùng chọn file nào đưa vào. Bỏ `design.psd` thì giao diện cảnh báo.

Về giới hạn dung lượng: YouTube Studio nhận thumbnail tới 2 MB. Mức cao nhất của phần
mềm là 2 000 000 byte; hai mức nhẹ hơn là 1 MB và 400 KB. Cách nén ở
`docs/01-product-spec.md`, mục 6.

## 4. Cấu trúc layer trong PSD

Từ trên xuống, đúng thứ tự trong `DesignDocument`:

| Layer trong PSD | Loại | Nguồn gốc ghi trong tên layer |
|---|---|---|
| `Text · It runs` | Chữ, sửa được | `[You · AI resized]` |
| `Shape · arrow` | Hình vẽ, đã chuyển thành ảnh | `[Henry]` |
| `Drawing` | Nét cọ vẽ tay, đã chuyển thành ảnh | `[Henry]` |
| `Adjustment · area` | Layer chỉnh màu có mask theo vùng đã khoanh | `[Henry]` |
| `Adjustment · light and color` | Layer chỉnh màu | `[AI · approved by Henry]` |
| `Character · mechanic` | Ảnh + mask | `[Your photo IMG_2041 · AI cut-out]` |
| `Props · pickup truck` | Ảnh | `[Your photo IMG_2038]` |
| `Background · barn` | Ảnh | `[Your photo IMG_2033]` |
| `Rejected options` (nhóm, ẩn) | Ảnh phẳng của phương án bị loại | `[AI · rejected by Henry]` |
| `Originals` (nhóm, ẩn) | Ảnh gốc chưa chỉnh | `[Your photos]` |

Quy tắc tên layer: `<Nhóm> · <tên> [<nguồn gốc>]`. Nguồn gốc lấy từ `provenance` của
layer, không cho sửa tay.

**Ba tuỳ chọn:**

| Tuỳ chọn | Bật (mặc định) | Tắt |
|---|---|---|
| Original photos as hidden layers | Có nhóm `Originals` | Không có nhóm, file nhỏ hơn; ảnh gốc vẫn nằm trong `originals/` |
| Keep text editable | Layer chữ sửa được | Chữ thành ảnh |
| Keep masks | Mask tách nền giữ riêng, bật tắt được | Mask áp thẳng vào ảnh |

## 5. Cách làm kỹ thuật

Thư viện đề xuất: **`ag-psd`** (đọc và ghi PSD, chạy được trên trình duyệt và Node, có sẵn
kiểu TypeScript). Hàm chính: `writePsd`, `writePsdBuffer`.

Hạn chế đã biết của `ag-psd`, phải xử lý:

- Hỗ trợ layer chữ chưa đầy đủ. Thư viện không tự vẽ lại ảnh của layer chữ, nên khi mở
  file có layer chữ do thư viện ghi, Photoshop sẽ hiện hộp thoại hỏi cập nhật layer chữ.
  Cách xử lý: tự vẽ ảnh của chữ từ canvas và gắn vào layer, để dù người mở chọn gì thì
  hình vẫn đúng. Ghi chú hành vi này vào `ownership-statement.pdf`.
- Chữ viết dọc có thể làm hỏng file. Bản đầu không cho chữ dọc.
- Font phải có trên máy người mở thì mới sửa chữ được. Layer chữ ghi tên PostScript của
  font, là tên Photoshop dùng để tìm font (ví dụ `Anton-Regular`, `BeVietnamPro-Black`).
  Mười ba font có sẵn đều miễn phí theo SIL OFL; người mở cần cài chúng.
- **Font tổ chức tải lên (docs/12 #3) phải được cài trong Photoshop** trên máy người mở.
  PSD ghi tên PostScript đọc từ tệp font lúc tải lên; ghi chú của layer ghi tên họ font kèm
  "(font tải lên, cần cài trong Photoshop)". Không cài thì Photoshop thay bằng font khác khi
  sửa chữ; điểm ảnh của chữ vẫn đúng vì phần mềm vẽ sẵn từ canvas.
- Thư viện không tự vẽ lại ảnh tổng hợp. Phải tự vẽ ảnh phẳng 1280 × 720 từ canvas và gắn
  vào file làm ảnh xem trước.

Nơi dựng PSD: **trên trình duyệt, trong Web Worker**, vì các layer đã được vẽ sẵn ở đó.
Xong thì gửi file lên máy chủ; máy chủ tính sha256, lưu, rồi đóng zip. Máy chủ dùng
`sharp` để tạo JPG và PNG cuối, `pdfkit` cho ba file PDF, `archiver` để đóng zip.

**Phải làm thử trước (spike), trước khi code màn Export:** ghi một file PSD có đủ sáu loại
ở bảng mục 4, mở bằng Photoshop bản hiện hành, kiểm tra theo mục 7. Nếu layer chỉnh màu
không ghi được đúng, phương án lùi là xuất nó thành layer ảnh thường, tên
`Adjustment (baked)`.

Hình vẽ (mũi tên, khung, vòng tròn, hộp) được ghi thành layer ảnh thường, không phải shape
vector: trong Photoshop di chuyển và đổi cỡ được, không sửa lại được nét. Biểu tượng,
emoji và mũi tên cong (thêm 12/2026, `docs/12` #7 và #14) cũng vậy: mỗi cái là một layer ảnh
đã vẽ sẵn, tên layer là tên trong phần mềm, ví dụ `Icon · Fire`, `Emoji · Fire`,
`Curved arrow`. Ghi thành ảnh để PSD trùng từng điểm ảnh với thumbnail.png; shape vector do Photoshop tự vẽ lại thì không chắc trùng.
Khi thiết kế có emoji, `ownership-statement.pdf` ghi rõ emoji lấy từ Twemoji, giấy phép
CC-BY 4.0; có biểu tượng thì ghi Lucide, giấy phép ISC. Layer chỉnh màu
theo vùng được ghi kèm layer mask: trắng trong vùng đã khoanh, đen ở ngoài. Đã đọc lại file
bằng `ag-psd` và thấy đủ mask; chưa mở thử bằng Photoshop.

Hiệu ứng của layer (thêm 12/2026, `docs/10-layer-effects.md`):

- Outline, Drop shadow, Outer glow và Rim light được ghi thành Layer Style của chính layer đó
  (Stroke outside, Drop Shadow, Outer Glow, Inner Glow nguồn Edge); hiệu ứng đang ẩn được ghi
  ở trạng thái tắt, nên vẫn bật lại được trong Photoshop. Photoshop chỉ có một Outer Glow và
  một Inner Glow mỗi layer: phần mềm ghi cái đầu tiên đang bật.
- Light and colour được ghi thành layer chỉnh màu (Brightness/Contrast, Hue/Saturation) kẹp
  vào layer bên dưới (clipping mask), tên `<layer> · Light`, nằm ngay trên layer đó.
- Điểm ảnh của layer được ghi không kèm hiệu ứng, để Photoshop không vẽ hai lần. Chữ sửa được
  giữ viền và bóng riêng của chữ, hiệu ứng của layer đi sau.
- Đã đọc lại file bằng `ag-psd` và thấy đủ Layer Style và cờ clipping; chưa mở thử bằng
  Photoshop. Cách Photoshop vẽ bóng và phát sáng gần giống, không trùng từng điểm ảnh với
  ảnh xuất PNG.
- **3D depth (docs/12 #8):** Photoshop không có Layer Style nào giống khối 3D. Mỗi khối 3D
  được vẽ thành một layer ảnh riêng, nằm ngay dưới layer của nó, tên `<layer> · 3D depth`.
  Điểm ảnh lấy từ cùng hàm `extrudePixels` trong `packages/shared`, nên khớp với PNG. Khối
  3D ẩn thì layer đó ẩn. Đổi chữ trong Photoshop thì khối 3D không đổi theo: bạn sửa chữ ở
  ThumbDesk rồi xuất lại, hoặc tự vẽ lại khối.
- Drop shadow của layer nằm dưới chính layer đó trong Photoshop, nên bóng rơi lên layer
  3D depth bên dưới. Trong ThumbDesk bóng cũng nằm dưới layer và trên khối 3D; hai bản gần
  giống nhau. Đã đọc lại bằng `ag-psd` (07/12/2026): thứ tự layer và tên PostScript đúng;
  chưa mở thử bằng Photoshop.

Layer (thêm 12/2026, `docs/11-layers-gap-analysis.md`):

- Cách trộn và cờ clipping được ghi vào chính layer. Nhóm của người dùng thành thư mục cùng tên
  (các layer liền nhau của một nhóm). Mở PSD trong ThumbDesk thì thư mục cấp đầu thành nhóm,
  cách trộn và clipping được đọc lại.
- Vùng mờ được ghi thành layer mask xám phủ cả ảnh, nhân với mask có sẵn của layer.
- Chữ màu riêng được ghi thành style runs của layer chữ sửa được. Gradient trên chữ sửa được
  thành Gradient Overlay. Chữ có viền màu riêng cho từng đoạn, hoặc vừa có gradient vừa có
  chữ màu riêng, được ghi thành điểm ảnh, vì Photoshop không vẽ được giống hệt.
- Layer chỉnh màu dùng thông số mới (exposure, blur, vignette…) không có layer chỉnh màu tương
  ứng trong Photoshop: được ghi thành layer ảnh đã áp sẵn, tên có "Adjustment (baked)".
- Đã đọc lại file bằng `ag-psd`; chưa mở thử bằng Photoshop.

Sửa tay (thêm 12/2026):

- Layer Drawing (nét cọ) và hình tạo từ Lasso hoặc Pen được ghi thành layer ảnh thường, như
  các hình vẽ khác.
- Phần xoá tay, vùng làm mịn và vùng sao chép trên một layer ảnh được áp thẳng vào điểm ảnh của layer đó
  trong PSD, và phần xoá cũng nằm trong mask cắt nền khi bật "Keep masks". Ảnh chưa sửa vẫn
  có trong nhóm `Originals` và thư mục `originals/`.
- Layer ảnh đã gộp nét (`editedFileId`) được ghi bằng ảnh đã gộp; mask cắt nền đã nằm trong
  ảnh đó nên không còn layer mask riêng. Layer chữ, hình hoặc Drawing đã gộp thành ảnh là
  layer ảnh thường, không còn sửa chữ được trong Photoshop.
- Layer chữ sửa được có phần xoá tay: chữ giữ nguyên, phần xoá thành layer mask (trắng là
  hiện, đen là ẩn), vì Photoshop tự vẽ lại chữ. Khi tắt "Keep text editable", phần xoá áp
  thẳng vào ảnh chữ. Hình vẽ và layer Drawing có phần xoá thì áp thẳng vào ảnh.
- Layer chữ sửa được ghi thêm căn dòng (`justification`), khoảng cách dòng (`leading` = cỡ
  chữ × line height), khoảng cách chữ (`tracking`, tính bằng phần nghìn cỡ chữ) và chữ
  nghiêng (`fauxItalic`).
- Chiều ngược lại (mở PSD thành layer ở màn Design) mô tả ở docs/01 §4, mục "Mở file PSD".
- Đã đọc lại file bằng `ag-psd`: đủ layer, đúng ba giá trị chữ ở trên. Chưa mở bằng
  Photoshop, nên chưa biết Photoshop có hiện chữ căn giữa và chữ đã lật đúng như trên phần
  mềm không.

## 6. Lịch sử và manifest

`edit-history.json`: toàn bộ `design_events` của phương án được duyệt, mỗi dòng có
`seq`, thời điểm UTC, `actorType`, người hoặc agent, `action`, `summary`, `approvedBy`,
`prevHash`, `hash`.

`edit-history.pdf`: cùng nội dung, trình bày cho người đọc. Đầu trang có bảng tổng hợp:

| Mục | Cách đếm |
|---|---|
| Ảnh gốc do người tải lên | số `source_images` |
| Thao tác tay | số event `actorType = user` có patch |
| Quyết định của người | số lần Keep và Discard, cộng lần chọn phương án (ghi một lần, cùng thay đổi đầu tiên trên phương án vừa chọn; bấm xem phương án không ghi) và lần duyệt |
| Bước AI làm | số event `actorType = agent` |

Bốn con số này cũng là thẻ "Proof of human work" trên màn Export. Phải đếm từ dữ liệu
thật, không nhập tay.

`manifest.json`:

```json
{
  "project": "barn-first-start",
  "owner": "DIGINOVATE",
  "designer": "Henry",
  "createdAt": "2026-12-04T13:52:00Z",
  "exportedAt": "2026-12-04T14:15:00Z",
  "rubricVersion": 1,
  "score": 84,
  "files": [{ "path": "design.psd", "sha256": "…", "bytes": 25794969 }],
  "historyHeadHash": "…",
  "humanWork": { "originalPhotos": 6, "manualEdits": 14, "decisions": 9, "agentSteps": 19 }
}
```

## 7. Nghiệm thu

Mở `design.psd` bằng Photoshop và kiểm tra:

1. Số layer, tên, thứ tự đúng như cột "Inside the PSD" trên màn Export.
2. Bật tắt từng layer được; tắt hết các layer trên thì thấy đúng ảnh nền gốc.
3. Layer nhân vật có mask riêng; tắt mask thì thấy lại ảnh gốc chưa tách nền.
4. Layer chữ sửa được nội dung sau khi đồng ý cập nhật; hình hiển thị đúng với thumbnail.
5. Nhóm `Originals` và `Rejected options` ở trạng thái ẩn.
6. Ảnh tổng hợp của PSD trùng với `thumbnail.png`.

Kiểm tra bộ hồ sơ:

7. sha256 của từng file khớp với `manifest.json`.
8. Mỗi ảnh trong `originals/` có sha256 trùng với lúc tải lên.
9. Chuỗi hash trong `edit-history.json` kiểm tra lại được từ đầu đến cuối.
10. Không có layer hay event nào do agent tạo mà mang nhãn người làm.
11. Dự án chưa duyệt (điểm dưới 75) thì API từ chối xuất.
