# 02 · Đội AI Agent

Mười ba agent, mỗi agent một việc. Người dùng chỉ đưa yêu cầu và duyệt.

## 1. Bảng agent

| `agentId` | Bước | Việc | Đầu vào | Đầu ra | Người làm gì |
|---|---|---|---|---|---|
| `brief` | 1 | Đọc mô tả và tiêu đề, rút thành brief | mô tả, tiêu đề, kênh | `Brief`: cảm xúc, số từ tối đa, màu chính, thứ bắt buộc có | Gõ mô tả |
| `cutout` | 1 | Tách nền ảnh gốc, xếp vào nhóm layer | ảnh gốc | ảnh đã tách nền + mask, ảnh gốc giữ nguyên | Tải ảnh |
| `research` | 1, 3, trang Standards | Chấm ảnh tham chiếu của chủ đề theo cùng bộ tiêu chí; ở trang Standards, đọc thumbnail chuẩn và đề xuất tiêu chí cùng mẫu thiết kế (mục 7) | bộ tiêu chuẩn của dự án, ảnh tham chiếu; thumbnail chuẩn kèm số liệu | danh sách `Benchmark` kèm điểm từng tiêu chí; đề xuất tiêu chí và mẫu | Keep / Discard với đề xuất |
| `idea` | 1, 2 | Đề xuất phương án bố cục và chữ | brief, layer, benchmark, mẫu ý tưởng | 3 `DesignOption` (bước 1) hoặc 1 đề xuất đổi phương án (bước 2) | Chọn 1 |
| `layout` | 2 | Sắp bố cục | thiết kế hiện tại | đề xuất đổi vị trí, cỡ, lật bố cục; đặt ảnh của người dùng; làm ảnh mờ dần vào nền, gom layer thành nhóm, kẹp layer vào layer dưới | Keep / Discard |
| `text` | 2, 3 | Viết và dàn chữ | thiết kế, brief, font được dùng, kiểu chữ của kênh | đề xuất đổi nội dung, cỡ, vị trí, màu chữ; tô riêng hoặc phóng to từ khoá; tô gradient; đổi font; áp kiểu chữ của kênh; khối chữ 3D | Keep / Discard |
| `retouch` | 2 | Chỉnh mặt, biểu cảm | layer nhân vật | đề xuất phóng mặt, làm rõ biểu cảm | Keep / Discard |
| `color` | 2, 3 | Màu và ánh sáng | thiết kế, benchmark | đề xuất thêm hoặc đổi layer chỉnh màu (cả exposure, vibrance, nhiệt màu, vùng tối, vùng sáng, đường cong Curves, vignette, làm nét), làm mờ riêng ảnh nền, cách trộn cho layer ánh sáng | Keep / Discard |
| `critic` | 2, 3 | Chấm theo danh sách tiêu chí của chủ đề, kiểm tra cỡ điện thoại | thiết kế, tiêu đề, benchmark | `Evaluation` kèm lý do từng tiêu chí; có thể kèm đề xuất | Đọc điểm |
| `image` | 2 | Vẽ ảnh mới theo mô tả của người (ảnh nền, hoặc một vật đã tách nền) | mô tả của người, kiểu ảnh (nền, vật, hoặc để agent chọn), thiết kế hiện tại | đề xuất thêm 1 layer ảnh (file mới, ghi "AI picture") | Gõ mô tả, Keep / Discard |
| `test` | 3 | Chạy A/B test: chuẩn bị ảnh cho YouTube test, hoặc chạy Take turns | 2–3 phương án, cách test | ảnh JPG cho YouTube Studio, hoặc kết quả theo ngày | Nhập kết quả, chọn bản thắng |
| `export` | 4 | Dựng ảnh cho YouTube (nén vừa mức dung lượng), PNG, PSD, đóng zip | thiết kế đã duyệt, tuỳ chọn | bộ file + sha256 | Bấm Export |
| `copyright` | 4 | Lập hồ sơ | lịch sử, nguồn layer, mẫu ý tưởng | PDF lịch sử, tuyên bố sở hữu, ghi chú tham khảo, `manifest.json` | Không |
| `coach` | 1, 4 | Rút bài học từ thumbnail vừa làm (mục 8) | hồ sơ của dự án: đề xuất được giữ hay bỏ, chỗ người dùng tự sửa, điểm thật, kết quả A/B thật | tối đa 5 bài học đề xuất cho kênh hoặc chủ đề | Keep lesson / Discard |

Công cụ layer mới (12/2026, `docs/11-layers-gap-analysis.md`): agent đọc được nhóm, cách
trộn, kẹp, vùng mờ, gradient, chữ màu riêng và các thông số chỉnh màu mới của từng layer
(`describeLayers`), và đề xuất chúng như mọi thay đổi khác. Máy chủ kiểm tra từng đề xuất:
layer khoá hoặc id lạ bị bỏ qua; từ khoá không có trong chữ không được tô; cách trộn lạ bị
bỏ; số ngoài khoảng bị kẹp lại; làm mờ nền chỉ thêm khi biết ảnh nào là ảnh nền; chỉ kẹp khi
ngay dưới là layer ảnh, chữ hoặc hình. Người dùng vẫn giữ hoặc bỏ cả đề xuất.

