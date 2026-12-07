# 12 · Còn thiếu gì để làm được mọi thumbnail, nhanh nhất (07/12/2026)

Đánh giá lại cả phần mềm sau khi đã làm xong `docs/08` (#1 đến #21), `docs/11` (công cụ layer,
Curves, cỡ chữ từng từ) và bản thương mại `docs/09`. Câu hỏi: người dùng còn phải ra phần mềm
khác, hoặc còn mất thời gian ở đâu, khi làm các kiểu thumbnail YouTube hay gặp?

Cách đánh giá: đọc mã và tài liệu hiện tại, so với 16 kiểu thumbnail phổ biến và với số đo thời gian
ở `docs/08` mục 2. Lần này không bấm thử từ đầu đến cuối; số phút ở mục 3 là ước lượng.

## 1. Kết luận ngắn

- Công cụ dựng layer đã đủ cho gần hết thumbnail. Có:
  - layer ảnh, chữ, hình, nét vẽ, chỉnh màu, nhóm
  - effects, cách trộn, kẹp, vùng mờ dần
  - chữ nhiều màu và nhiều cỡ, chữ tô gradient
  - Curves, vignette, làm mờ nền, làm nét
  - xuất PSD giữ layer
- Chỗ người dùng vẫn phải ra phần mềm khác là **chuẩn bị ảnh**: mở rộng ảnh dọc thành ngang, xoá vật thừa, làm nét
  ảnh mờ, lấy khung hình từ video. Ở dự án phim thật, việc này chiếm 17 trên 41 phút.
- Chỗ mất thời gian nhất trong phần mềm là **làm lại từ đầu mỗi tập**:
  - không bắt đầu được từ thumbnail đã duyệt của tập trước
  - không có kho logo, ảnh người dẫn và sticker của kênh
  - chỉ có 3 font
- Làm 6 việc ở mức 1 (mục 4) thì một thumbnail của kênh đã quen ước còn khoảng 5 đến 8 phút, thay vì
  15 đến 25 phút.

## 2. Các kiểu thumbnail hay gặp: làm được chưa

Ký hiệu: Được · Được nhưng chậm · Chưa được.

| Kiểu thumbnail | Trạng thái | Cách làm hiện nay | Còn thiếu |
|---|---|---|---|
| Mặt người phản ứng, chữ to, một vật | Được | Create with AI, mẫu của chủ đề | Mặt phải có ảnh sẵn; AI không đổi được biểu cảm |
| Trước và sau, chia đôi | Được | Hai ảnh, hình chữ nhật, mũi tên | Không có thao tác chia đôi một bấm |
| So sánh VS hai bên | Được | Như trên, chữ VS | Như trên |
| Khoanh đỏ và mũi tên chỉ chi tiết | Được | Shape: Circle, Arrow; Brush | Mũi tên vẽ tay kiểu cong chỉ có bằng Pen |
| Phóng to một chi tiết (kính lúp) | Được nhưng chậm | Nhân bản ảnh, kẹp vào hình tròn, viền, mũi tên | Không có thao tác "phóng to vùng này" |
| Ảnh chụp màn hình, ứng dụng, tin nhắn | Được nhưng chậm | Tải file lên | Không dán được bằng Ctrl+V và không kéo thả vào màn Design |
| Danh sách TOP, số to | Được | Chữ, cỡ chữ từng từ | Không |
| Điện ảnh, tối, ánh sáng | Được | Cách trộn, Curves, vignette, glow | Không |
| Ảnh nền làm mờ, nhân vật nổi | Được | Làm mờ riêng ảnh nền, Cutout | Cần FAL_KEY hoặc chương trình cắt nền trên máy |
| Biểu tượng, emoji 😱 🔥 ✅ ❌ | Chưa được | | Không có bộ biểu tượng; font không có emoji màu |
| Logo kênh, logo thương hiệu | Được nhưng chậm | Tải lại mỗi dự án | Không có kho tài sản của kênh |
| Thumbnail theo loạt (cùng khung, mỗi tập đổi ảnh và chữ) | Được nhưng chậm | Mẫu của chủ đề chỉ giữ ô bố cục và kiểu chữ | Không bắt đầu được từ thiết kế đã duyệt của tập trước |
| Ảnh dọc từ điện thoại làm nền ngang | Chưa được | | Không mở rộng ảnh bằng AI |
| Xoá người hay vật thừa trong ảnh | Được nhưng chậm | Retouch Clone bằng tay | Không xoá vật bằng AI |
| Khung hình lấy từ video | Chưa được | Chụp màn hình ở phần mềm khác | Không lấy khung từ file video |
| Kiểu chữ riêng của kênh (font thương hiệu) | Chưa được | | Chỉ Anton, Inter, JetBrains Mono; không tải font lên được |

