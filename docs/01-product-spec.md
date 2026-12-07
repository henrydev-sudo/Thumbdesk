# 01 · Đặc tả sản phẩm

## 1. Sản phẩm là gì

Một phần mềm thiết kế thumbnail YouTube chạy trên trình duyệt, dùng nội bộ DIGINOVATE.
Người dùng đưa tài nguyên và câu mô tả; đội AI Agent dựng thumbnail; người dùng chỉnh,
duyệt, rồi xuất file kèm bộ hồ sơ chứng minh quá trình thiết kế.

Người dùng: designer và người quản lý kênh của DIGINOVATE. Dùng trên máy tính, màn hình
từ 1280 px trở lên. Bản đầu chỉ có giao diện tối.

Ngoài phạm vi bản đầu: quản lý nhiều dự án kiểu inbox, sản xuất hàng loạt, thư viện mẫu,
quản lý tranh chấp, cấu hình agent, phân quyền nhiều tầng, bản điện thoại.

## 2. Khung chung

Một cửa sổ. Thanh trên cùng (`AppBar`, cao 52 px) có: logo, tên file đang làm, bốn bước
đánh số, và tên người dùng. Bấm vào bước nào thì sang màn đó. Bước đang mở được tô màu nhấn.

Mỗi màn có đúng **một** nút tô màu nhấn, là hành động chính đưa người dùng sang bước sau.

| Bước | Màn | Việc duy nhất của màn | Nút chính |
|---|---|---|---|
| 1 | Resources | Nhận tài nguyên và yêu cầu | Create with AI → Open the 3 options |
| 2 | Design | Chỉnh thumbnail cùng đội AI | Evaluate |
| 3 | Evaluate | Chấm điểm, so sánh, A/B test | Approve and export |
| 4 | Export | Xuất file và hồ sơ | Export N files · X MB |