More like this (12/2026, `docs/12` #10): chạy `idea` với `optionId` và `input: { mode: 'variants' }`.
Mô hình trả `variants`, mỗi mục có `change` (`words`, `layout` hoặc `colour`), `text`, `fill`,
`strokeColor` (null khi không đổi) và `why`. Máy chủ giữ tối đa 2 mục, mỗi loại một mục; chữ
dài quá số từ thì nhờ viết ngắn lại; `layout` là máy chủ lật bố cục trái phải, không hỏi mô
hình. Trả lời chỉ đổi ít hơn mức cần thì thêm một bản lật bố cục. Mỗi biến thể là một phương án
mới (nhãn kế tiếp, một dòng `options_created`); layer bị đổi giữ nguồn gốc và ghi thêm
`editedBy: idea`. Không có đề xuất Keep / Discard, vì phương án đang mở không đổi. Hết nhãn thì
lần chạy thất bại trước khi hỏi mô hình và hoàn lại credit. Giá: `idea`.

Place with AI (12/2026, `docs/12` #15): chạy `layout` với `input: { focusLayerId }`, id của layer ảnh
người dùng vừa thêm. Layer phải nằm ở cấp trên cùng, là ảnh và không khoá; không thì lần chạy
thất bại kèm lý do. Mô hình (`purpose: 'layout.place'`, khung lệnh "layout") được bảo chỉ đặt layer
này, hệ số cỡ từ 0,25 đến 4. Máy chủ chỉ giữ thao tác trên layer đó: di chuyển, cỡ, mờ dần, kẹp;
bỏ mọi `moves`, `fades`, `clips` của layer khác, `groups` và `addPhotos`. Agent giả đặt ảnh cao
khoảng 70% khung, đứng trên mép dưới, phía không có chữ chính. Kết quả là đề xuất thường
(Keep / Discard). Phía web gọi từ `addPhoto` trong `DesignPage.tsx`, hàm duy nhất thêm layer ảnh mới.

Hai trường trả lời mới (07/12/2026):

- Color agent, mỗi layer chỉnh màu: `curves` gồm `rgb`, `red`, `green`, `blue`, mỗi cái là danh sách
  điểm `{ x, y }` (0 đến 255) hoặc null để giữ nguyên; cả `curves` là null thì không đổi. Máy chủ
  làm tròn, kẹp 0 đến 255, xếp theo x, bỏ điểm trùng, giữ tối đa 7 điểm và bỏ đường thẳng. Mọi
  đường đều là null trên layer đang có đường cong thì đường cong bị bỏ.
- Text agent, mỗi mục `highlights`: `size` là bội số cỡ chữ của layer, từ 0,5 đến 2, hoặc null để
  giữ cỡ của layer. Máy chủ kẹp số vào khoảng đó và tăng khoảng dòng khi chữ to làm dấu tiếng Việt
  chạm dòng trên.

Ba trường trả lời mới của Text agent (07/12/2026, docs/12 #3 và #8), mỗi mục sửa có cả ba:

- `font`: tên một font được dùng, hoặc null để giữ. Prompt liệt kê font có sẵn kèm một dòng
  tả dáng chữ (`BUILT_IN_FONTS.look`), rồi font tổ chức đã tải lên theo tên họ font. Font thiếu
  chữ tiếng Việt được ghi rõ để agent tránh. Máy chủ đổi tên họ font thành mã `org-font:<id>`.
  Tên lạ bị bỏ.
- `textStyle`: tên một kiểu chữ của kênh, hoặc null. Máy chủ tìm đúng tên (không phân biệt hoa
  thường) trong kiểu chữ của kênh dự án. Có thì kiểu chữ đặt font, màu, viền, bóng, hiệu ứng,
  khoảng cách chữ, chữ nghiêng và chữ hoa; màu, viền, nghiêng và font agent đưa riêng bị bỏ.
  Nội dung, cỡ, vị trí và từ khoá vẫn theo agent.
- `extrude`: khối chữ 3D `{ depth, angle, color, farColor }`, hoặc null để giữ. Máy chủ kẹp
  `depth` từ 2 đến 40 đơn vị (người dùng tự kéo được tới 80), đưa `angle` về -180 đến 180,
  màu không hợp lệ thì dùng màu tối hơn của màu chữ. `depth` 0 bỏ khối 3D. Khối 3D thêm vào
  dưới viền và phát sáng, như khi bạn thêm ở Properties.
- Tên font hay kiểu chữ bị bỏ được ghi trong ghi chú của lần chạy: "Bỏ qua ... vì kênh không
  có". Khi người dùng giữ đề xuất, API kiểm font một lần nữa (font có sẵn hoặc font tổ chức
  còn trong danh sách). Đổi font thì khoảng dòng được tính lại theo số đo của font mới.
- Không thêm lần gọi model nào, nên không cần mã giá mới; tổ chức dùng khoá riêng chạy như cũ.

Nhận diện kênh mô tả font tải lên bằng tên họ font. Idea agent dùng font nhận diện, kể cả font
tải lên. Research agent, khi đọc thumbnail chuẩn, chọn font gần nhất trong font có sẵn theo
dòng tả dáng chữ.

## 2. Hai loại agent

**Agent đề xuất** (`idea`, `layout`, `text`, `retouch`, `color`, `image`, và `critic` khi
kèm đề xuất): không bao giờ ghi thẳng vào thiết kế. Trả về:

```ts
type Proposal = {
  agentId: AgentId;
  label: string;          // "Text agent · new wording"
  note: string;           // một câu tiếng Việt giải thích
  patch: DocumentPatch;   // thay đổi áp lên DesignDocument
};
```

Giao diện hiện xem trước, người dùng Keep hoặc Discard. Cả hai quyết định đều ghi vào
`design_events`.

**Agent thực thi** (`brief`, `cutout`, `research`, `test`, `export`, `copyright`, `coach`): làm
việc rồi trả kết quả. Không đụng vào thiết kế. Việc có tác động ra ngoài (`test` đổi
thumbnail trên kênh) chỉ chạy khi người dùng bấm nút.

Agent `upload` (đặt thumbnail lên video) đã bỏ: người dùng tải ảnh ở màn Export và tự đăng
trong YouTube Studio. Mã `upload` vẫn đọc được vì lịch sử cũ có nhắc tới, nhưng không chạy
được nữa.

## 3. Vòng đời một lần chạy

```
idle → running → done
              ↘ failed
```

- Mỗi lần chạy là một dòng `agent_runs`: agent, đầu vào, đầu ra, trạng thái, thời gian,
  lý do lỗi.
- Tại một thời điểm, mỗi dự án chỉ có một agent chạy. Giao diện khoá các nút Run khác.
- Lỗi: hiện lý do bằng tiếng Việt và nút chạy lại. Không tự chạy lại ngầm quá một lần.
- Giao diện hỏi trạng thái bằng polling mỗi 1 giây (đủ dùng, không cần websocket).
- Brief cũ: brief lưu `requestHash` (sha256 của tiêu đề và mô tả đã bỏ khoảng trắng hai đầu).
  Khi tiêu đề hoặc mô tả đổi, dự án báo `briefState: "stale"`. Agent đọc brief (research,
  idea, layout, text, retouch, color, critic, image) chạy riêng thì server chạy Brief agent
  trước (input `{ reason: "request_changed" }`), trả về run của brief, rồi chạy agent kia khi
  brief xong; brief lỗi thì dừng. Giữa hai run, `runningAgentId` vẫn là agent đang chờ, và
  không agent nào khác chạy chen được. Đội Design và Fix thêm brief vào đầu chuỗi.

## 4. Chạy cả đội

| Nút | Thứ tự | Kết quả |
|---|---|---|
| Create with AI (bước 1) | brief → cutout → research → idea | 3 phương án |
| Run the whole team (bước 2) | text → retouch → color → critic | 1 đề xuất gộp, duyệt một lần |
| Fix everything with AI (bước 3) | layout → retouch → text → color, chỉ agent nào có tiêu chí chưa đạt | 1 đề xuất gộp; giữ thì chấm lại |
| Export (bước 4) | export → copyright, rồi coach chạy riêng | file zip; bài học đề xuất chờ duyệt |

Tiêu chí nào thuộc agent nào: One clear focal point → layout; Face and emotion → retouch;
Readable at phone size và Makes you curious → text; Contrast và Different from competitors →
color. Matches the channel style và Technical không có agent sửa. Danh sách tiêu chí của mỗi
chủ đề là linh hoạt (docs/01 §3a): tiêu chí có sẵn mang theo agent sửa của nó, tiêu chí người
dùng tự viết thì người dùng chọn agent sửa (layout, text, color, retouch hoặc không có). Agent
sửa được ghi cùng tiêu chí trong phiên bản tiêu chuẩn và trong từng lần chấm, nên đội Fix đọc
thẳng từ lần chấm. Khi sửa, agent nhận nguyên văn điểm và lý do của critic cho các tiêu chí của
mình (`critique` trong input của run).

Một agent trong chuỗi lỗi thì chuỗi dừng, giữ kết quả các agent trước.

## 5. Ô chat ở bước 2

Người dùng gõ tự do. Một bước phân loại chọn `agentId` phù hợp, rồi chạy như bấm Run.
Câu người dùng gõ được ghi vào lịch sử ("Asked: …") vì đó là bằng chứng người ra yêu cầu.

Nếu người dùng đang chọn một layer, trình duyệt gửi kèm `layerId`. Máy chủ tìm layer đó
trong thiết kế, ghi loại và tên layer vào câu gửi bước phân loại, và ghi thêm vào yêu cầu
gửi agent rằng yêu cầu nói về layer này trừ khi người dùng nêu thứ khác. Dòng lịch sử thành
"Asked: … · about <tên layer>". Id không có trong thiết kế thì bỏ qua, yêu cầu vẫn chạy
như bình thường.

## 6. Cách cài đặt

Mỗi agent là một module trong `apps/api/src/modules/agents/<agentId>/` có cùng một giao
diện:

```ts
type AgentHandler<I, O> = {
  id: AgentId;
  inputSchema: z.ZodType<I>;
  outputSchema: z.ZodType<O>;
  run(input: I, ctx: AgentContext): Promise<O>;
};
```

Mô hình AI đứng sau một lớp trung gian (`ImageProvider`, `TextProvider`) để đổi nhà cung
cấp không phải sửa agent. Nhà cung cấp chưa chốt; xem `docs/06-build-plan.md`.

**Giai đoạn đầu dùng agent giả:** mỗi handler trả kết quả cố định sau 1 giây, đúng như
bản thử. Nhờ vậy làm xong toàn bộ giao diện và luồng dữ liệu trước, rồi thay từng agent
giả bằng agent thật mà không đổi giao diện.

### Image agent

- Mở bằng thẻ Image trong cột AI team (nút Run mở ô "Draw a new picture": mô tả, chọn
  Background, Object hoặc Let AI decide) hoặc bằng ô chat ("vẽ …", "tạo ảnh …").
  Không có mô tả thì lần chạy lỗi với câu hướng dẫn. Không thuộc "Run the whole team".
- Bản thật (khi `image` nằm trong `REAL_AGENTS` hoặc bất kỳ agent Claude nào đang thật; `REAL_AGENTS` bỏ qua tên không biết thay vì dừng máy chủ): mô hình chữ đọc mô tả tiếng Việt,
  ảnh thiết kế hiện tại và phần mở đầu của dự án, viết prompt tiếng Anh (cấm chữ, logo,
  người thật nhận ra được). Mô hình vẽ trên fal.ai (`FAL_IMAGE_MODEL`, mặc định
  `fal-ai/flux/dev`) vẽ ảnh nền đúng 1280 × 720, hoặc vật 1024 × 1024 trên nền xám trơn rồi
  tách nền bằng cùng mô hình tách nền của Cutout agent. Bộ lọc an toàn của fal.ai luôn bật;
  ảnh bị chặn thì lần chạy lỗi.
- Không có `FAL_KEY`: Claude vẽ ảnh minh hoạ dạng SVG qua cùng mô hình chữ (cổng AI hoặc
  Claude API), máy chủ dựng ra PNG. Vật được vẽ thẳng trên nền trong suốt, không cần tách
  nền. Máy chủ chỉ giữ hình vẽ của SVG: bỏ script, sự kiện, entity, `<image>`,
  `<foreignObject>`, mọi link ra ngoài (chỉ giữ link `#id` bên trong ảnh), vì thư viện dựng
  SVG có thể đọc file trên máy. Layer ghi "AI illustration" để không nhầm với ảnh chụp.
- Chỉ khi không có agent Claude nào chạy thật, Image agent mới là bản giả: vẽ ảnh mẫu có dòng
  "Simulated picture" đúng chỗ và cỡ, layer ghi "Simulated AI picture".
- Ảnh vẽ ra là file mới (lưu một lần kèm sha256), không phải ảnh gốc của người: không vào
  `source_images`. Đề xuất chỉ thêm một layer ảnh: ảnh nền phủ kín khung, đặt ngay trên
  layer dưới cùng (che ảnh nền cũ mà không sửa nó); vật cao khoảng 60% khung, đặt giữa,
  trên các ảnh và dưới chữ. Keep thì layer có `origin: 'agent'`, `agentId: 'image'`, người
  duyệt, ghi chú "AI picture". Prompt đã dùng nằm trong kết quả lần chạy.
- Tuyên bố sở hữu ghi rõ số ảnh do Image agent vẽ, và rằng chúng không phải ảnh gốc của
  người.
- Các agent khác đọc kích thước thật của ảnh này qua `AgentContext.pictureSizes`.

### Sửa ảnh bằng AI (docs/12 #1 và #11)

Năm việc trên một layer ảnh: **Expand** (vẽ thêm cho ảnh phủ kín khung 16:9), **Remove**
(xoá vật trong vùng khoanh bằng Lasso hoặc Pen), **Sharpen** (phóng 2 lần cho nét),
**Change expression** (đổi biểu cảm: chọn trong 6 mẫu, gõ thêm, hoặc cả hai) và **Relight**
(ánh sáng trên người khớp với nền phía sau).

- **Là một chế độ của Image agent, không phải agent mới.** Lần chạy là Image agent với
  `input.edit` (xem docs/03). Lý do: cùng nhóm việc "AI làm ra một ảnh mới", nên dùng lại
  trang Agents (thật hay giả lập, lịch sử chạy), luồng khoá riêng của tổ chức, Keep và
  Discard, thẻ Image trong cột AI team. Không thêm vai, quyền hay màn hình. Giá tính theo
  việc, không theo agent: `photo_edit` cho ba việc đầu, `face_edit` cho hai việc sửa mặt.
- **Chỉ phụ thuộc fal.ai.** Có khoá fal.ai (khoá riêng của tổ chức ở trang Team, hoặc
  `FAL_KEY` của máy chủ) thì sửa ảnh luôn chạy thật và tính giá, dù Image agent đang thật hay
  giả lập, dù có Claude hay không. Không có khoá fal.ai: Image agent giả lập thì kết quả là
  ảnh mẫu có chữ "Simulated AI …" (ghi chú layer có chữ "Simulated", không tính credit);
  Image agent thật thì nút tắt, ghi một câu lý do, và API từ chối trước khi giữ credit
  (`AgentState.photoEdits`). Tổ chức có khoá fal.ai riêng chỉ trả phí phần mềm, kể cả khi
  không có khoá Claude riêng.
- **Không gọi mô hình chữ.** Chỉ gửi ảnh của layer (đã áp vùng cắt và nét sửa tay) và, khi
  Remove, ảnh mặt nạ. Không gửi phần khác của thiết kế, tên dự án hay mô tả. Ảnh lớn hơn
  2048 px được gửi nhỏ lại rồi khớp về đúng chỗ. Ảnh đã tách nền được gửi trên nền xám,
  phần trong suốt được đặt lại sau.
- **Remove**: vùng khoanh trên canvas được đổi sang toạ độ của ảnh, nới rộng 1% cạnh ngắn
  (ít nhất 4 px) để xoá cả viền vật. Chỉ vùng đó lấy từ kết quả (mép mềm); phần còn lại giữ
  nguyên điểm ảnh gốc. Vùng phải nằm trên ảnh và không quá 60% ảnh.
- **Relight**: code đọc màu và hướng sáng của phần thiết kế nằm dưới layer (sáng hay tối, ấm
  hay lạnh, sáng từ bên nào) rồi viết câu lệnh tiếng Anh cho mô hình. Câu lệnh luôn đòi giữ
  nguyên người, khuôn mặt, tư thế và khung hình.
- **Sửa mặt chỉ trên ảnh người:** ảnh người dùng tải lên ở ô Character (hoặc ảnh đã sửa bằng
  AI từ ảnh đó, giữ `sourceImageId`). Ô Character là dấu hiệu "đây là người" duy nhất đáng
  tin mà phần mềm có; Brief và Cutout không đánh dấu người. Ảnh nền, đồ vật, graphic và ảnh
  do AI vẽ bị từ chối, và nút "Edit face" không hiện với chúng.
- **Try again** sau một lần sửa lỗi chạy lại đúng việc sửa đó với cùng đầu vào
  (`AgentRun.photoEdit`). Keep xong thì layer mới được chọn.
- **Đề xuất, không ghi thẳng.** Kết quả là file mới (sha256, lưu một lần); ảnh gốc không đổi.
  Đề xuất thêm một layer mới ngay trên ảnh (`origin: 'agent'`, `agentId: 'image'`, ghi chú
  "AI edit: expand", "AI edit: remove", "AI edit: sharpen", "AI edited face: expression"
  hoặc "AI edited face: relight"; sửa nhiều lần thì ghi chú nối bằng " · ") và ẩn layer ảnh
  cũ (vẫn nằm ngay dưới, bật lại được). Keep thì layer ghi người duyệt; cả Keep và Discard
  vào lịch sử.
- **Tuyên bố sở hữu** đếm số ảnh sửa bằng AI, và khi có mặt người bị sửa thì có mục
  "Cảnh báo: khuôn mặt đã bị AI sửa". Layer ẩn cũng được đếm vì nằm trong PSD.
- **An toàn**: bộ lọc an toàn của mô hình luôn bật (`enable_safety_checker: true`,
  `safety_tolerance: "2"`). Kết quả bị chặn (cờ `has_nsfw_concepts`, lỗi nói về nội dung,
  hoặc ảnh đen hoàn toàn) làm lần chạy lỗi với câu tiếng Việt; không giữ credit.
- **Chi phí**: mỗi lần gọi fal.ai được ghi bằng `recordModelUsage` với tên mô hình; giá mỗi
  lần gọi (`usdPerCall`) đặt ở trang Admin. Tổ chức dùng khoá fal.ai riêng chỉ trả phí phần
  mềm (`ownKeyPercent`).

| Việc | Biến môi trường | Mặc định | Vì sao |
|---|---|---|---|
| Expand | `FAL_EXPAND_MODEL` | `fal-ai/bria/expand` | Nhận đúng khung đích (`canvas_size`) và chỗ đặt ảnh (`original_image_location`), nên ảnh mở rộng khớp khung 16:9 không cần đoán. Khoảng 0,04 USD một ảnh. |
| Remove | `FAL_ERASE_MODEL` | `fal-ai/bria/eraser` | Nhận ảnh mặt nạ vẽ tay (`mask_url`, `mask_type: "manual"`), làm đúng việc xoá vật. |
| Sharpen | `FAL_UPSCALE_MODEL` | `fal-ai/clarity-upscaler` | Phóng 2 lần, có `creativity` thấp để giữ đúng ảnh, có `enable_safety_checker`. |
| Change expression | `FAL_FACE_MODEL` | `fal-ai/flux-pro/kontext` | Sửa ảnh theo câu lệnh, giữ người và khung hình; có `safety_tolerance`. |
| Relight | `FAL_RELIGHT_MODEL` | `fal-ai/flux-pro/kontext` | Mô hình chiếu sáng lại chuyên dụng (`fal-ai/iclight-v2`) vẽ lại cả nền, không hợp với một layer; Kontext chỉ đổi ánh sáng trên người. |

**Chưa xác nhận được** (lúc làm, máy không mở được trang tài liệu của fal.ai; các trường trên
lấy từ kết quả tìm kiếm): `has_nsfw_concepts` trong câu trả lời của Bria và Kontext; Bria
có tắt được bộ lọc an toàn hay không; khoảng giá trị của `upscale_factor`, `creativity`,
`resemblance` của clarity-upscaler; giá mỗi lần gọi trừ Bria Expand. Cần kiểm lại bằng một
lần gọi thật với `FAL_KEY` trước khi bán.

## 7. Ràng buộc

- Kho ảnh của kênh (`channel_assets`, docs/12 #5) nằm trong phần mở đầu của mọi prompt
  (`describeChannelAssets`): tên, loại, và ảnh đã có trong dự án chưa (kèm `photoId`). Agent
  chỉ dùng được ảnh đã có trong dự án, và vẫn chỉ đề xuất; người dùng đưa ảnh từ kho vào dự
  án bằng "From this channel". Cutout agent cắt ảnh từ kho thì phần cắt được lưu lại cho kho
  (`setCutout`), lần sau không cắt lại.
- Nhận diện thiết kế của kênh (`channels.identity`) nằm trong phần mở đầu của mọi prompt
  (`describeProject`). Idea agent không được tự chọn font, viền hay kiểu viết hoa khi kênh
  có nhận diện: code đặt các giá trị đó (`inChannelIdentity`), và màu chữ ngoài hai màu
  của nhận diện bị đổi về màu chữ của kênh.
- Mẫu thiết kế của chủ đề (`standard_templates`): khi dự án đã chọn một mẫu
  (`projects.template_id`), Idea agent được báo tên và bố cục của mẫu, và code dựng cả ba
  phương án trên mẫu đó. Khi để ngỏ và chủ đề có mẫu, Idea agent trả thêm `templateId`
  cho từng phương án, chọn từ danh sách mẫu kèm dòng "khi nào dùng"; id không thuộc chủ đề
  hoặc `null` nghĩa là bố cục mặc định. Agent chỉ chọn mẫu; vị trí và kích thước do code
  đặt từ mẫu (`buildDocumentFromPlan`). Kiểu chữ riêng của mẫu thắng nhận diện của kênh.
  Dải màu của mẫu là layer của agent (`origin: 'agent'`, ghi chú "From the topic
  template"). Dòng lịch sử của phương án ghi tên mẫu đã dùng.
- Research agent đọc thumbnail chuẩn của chủ đề (`research/analyze-standard.ts`, chạy từ
  trang Standards, không thuộc dự án nào): nhận tối đa 6 ảnh có kết quả tốt nhất kèm tên,
  kênh, lượt xem và CTR. Đây là chỗ duy nhất agent này được xem số liệu, vì việc của nó ở
  đây là tìm ra điều gì làm ảnh chạy tốt; khi chấm điểm nó vẫn không được xem. Nó trả về
  danh sách tiêu chí (điểm, ba dòng tiêu chuẩn, lý do) và tối đa 3 mẫu thiết kế. Danh sách
  có thể khác danh sách hiện tại: agent nêu tiêu chí muốn bỏ trong `removed` kèm lý do, thêm
  tiêu chí có sẵn bằng id của nó, hoặc viết tiêu chí mới (code cấp id `custom_…`). Code kiểm
  tra mọi giá trị: tiêu chí hiện tại không được trả về mà cũng không nằm trong `removed` thì
  lần chạy lỗi; dưới 3 tiêu chí thì lỗi, quá 12 thì bỏ phần thừa; tiêu chí mới thiếu tên,
  thiếu hướng dẫn hoặc trùng tên thì bị bỏ; tên và agent sửa của tiêu chí đang có giữ
  nguyên; điểm được chia lại cho tổng đúng 100, mỗi tiêu chí ít nhất 1 điểm, mà giữ tỉ lệ
  (`pointsTo100`); câu chữ cắt theo giới hạn; khung của mẫu bị kéo về trong
  canvas; màu không phải hex thì bỏ dải màu hoặc kiểu chữ; mẫu trỏ tới ảnh không có hoặc
  trùng tên mẫu đã có thì bỏ. Tiêu chí giống hệt hiện tại thì không thành đề xuất. Kết quả
  nằm ở `standard_analyses` và các dòng `standard_templates` có `status = 'proposed'`;
  không gì được dùng trước khi người dùng giữ. Giữ tiêu chí tạo một phiên bản có
  `analysis_id`; giữ mẫu đổi `status` thành `kept`, `origin` vẫn là `agent`. Agent được
  dặn chỉ mô tả cách sắp xếp, không chép chữ, tên hay thương hiệu trong ảnh. Research
  agent giả không đề xuất gì và nói rõ.
- Mô tả của mẫu (`standard_templates.guide`: Words, Person, Object, Background) đi cùng
  mẫu tới Idea agent, cả khi người dùng đã chọn mẫu lẫn khi agent tự chọn, kèm câu "một
  phương án dựng trên mẫu phải theo đúng mô tả". Khi dự án đã chọn mẫu, Layout, Text và
  Color agent cũng nhận tên mẫu, "Use when" và mô tả này (`describeChosenTemplate`), để
  lần sửa sau không làm lệch mẫu.
- Mẫu ý tưởng đến các agent dựng thiết kế (`idea`, `layout`, `text`, `color`) chỉ dưới
  dạng chữ: ghi chú "học điều gì" của người dùng và bảng ý tưởng Idea agent đã đọc. Hình
  ảnh của mẫu không được ghép vào thiết kế. Hai chỗ duy nhất một mô hình nhìn ảnh mẫu:
  Idea agent ở chế độ đọc mẫu (`{ mode: 'learn', ideaReferenceId }`, kết quả là chữ, lưu ở
  `idea_references.idea`), và các agent chấm điểm: Research agent
  (`{ mode: 'idea_reference', ideaReferenceId }`, lưu thành một dòng `benchmarks` có
  `source = 'idea'` kèm nhận xét từng tiêu chí) và Critic agent khi so thiết kế với mẫu.
  Bảng ý tưởng giả lập không được đưa cho agent nào.
- Agent `cutout` không sửa ảnh gốc; kết quả là file mới trỏ về ảnh gốc. Ảnh PNG hoặc WebP
  người dùng tải lên đã có nền trong suốt (từ 10% điểm ảnh trong suốt) được dùng nguyên làm
  ảnh cắt nền, ghi `cutoutMethod = 'user'` ("Your cut-out"), không gửi cho mô hình. Agent giả
  vẽ mặt nạ thô cho các ảnh còn lại và ghi `'simulated'` ("Simulated cut-out").
- Agent `critic` phải trả lý do cho từng tiêu chí; điểm không có lý do bị coi là lỗi.
  Điểm của critic giả được đánh dấu trong kết quả lần chạy và trả về `isSimulated = true`.
  Điểm giả lập không qua được cổng duyệt, YouTube test và xuất file (`SCORE_SIMULATED`),
  dù tổng điểm là bao nhiêu.
- Agent `research` không lấy ảnh hay số liệu ở đâu cả: ảnh tham chiếu và kết quả thật
  (kênh, lượt xem, CTR) do người dùng đưa vào bộ tiêu chuẩn của chủ đề. Mô hình chỉ chấm
  ảnh theo danh sách tiêu chí của chủ đề với điểm tối đa, hướng dẫn và hai mức điểm cao, thấp, không được xem tên ảnh và
  số liệu. Code giữ điểm trong khoảng 0 đến tối đa; ảnh thiếu tiêu chí không có tổng. Điểm
  của agent giả ghi rõ là giả lập (`isSimulated`).
- `critic` chấm theo bộ tiêu chuẩn của dự án ở phiên bản mới nhất và ghi `standardVersionId`
  vào lần chấm. Dự án chưa chọn chủ đề thì chấm bằng bộ tiêu chí mặc định v1.
- `critic` nhận danh sách "Must have" của brief và trả `mustHaves` gồm từng điều, `isShown` và
  lý do; thiếu điều nào thì lần chạy lỗi. Lần chấm ghi `briefHash` (sha256 nội dung brief,
  `'none'` khi không có brief) và `mustHaves`. Critic giả đánh dấu một điều là thấy khi có layer
  Character hiện (cho điều về mặt hoặc nhân vật) hoặc khi một từ từ 3 chữ cái trở lên khớp tên
  layer, chữ hoặc tên file ảnh.
- Khi phương án đã có điểm thật, đúng phiên bản thiết kế, bộ tiêu chí và brief, và đã kiểm tra
  must-have, `critic` trả lại điểm đó mà không gọi mô hình (docs/08 #9, #10). Chấm qua
  `/design-options/:id/evaluations` thì bị từ chối `ALREADY_SCORED`.
- Điểm nháp (12/2026, `docs/12` #13): `critic` với `input: { mode: 'score', isDraft: true }`
  (hoặc body `{ isDraft: true }` ở `/design-options/:id/evaluations`). Mô hình nhận ảnh thiết kế
  rộng 640 px và ảnh cỡ điện thoại, không kèm ảnh tham chiếu hay mốc so sánh, `effort: 'low'`,
  `purpose: 'critic.draft'`, cùng khung lệnh "Score the design". Yêu cầu mang `isDraft`, nên
  model nháp của Critic (trang Agents) trả lời khi có. Dòng `evaluations` ghi `is_draft = true`.
  Điểm nháp không bao giờ được giữ, không mở cổng duyệt, không vào hồ sơ xuất hay YouTube test:
  các chỗ đó đọc điểm đầy đủ mới nhất. Bản đã có điểm đầy đủ được giữ thì chấm nháp bị từ chối
  `ALREADY_SCORED`. Giá `critic_draft` (mặc định 0,01 credit, nhãn "Draft score").
- Sau khi giữ một lần sửa, `critic` chấm lại bằng điểm nháp khi Critic có model nháp, không thì
  chấm đầy đủ như trước.
- Khi `research` lỗi trong đội "Create with AI" (mô hình không trả lời), thẻ research báo
  lỗi, điểm ảnh tham chiếu cũ giữ nguyên và đội vẫn làm tiếp các bước sau. Dự án chưa chọn
  chủ đề hoặc chủ đề chưa có ảnh thì research xong ngay và nói rõ lý do.
- Mọi thứ agent tạo ra mang `provenance.origin = 'agent'` và `agentId`. Không đổi được.

## 8. Vòng học: agent học và cập nhật thế nào

**Agent không được huấn luyện.** Không có bước fine-tune nào, mô hình không đổi sau mỗi
thumbnail. Mỗi agent là một bản hướng dẫn cố định trong code (`<agent>/real.ts`) cộng với
dữ liệu của dự án đưa vào lúc chạy; code kiểm tra từng giá trị mô hình trả về, rồi người
dùng giữ hoặc bỏ. Vì vậy agent chỉ "giỏi lên" qua những gì phần mềm lưu lại và đưa vào lần
sau. Có năm nguồn, mỗi nguồn đều do người dùng quyết định:

| Nguồn | Lưu ở đâu | Agent nào đọc | Ai cập nhật |
|---|---|---|---|
| Tiêu chuẩn của chủ đề (danh sách tiêu chí riêng, điểm tối đa, khi nào đủ điểm, khi nào điểm thấp) | `standard_versions`, có phiên bản | critic, research; các agent sửa nhận điểm và lý do | Người dùng, ở trang Standards |
| Ảnh tham chiếu kèm kết quả thật | `standard_references`, `benchmarks` | research chấm; critic dùng làm mốc | Người dùng |
| Nhận diện của kênh | `channels.identity` | mọi agent thiết kế | Người dùng |
| Mẫu thiết kế, mẫu ý tưởng | `standard_templates`, `idea_references` | idea (và layout, text, color dưới dạng chữ) | Người dùng; Research agent đề xuất tiêu chí và mẫu từ thumbnail chuẩn, người dùng duyệt |
| **Bài học** | `agent_lessons` | brief, idea, layout, text, color | Coach agent đề xuất, người dùng duyệt; hoặc người dùng tự viết |

**Vòng lặp:**

1. Làm thumbnail như thường lệ. Mọi quyết định đã nằm sẵn trong dữ liệu: đề xuất nào được
   giữ hay bỏ (`agent_runs.decision`), người dùng tự sửa gì (`design_events`), điểm của
   critic, kết quả A/B.
2. Coach agent đọc hồ sơ đó (`coach/project-record.ts`) và đề xuất tối đa 5 bài học
   (`MAX_LESSONS_PER_RUN`). Coach chạy tự động sau khi đội Export xong và sau khi người
   dùng nhập kết quả YouTube test thật; chạy tay bằng nút "Learn from this thumbnail".
   Hồ sơ chỉ gồm tín hiệu thật: điểm giả lập và A/B giả lập bị bỏ ra. Không có tín hiệu
   nào thì coach dừng với lời giải thích và không gọi mô hình.
3. Mỗi bài học là một câu, thuộc **đúng một** kênh hoặc một chủ đề, dành cho một agent
   hoặc cho mọi agent thiết kế, kèm bằng chứng ("Vì: …"). Bài học ở trạng thái `proposed`
   chưa được agent nào đọc.
4. Người dùng bấm **Keep lesson** hoặc **Discard** ở bảng Lessons (màn Export và cột AI
   team của màn Resources). Cả hai quyết định đều ghi vào lịch sử của dự án
   (`lesson_decided`). Người dùng cũng tự viết được bài học (`origin = 'user'`).
5. Từ lần chạy sau, bài học đã giữ của kênh và chủ đề được nối vào prompt của agent đó
   (`describeLessons`, tối đa 12 bài mới nhất, `MAX_LESSONS_IN_PROMPT`). Yêu cầu của người
   dùng cho thumbnail đang làm luôn đứng trên bài học.
6. Mỗi lần chạy ghi lại bài học nào đã có trong prompt (`agent_runs.lesson_ids`). Bảng
   Lessons đếm cho từng bài: dùng trong bao nhiêu lần chạy, bao nhiêu đề xuất được giữ, bao
   nhiêu bị bỏ. Coach thấy đề xuất nào có bài học nào trong prompt và được giữ hay bỏ, cùng
   các bài học đang dùng, đang chờ và đã bị từ chối, để không đề xuất lại. Bài học không còn đúng thì người dùng cho nghỉ (xoá mềm).

**Cài đặt và dạy từng agent (trang Agents, `docs/01` §3b).** Ngoài bài học theo kênh và
chủ đề, mỗi agent có cài đặt chung cho mọi dự án, lưu theo version trong `agent_settings`:

- `mode`: `auto` theo `REAL_AGENTS` của `.env`; `real` bật bản thật nếu máy chủ có đủ khoá
  (`realBlocker` trong `registry.ts` nói thiếu gì); `simulated` luôn chạy bản giả.
  `handlerFor` đọc cài đặt mỗi lần chạy, nên đổi mode không cần khởi động lại.
- `text_model`: thay `CLAUDE_MODEL` cho agent này (chỉ khi `TEXT_PROVIDER=claude-api`).
  `image_model`: model vẽ của Image agent hoặc model cắt nền của Cutout agent trên fal.ai.
- `instructions` và `examples`: lớp `withAgentSettings` trong `providers/index.ts` đọc agent
  đang chạy từ `runScope` và nối chúng sau system prompt cố định của agent
  (`withTraining` trong `settings-cache.ts`). Yêu cầu của người dùng vẫn đứng trên.
- `prompt_overrides`: bản sửa của từng system prompt, theo id trong `system-prompts.ts`
  (`SYSTEM_PROMPTS`, nơi duy nhất giữ các khung gốc). Agent lấy khung bằng
  `systemPrompt(id)`: có bản sửa thì dùng bản sửa, không thì khung gốc. Schema của câu trả
  lời không nằm trong khung nên vẫn được kiểm tra như cũ.
- Mỗi lần chạy ghi `agent_runs.settings_version`, nên trang Agents so được đề xuất trước và
  sau khi dạy (giữ hay bỏ).

**Ràng buộc của vòng học:**

- Agent đề xuất, người quyết định: coach không bao giờ tự bật một bài học.
- Nguồn gốc không đổi: bài học của coach luôn là `origin = 'agent'`; giữ rồi thì hiện
  "AI · Coach agent, approved by you". Bài học không sửa được, chỉ cho nghỉ rồi viết bài mới.
- Agent chấm điểm (`critic`, `research`) không đọc bài học, để điểm của các thumbnail so
  được với nhau. Muốn đổi cách chấm thì sửa tiêu chuẩn của chủ đề, có phiên bản.
- `retouch` không đọc bài học vì mô hình của nó chỉ tìm khuôn mặt, phần còn lại do code làm.
- Mỗi kênh hoặc chủ đề giữ tối đa 30 bài học (`MAX_LESSONS_PER_SCOPE`); đầy thì trả 409.
- Coach giả không đề xuất gì và nói rõ là cần mô hình thật.

**Agent chưa có** (chưa xây, cần anh Henry duyệt trước khi làm):

| Agent | Việc | Hiện nay |
|---|---|---|
| Analytics | Lấy CTR và lượt hiển thị thật sau khi đăng, đưa vào vòng học | Người dùng nhập tay kết quả YouTube test |
| Generate | Sinh nền hoặc chi tiết còn thiếu | Chỉ dùng ảnh người dùng tải lên |
| Compliance | Soát chính sách YouTube, logo và thương hiệu trong ảnh | Người dùng tự soát |
| Variation | Từ bản đã duyệt, làm 2–3 biến thể để test | Người dùng chọn trong các phương án có sẵn |
| Localization | Chữ trên thumbnail cho ngôn ngữ khác | Chưa có |