## 3. Thời gian: một thumbnail đang mất ở đâu

Theo `docs/08` mục 2, với các lỗi ở đó đã sửa:

| Bước | Hiện nay | Nguyên nhân chậm |
|---|---|---|
| Chuẩn bị ảnh ngoài phần mềm | 10 đến 17 phút | Mở rộng nền, xoá vật, làm nét, lấy khung video, cắt nền khi không có FAL_KEY |
| Mô tả, tải ảnh, chọn kênh và chủ đề | 2 đến 5 phút | Logo, ảnh người dẫn, sticker phải tải lại mỗi tập |
| Create with AI, 3 phương án | khoảng 25 giây | Nhanh |
| Sửa tay và nhờ AI sửa | 5 đến 15 phút | Dựng lại khung quen của kênh; mỗi thao tác 20 đến 40 giây |
| Chấm, Fix everything with AI, duyệt, xuất | 2 đến 4 phút | Đọc lý do chấm |

## 4. Danh sách thiếu, xếp theo tác động

### Mức 1 · Nên làm trước (bỏ được việc ra phần mềm khác, hoặc bớt nhiều phút nhất)

1. **Sửa ảnh bằng AI trong phần mềm** (mở rộng ảnh, xoá vật, làm nét).
   - Mở rộng ảnh: ảnh dọc hay ảnh hẹp thành 16:9, AI vẽ thêm phần còn thiếu.
   - Xoá vật: khoanh bằng Lasso, bấm "Remove with AI", AI vẽ lại chỗ đó.
   - Làm nét: phóng ảnh nhỏ hay khung video mờ lên 2 lần.
   - Chạy trên fal.ai như Cutout, đã có sẵn thư viện `@fal-ai/client`; model chọn ở trang Agents.
   - Theo quy tắc tin cậy:
     - kết quả là file mới, ảnh gốc giữ nguyên
     - layer ghi "AI edit"
     - người dùng giữ hoặc bỏ
     - tuyên bố sở hữu đếm số ảnh đã sửa bằng AI
   - Cần FAL_KEY. Không có khoá thì nút bị khoá kèm một câu lý do.
2. **Lấy khung hình từ video.**
   - Tải file video (mp4, mov) ở Resources, kéo thanh thời gian, bấm "Use this frame" (có thể chọn vài khung).
   - Trình duyệt tự cắt khung bằng thẻ `<video>` và canvas, không cần thư viện mới. File video
     không gửi lên máy chủ.
   - Khung được lưu như một ảnh gốc: sha256, giờ tải, ghi chú "khung 01:23 của file X".
   - Không tải video từ YouTube (điều khoản của YouTube); chỉ file của người dùng.
3. **Thêm font và tải font của kênh.**
   - Thêm khoảng 8 đến 10 font đậm có đủ dấu tiếng Việt, giấy phép OFL (ví dụ Be Vietnam Pro,
     Montserrat, Oswald, Roboto Condensed, Bangers…). Kiểm từng font có đủ dấu trước khi đưa vào.
   - Chủ tổ chức tải font TTF hoặc OTF của kênh. Font lưu như file, dùng được ở trình duyệt, ở
     máy chủ vẽ (chấm điểm, xuất file) và ghi tên trong PSD.
   - Nhận diện kênh chọn được các font này.
   - Phải giữ trình duyệt và máy chủ ra cùng một ảnh, như đã làm với effects.
4. **Bắt đầu từ thumbnail đã duyệt của tập trước** ("Start from this design").
   - Trong menu dự án gần đây: tạo dự án mới với thiết kế đã duyệt của dự án cũ (layer, effects,
     chỉnh màu). Người dùng chỉ thay ảnh và chữ.
   - Layer chép giữ nguyên nguồn gốc (của agent vẫn là agent), lịch sử ghi "copied from <dự án>".
     Ảnh gốc chép sang dự án mới bằng cùng file và cùng sha256, không tải lại.
   - Đây không phải sản xuất hàng loạt: mỗi lần một dự án, người dùng vẫn duyệt.
   - **Cần Henry duyệt.** CLAUDE.md cấm "template libraries"; việc này chép một dự án chứ không
     phải thư viện mẫu, nhưng nên hỏi trước.
5. **Kho tài sản của kênh** (logo, ảnh người dẫn đã tách nền, sticker hay dùng).
   - Gắn vào kênh, cạnh nhận diện kênh. Trong Add image có mục "From this channel".
   - Mỗi tài sản là ảnh gốc lưu một lần với sha256. Ảnh người dẫn được cắt nền một lần rồi dùng lại.
   - Agent đọc được danh sách. Ví dụ Layout đặt logo vào góc quen của kênh.
   - **Cần Henry duyệt** (thêm dữ liệu cho kênh, không thêm màn hình mới).
