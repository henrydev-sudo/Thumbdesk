# 11 · Layers: so với các phần mềm khác, ThumbDesk còn thiếu gì (06/12/2026)

Bản phân tích theo yêu cầu của Henry: "Layers, phân tích sâu xem thiếu tính năng nào so với các
phần mềm khác". Phần layer effects đã so ở `docs/10-layer-effects.md` và đã làm xong, nên ở
đây không nhắc lại.

Cập nhật 06/12/2026: đã làm toàn bộ mức 1 và mức 2, cho cả người dùng và agent. Xem mục 5. Mục 1
và mục 2 bên dưới giữ nguyên như lúc phân tích.

So với: Photoshop, Photopea, Canva, Figma, Pixlr. Nguồn:

- Trang hướng dẫn của Photopea: [Layers](https://www.photopea.com/learn/layers),
  [Other Layers](https://photopea.com/learn/other-layers).
- Trang hướng dẫn của Canva về layer, nhóm và căn:
  [layer-group-align](https://www.canva.com/help/article/layer-group-align/),
  [finding-and-arranging-layers](https://www.canva.com/en_au/help/finding-and-arranging-layers/).
- Hướng dẫn Photoshop về [cột Layers](https://helpx.adobe.com/photoshop/web/edit-images/manage-layers/layers-panel-overview.html).
- Bài của bên thứ ba:
  [blend mode trong Canva](https://www.temperstack.com/learn/canva/use-blending-modes/),
  [blend mode trong Pixlr](https://www.blog.123rf.com/exploring-blend-modes-in-pixlr-pro).
- Phần còn lại theo hiểu biết chung về các phần mềm này.

Những ô đánh dấu "?" là chưa kiểm được trên trang chính thức:

- Blend mode của Canva: chỉ có một bài của bên thứ ba, nói cần Canva Pro.
- Các tính năng của Pixlr E: chỉ có bài nói về Pixlr Pro.

## 1. ThumbDesk đang có gì

Mô hình layer:

- Có 6 loại layer:
  - ảnh
  - chữ
  - hình (chữ nhật, elip, mũi tên, đa giác)
  - nét vẽ tay
  - chỉnh màu
  - nhóm
- Mỗi layer có:
  - ẩn và hiện
  - một khoá
  - độ mờ
  - vị trí, cỡ, góc xoay, lật
  - nguồn gốc (ai làm)
- Effects: viền, bóng đổ, phát sáng ngoài, sáng viền, chỉnh sáng và màu riêng cho layer.

Cột Layers:

- ảnh thu nhỏ của từng layer
- kéo thả để đổi thứ tự
- chọn nhiều layer
- menu chuột phải: Rename, Duplicate, thứ tự, ẩn hiện, khoá, Delete
- dòng con cho từng effect

Sửa trên layer:

- Eraser, Lasso, Pen xoá một phần layer, ảnh gốc không đổi.
- Retouch làm mịn và sao chép.
- Gộp các nét sửa vào một ảnh mới.
- Căn layer vào mép khung, Fill hoặc Fit khung, ô Scale %.

Giới hạn hiện có:

- Người dùng không tự tạo nhóm. Nhóm chỉ do phần mềm tạo (nhóm phương án bị bỏ).
- Mask chỉ do Cutout agent làm.
- Layer chỉnh màu chỉ có 4 thanh: sáng, tương phản, bão hoà, sắc độ.
- Một layer chữ chỉ có một kiểu chữ và một màu.

## 2. Bảng so sánh

Ký hiệu: Có · Một phần · Không · ? (chưa chắc).

| Tính năng | Photoshop | Photopea | Canva | Figma | Pixlr | ThumbDesk |
|---|---|---|---|---|---|---|
| Blend mode (Multiply, Screen, Overlay…) | Có | Có | ? (Pro) | Có | ? | **Không** |
| Mask vẽ tay, viền mềm (layer mask) | Có | Có | Không | Một phần (mask bằng hình) | ? | **Một phần** (xoá cứng bằng Eraser, Lasso; mask của Cutout) |
| Mask chuyển dần (gradient) để ảnh tan vào nền | Có | Có | Không | Có (hình gradient làm mask) | ? | **Không** |
| Clipping mask (ảnh lồng trong chữ, trong hình) | Có | Có | Một phần (khung ảnh, chữ lồng ảnh) | Có | ? | **Một phần** (chỉ Light trong Effects) |
| Nhóm do người dùng tạo | Có | Có | Có | Có | Có | **Không** |
| Chữ nhiều màu, nhiều cỡ trong một layer | Có | Có | Có | Có | Có | **Không** |
| Chữ tô gradient hoặc tô bằng ảnh | Có | Có | Một phần | Có | ? | **Không** |
| Layer màu phẳng, gradient (fill layer) | Có | Có | Có (phần tử gradient) | Có | ? | **Một phần** (hình chữ nhật một màu) |
| Layer chỉnh màu: Curves, Levels, Exposure, Vibrance, Color balance | Có | Có | Một phần (bộ chỉnh ảnh) | Không | Một phần | **Không** (chỉ 4 thanh) |
| Làm mờ, làm nét, vignette | Có | Có | Có | Một phần (blur) | Có | **Không** |
| Căn và chia đều giữa các layer | Có | Có | Có | Có | Có | **Một phần** (chỉ căn vào khung) |
| Sao chép và dán style giữa các layer | Có | Có | Có | Có | ? | **Không** |
| Khoá riêng: vị trí, điểm ảnh, độ trong | Có | Có | Một phần | Có | ? | **Không** (một khoá chung) |
| Ẩn hiện, độ mờ, đổi tên, kéo thả thứ tự | Có | Có | Có | Có | Có | Có |
| Ảnh thu nhỏ từng layer | Có | Có | Có | Không | Có | Có |
| Effects (viền, bóng, phát sáng) | Có | Có | Một phần | Một phần | Có | Có |
| Tìm và lọc layer, nhãn màu | Có | Một phần | Không | Có (tìm) | Không | Không |
| Merge down, flatten | Có | Có | Không | Không | Có | Một phần (gộp nét sửa) |
| Smart object (sửa ảnh không mất gốc) | Có | Có | Không cần | Không cần | ? | Có sẵn theo cách khác (layer ảnh luôn trỏ ảnh gốc) |
| Layer comps, nhiều trạng thái | Có | Không | Không | Một phần (variants) | Không | Có theo cách khác (phương án A, B, C) |

## 3. Cái thiếu ảnh hưởng nhiều nhất tới thumbnail YouTube

Xếp theo việc người làm thumbnail cần hằng ngày, không theo số tính năng.

**Mức 1 · Nên làm trước**

1. **Chữ nhiều màu trong một layer.**
   - Thumbnail hay tô một hai từ khoá màu khác, ví dụ "THẺ BỊ **TỪ CHỐI**".
   - Hiện phải tách thành hai layer chữ rồi căn tay, và PSD ra cũng thành hai layer.
   - Cách làm gợi ý: chữ chia thành các đoạn, mỗi đoạn có màu, viền và cỡ riêng.
   - PSD ghi được nhiều kiểu trong một layer chữ (ag-psd hỗ trợ style runs).
2. **Blend mode.**
   - Cần cho ánh sáng, khói, lửa, bụi, quầng sáng đặt bằng Screen hoặc Add, bóng tối bằng
     Multiply, tăng tương phản bằng Overlay.
   - Đây là kỹ thuật cơ bản của thumbnail điện ảnh.
   - Canvas trình duyệt và sharp đều có sẵn phép trộn, PSD có trường blend mode.
   - Phải giữ trình duyệt và máy chủ ra cùng một ảnh, như đã làm với effects.
3. **Mask mềm và mask chuyển dần.**
   - Để ảnh nhân vật, ảnh nền phụ tan dần vào nền thay vì đường cắt cứng.
   - Cách làm gợi ý: Eraser có độ mềm, công cụ "Fade edge" kéo một đường gradient.
   - Lưu thành mask riêng (file mới), ảnh gốc giữ nguyên.
4. **Nhóm do người dùng tạo.**
   - Gom chữ cùng mũi tên, hoặc nhân vật cùng hiệu ứng, để di chuyển, ẩn, đổi cỡ cùng lúc.
   - Hiện máy chủ từ chối thêm nhóm bằng tay. Mô hình đã có loại `group`, PSD đã ghi được nhóm.

**Mức 2 · Làm sau mức 1**

5. **Ảnh lồng trong chữ hoặc trong hình** (clipping cho mọi layer). Kiểu chữ lớn có ảnh bên trong,
   ảnh nằm trong khung tròn.
6. **Thêm chỉnh màu:**
   - Exposure, Vibrance, Curves đơn giản
   - Vignette (tối góc, rất hay dùng)
   - Làm mờ nền (bokeh giả để nhân vật nổi)
   - Làm nét
7. **Căn và chia đều giữa các layer đang chọn** (căn trái theo nhau, chia đều khoảng cách).
8. **Sao chép và dán style:** chép viền, bóng, màu của một layer chữ sang layer chữ khác.
9. **Chữ tô gradient** (chữ vàng chuyển cam rất hay gặp).

**Mức 3 · Không cần, hoặc ThumbDesk đã có cách khác**

- Tìm layer, nhãn màu: thumbnail thường chỉ 5 đến 15 layer.
- Merge down, flatten: PSD cần giữ layer để chứng minh quá trình thiết kế. Gộp làm mất dấu ai
  làm gì, ngược quy tắc tin cậy.
- Smart object: layer ảnh của ThumbDesk luôn trỏ ảnh gốc, đổi cỡ không làm mờ ảnh.
- Layer comps: đã có phương án A, B, C.
- Khoá riêng từng loại: một khoá chung là đủ cho bản đầu.

## 4. Lưu ý khi làm

- Mỗi tính năng mới phải ra cùng một ảnh trên trình duyệt, ảnh máy chủ vẽ (chấm điểm, xuất file)
  và PSD, giống cách đã làm cho effects.
- Agent cũng nên dùng được:
  - Text agent đề xuất tô màu từ khoá.
  - Color agent đề xuất blend mode cho ánh sáng.
  - Mọi thay đổi vẫn là đề xuất, người dùng giữ hoặc bỏ.
- Nguồn gốc layer giữ nguyên. Một nhóm hay một mask do người làm ghi "edited by you". Không đổi
  phần agent làm thành người làm.
- Ước lượng công: mỗi việc ở mức 1 khoảng 1 đến 2 ngày (gồm hai bộ vẽ, PSD, test). Chữ nhiều màu
  và mask mềm nặng nhất.

## 5. Đã làm (06/12/2026)

Cả 9 việc của mức 1 và mức 2 đã làm. Mỗi việc ra cùng một ảnh trên trình duyệt, ở ảnh máy chủ vẽ
(chấm điểm, xuất file) và trong PSD. Đã so ảnh trình duyệt với ảnh máy chủ: lệch trung bình dưới
1,3 trên 255.

| Việc | Người dùng | Agent |
|---|---|---|
| 1. Chữ nhiều màu | Bôi đen chữ, chọn Words color, Words outline, Words size | Text agent tô và phóng to từ khoá (`highlights`, có `size`) |
| 2. Blend mode | Mục Blend, 16 cách trộn | Color agent đặt cách trộn cho layer ánh sáng |
| 3. Mask mềm | Fade Bottom, Top, Left, Right, Oval; Eraser có Softness | Layout agent làm ảnh mờ dần (`fades`) |
| 4. Nhóm | Ctrl+G, nút Group, menu nhóm ở cột Layers | Layout agent gom nhóm (`groups`) |
| 5. Clipping | "Clip to layer below", Ctrl+Alt+G | Layout agent kẹp layer (`clips`) |
| 6. Thêm chỉnh màu | Exposure, Vibrance, Temperature, Shadows, Highlights, Curves, Blur, Sharpen, Vignette | Color agent dùng các thông số mới, đề xuất đường cong (`curves`); làm mờ riêng ảnh nền |
| 7. Căn, chia đều | Align to Each other hoặc Canvas; Distribute | Không cần: layout agent đặt vị trí trực tiếp |
| 8. Copy, paste style | Ctrl+Alt+C, Ctrl+Alt+V, nút trong Properties | Không cần |
| 9. Gradient | Gradient fill cho chữ và hình | Text agent tô gradient (`gradient`) |

Khác với gợi ý ở mục 3:

- Vùng mờ (fade) lưu thành thông số trên layer (hướng, độ dài), không lưu thành file mask riêng.
  Ảnh gốc vẫn không đổi; vùng mờ đi theo layer khi dời hay đổi cỡ; PSD ghi thành layer mask.
- Nhóm chỉ một cấp: nhóm không chứa nhóm. Nhóm là nhãn trên từng layer, các layer của một nhóm luôn
  nằm liền nhau.
- Clipping không đi qua layer chỉnh màu: layer kẹp tìm layer ảnh, chữ hoặc hình gần nhất bên dưới.

Curves (07/12/2026):

- Layer chỉnh màu có mục Curves trong Properties: một đường chung (RGB) và một đường riêng cho
  Red, Green, Blue. Kéo điểm để uốn, bấm vào chỗ trống để thêm điểm (tối đa 7 điểm mỗi đường), bấm
  đúp hoặc bấm Remove point để bỏ điểm. Phím mũi tên dời điểm 1 đơn vị, giữ Shift dời 10. Ô Input,
  Output để gõ số. Có sẵn Contrast S, Brighten, Darken, Fade blacks, Warm; Reset để bỏ đường cong.
- Đường cong đi qua đúng các điểm, không vồng quá điểm. Đường riêng của từng màu chạy trước, đường
  chung chạy sau, như Photoshop. Thứ tự trong một layer: Blur, Sharpen, các thanh sáng và màu, Curves,
  rồi Vignette.
- PSD ghi thành layer Curves, tắt bật được trong Photoshop. Layer có thêm Blur, Sharpen hoặc Vignette
  thì vẫn ghi thành ảnh đã chỉnh như trước.
- Color agent đề xuất đường cong. Máy chủ làm tròn, giới hạn 0 đến 255, xếp lại thứ tự, bỏ điểm thừa
  và bỏ đường thẳng trước khi đưa cho bạn.

Cỡ chữ riêng cho từng đoạn (07/12/2026):

- Bôi đen chữ trong ô Text, đặt Words size từ 50 đến 200 phần trăm cỡ của layer. Reset selected
  words trả lại màu, viền và cỡ của layer.
- Mọi chữ trên một dòng đứng chung một đường chân chữ. Dòng cao theo chữ lớn nhất trên dòng đó, nên
  dòng có chữ to đẩy các dòng dưới xuống. Khoảng cách chữ (letter spacing) và độ dày viền không đổi
  theo cỡ.
- Cảnh báo dấu tiếng Việt chạm dòng trên tính theo cỡ từng chữ: chữ to ở dòng dưới cần nhiều chỗ hơn.
- PSD ghi mỗi đoạn với cỡ chữ riêng và khoảng dòng riêng, để dòng nằm đúng chỗ như trên ảnh. Mở PSD
  có chữ nhiều cỡ thì giữ lại các đoạn đó.
- Text agent đặt `size` cho từ khoá. Máy chủ giới hạn 0,5 đến 2 lần và tăng khoảng dòng nếu chữ to
  làm dấu chạm dòng trên.
- Khi so ảnh, phát hiện máy chủ đo chữ font JetBrains Mono rộng hơn trình duyệt một chút ở mọi đoạn.
  Đã sửa; chữ canh giữa hoặc canh phải bằng font này giờ cũng khớp trình duyệt.

Còn hạn chế:

- Layer Sharpen hoặc Vignette nằm trên cùng làm mỗi lần vẽ lại mất khoảng 0,4 giây trên máy thử.
  Blur và các layer bên dưới đã được nhớ đệm nên nhanh hơn.
- PSD mới được đọc lại bằng `ag-psd`, chưa mở thử bằng Photoshop.
- Test agent chạy bằng câu trả lời giả lập, chưa chạy với model thật.