**Làm thumbnail mới từ một thiết kế cũ** (docs/12 #4, anh Henry duyệt 12/2026): menu dự án
gần đây (bấm tên file trên thanh trên cùng) có nút "Start a new thumbnail from this design"
ở mỗi dự án đã có thiết kế; màn Export của dự án đã xuất cũng có nút này (viền, không tô màu).
- Mỗi lần tạo đúng một dự án mới, cùng kênh, cùng chủ đề và mẫu thiết kế (nếu chủ đề còn).
  Không làm hàng loạt. Chỉ trong cùng tổ chức.
- Thiết kế được chép là phương án đã duyệt, đúng bản lúc duyệt. Chưa duyệt thì chép phương
  án đang làm, và dòng xác nhận nói rõ điều đó.
- Layer, hiệu ứng, chỉnh màu, nhóm và chữ được chép nguyên. Nguồn gốc giữ đúng: layer của
  agent vẫn là của agent, kèm người đã duyệt.
- Ảnh gốc mà các layer dùng được gắn vào dự án mới, trỏ tới đúng file cũ (cùng file, cùng
  sha256, không tải lên lại). Mỗi ảnh một dòng lịch sử ghi lấy từ dự án nào.
- Lịch sử dự án mới mở đầu bằng "Copied from <tên dự án> (option X, …)". Hồ sơ bản quyền
  ghi các ảnh gốc này là "từ dự án <tên>".
- Dự án mới mở ở màn Design, có dải "Thay ảnh và chữ cho tập này" (bấm Dismiss để ẩn).

**Phím tắt** (docs/12 #12): ở màn Design, phím "?" mở bảng "Keyboard shortcuts" liệt kê mọi
phím tắt. Bảng mở được từ nút bàn phím trên thanh công cụ Design và từ menu người dùng
(chế độ tài khoản). Bảng và bộ xử lý phím đọc chung một danh sách
(`apps/web/src/routes/design/design-shortcuts.ts`), có test kiểm tra hai bên khớp nhau.

File tham chiếu trong `prototype/`: `S1-Resources`, `S2-Design`, `S3-Evaluate`,
`S4-Export`, `AppBar`, `Thumb` (hình thumbnail giả lập bằng SVG, bản thật thay bằng canvas).

## 3. Màn 1 · Resources

**Việc:** người dùng đưa bốn loại tài nguyên rồi bấm một nút.

Bốn thẻ, xếp lưới 2 × 2, cột phải là đội agent của bước này.

1. **Describe the thumbnail.** Ô mô tả tự do (viết như nói với designer), ô tiêu đề video,
   và khối **Channel**:
   - Chọn kênh từ danh sách đã lưu, "Add channel" để thêm kênh, "Edit" để sửa tên và nhận
     diện của kênh đang chọn.
   - Mỗi kênh có thể lưu một **nhận diện thiết kế** (anh Henry yêu cầu, 12/2026): font, màu
     chữ, màu viền, màu của kênh, số chữ tối đa, viết hoa hay không, và ghi chú phong cách.
     Khi thêm kênh, ô "Save a design identity for this channel" cho chọn lưu hay không lưu.
     "Use this project's text style" lấy font và màu từ phương án đang mở.
   - Có nhận diện thì Idea agent dựng chữ của mọi phương án theo đúng font, viền, kiểu viết
     hoa đó, màu chữ chỉ lấy trong hai màu của nhận diện; mọi agent đọc nhận diện và ghi
     chú; Critic agent chấm tiêu chí "Matches the channel style" theo nhận diện. Không có
     thì AI tự chọn cho từng thumbnail.
   - **Channel assets** (docs/12 #5, anh Henry duyệt 12/2026): kho ảnh dùng chung của kênh,
     nằm ngay dưới nhận diện kênh, không có màn riêng. Mỗi ảnh có loại (Logo, Person, Prop,
     Graphic) và tên; lưu một lần kèm sha256, theo tổ chức, gỡ được (gỡ mềm, dự án đã dùng
     vẫn giữ ảnh). Tối đa 40 ảnh mỗi kênh. Ảnh người và đồ vật được cắt nền một lần, lần
     đầu dùng trong dự án; các lần sau dùng lại phần đã cắt (dấu chấm kèm chữ cho biết đã
     cắt hay chưa). Logo và Graphic giữ nguyên. Danh sách có đủ bốn trạng thái.
   - **Fonts (docs/12 #3):** khi sửa kênh có mục nhỏ "Fonts" để tải font riêng của tổ chức.
     Chỉ nhận TTF hoặc OTF, tối đa 5 MB. Máy chủ đọc chữ ký đầu tệp, không tin đuôi tệp.
     Tên font lấy từ bảng name của tệp. Tệp lưu một lần với sha256, như ảnh gốc. Mỗi dòng
     có chữ mẫu, định dạng, dung lượng, người tải. Font thiếu chữ tiếng Việt có chấm vàng
     "Thiếu n chữ tiếng Việt". Font tải lên hiện ở mọi ô chọn font (nhóm "Uploaded"), ở
     font nhận diện của kênh, ở kiểu chữ của mẫu thiết kế, và trong danh sách font của
     agent. Ô chọn font trong Properties có nút tải font ngay cạnh.
   - Ai trong tổ chức cũng tải font được. Chỉ chủ tổ chức (org owner) bỏ được font khỏi
     danh sách. Lý do: một font dùng chung cho mọi kênh, mọi thiết kế và mọi agent của tổ
     chức; một thành viên bỏ font sẽ đổi lựa chọn của cả nhóm. Bỏ font không xoá tệp:
     thiết kế đã dùng font đó vẫn vẽ và vẫn sửa được, chỉ không chọn mới được nữa.
   - Kênh nhớ chủ đề (topic standard) đã dùng. Dự án mới bắt đầu ở kênh của dự án gần nhất
     và ở chủ đề kênh đó dùng lần trước; đổi dự án chưa có chủ đề sang kênh khác thì nhận
     chủ đề của kênh đó. Cả hai đều ghi vào lịch sử.
2. **Source images, by layer.** Bốn vùng thả ảnh: Character, Background, Props, Graphics. Mỗi vùng
   tối đa 4 ảnh ở bản thử; bản thật đề xuất giới hạn 12 ảnh mỗi vùng, mỗi ảnh tối đa 25 MB (con số tạm, chỉnh được),
   nhận JPG, PNG, WebP. Ảnh gốc được lưu nguyên vẹn (xem luật "Originals are immutable").
   - **Graphics** là thứ đã làm sẵn: logo kênh, sticker, biểu tượng, huy hiệu. Ảnh ở vùng
     này được dùng nguyên như tải lên, Cutout agent không cắt nền. AI không tự đặt chúng
     vào phương án; người dùng thêm ở màn Design bằng công cụ thêm ảnh.
   - Thêm ảnh bằng bốn cách: kéo thả, bấm chọn file, trỏ chuột vào một vùng rồi dán ảnh
     đã copy (Cmd+V), hoặc dán link ảnh. Ảnh dán được đặt tên `pasted-<giờ>`.
   - **From a link** (dưới bốn vùng): dán link https của một ảnh (ảnh NextEp, CDN, ảnh chia
     sẻ trên mạng), chọn vùng, bấm "Add". Trỏ vào một vùng rồi dán link (Cmd+V) cũng được.
     Máy chủ tải ảnh về và lưu như ảnh tải lên: một lần, kèm sha256; link được ghi vào lịch
     sử. Chỉ nhận https ở cổng mặc định, tới địa chỉ trên Internet (không nhận máy nội bộ,
     kể cả sau chuyển hướng), tối đa 25 MB, và nội dung phải thật là JPG, PNG hoặc WebP.
     Link tới một trang web (không phải ảnh) được báo kèm cách lấy link ảnh. Link cần đăng
     nhập hoặc đã hết hạn thì tải ảnh về máy rồi thêm từ máy.
   - **From this channel**: chọn một ảnh trong Channel assets để đưa vào dự án. Ảnh trỏ tới
     đúng file đã lưu (không tải lên lại), nguồn gốc là ảnh của người dùng, vào vùng theo
     loại (Person → Character, Prop → Props, Logo và Graphic → Graphics); lịch sử ghi "from
     channel assets". Có cùng nút này trong bảng Add image của màn Design. Agent đọc danh
     sách ảnh của kênh trong ngữ cảnh nhưng vẫn chỉ đề xuất.
   - **From a video file** (docs/12 #2): chọn một file mp4, mov hoặc webm trong máy. Video
     phát ngay trong trình duyệt, không tải lên. Có thanh kéo, nút lùi và tiến một khung,
     và thời điểm đang xem. "Use this frame" (bấm được nhiều lần) vẽ khung hình đúng cỡ gốc
     của video rồi lưu thành ảnh gốc PNG vào vùng đã chọn, kèm ghi chú như "frame 01:23.4 of
     interview.mp4" trong lịch sử và hồ sơ. Video trình duyệt không mở được thì báo bằng
     tiếng Việt và gợi ý xuất một ảnh tĩnh từ phần mềm dựng phim. Có cùng nút này trong bảng
     Add image của màn Design.
   - Ảnh thả nhầm vùng thì chuyển sang vùng khác bằng nút mũi tên trên ảnh. Chỉ nhãn vùng
     đổi; file gốc, sha256 và thời điểm tải giữ nguyên, và việc chuyển được ghi lịch sử.
   - Ảnh nhỏ hơn mức nên dùng có nhãn "Low resolution" (chấm vàng kèm chữ): ảnh nền dưới
     1280×720, ảnh người cao dưới 500 px, đồ vật có cạnh dài dưới 400 px, graphic dưới
     120 px. Ảnh vẫn được nhận; nhãn chỉ báo trước là lên thumbnail dễ bị mờ.
3. **Topic standard.** Người dùng chọn chủ đề của thumbnail từ danh sách bộ tiêu chuẩn
   (trang Standards, mục 3a). Chủ đề quyết định điểm tối đa và hướng dẫn chấm của 8 tiêu
   chí, và mang theo ảnh tham chiếu của chủ đề. Thẻ hiện ảnh tham chiếu kèm điểm Research
   agent chấm, kênh, lượt xem, CTR nếu đã nhập. Nút "Score references" / "Score again" chạy
   Research agent. Không chọn chủ đề thì chấm bằng bộ tiêu chí mặc định v1, không có ảnh
   tham chiếu. Đổi chủ đề thì điểm cũ hết hiệu lực; dự án đã duyệt phải chấm và duyệt lại.
   Khi chủ đề có mẫu thiết kế (mục 3a), thẻ có hàng "Design template": ô "AI picks" (Idea
   agent chọn mẫu hợp cho từng phương án) và mỗi mẫu một ô có hình bố cục. Mẫu đã chọn
   dùng cho các phương án tạo sau đó; phương án đã có không đổi. Đổi chủ đề thì lựa chọn
   mẫu quay về "AI picks". Việc chọn mẫu được ghi vào lịch sử.
4. **Idea references.** Thumbnail mẫu để học ý tưởng, tối đa 12 mẫu. Thêm mẫu bằng một
   trong hai cách: dán link video YouTube (ThumbDesk tự lấy thumbnail, tên video và tên
   kênh) hoặc tải ảnh thumbnail lên. Dòng "học điều gì" không bắt buộc. Chọn một mẫu thì
   hiện hai bảng, mỗi bảng có nút cho agent AI làm việc:
   - **Idea from this thumbnail** (nút "Read idea with AI", Idea agent): hook, bố cục, kiểu
     chữ, màu và ánh sáng, cảm xúc, và những điều áp dụng cho video của mình.
   - **Standard of this thumbnail** (nút "Score standard with AI", Research agent): điểm của
     mẫu theo các tiêu chí của chủ đề (hoặc bộ mặc định), mỗi tiêu chí một câu nói mẫu làm
     gì, và tổng điểm. Bảng này là mốc so sánh ở màn Evaluate và Critic agent đọc nó khi
     chấm thiết kế.
   AI học ý tưởng, không sao chép hình ảnh của mẫu: các agent dựng thiết kế chỉ nhận phần
   chữ. "Create with AI" tự đọc ý tưởng của tối đa 4 mẫu chưa đọc trước khi dựng phương án.

**Đội agent bước này:** Brief, Cutout, Research, Idea. Mỗi agent là một thẻ có trạng thái
(Ready, Working, Done), một dòng mô tả việc hoặc kết quả, và nút Run / Run again.

**Brief theo yêu cầu.** Brief ghi lại tiêu đề và mô tả nó được viết từ. Khi người dùng đổi
một trong hai, thẻ Brief hiện dòng "Yêu cầu đã đổi. Brief tự viết lại trước agent cần nó."
và agent tiếp theo đọc brief (một lần chấm, Run the whole team, Fix everything with AI, hay
một agent chạy riêng) bắt đầu bằng Brief agent. Viết brief lỗi thì agent kia không chạy
trên brief cũ.

**Luồng chính:** bấm "Create with AI" → bốn agent chạy lần lượt → nút chính đổi thành
"Open the 3 options" và dẫn sang màn 2.

**Tạo lại:** "Create again with AI" chạy lại bốn agent với yêu cầu và ảnh hiện tại, thêm ba
phương án mới mang nhãn kế tiếp (D, E, F, rồi G, H, I…) và chọn phương án được gợi ý.
Phương án cũ và lịch sử của chúng không bao giờ bị xoá hay ghi đè; việc tạo thêm được ghi
vào lịch sử. Các màn hiện 6 phương án mới nhất cùng phương án đang chọn và phương án đã
duyệt; phương án cũ hơn vẫn được lưu. Một dự án có tối đa 24 phương án.

**Trạng thái phải có:**
- Trống: chưa có ảnh nào, vùng thả ảnh hiện một câu hướng dẫn và nút chọn file.
- Đang tải ảnh: thanh tiến độ trên từng ảnh.
- Lỗi: ảnh sai định dạng hoặc quá lớn thì báo ngay tại ảnh đó, nói rõ lý do và giới hạn.
- Thiếu: chủ đề chưa có ảnh tham chiếu, hoặc có ảnh chưa được chấm theo phiên bản tiêu chí
  hiện tại, thì thẻ 3 nói rõ và chỉ nút cần bấm. Vẫn đi tiếp được khi chưa có ảnh tham chiếu.
- Một agent lỗi: thẻ agent hiện Failed kèm lý do và nút Run again; các agent sau nó dừng.

**Nghiệm thu:**
- Không bấm được "Create with AI" khi chưa có mô tả hoặc chưa có ảnh nào.
- Sau khi tải lên, ảnh gốc có sha256 và thời điểm tải trong cơ sở dữ liệu.
- Dán link YouTube thì mẫu có ảnh thumbnail, tên video và tên kênh; link không phải YouTube bị từ chối kèm lý do.
- Bảng Idea và bảng Standard ghi rõ agent nào lập; kết quả giả lập có nhãn Simulated và không được dùng.

## 3a. Trang Standards (ngoài bốn màn)

Anh Henry duyệt thêm trang này ngoài phạm vi bốn màn của `CLAUDE.md` (12/2026). Mở từ nút
"Standards" trên thanh trên cùng hoặc "Manage standards" ở thẻ 3.

**Việc:** giữ bộ tiêu chuẩn chấm thumbnail cho từng chủ đề.

- Thứ tự các thẻ đi theo việc cần làm: mô tả chủ đề → Standard thumbnails → What the AI
  reads from them → Scoring criteria → Design templates.
- Cột trái: danh sách chủ đề (tên, phiên bản, số ảnh tham chiếu) và ô "New topic". Mỗi dòng
  có nút bút để sửa tên tại chỗ và nút thùng rác để xoá. Phần đầu trang của chủ đề đang mở
  cũng có "Rename" và "Delete topic".
- **Scoring criteria** (danh sách linh hoạt, anh Henry yêu cầu 12/2026; trước đó luôn cố
  định 8 tiêu chí): mỗi chủ đề có danh sách tiêu chí riêng, từ 3 đến 12 tiêu chí, vì mỗi
  loại nội dung cần cách chấm khác nhau. Chủ đề mới bắt đầu bằng 8 tiêu chí mặc định của
  mục 5. Người dùng làm được ba việc:
  - **Bỏ** tiêu chí không hợp (nút "Remove"; ví dụ bỏ "Face and emotion" ở chủ đề không
    có người trong ảnh). Tiêu chí mặc định đã bỏ thêm lại được.
  - **Thêm tiêu chí có sẵn** từ ô "Ready-made criterion…". Ngoài 8 tiêu chí mặc định có 6
    tiêu chí cho các loại nội dung khác: Result or change is visible, Product or object is
    clear, Shows one story moment, A number or fact stands out, Few, strong words, Mood
    fits the content. Mỗi tiêu chí có sẵn tên, câu mẫu và agent sửa.
  - **Tự viết tiêu chí** ("Write your own criterion"): đặt tên, điểm, ba dòng tiêu chuẩn và
    chọn agent nhận việc khi bấm "Fix with AI" (Layout, Text, Color, Retouch, hoặc không
    agent nào).
  Mỗi tiêu chí ít nhất 1 điểm, tổng phải bằng 100; nút "Balance to 100" chia lại điểm theo
  tỉ lệ đang có. Tên tiêu chí có sẵn không đổi được; tiêu chí tự viết đổi tên được. Ngưỡng
  duyệt vẫn là 75 trên 100 với mọi danh sách. Mỗi tiêu chí ghi tiêu chuẩn thành ba dòng:
  "What to look at" (xem gì), "Full points when" (thế nào thì trọn điểm) và "Low points
  when" (thế nào thì điểm thấp). Chủ đề mới có sẵn câu mẫu cho cả ba dòng; tiêu chí có sẵn
  còn thiếu thì có nút "Fill empty lines with defaults". Critic agent và Research agent đọc cả
  ba dòng khi chấm, và màn Evaluate hiện lại dưới từng tiêu chí ("Standard for this
  criterion"). Nút chính "Save as version N" lưu thành phiên bản mới; phiên bản cũ không
  bao giờ đổi, nên mỗi lần chấm luôn trỏ đúng bộ điểm đã dùng. Điểm chấm theo phiên bản cũ
  hiện là "đã cũ, chấm lại".
- **Standard thumbnails** (thẻ đầu tiên, trước đây gọi là Reference pictures): tối đa 24
  thumbnail đạt chuẩn của chủ đề do người dùng tải lên. Mỗi ảnh có tên, và kênh, lượt xem,
  CTR không bắt buộc. Không nhập thì cột Real result ở màn Evaluate để trống. Chọn một
  ảnh thì hiện ô nhập số liệu ngay cạnh ảnh và nút "Add and analyze with AI": một lần bấm
  vừa thêm ảnh vừa cho Research agent đọc ("Add only" thêm mà chưa đọc). Chọn nhiều ảnh
  một lúc thì ảnh được thêm ngay, số liệu nhập ở từng ảnh.
- **What the AI reads from them** (anh Henry yêu cầu, 12/2026): Research agent xem tối đa
  6 thumbnail chuẩn có kết quả tốt nhất (CTR, rồi lượt xem, rồi ảnh mới nhất) cùng số liệu
  người dùng nhập, và đề xuất hai thứ:
  - **Tiêu chí chấm:** cả danh sách tiêu chí cho chủ đề, mỗi tiêu chí có điểm tối đa (tổng
    100), ba dòng tiêu chuẩn và một câu "Why" nói ảnh nào dẫn tới đề xuất. Agent được đổi
    điểm và câu chữ, và khi ảnh cho thấy lý do rõ thì được đề xuất bỏ một tiêu chí (kèm lý
    do), thêm tiêu chí có sẵn hoặc viết tiêu chí mới cho chủ đề; nó không đổi được tên hay
    agent sửa của tiêu chí đang có. Bảng hiện điểm cũ gạch đi cạnh điểm mới, dòng mới có
    nhãn "New", dòng bị bỏ có nhãn "Removed from this topic". "Keep criteria · save as version N" lưu thành phiên bản mới, ghi là AI đề
    xuất và người dùng duyệt; "Discard" bỏ. Tiêu chí giống hệt hiện tại thì không đề xuất.
  - **Mẫu thiết kế:** tối đa 3 mẫu mỗi lần đọc, mỗi mẫu đọc từ một ảnh. Thẻ đề xuất vẽ các
    khung (Words, Person, Object, Band) đè lên chính ảnh gốc để người dùng kiểm tra agent
    đo đúng chưa, đặt cạnh sơ đồ của mẫu; kèm tên, "Use when" và bốn dòng mô tả phần nào
    đặt gì. "Keep template" đưa mẫu vào dùng, "Discard" bỏ.
  Chưa giữ thì chưa dùng: tiêu chí đề xuất không chấm gì, mẫu đề xuất không chọn được cho
  dự án và Idea agent không thấy. Trạng thái: chưa đọc (một câu và nút Analyze), đang đọc,
  lỗi (lý do và Analyze again), giả lập (nói rõ, không đề xuất gì), có ảnh thêm sau lần
  đọc (nhắc đọc lại). Mẫu đang chờ vẫn còn đó khi lần đọc sau lỗi.
- **Design templates:** anh Henry duyệt thêm mẫu thiết kế theo chủ đề (12/2026), dù
  `CLAUDE.md` ghi không làm thư viện template. Một mẫu là một bố cục: chữ nằm đâu và cỡ
  nào, người và đồ vật nằm trong khung nào, có dải màu sau chữ hay không, và kiểu chữ
  riêng nếu có. Mẫu không chứa ảnh hay nội dung chữ. Tối đa 12 mẫu mỗi chủ đề. Thêm mẫu
  bằng hai cách: "Add template" chọn một trong sáu bố cục có sẵn (người trái đồ vật phải,
  mặt lớn, đồ vật ở giữa, chữ trên dải đáy, hai nửa, chỉ có chữ), hoặc "Save as template"
  ở màn Design lấy bố cục và kiểu chữ của thiết kế đang mở. Mỗi mẫu sửa được tên, dòng
  "When to use it" (Idea agent đọc khi chọn mẫu), đổi bên trái phải ("Mirror"), và chọn
  kiểu chữ: theo nhận diện của kênh, hoặc font và màu riêng của mẫu. Thêm, sửa hay xoá
  mẫu không tạo phiên bản tiêu chí mới, nên điểm đã chấm vẫn còn hiệu lực. Xoá mẫu không
  đổi thiết kế đã dựng trên nó.
  Mỗi mẫu có thêm phần **What goes in each part**: bốn dòng Words (mấy chữ, nói gì, kiểu
  chữ), Person (ai, biểu cảm, chiếm bao nhiêu khung), Object (đồ vật gì, hiện thế nào),
  Background (cảnh gì, sáng hay tối). Research agent viết sẵn cho mẫu nó đề xuất; mẫu
  người dùng tự thêm thì ghi ở Edit, chưa ghi thì thẻ mẫu nhắc. Thẻ mẫu ghi ai làm ra
  mẫu: "You" hoặc "AI · Research agent, approved by you". Ở thẻ 3 của màn Resources, mẫu
  đang chọn hiện "Use when" và bốn dòng này ngay dưới hàng chọn mẫu.
- Xoá một chủ đề: nó rời khỏi danh sách; dự án đã chọn chủ đề đó vẫn đọc được, nhưng không
  chọn mới được nữa.

**Nghiệm thu:**
- Không lưu được bộ tiêu chí có tổng khác 100 hoặc thiếu tiêu chí, kể cả khi gọi thẳng API.
- Ngưỡng duyệt vẫn là 75/100 với mọi chủ đề.
- Đề xuất của Research agent chỉ có hiệu lực sau khi người dùng giữ; quyết định giữ hay bỏ
  không đổi lại được, và mẫu của agent luôn ghi là của agent.
- Lưu tiêu chí mới hay đổi chủ đề của dự án làm điểm cũ hết hiệu lực; API không cho duyệt
  bằng điểm chấm theo chủ đề hoặc phiên bản khác.

## 3b. Trang Agents (ngoài bốn màn)

Anh Henry duyệt thêm trang này ngoài phạm vi bốn màn của `CLAUDE.md` (12/2026). Mở từ nút
"Agents" trên thanh trên cùng, cạnh "Standards".

**Việc:** cài cách từng agent chạy và dạy nó, ở một chỗ, cho mọi dự án.

- Cột trái: 14 agent, mỗi dòng có chấm trạng thái và nhãn (Real, Simulated, hoặc Code với
  agent làm bằng code), version cài đặt đã lưu và nhãn "Trained" khi có hướng dẫn hay ví dụ.
- Đầu trang của agent: tên, việc của nó, trạng thái kèm lý do ("Theo cài đặt máy chủ: chạy
  thật", "Máy chủ chưa có khoá fal.ai…"), rồi năm số: Runs, Kept, Discarded, Failed, Last run.
- Thẻ **How it runs**: Mode (Auto theo `.env` của máy chủ, Real, Simulated); ô Language
  model (trống là model mặc định của máy chủ; khi máy chủ hỏi Claude qua cầu nối MCP thì
  phiên Claude tự chọn model và ô này ghi rõ điều đó); Image agent có ô Drawing model,
  Cutout agent có ô Background removal model (model trên fal.ai). Critic có thêm ô Draft score
  model (trống là dùng Language model): model rẻ hơn cho điểm nháp (`docs/12` #13).
- Thẻ **Training**: Instructions (tối đa 4000 ký tự) và tối đa 8 Examples (tình huống và
  câu trả lời mong muốn). Cả hai được nối sau khung lệnh cố định của agent, áp dụng cho mọi
  kênh và chủ đề; yêu cầu của người dùng trong từng thumbnail và định dạng câu trả lời vẫn
  đứng trên.
- Thẻ **System prompts**: từng khung lệnh agent gửi kèm (ví dụ Critic có "Score the design" và
  "Phone-size check"), nhãn Built-in hoặc Edited. Sửa thẳng trong ô; "Reset to built-in" đưa
  về khung gốc. Khung phải dài ít nhất 20 ký tự. Định dạng câu trả lời do ứng dụng kiểm tra
  bằng schema riêng, nên sửa khung không làm hỏng dữ liệu agent trả về.
- Cột phải: **Lessons it reads** (bài học của mọi kênh và chủ đề dành cho agent này hoặc
  cho mọi agent thiết kế; giữ, bỏ, cho nghỉ ngay tại đây), **Recent runs** (20 lần gần
  nhất: trạng thái, đề xuất, giữ hay bỏ, version cài đặt lúc chạy, dự án), **Saved versions**.
- Một nút accent: "Save as version N". Rời agent khi còn thay đổi chưa lưu thì hỏi trước.
- Agent làm bằng code (Export, Copyright, Test) chỉ có số liệu và các lần chạy.

**Ràng buộc:**

- Mỗi lần lưu là một version mới (`agent_settings`, chỉ thêm, không sửa). Mỗi lần chạy ghi
  version nó dùng (`agent_runs.settings_version`, 0 là cài đặt gốc).
- Lưu từ một version cũ bị từ chối (409), để hai người không ghi đè nhau.
- Real chỉ có tác dụng khi máy chủ có đủ khoá; thiếu thì agent vẫn chạy giả lập và trang
  nói thiếu gì.
- Agent vẫn chỉ đề xuất; cài đặt không cho agent ghi thẳng vào thiết kế.

## 4. Màn 2 · Design

**Việc:** chỉnh thumbnail đến khi ưng, bằng tay hoặc nhờ agent.

Bố cục từ trái sang phải:

- **Thanh công cụ dọc (48 px):** Move, Select area, Lasso, Crop, Brush, Eraser, Retouch,
  Pen, Shape, Text, Add image, Color picker, Zoom. Công cụ đang chọn có viền màu nhấn. Dải ngang phía
  trên hiện tên công cụ và một dòng hướng dẫn tiếng Việt, cùng các nút riêng của công cụ đó.
  Cả 13 công cụ đều dùng được (Lasso, Brush, Eraser, Retouch và Pen thêm 12/2026, Henry
  duyệt làm sớm hơn kế hoạch).
  - **Brush:** chọn màu và cỡ cọ rồi kéo để vẽ. Nét vẽ vào layer "Drawing" đang chọn; chưa
    chọn layer Drawing thì tạo layer Drawing mới của người dùng. Layer Drawing di chuyển,
    đổi cỡ, xoay được như layer hình.
  - **Eraser:** chọn một layer ảnh, chữ, hình hoặc Drawing rồi kéo để xoá. Phần xoá được lưu
    thành dữ liệu trên layer; file ảnh gốc không đổi (quy tắc tin cậy số 1), chữ vẫn sửa được
    và hình vẫn đổi cỡ được. Phần đã xoá đi theo chữ khi đổi cỡ chữ và theo hình khi đổi cỡ
    hình. Nút "Restore erased parts" ở cột Layers trả lại toàn bộ phần đã xoá.
  - **Retouch:** chọn một layer ảnh, rồi chọn một trong hai cách:
    - "Smooth": kéo qua chỗ cần làm mịn (nếp nhăn, da sần), ba mức Soft, Medium, Strong.
      "Remove smoothing" bỏ hết.
    - "Clone": giữ Alt (Option trên Mac) và bấm vào chỗ ảnh đẹp để lấy mẫu, hoặc bấm "Pick
      source" rồi bấm vào ảnh. Sau đó kéo qua vết xước, đốm hay chi tiết thừa: chỗ đó được
      vẽ lại bằng phần ảnh ở chỗ lấy mẫu, mép mềm. Nét đầu tiên chốt khoảng cách tới chỗ lấy
      mẫu, các nét sau giữ khoảng cách đó (vòng ngắm màu nhấn cho thấy đang lấy mẫu ở đâu).
      Lấy mẫu lại thì khoảng cách tính lại. "Remove cloned patches" bỏ hết.
    - Cả hai đều là dữ liệu trên layer; file ảnh gốc không đổi.
  - **Lasso:** kéo một đường tự do quanh một vùng. Sau đó chọn "Keep inside" (layer ảnh đang
    chọn chỉ còn phần trong đường vẽ), "Erase inside" (xoá phần trong đường vẽ), hoặc "Make a
    shape" (tạo một layer hình có viền đúng đường vừa vẽ, tô màu đang chọn). Cắt được layer
    ảnh, chữ, hình và Drawing.
    Với layer ảnh còn nút "Remove with AI": AI vẽ lại vùng khoanh để xoá vật ở đó (xem mục
    "Sửa ảnh bằng AI" bên dưới).
  - **Pen:** bấm từng điểm để vẽ đoạn thẳng; bấm rồi kéo để kéo ra tay nắm, đường đi cong
    mượt qua điểm đó (tay nắm hiện hai phía, màu nhấn). Bấm lại điểm đầu, bấm đúp vào điểm
    cuối hoặc nhấn Enter để khép; Backspace bỏ điểm cuối; Esc bỏ cả đường. Khép xong có ba
    nút như Lasso. Đường cong được lưu thành nhiều điểm sát nhau, nên sau khi khép không
    sửa lại tay nắm được.
  - Mỗi loại nét trên một layer (xoá, làm mịn, sao chép, vẽ) có tối đa 120 nét. Không phải
    dừng khi đủ số:
    - Layer ảnh: nét tiếp theo làm phần mềm gộp các nét cũ vào một file ảnh mới, rồi áp nét đó
      lên ảnh mới. Ảnh gốc giữ nguyên. Thanh trên cùng hiện "Merging edits" trong lúc gộp, và
      lịch sử có hai dòng: gộp và nét mới. Nút "Merge N edits into a new picture" ở cột
      Properties gộp ngay khi bạn muốn.
    - Layer Drawing: Brush sang một layer Drawing mới; Eraser và Lasso gộp layer thành một ảnh
      rồi xoá tiếp.
    - Layer chữ và hình: phần mềm không tự gộp, vì gộp xong thì không sửa chữ hay hình được
      nữa. Phần mềm báo, và bạn bấm "Merge into picture" ở cột Properties nếu muốn xoá tiếp.
    - Gộp là một bước lịch sử. Bấm Undo last change ngay sau khi gộp để quay về các nét cũ.
  - **Sửa ảnh bằng AI (thêm 12/2026, docs/12 #1 và #11):** chọn một layer ảnh, mục "AI edits"
    ở cột Properties và menu chuột phải của layer có "Expand to fill the frame with AI" (chỉ
    hiện khi ảnh chưa phủ kín khung và chưa tách nền), "Sharpen with AI" (ảnh tới 2048 px) và
    "Edit face" (chỉ với ảnh người bạn tải lên ở ô Character). "Edit face" mở ô chọn biểu cảm (More surprised,
    Happier, Angrier, Scared, Sad, Confident), ô gõ thêm, nút "Change expression" và nút
    "Relight to match the background". Xoá vật thì dùng "Remove with AI" của Lasso hoặc Pen.
    - Mỗi nút ghi giá credit. Bấm thì Image agent làm việc, tiến độ và đề xuất hiện ở cột AI
      team. Keep thì có layer mới ngay trên ảnh và layer đó được chọn, ảnh cũ ẩn ngay dưới
      (bật lại được); Discard thì không đổi gì. Ảnh gốc không bao giờ bị sửa. Lỗi thì "Try
      again" chạy lại đúng việc sửa đó.
    - Có khoá fal.ai (của tổ chức hoặc máy chủ) thì luôn sửa thật. Không có khoá: Image agent
      giả lập thì kết quả là ảnh mẫu có chữ "Simulated"; Image agent thật thì các nút tắt và
      ghi lý do một câu.
    - Layer sửa mặt ghi "AI edited face"; tuyên bố sở hữu khi xuất có cảnh báo khuôn mặt đã
      bị AI sửa.
  - **Effects (lớp con của một layer, thêm 12/2026, chi tiết ở `docs/10-layer-effects.md`):**
    layer ảnh, chữ, hình và Drawing có mục "Effects" ở cột Properties. "Add effect" thêm
    Outline (viền ngoài), Drop shadow, Outer glow, Rim light (sáng viền trong) hoặc Light and
    colour (sáng, tương phản, bão hoà, tông màu chỉ của layer đó); tối đa 8 dòng mỗi layer.
    Layer ảnh có nút "Add sticker outline" (viền trắng 12 và bóng mềm). Mỗi hiệu ứng hiện
    thành một dòng con thụt vào dưới layer ở cột Layers, có mắt để tắt bật và nút xoá; bấm
    dòng con để mở thông số ở Properties. Thanh trượt hiện kết quả trên ảnh khi kéo và lưu
    một bước lịch sử khi thả ("Set the outline size of Character to 12"). Hiệu ứng được vẽ
    lại từ điểm ảnh của layer mỗi lần hiển thị; ảnh gốc không đổi. Trình duyệt và máy chủ
    (Critic, xuất ảnh) dùng chung một hàm điểm ảnh nên ra cùng một hình.
  - **Blend, clip, fade (thêm 12/2026, `docs/11-layers-gap-analysis.md`):** layer ảnh, chữ,
    hình và Drawing có mục này ở cột Properties.
    - Blend: 16 cách trộn như Photoshop (Multiply làm tối, Screen làm sáng, Overlay tăng tương
      phản…). Cột Layers ghi tên cách trộn sau nguồn gốc layer.
    - "Clip to layer below": layer chỉ hiện trong phần có hình của layer ảnh, chữ hoặc hình gần
      nhất bên dưới (ví dụ ảnh nằm trong chữ). Layer bị kẹp có mũi tên nhỏ ở cột Layers. Menu
      chuột phải có "Clip to layer below" / "Release clipping", phím Ctrl+Alt+G.
    - Fade: Bottom, Top, Left, Right, Oval làm layer mờ dần về một phía; thanh Size đổi độ dài
      vùng mờ; tối đa 4 vùng mờ mỗi layer, mỗi vùng có nút xoá. Vùng mờ đi theo layer khi dời
      hay đổi cỡ; ảnh gốc không đổi.
    - Eraser có thêm thanh Softness: 0 xoá cứng, càng cao mép nét xoá càng mờ.
  - **Chữ (thêm 12/2026):** bôi đen vài chữ trong ô Text rồi chọn "Words color" hoặc "Words
    outline" để tô riêng các chữ đó; "Reset selected words" và "Reset all word colours" bỏ
    màu riêng. Sửa nội dung chữ thì màu riêng đi theo chữ của nó. "Gradient fill" (chữ và hình)
    tô hai màu From, To theo góc Angle.
  - **Layer chỉnh màu (thêm 12/2026):** ba nhóm thanh trượt: Light (Brightness, Contrast,
    Exposure, Shadows, Highlights), Colour (Saturation, Vibrance, Temperature, Hue), Detail
    (Blur, Sharpen, Vignette). Blur làm nhoè mọi thứ bên dưới, hợp để nền lùi ra sau nhân vật.
  - **Nhóm (thêm 12/2026):** chọn từ hai layer rồi bấm Ctrl+G, nút Group ở mục "N layers
    selected" hoặc "Group N layers" ở menu chuột phải. Các layer được dồn liền nhau dưới một
    dòng tiêu đề nhóm (mũi tên gập mở, mắt, khoá, tên đổi bằng bấm đúp, menu Ungroup). Bấm dòng
    nhóm hoặc bấm một layer của nhóm trên ảnh để chọn cả nhóm; giữ Ctrl (Cmd) khi bấm trên ảnh
    để chọn riêng một layer. Kéo layer vào giữa nhóm thì vào nhóm, kéo ra xa thì ra khỏi nhóm;
    kéo dòng nhóm dời cả nhóm. Ctrl+Shift+G bỏ nhóm. Xoá hết layer của nhóm thì nhóm tự mất.
  - **Nhiều layer đang chọn (thêm 12/2026):** "Align to" chọn Each other (căn theo nhau, trong
    khung bao quanh chúng) hoặc Canvas (dời cả khối vào mép hoặc giữa ảnh). "Distribute
    horizontally / vertically" chia đều khoảng cách, cần từ 3 layer.
  - **Copy style, Paste style (thêm 12/2026):** chép màu, viền, gradient, font, khoảng cách
    chữ, bóng, hiệu ứng, cách trộn và độ mờ của một layer rồi dán sang layer khác (Ctrl+Alt+C,
    Ctrl+Alt+V). Không chép nội dung, cỡ chữ, vị trí, vùng mờ hay phần sửa tay. Dán lên layer
    khác loại chỉ đổi những gì loại đó có.
  - **Select area:** kéo để khoanh một vùng chữ nhật (khung nét đứt). "Adjust this area"
    thêm một layer chỉnh sáng và màu chỉ tác động trong vùng đó; chỉnh bằng bốn thanh trượt
    Brightness, Contrast, Saturation, Hue ở cột Layers. Layer này nằm trên cùng nên đổi mọi
    thứ đang thấy trong vùng; kéo nó xuống dưới một layer để layer đó không bị đổi. Khi đang
    chọn một layer chỉnh vùng, "Move adjustment here" dời nó sang vùng vừa khoanh.
    - **Magnify this area (thêm 12/2026, `docs/12` #9):** chọn layer ảnh ở cột Layers, khoanh
      vùng trên ảnh đó rồi bấm nút. Phần mềm thêm một nhóm "Magnify · <ảnh>" gồm: vòng tròn
      có viền (White ring hoặc Red ring, chọn ở ô bên cạnh) và bóng mềm, đặt bên phía còn
      trống; bản sao của ảnh to gấp đôi, kẹp trong vòng tròn; vòng mảnh quanh vùng đã khoanh;
      mũi tên từ vùng tới vòng tròn. Ảnh gốc không đổi; bản sao giữ nguồn gốc của ảnh. Đều là
      layer thường, sửa được, PSD giữ đủ layer.
    - **Before / after split (thêm 12/2026):** hai ảnh đặt cạnh nhau, mỗi ảnh phủ kín một nửa
      khung và kẹp trong nửa đó, vạch trắng ở giữa, nhãn ở góc dưới mỗi nửa. Dùng hai ảnh đang
      chọn ở cột Layers (giữ Shift); không chọn thì dùng hai ảnh thêm sau cùng, ảnh cũ hơn bên
      trái. Nhãn là "Trước / Sau" khi tên hay mô tả video có dấu tiếng Việt, không thì
      "Before / After"; viết hoa nếu nhận diện kênh chọn chữ in hoa. Cả cụm thành nhóm
      "Before / after", nằm ở chỗ của ảnh cao hơn trong hai ảnh, nên chữ phía trên vẫn ở trên.
      Ảnh đang khoá thì phần mềm báo để bạn mở khoá trước.
  - **Shape:** chọn Arrow, Frame, Circle hoặc Box và một màu, rồi kéo trên ảnh để vẽ. Mũi tên
    chạy từ điểm bắt đầu kéo tới điểm thả. Giữ Shift để vẽ hình vuông, tròn đều, hoặc mũi
    tên theo bước 45°. Hình là một layer của người dùng: di chuyển, xoay, kéo tay nắm để đổi
    cỡ (viền giữ nguyên độ dày), đổi màu nền, màu và độ dày viền ở cột Layers.
    - **Curved arrow (thêm 12/2026, `docs/12` #14):** kéo từ đầu mũi tên tới đích; mũi tên
      cong sẵn về một phía. Khi chọn bằng Move, mũi tên có một nút tròn ở giữa: kéo nút đó để
      uốn, hai đầu đứng yên. "Hand-drawn" làm nét không đều như vẽ bằng bút dạ. Cột Properties
      có Thickness (độ dày nét) và Hand-drawn.
    - **Elements (thêm 12/2026, `docs/12` #7):** nút "Elements" mở khung có ba thẻ:
      - Icons: khoảng 40 biểu tượng nét (Lucide, giấy phép ISC). Thêm vào giữa ảnh với màu
        đang chọn; đổi Line color, Line width, Fill, cỡ và hiệu ứng như mọi hình.
      - Emoji: khoảng 50 emoji Twemoji (giấy phép CC-BY 4.0), giữ màu gốc; đổi cỡ và thêm
        hiệu ứng được. Thiết kế có emoji thì hồ sơ quyền sở hữu khi xuất ghi nguồn Twemoji.
      - Labels: NEW, FREE, LIVE, thẻ giá 99K, TOP 1, SALE. Mỗi nhãn là một nhóm hai layer
        thường (hộp và chữ) tên "Label · NEW"; sửa chữ, màu hay tách nhóm như mọi layer.
      - Ô tìm kiếm nhận tiếng Anh và tiếng Việt, có dấu hay không dấu ("lửa", "lua", "fire").
        Mục dùng gần đây đứng đầu (nhớ trong trình duyệt).
      - Biểu tượng, emoji và mũi tên cong được vẽ bằng nét vector, giống nhau ở trình duyệt,
        máy chủ và PSD (trong PSD là layer ảnh đã vẽ sẵn).
  - **Text:** "Add text" thêm một layer chữ của người dùng (font Anton, vàng viền đen) ở
    giữa ảnh; sửa nội dung, cỡ, màu, viền, bóng ở cột Layers như mọi layer chữ.
  - **Add image:** khung thêm ảnh ngay ở màn Design, không cần quay lại Resources.
    - Trên cùng: chọn vùng (Character, Background, Props, Graphics), bấm "Upload" hoặc kéo
      thả file vào khung. Ảnh JPG, PNG, WebP được lưu thành ảnh gốc của vùng đó, y như ở
      Resources (một lần, kèm sha256, cùng giới hạn cỡ và số ảnh mỗi vùng), rồi đặt ngay
      lên thiết kế thành layer mới; khung vẫn mở để thêm ảnh tiếp. Mỗi file có thanh tiến
      độ; file lỗi hiện lý do.
    - "From a link": như ở Resources, ảnh tải về vào vùng đang chọn rồi đặt lên thiết kế.
    - File PSD (chọn hoặc kéo thả) mở thành các layer, xem mục **Mở file PSD** dưới đây.
    - Bên dưới: ảnh gốc của dự án theo vùng (cùng dữ liệu với màn Resources). Bấm một ảnh
      để đặt nó thành layer mới ở giữa khung: ảnh Background phủ kín khung; ảnh khác nằm gọn
      trong 45% chiều rộng và 60% chiều cao khung, không phóng to quá cỡ gốc (docs/08 #14).
    Layer trỏ tới ảnh gốc đã lưu, không sao chép hay sửa ảnh gốc; nguồn gốc ghi "Your
    photo". Máy chủ chỉ nhận ảnh gốc của dự án và không nhận mask gửi kèm.
    - **Place with AI · <giá> (thêm 12/2026, `docs/12` #15):** ngay khi một ảnh được đặt thành
      layer mới (chọn, tải lên, và cả dán hoặc kéo thả khi có), một dòng mời hiện dưới thanh trên:
      "Place with AI" và "Dismiss". Không có gì tự chạy. Bấm thì Layout agent đề xuất chỗ đặt và
      cỡ cho riêng layer đó (có thể thêm mờ dần hoặc kẹp cho chính nó), thành một đề xuất thường
      để bạn giữ hoặc bỏ ở cột AI team; các layer khác không đổi. Giá là giá Layout agent. Dòng
      mời mất khi bạn bấm, bỏ qua, xoá layer đó hoặc đổi phương án.
  - **Mở file PSD:** trình duyệt đọc file (bằng `ag-psd`, trong Web Worker), tối đa 300 MB
    và 200 layer. Nhóm được mở ra (nhóm ẩn thì layer bên trong ẩn); layer mask áp vào độ
    trong suốt của layer. Mỗi layer ảnh thành một PNG và được lưu làm ảnh gốc: layer dưới
    cùng phủ kín khung vào vùng Background, còn lại vào Graphics (không bị cắt nền), hết
    chỗ thì sang Props rồi Character. Layer chữ thành layer chữ sửa được: nội dung, cỡ (gồm
    cả tỉ lệ của chữ), màu, viền (từ hiệu ứng Stroke), căn dòng, nghiêng; font đổi sang font
    gần nhất trong Anton, Inter, JetBrains Mono. File được đặt vừa khung 1280×720, giữ tỉ lệ,
    căn giữa. Tất cả layer vào thiết kế bằng một lần sửa ("Opened x.psd as N layers"), đúng
    thứ tự trong PSD, và được chọn sẵn để di chuyển cùng lúc. Không mang sang: layer điều
    chỉnh, clipping mask, chế độ hoà trộn, hiệu ứng khác ngoài Stroke, smart object chỉ lấy
    ảnh đã dựng; màn hình báo những phần bỏ qua. Dự án không đủ chỗ cho mọi layer ảnh thì
    không thêm gì và nói còn chỗ cho bao nhiêu ảnh; lỗi giữa chừng thì ảnh đã lưu vẫn ở
    Resources nhưng không layer nào được thêm. Nguồn gốc: ảnh là "Your photo", chữ là của
    người dùng; ThumbDesk không biết ai làm file PSD.
  - **Color picker:** bấm vào ảnh để lấy màu của điểm đó. Màu vừa lấy hiện trên dải ngang;
    "Use as fill" (với chữ là "Use as text color") hoặc "Use as outline" áp màu cho layer
    chữ hoặc hình đang chọn, và màu đó cũng thành màu vẽ hình tiếp theo.
  - Layer hình, layer chỉnh màu, chữ do người dùng thêm và layer ảnh xoá được bằng nút
    "Delete layer" hoặc phím Delete (ảnh gốc vẫn nằm trong dự án). Chữ do agent viết thì ẩn
    bằng nút mắt, không xoá.
  - Mỗi thao tác trên là một dòng lịch sử ghi người dùng làm; layer vẽ tay luôn ghi nguồn
    gốc "You", máy chủ bỏ qua nguồn gốc do trình duyệt gửi lên.
- **Thao tác nhanh với layer đang chọn** (thêm 12/2026, để bớt kéo thả bằng tay). Mỗi thao
  tác là một dòng lịch sử:
  - Hàng nút ở cột Layers: căn layer vào mép trái, giữa, phải, trên, giữa dọc, dưới của
    khung; "Bring to front", "Send to back"; "Flip horizontally" (lật trái phải, layer đứng
    yên tại chỗ) cho ảnh, chữ, hình và layer Drawing; với layer ảnh có thêm "Fill the canvas"
    (phủ kín khung) và "Fit inside the canvas" (nằm gọn trong khung), cùng ô "Scale %" (100%
    là đúng cỡ ảnh gốc; đổi cỡ quanh tâm ảnh, giữ góc xoay và chiều lật) kèm cỡ trên khung
    tính bằng px.
  - "Duplicate" (Ctrl+D) có ở mọi layer trừ nhóm. Bản sao giữ nguyên ghi nhận ai làm của
    layer gốc và thêm "edited by you": bản sao của chữ agent viết vẫn ghi là của agent (quy
    tắc tin cậy số 3). Trình duyệt gửi kèm id của layer gốc; máy chủ so bản sao với layer gốc
    và từ chối nếu nội dung khác. Bản sao của chữ agent viết thì xoá được (chữ gốc vẫn chỉ ẩn,
    không xoá).
  - Bấm vào tên layer ở đầu bảng thuộc tính để đổi tên. Tên mới cũng là tên layer trong PSD;
    phần ghi nguồn gốc không đổi theo.
  - **Chọn nhiều layer:** giữ Shift rồi bấm trên ảnh, hoặc giữ Shift, Ctrl (Cmd) rồi bấm ở
    cột Layers; Ctrl+A chọn mọi layer di chuyển được. Khi chọn nhiều: kéo để dời cả nhóm,
    phím mũi tên, căn cả nhóm vào mép khung (các layer giữ khoảng cách với nhau), Duplicate,
    ẩn hiện, khoá và xoá. Với công cụ Move, khung chọn bao cả nhóm: kéo góc để đổi cỡ cả nhóm
    (giữ tỉ lệ, chữ đổi cỡ chữ, hình đổi rộng cao), kéo tay cầm phía trên để xoay cả nhóm
    quanh tâm khung. Mỗi việc là một dòng lịch sử.
  - Kéo layer thì nó tự bắt dính vào mép khung và hai đường giữa, kèm đường dẫn màu nhấn;
    giữ Ctrl (hoặc Cmd) để kéo tự do.
  - Phím: mũi tên dịch 1 đơn vị, Shift + mũi tên dịch 10 (một loạt bấm liền nhau là một
    dòng lịch sử); `[` và `]` đổi thứ tự; Esc bỏ chọn; phím chọn công cụ V (Move), M (Select
    area), L (Lasso), C (Crop), B (Brush), E (Eraser), R (Retouch), N (Pen), U (Shape),
    T (Text), P (Add image), I (Color picker), Z (Zoom).
  - Layer chữ: chọn font và nút đổi nhanh chữ in hoa, chữ
    thường; căn dòng trái, giữa, phải; nút "Italic" (chữ nghiêng); "Letter spacing" (khoảng
    cách chữ) và "Line height" (khoảng cách dòng). Căn dòng chỉ thấy khác khi chữ có từ hai
    dòng. Font không có bản nghiêng riêng, nên chữ nghiêng là chữ thường nghiêng 12° quanh
    đường chân chữ, giống nhau trên trình duyệt, ảnh máy chủ vẽ và PSD (Faux Italic).
  - Font có sẵn (12/2026, docs/12 #3): Anton, Inter, JetBrains Mono và mười font tiêu đề đậm
    đủ dấu tiếng Việt, đều theo giấy phép SIL OFL: Be Vietnam Pro Black, Montserrat Black,
    Oswald Bold, Roboto Condensed Bold, Bangers, Barlow Condensed ExtraBold, Saira Condensed
    Black, Kanit Black, Paytone One, Bungee. Tệp giấy phép nằm cạnh font, trong
    `apps/web/public/fonts/licences` và `apps/api/assets/fonts/render/licences`. Sau đó là
    nhóm "Uploaded": font tổ chức đã tải lên. Trình duyệt và máy chủ vẽ cùng font, nên ảnh
    agent nhìn khớp với canvas (sai lệch trung bình dưới 1,3/255). Thiết kế cũ vẫn mở được: font cũ giữ nguyên.
  - **Channel text styles (docs/12 #8):** cuối Properties của layer chữ có danh sách kiểu chữ
    của kênh. "Save this style" lưu font, màu hoặc gradient, viền, bóng, hiệu ứng, khoảng
    cách chữ, chữ nghiêng và kiểu chữ hoa của layer thành một kiểu có tên. Bấm một kiểu để
    áp cho layer đang chọn: một dòng lịch sử, ghi là sửa của bạn, nguồn gốc layer không
    đổi. Kiểu đang khớp với layer có chấm "In use". Nút X xoá kiểu khỏi kênh; chữ đã dùng
    kiểu đó giữ nguyên. Tên kiểu không trùng trong một kênh, tối đa 40 kiểu.
  - Dấu tiếng Việt chạm dòng trên: chữ hoa mang hai dấu chồng (Ấ, Ồ, Ẫ) cần khoảng cách
    dòng lớn hơn, nhất là khi dòng trên có dấu nặng hay chữ có đuôi (g, y, p) và khi chữ có
    viền. Khi có thể chạm, dưới "Line height" hiện thẻ "Accents may touch" (chấm vàng kèm
    chữ) nói dòng nào và mức nên dùng, cùng nút "Set line height to 1.25" đặt luôn mức đó.
    Mức này tính theo số đo của chính font đang dùng: độ cao dấu chồng, độ sâu dấu nặng,
    ascent và descent (docs/12 #3). Font tải lên được đo lúc tải. Font không rõ số đo thì
    dùng quy tắc ước lượng cũ. Chỉ cảnh báo, không chặn.
  - Nút đồng hồ cạnh thanh zoom bật nhãn thời lượng "12:34" ở góc dưới phải, đúng chỗ YouTube
    đè lên thumbnail, để bạn tránh đặt chữ vào đó. Nhãn chỉ hiện trong lúc sửa, không nằm
    trong thiết kế, ảnh xuất hay PSD.
- **Vùng làm việc (nền xám #222222):** canvas 1280 × 720, thu nhỏ vừa khung. Layer đang
  chọn có khung và 4 tay nắm (layer hình có 8 tay nắm để đổi riêng chiều rộng, chiều cao). Bên dưới là dải "AI options" gồm ba phương án A, B, C để
  chuyển qua lại, và một ô xem trước cỡ điện thoại cập nhật trực tiếp.
  - **More like this · <giá> (thêm 12/2026, `docs/12` #10):** nút ở đầu dải. Idea agent làm hai
    biến thể của phương án đang mở, mỗi biến thể đổi một thứ khác nhau (chữ, bố cục lật trái
    phải, hoặc màu chữ), và thêm thành phương án mới với nhãn kế tiếp. Phương án bạn đang làm
    giữ nguyên và vẫn được chọn. Giá là giá Idea agent. Dự án đã đủ 24 phương án (A đến X) thì
    nút tắt và ghi lý do; còn một nhãn thì chỉ thêm một biến thể.
  - **Draft score · <giá> (thêm 12/2026, `docs/12` #13):** nút cạnh More like this. Critic chấm
    nhanh phương án đang mở trên ảnh nhỏ (640 px và cỡ điện thoại, không kèm ảnh tham chiếu),
    mức suy nghĩ thấp, bằng model nháp nếu trang Agents có đặt. Giá riêng "Draft score", rẻ hơn
    Score. Cạnh nút là điểm hiện tại có chấm và nhãn: "68/100 · Draft score" hoặc
    "80/100 · Full score". Điểm nháp không bao giờ dùng để duyệt. Bản đã có điểm đầy đủ được
    giữ thì nút tắt.
- **Cột Layers (300 px; 264 px khi cửa sổ hẹp hơn 1440 px):** danh sách layer, layer trên cùng ở đầu. Mỗi dòng có ảnh thu nhỏ
  của riêng layer đó (vẽ bằng cùng bộ vẽ với canvas, nền ô cờ là chỗ trong suốt, góc ảnh có
  biểu tượng loại layer), nút mắt để ẩn hiện, nút khoá, tên và nguồn gốc (You, AI cut-out,
  Your photo). Thao tác:
  - Bấm để chọn, Shift/Ctrl/Cmd để chọn thêm. Bấm đúp tên để đổi tên.
  - Kéo thả một dòng (hoặc cả nhóm đang chọn) lên xuống để đổi thứ tự; một vạch màu nhấn
    chỉ chỗ thả. Cả lần kéo là một bước trong lịch sử.
  - Chuột phải hoặc nút "…": Rename, Duplicate (Ctrl+D), Bring to front (Shift+]), Bring
    forward (]), Send backward ([), Send to back (Shift+[), Hide/Show, Lock/Unlock, Delete
    (Del). Khi dòng nằm trong nhóm đang chọn, thao tác áp cho cả nhóm.
  Phía dưới là thuộc tính của layer đang chọn.
- **Khung History (riêng, mặc định 260 px):** lịch sử, bước mới nhất ở trên, ghi rõ ai làm;
  cuộn riêng, hiện 100 bước rồi "Show older". Kéo mép trái (hoặc focus mép rồi dùng phím
  mũi tên) để đổi độ rộng từ 200 đến 520 px, bấm đúp mép để về 260 px. Nút X đóng khung;
  nút đồng hồ có mũi tên trên thanh công cụ ("Show the history panel") bật lại. Mặc định
  đóng. Độ rộng và trạng thái mở được nhớ trong trình duyệt. Khung chỉ đọc; lịch sử vẫn
  append-only.
- **Cột AI team (348 px; 316 px khi cửa sổ hẹp):** bảy agent (Idea, Layout, Text, Retouch,
  Color, Critic, Image), mỗi agent một nút Run; nút "Run the whole team"; thẻ đề xuất; các
  nút gợi ý nhanh; ô chat. Nút mũi tên cạnh tiêu đề ("Collapse the AI team") thu cột thành
  một dải hẹp 44 px ghi dọc "AI team"; dải này hiện chấm kèm chữ "Working" hoặc "Proposal
  waiting", bấm để mở lại. Đề xuất mới tự mở lại cột.
- **Màn hẹp (dưới 1440 px, docs/08 #13):** AI team mặc định thu gọn, và History với AI team
  chỉ mở một trong hai: mở cái này thì cái kia thu lại, để vùng canvas giữ ít nhất nửa chiều
  rộng cửa sổ (ở 1280 px: canvas 720 px khi AI team thu gọn, vùng canvas 652 px khi mở).

**Mẫu đề xuất (quan trọng nhất của màn này):**
1. Agent chạy xong thì trả về một đề xuất, không tự sửa thiết kế.
2. Canvas hiện bản xem trước, có nhãn "Preview of the AI change · not kept yet".
3. Thẻ đề xuất hiện hai hình Before và After cùng hai nút Keep và Discard.
4. Keep: áp thay đổi, ghi vào lịch sử "agent làm, bạn duyệt". Discard: bỏ, cũng ghi vào
   lịch sử là bạn đã từ chối (bản thử chưa ghi phần từ chối; bản thật phải ghi).

**Run the whole team:** chạy lần lượt Text, Retouch, Color, Critic, gộp thành một đề xuất
để người dùng duyệt một lần.

**Ô chat:** người dùng gõ yêu cầu tự do. Hệ thống chọn agent phù hợp rồi chạy theo mẫu đề
xuất. Khi đang chọn một layer, cột AI team ghi "Asking about · tên layer", các nút gợi ý
nhanh đổi theo loại layer (chữ, ảnh, hình, chỉnh màu), và yêu cầu được gửi kèm layer đó để
agent sửa đúng chỗ mà người dùng không phải tả lại. Bản thử định tuyến theo từ khoá; bản thật để một bước phân loại bằng mô hình ngôn ngữ.

**Thao tác tay phải có ở bản đầu:** di chuyển, đổi cỡ, xoay layer; sửa chữ (nội dung, cỡ,
màu, viền, bóng); ẩn hiện, đổi thứ tự, khoá layer; cắt khung giữ 16:9; hoàn tác và làm lại
không giới hạn trong phiên. Brush, Eraser, Retouch, Pen và Lasso đã có từ 12/2026 (mô tả
ở trên).

**Dán, thả và chép layer** (docs/12 #6):
- Ctrl/Cmd+V một ảnh đã copy: ảnh được lưu thành ảnh gốc (cùng cách dán ở Resources, vào
  vùng Graphics, đầy thì sang vùng còn chỗ) và đặt lên thiết kế thành layer mới. Kéo file
  ảnh thả lên canvas cũng vậy, layer nằm đúng chỗ thả.
- Ctrl/Cmd+C các layer đang chọn rồi Ctrl/Cmd+V: dán được trong cùng phương án (bản dán
  lệch xuống một chút), sang phương án A/B/C khác, hoặc sang dự án khác của cùng tổ chức.
  Trình duyệt chỉ nhớ dự án, phương án và mã layer (localStorage); máy chủ đọc layer từ
  thiết kế đã lưu, gắn ảnh gốc như khi làm thumbnail mới từ thiết kế cũ, và từ chối dự án
  của tổ chức khác. Layer dán giữ nguyên nguồn gốc; lịch sử ghi "Pasted … from …".
- Ctrl/Cmd+J (hoặc Ctrl/Cmd+D) nhân bản layer đang chọn.

**Trạng thái phải có:** đang tải thiết kế (khung xương), agent đang chạy (khoá các nút Run
khác, hiện tên agent đang làm), agent lỗi (thẻ đề xuất hiện lý do và nút thử lại), mất kết
nối khi lưu (dải báo, giữ thay đổi trong bộ nhớ và tự lưu lại khi có mạng).

**Nghiệm thu:**
- Mọi thay đổi, tay hay agent, tạo đúng một dòng trong lịch sử với người thực hiện đúng.
- Không có đường nào để agent sửa thiết kế mà không qua Keep.
- Ô xem trước cỡ điện thoại luôn khớp với canvas.
- Hoàn tác đưa thiết kế về đúng trạng thái trước và ghi một dòng "Undid last change".

## 5. Màn 3 · Evaluate

**Việc:** quyết định có dùng thumbnail này không, dựa trên điểm, so sánh và A/B test.

Bên trái là cột cố định: thumbnail đang xét, tổng điểm với nhãn Pass, Below 75 hoặc
Simulated score, nút "Score again" (hoặc nhãn "Score kept" khi bản này đã có điểm thật, xem
dưới), mục **Must-haves**, các nút chọn phương án A, B, C kèm điểm, thẻ **Brief
in use** (cảm xúc, số từ tối đa, màu chính, thứ bắt buộc có, cùng nhãn Up to date, Out of
date hoặc Updating…; lúc brief đang viết lại thì nhãn điểm là "Updating brief…"), và danh sách
AI team (Critic, Text, Color, Research, Test) chỉ có chấm trạng thái. Việc của từng agent
nằm đúng chỗ dùng: "Fix with AI" ở từng tiêu chí, "Score references" và "Score next
sample" ở bảng tiêu chí, A/B test ở tab cuối.

Bên phải là bốn tab:

- **Criteria · điểm.** Bảng "Criteria · option X against the references", dòng "Level or
  ahead on N of M criteria". Mỗi hàng là một tiêu chí của chủ đề, với các cột:
  - Yours: điểm và thanh mức.
  - Topic refs: trung bình ảnh tham chiếu của chủ đề.
  - Your samples: trung bình mẫu ý tưởng người dùng đưa vào ở Resources.
  - Best ref: điểm cao nhất trong các ảnh đó.
  - Vs refs: chấm và nhãn "ahead", "Level" hoặc "behind" so với trung bình ảnh chủ đề;
    không có ảnh chủ đề thì so với trung bình mẫu.

  Dưới mỗi hàng có câu lý do, nút "Fix with AI" và chuẩn của tiêu chí. Mọi điểm tham
  chiếu đều chấm cùng bộ tiêu chí và cùng phiên bản với thiết kế. Ảnh có điểm theo bản cũ
  của chủ đề có nút "Score references". Mẫu chưa chấm có nút "Score next sample", chấm
  từng mẫu một.
- **On YouTube.** Tên tab kèm số việc cần xem. Trên cùng là thẻ **Checks**: máy tự đo
  trên thiết kế. Việc cần xem mở sẵn; các mục đạt và phần "Test by hand" gập lại. Các
  mục đo:
  - chữ nằm dưới lớp YouTube ở chỗ nào
  - cỡ nhỏ nhất còn đọc được
  - số chữ (tối đa khoảng 5)
  - chữ lặp tiêu đề
  - dấu tiếng Việt có thể chạm dòng trên (cùng quy tắc với cảnh báo ở màn Design)
  - mép ảnh lẫn vào nền tối hoặc sáng (tương phản dưới 1,6:1)
  - ảnh phẳng khi chuyển xám
  - chữ lẫn vào nền với người mù màu: so màu chữ (và viền chữ) với nền ngay sau chữ, sau
    khi mô phỏng mù màu đỏ, xanh lá, xanh dương. Chỉ báo chữ người thường thấy rõ mà
    người mù màu không thấy
  - tông màu giống phần lớn ảnh tham chiếu

  "Test by hand" gồm: test 1 giây, ảnh không hứa điều video không có, hợp với kênh, A/B
  test sau khi đăng.

  Dưới là **Where viewers see it**: thumbnail ở cỡ thật tại 15 chỗ, chọn theo thiết bị.
  - Phone: home feed, search, up next, history, notifications.
  - Desktop: home grid, search, channel page, watch next sidebar, playlist panel,
    notifications menu.
  - TV: home row.
  - Outside YouTube: embedded player, Google search, link preview in chat.

  Mỗi chỗ có các lớp YouTube vẽ đè và chấm trạng thái:
  - chiều cao chữ in hoa lớn nhất: từ 10 px là đọc được, 7 đến 10 px là nhỏ, dưới 7 px
    là quá nhỏ
  - lớp chữ nào bị che quá 5% khung

  Điều khiển:
  - Thiết bị: tên kèm số chỗ có vấn đề.
  - Dark hoặc Light.
  - Normal, Blur, Grayscale, Red-blind, Green-blind hoặc Blue-blind. Ba kiểu mù màu dùng
    ma trận màu của Machado, Oliveira và Fernandes (2009) ở mức nặng nhất, áp lên cả ảnh
    lẫn lớp YouTube; kiểm tra tự động dùng cùng ma trận.
  - Nút "Watched and hover".

  Cỡ là gần đúng.
- **Feed test.** Một trang YouTube giả lập, đặt thumbnail giữa video thật.
  - Nguồn video:
    - Người dùng dán link video (thêm một video) hoặc link kênh (thêm 12 video mới
      nhất, không lấy Shorts). Máy chủ lấy thumbnail, tên video, tên kênh, lượt xem và
      ngày đăng từ feed công khai của kênh, không cần API key.
    - Ảnh tham chiếu của chủ đề, bật tắt bằng "Topic references".
  - Bốn kiểu trang: Home (lưới 300 px), Search (hàng 360 px), Up next (cột 168 px), Phone
    (khung điện thoại).
  - Điều khiển:
    - Dark hoặc Light.
    - "Mark mine", tắt sẵn để nhìn khách quan.
    - "Shuffle" đổi thứ tự và chỗ đặt ảnh của bạn trong màn đầu.
    - Gỡ từng video (nút X khi rê chuột) hoặc "Remove all".
  - Danh sách video lưu theo dự án.
  - Thời lượng của video khác là số giả lập.
- **References and A/B test.** Bảng so với ảnh tham chiếu (cùng bộ tiêu chí và phiên
  bản, kèm CTR hoặc lượt xem người dùng nhập, và thứ hạng của bản đang xét) cạnh thẻ A/B
  test.

**Bộ tiêu chí mặc định (phiên bản 1, tổng 100).** Dự án không chọn chủ đề thì chấm theo
bộ này. Chủ đề mới bắt đầu bằng 8 tiêu chí này rồi đổi điểm, câu chữ, bỏ bớt hoặc thêm
tiêu chí khác (mục 3a):

| # | Tiêu chí | Điểm tối đa | Sửa bằng agent |
|---|---|---|---|
| 1 | One clear focal point | 20 | Layout agent |
| 2 | Readable at phone size | 20 | Text agent |
| 3 | Makes you curious, with the title | 15 | Text agent |
| 4 | Contrast, subject vs background | 15 | Color agent |
| 5 | Face and emotion | 10 | Retouch agent |
| 6 | Different from competitors | 10 | Color agent |
| 7 | Matches the channel style | 5 | |
| 8 | Technical (kích thước, dung lượng, vùng an toàn) | 5 | |

Ngưỡng duyệt: **75/100**. Dưới ngưỡng thì nút chính bị khoá, hiện "Approve · needs 75".

**Điểm nháp (thêm 12/2026, `docs/12` #13):**
- Điểm nháp hiện với nhãn "Draft score" (cột trái, nút chọn phương án ghi "Draft", bảng so
  sánh ghi "· Draft score") và một dòng nhắc ở bảng tiêu chí. Nút chính hiện "Approve · needs a
  full score"; API từ chối duyệt bằng `SCORE_DRAFT` dù điểm nháp từ 75 trở lên. Nút "Score
  again" đổi thành "Full score".
- Màn hiện điểm đầy đủ mới nhất khi nó còn hiệu lực, để một điểm nháp chấm sau không che nó;
  không có thì hiện điểm mới nhất, nháp hay đầy đủ.
- Tự chấm khi mở Evaluate: khi chấm không tốn credit (một người dùng, hoặc Critic giả lập),
  phương án đang mở chưa có điểm đầy đủ cho bản hiện tại thì Critic chấm đầy đủ một lần. Điểm
  nháp không tính là đã có điểm. Khi chấm tốn credit thì không tự chấm: bạn bấm Score, nút ghi giá.
- Sau khi bạn giữ một lần sửa ("Fix with AI"), Critic chấm lại. Nếu Critic có model nháp ở trang
  Agents thì lần chấm lại này là điểm nháp; bạn bấm Full score trước khi duyệt.

**Điểm ổn định và gắn với brief (docs/08 #9 đến #12):**
- Mỗi lần chấm ghi phiên bản thiết kế, phiên bản bộ tiêu chí và mã băm nội dung brief. Điểm
  chỉ còn hiệu lực khi cả ba khớp với hiện tại.
- Điểm thật đã kiểm tra đủ điều brief yêu cầu thì được giữ: nút "Score again" đổi thành nhãn
  "Score kept", API từ chối chấm lại (`ALREADY_SCORED`) và Critic trả lại điểm cũ, không gọi
  mô hình lần nữa. Sửa thiết kế, brief hoặc bộ tiêu chí thì chấm lại được. Điểm giả lập và
  điểm cũ chưa kiểm tra must-have vẫn chấm lại được.
- Mục **Must-haves** liệt kê từng điều trong "Must have" của brief, mỗi điều có chấm và nhãn
  Seen hoặc Missing, cùng lý do khi thiếu và số "N/M seen". Bảng "3 options side by side" có
  hàng "Must-haves seen".
- Khi brief đổi mà thiết kế giữ nguyên, điểm cũ hết hiệu lực; lần chấm sau hiện câu "Điểm đổi
  từ X vì brief đổi; thiết kế giữ nguyên." (hoặc "vì bộ tiêu chí đổi") và lịch sử ghi
  "was X on the same design before the brief changed".
- Duyệt bị từ chối khi brief đã đổi sau lần chấm (`EVALUATION_MISSING`). Đạt 75 mà còn thiếu
  điều brief yêu cầu thì nút chính khoá cho đến khi người dùng tick "Approve without …";
  API trả `MUST_HAVE_MISSING` nếu thiếu tick, và lịch sử ghi "approved without must-haves: …".
Thanh mức màu xanh khi đạt từ 80% điểm tối đa, màu vàng khi thấp hơn.

**A/B test, hai cách:**
- **Take turns:** phần mềm tự đổi thumbnail trên video theo ngày qua YouTube Data API và
  đọc CTR, watch time từ YouTube Analytics. Mặc định 14 ngày.
  Chưa nối kênh nên bản hiện tại chạy mô phỏng, có nhãn "Simulated data".
- **YouTube test (mặc định):** dùng Test & compare có sẵn của YouTube Studio (tối đa 3
  thumbnail, YouTube chọn bản thắng theo tỉ lệ thời gian xem). Không có API cho tính năng
  này, nên người dùng tự chạy:
  1. Chọn 2 hoặc 3 phương án. Chỉ phương án có điểm từ 75 ở bản hiện tại mới được chọn,
     vì ảnh sẽ lên video thật. API cũng chặn (`SCORE_BELOW_THRESHOLD`).
  2. Phần mềm dựng mỗi phương án thành JPG 1280 × 720 dưới 2 MB (cùng bộ dựng và bộ nén
     với màn Export). Người dùng tải ảnh, đưa vào Test & compare trong YouTube Studio.
  3. Khi YouTube báo xong, người dùng nhập tỉ lệ thời gian xem của từng ảnh (bắt buộc,
     cộng lại gần 100%), lượt hiển thị và CTR (không bắt buộc), và kết quả YouTube báo:
     một bản thắng hoặc "Performed the same". Nhập một lần; việc nhập được ghi vào lịch
     sử là việc của người dùng. Có thể huỷ test khi chưa có kết quả.

Khi test xong: hiện bản thắng và nút "Use option B" để mở bản đó, chấm, duyệt rồi xuất.

**Nghiệm thu:**
- Điểm tổng luôn bằng tổng các tiêu chí của lần chấm; mỗi tiêu chí luôn có câu giải thích.
- API từ chối duyệt khi điểm dưới 75, kể cả khi gọi thẳng không qua giao diện.
- Bảng so sánh chấm thumbnail đối chiếu bằng đúng bộ tiêu chí và phiên bản tiêu chí đó.
- Take turns ghi lại từng ngày: thumbnail nào đang chạy, số hiển thị, CTR, watch time.
- YouTube test ghi ảnh đã chuẩn bị cho từng phương án và kết quả người dùng nhập.

## 6. Màn 4 · Export

**Việc:** xuất thumbnail và bộ hồ sơ chứng minh quá trình thiết kế.

Trên cùng: dải hai agent (Export, Copyright). Ba cột:

- **Cột trái:** thumbnail cuối và thông tin (video, kênh, kích thước, điểm, chủ sở hữu
  DIGINOVATE, người thiết kế, ngày tạo); thẻ "Proof of human work" đếm số ảnh gốc, thao
  tác tay, quyết định của người, và số bước AI làm.
- **Cột giữa:** thẻ "Images for YouTube" (chọn kích thước, định dạng, mức dung lượng;
  tải riêng từng ảnh sau khi xuất); danh sách file có ô chọn và dung lượng; lịch sử chỉnh
  sửa (vạch trắng là người làm, vạch hồng là AI làm).
- **Cột phải · Inside the PSD:** danh sách layer đúng như sẽ thấy trong Photoshop, mỗi
  layer ghi ai làm; ba tuỳ chọn PSD.

**Danh sách file** (mỗi dòng ghi dung lượng và số file nó đặt vào zip; docs/08 #17):

| File | Nội dung |
|---|---|
| Images for YouTube | Ảnh để đăng, theo các lựa chọn bên dưới |
| PNG, full quality | Bản lưu trữ không nén |
| Layered design file (PSD) | Mở bằng Photoshop, giữ layer, tên layer, mask, chữ sửa được |
| Original source photos | Ảnh gốc chưa chỉnh, kèm thời điểm tải lên |
| Edit history (PDF) | Từng bước: ai làm, làm gì, lúc nào |
| Ownership statement (PDF) | Chủ sở hữu DIGINOVATE, người thiết kế, ngày tạo |
| Reference note (PDF) | Đã học ý tưởng gì từ thumbnail mẫu, không sao chép hình ảnh |

**Tuỳ chọn PSD:** Original photos as hidden layers; Keep text editable; Keep masks.

**Images for YouTube:** phần mềm không tự đăng lên kênh. Người dùng tải ảnh rồi tự đặt
thumbnail trong YouTube Studio. Mỗi kích thước được xuất ở mỗi định dạng đã chọn:

| Lựa chọn | Giá trị | Mặc định |
|---|---|---|
| Size | 1280 × 720 (YouTube đề xuất); 1920 × 1080 (dựng lại từ cùng các layer, nét hơn trên màn hình lớn) | 1280 × 720 |
| Format | JPG; PNG (giữ chữ và mảng màu phẳng sắc nét) | JPG |
| File size | Best quality · under 2 MB (giới hạn của YouTube Studio); Balanced · under 1 MB; Light · under 400 KB | Under 2 MB |

Nén trên máy chủ bằng `sharp`: JPG lấy chất lượng cao nhất còn vừa mức dung lượng (tìm
nhị phân, mozjpeg, 4:4:4 khi chất lượng từ 90); PNG giữ nguyên không mất dữ liệu nếu vừa,
nếu không thì giảm còn 256, 128, 64 màu. Không nén được xuống mức đã chọn thì báo lỗi
kèm cách sửa. Màu chuyển về sRGB, bỏ metadata. Tên file `thumbnail-<size>.<format>`.

Nút chính đếm đúng số file trong zip: số ảnh YouTube, mỗi ảnh gốc, PDF lịch sử cùng
`edit-history.json`, các PDF khác và `manifest.json`. Dung lượng cộng cả các file máy chủ viết
lúc xuất (lịch sử ước theo số bước và cỡ thiết kế, hai PDF còn lại theo cỡ thường gặp), nên
có dấu "≈"; khi trình duyệt chưa dựng xong ảnh và PSD thì nút ghi "working out the size".
Sau khi xuất, dải xanh ghi số file, tổng dung lượng các file và dung lượng file zip; lịch sử
ghi cùng các số đó.

**Luồng:** bấm nút chính → Export agent rồi Copyright agent chạy → dải xanh báo đã xuất,
kèm tên file zip. Ảnh cho YouTube tải riêng được từng file ở thẻ "Images for YouTube".
Bỏ chọn PSD thì hiện cảnh báo vàng: thiếu file này thì không chứng minh được quá trình
thiết kế theo layer. Đổi lựa chọn sau khi xuất thì phải xuất lại.

**Lessons for next time** (anh Henry yêu cầu vòng học cho agent, 12/2026; đây là bảng
duyệt bài học, không phải màn cấu hình agent mà `CLAUDE.md` cấm): sau khi xuất, Coach agent
đọc lại hồ sơ của thumbnail và đề xuất bài học cho kênh hoặc chủ đề. Bảng nằm trên danh
sách file khi đã có bản xuất, và ở cuối trang khi chưa có; cũng có ở cột AI team của màn
Resources để người dùng thấy AI đang làm theo bài học nào trước khi tạo.

- **Waiting for you:** bài học coach đề xuất, kèm lý do, dành cho agent nào, của kênh hay
  chủ đề; nút Keep lesson và Discard.
- **In use:** bài học đang được đưa cho agent, ghi ai viết (You, hoặc AI · Coach agent,
  approved by you), đã dùng trong bao nhiêu lần chạy, bao nhiêu đề xuất được giữ, bị bỏ;
  nút cho nghỉ.
- **Write a lesson:** người dùng tự viết một câu, chọn kênh hay chủ đề và agent.
- Nút "Learn from this thumbnail" chạy lại Coach agent.
- Trạng thái: đang tải (khung xương), trống (một câu và ô viết bài học), lỗi (lý do và
  Retry), coach giả lập hoặc chưa có gì để học (nói rõ lý do).

Cách vòng học hoạt động: `docs/02-ai-agents.md`, mục 8.

**Nghiệm thu:** xem `docs/04-psd-export.md`, mục 7.

## 7. Dữ liệu mẫu trong bản thử

Kênh ô tô hư cấu Garage Zero, đối thủ TorqueLab và Apex Archive. Không dùng logo hay
khuôn mặt thật. Giữ bộ dữ liệu này làm seed cho môi trường phát triển.