6. **Dán và kéo thả thẳng vào màn Design, chép layer.**
   - Ctrl+V một ảnh (ảnh chụp màn hình) hay kéo file vào canvas để thêm layer, như ở Resources.
   - Ctrl+C và Ctrl+V layer giữa các phương án A, B, C và giữa các dự án, giữ nguồn gốc.
   - Nhỏ, nhưng dùng nhiều lần mỗi thumbnail.

### Mức 2 · Làm sau mức 1 (mở thêm kiểu thumbnail, bớt thao tác lặp)

7. **Biểu tượng, emoji và nhãn có sẵn.**
   - Bộ biểu tượng hay dùng: dấu tích, dấu X, cảnh báo, mũi tên lên xuống, ngọn lửa, đồng hồ, tiền.
     Biểu tượng là hình vector nên sửa được màu, viền, effects.
   - Emoji màu: cần thêm font emoji (giấy phép OFL) cho máy chủ vẽ.
   - Nhãn chữ trong khung: "NEW", "FREE", giá tiền, "LIVE".
8. **Kiểu chữ dùng lại một bấm.**
   - Lưu kiểu của một layer chữ (font, màu, viền, bóng, effects) thành kiểu của kênh, áp cho chữ
     khác. Hiện có chép và dán kiểu (Alt+C, Alt+V) nhưng không lưu qua các dự án.
   - Thêm hiệu ứng chữ nổi khối (3D, nhiều lớp bóng lệch), kiểu rất hay gặp. Effects hiện chỉ có viền, bóng,
     phát sáng.
9. **Thao tác ghép sẵn.**
   - "Phóng to vùng này": chọn vùng, tự tạo vòng tròn phóng to có viền và mũi tên chỉ về chỗ cũ.
   - "Chia đôi trước và sau": hai ô ảnh cạnh nhau, đường chia, hai nhãn.
   - Cả hai đều dựng từ công cụ đã có (kẹp, viền, hình), nên PSD vẫn giữ layer.
10. **Thêm phương án giống phương án đang chọn.**
    - Nút "More like this": Idea agent làm 2 bản biến thể của phương án đang chọn (đổi chữ, đổi bố cục
      hoặc đổi màu), để có bản cho A/B test mà không làm lại từ đầu.
11. **AI chỉnh mặt người: biểu cảm, ánh sáng.**
    - Làm mặt ngạc nhiên hơn, chỉnh ánh sáng nhân vật cho khớp nền.
    - Rủi ro: dễ làm mặt người thật khác đi. Chỉ cho ảnh người dùng tự tải, ghi "AI edited face",
      và cảnh báo trong tuyên bố sở hữu. **Cần Henry duyệt** vì chạm tới hình ảnh người thật.

### Mức 3 · Nhỏ, làm khi tiện

12. Bảng phím tắt (bấm `?`), và phím tắt Ctrl+C, Ctrl+V, Ctrl+J cho layer.
13. Chấm điểm nhanh hơn: Critic có lần tới 145 giây (`docs/08` mục 2). Chấm nháp bằng model nhỏ
    khi đang sửa, chấm thật khi duyệt.
14. Mũi tên cong vẽ tay (một kiểu Shape), kiểu mũi tên nhiều nét.
15. Tự đề xuất bố cục cho ảnh vừa thêm (Layout agent chạy khi thêm ảnh, vẫn là đề xuất).

## 5. Không nên làm (ngoài phạm vi theo CLAUDE.md)

- Sản xuất hàng loạt: nhiều thumbnail một lần từ danh sách tiêu đề.
- Thư viện mẫu dùng chung cho mọi khách, và kho ảnh stock.
- Hộp thư, danh sách dự án đầy đủ, bình luận và duyệt nhiều người.
- Cỡ ảnh khác 16:9 (Shorts, bài đăng cộng đồng): ThumbDesk chỉ làm thumbnail video.

Muốn làm những việc này thì Henry quyết trước.

## 6. Thứ tự gợi ý và công ước lượng

| Thứ tự | Việc | Công | Cần |
|---|---|---|---|
| 1 | #6 Dán, kéo thả, chép layer | 1 ngày | |
| 2 | #2 Khung hình từ video | 1 ngày | |
| 3 | #3 Font | 2 đến 3 ngày | Kiểm giấy phép từng font |
| 4 | #1 Sửa ảnh bằng AI | 3 đến 4 ngày | FAL_KEY, chọn model |
| 5 | #4 Bắt đầu từ thiết kế trước | 1 đến 2 ngày | Henry duyệt |
| 6 | #5 Kho tài sản của kênh | 2 đến 3 ngày | Henry duyệt, một migration |
| 7 | Mức 2 | 6 đến 9 ngày | #11 cần Henry duyệt |

Mỗi việc phải:

- ra cùng một ảnh ở trình duyệt, ở máy chủ vẽ và trong PSD
- có test
- giữ đủ 5 quy tắc tin cậy: ảnh gốc không đổi, lịch sử chỉ thêm, nguồn gốc không đổi nhãn, agent chỉ
  đề xuất, cổng 75 điểm ở API

## 7. Chưa kiểm trong lần đánh giá này

- Chưa bấm thử một thumbnail từ đầu đến cuối sau các lần sửa ngày 07/12. Số phút ở mục 1 và 3
  ước lượng từ `docs/08`.
- Chất lượng các model sửa ảnh của fal.ai với ảnh tiếng Việt thật: chưa thử, vì môi trường này
  không có FAL_KEY.
- Danh sách font ở #3 cần kiểm từng font có đủ dấu tiếng Việt trước khi đưa vào.

## 8. Đã làm (07/12/2026)

Henry duyệt làm hết 15 việc, kể cả #4, #5 và #11. Tất cả đã vào nhánh, kèm test.

| Việc | Đã làm |
|---|---|
| #1 Sửa ảnh bằng AI | Image agent có các chế độ: mở rộng ra 16:9, xoá vùng khoanh, làm nét. Kết quả là file mới, layer ghi "AI edit". |
| #2 Khung hình từ video | Chọn khung trong một file video ngay ở trình duyệt, lưu thành ảnh nguồn mới. |
| #3 Font | 13 font hiển thị có đủ dấu tiếng Việt, giấy phép để cạnh file font. Tổ chức tải font riêng lên. |
| #4 Bắt đầu từ thiết kế trước | "Start a new thumbnail from this design" ở Export, hoặc "Start from option …" trong menu Recent, tạo dự án mới. Bản chép lấy phương án đã duyệt; ảnh gốc dùng lại đúng file cũ. |
| #5 Kho tài sản của kênh | Lưu logo, ảnh nhân vật, khung vào kênh. Thêm vào dự án bằng một bấm. |
| #6 Dán, kéo thả, chép layer | Dán ảnh, kéo file vào canvas. Chép layer sang phương án khác hay dự án khác. |
| #7 Icon, emoji, nhãn | 24 icon Lucide, 48 emoji Twemoji, nhãn sẵn trong bảng Elements. |
| #8 Kiểu chữ của kênh, chữ 3D | Lưu kiểu chữ theo kênh. Thêm hiệu ứng chữ nổi khối 3D. |
| #9 Phóng to một vùng, so sánh trước/sau | "Magnify this area": ảnh phóng gấp đôi trong vòng tròn, có mũi tên chỉ vào. "Before / after": hai ảnh cạnh nhau, có vạch chia và hai nhãn. |
| #10 Thêm phương án giống cái này | Agent tạo thêm phương án theo phương án đang chọn. |
| #11 Sửa mặt | Đổi nét mặt và ánh sáng mặt, chỉ trên ảnh nhân vật. Tuyên bố sở hữu ghi "Cảnh báo: khuôn mặt đã bị AI sửa". |
| #12 Phím tắt | Ctrl+C, Ctrl+V, Ctrl+J. Phím "?" mở bảng phím tắt. |
| #13 Chấm nhanh | Chấm nháp bằng model rẻ hơn. Điểm nháp không bao giờ dùng để duyệt. |
| #14 Mũi tên cong | Mũi tên vẽ tay, kéo tay cầm để uốn. |
| #15 Đặt bằng AI | Sau khi thêm ảnh, có lời mời "Place with AI". Không bao giờ tự chạy. |

Migration: `0022_reuse`, `0023_speed` (`agent_settings.draft_model`, `evaluations.is_draft`),
`0024_fonts` (`org_fonts`, `channel_text_styles`).

Giá mới trong bảng giá Admin:

- `photo_edit`: 60 millicredit
- `face_edit`: 80 millicredit
- `critic_draft`: 10 millicredit

Đã quyết khi làm:

- Sửa ảnh và sửa mặt chỉ chạy trên fal.ai; không có bản thay bằng Claude.
- Thành viên tải font lên được; chỉ chủ tổ chức xoá được.
- PSD ghi font bằng tên PostScript. Icon và emoji được vẽ sẵn thành ảnh trong PSD.

Còn chưa kiểm:

- Model fal.ai thật cho từng kiểu sửa: tên trường và giá chưa thử, vì không có FAL_KEY.
- Mở PSD trong Photoshop.
- Model thật cho Text agent, Idea agent và chấm nháp.
