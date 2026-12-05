# 02 · Đội AI Agent

Mười ba agent, mỗi agent một việc. Người dùng chỉ đưa yêu cầu và duyệt.

## 1. Bảng agent

| `agentId` | Bước | Việc | Đầu vào | Đầu ra | Người làm gì |
|---|---|---|---|---|---|
| `brief` | 1 | Đọc mô tả và tiêu đề, rút thành brief | mô tả, tiêu đề, kênh | `Brief`: cảm xúc, số từ tối đa, màu chính, thứ bắt buộc có | Gõ mô tả |
| `cutout` | 1 | Tách nền ảnh gốc, xếp vào nhóm layer | ảnh gốc | ảnh đã tách nền + mask, ảnh gốc giữ nguyên | Tải ảnh |
| `research` | 1, 3 | Chấm ảnh tham chiếu của chủ đề theo cùng bộ tiêu chí | bộ tiêu chuẩn của dự án, ảnh tham chiếu | danh sách `Benchmark` kèm điểm từng tiêu chí | Không |
| `idea` | 1, 2 | Đề xuất phương án bố cục và chữ | brief, layer, benchmark, mẫu ý tưởng | 3 `DesignOption` (bước 1) hoặc 1 đề xuất đổi phương án (bước 2) | Chọn 1 |
| `layout` | 2 | Sắp bố cục | thiết kế hiện tại | đề xuất đổi vị trí, cỡ, lật bố cục | Keep / Discard |
| `text` | 2, 3 | Viết và dàn chữ | thiết kế, brief | đề xuất đổi nội dung, cỡ, vị trí chữ | Keep / Discard |
| `retouch` | 2 | Chỉnh mặt, biểu cảm | layer nhân vật | đề xuất phóng mặt, làm rõ biểu cảm | Keep / Discard |
| `color` | 2, 3 | Màu và ánh sáng | thiết kế, benchmark | đề xuất thêm hoặc đổi layer chỉnh màu | Keep / Discard |
| `critic` | 2, 3 | Chấm 8 tiêu chí, kiểm tra cỡ điện thoại | thiết kế, tiêu đề, benchmark | `Evaluation` kèm lý do từng tiêu chí; có thể kèm đề xuất | Đọc điểm |
| `test` | 3 | Chạy A/B test: chuẩn bị ảnh cho YouTube test, hoặc chạy Take turns | 2–3 phương án, cách test | ảnh JPG cho YouTube Studio, hoặc kết quả theo ngày | Nhập kết quả, chọn bản thắng |
| `export` | 4 | Dựng ảnh cho YouTube (nén vừa mức dung lượng), PNG, PSD, đóng zip | thiết kế đã duyệt, tuỳ chọn | bộ file + sha256 | Bấm Export |
| `copyright` | 4 | Lập hồ sơ | lịch sử, nguồn layer, mẫu ý tưởng | PDF lịch sử, tuyên bố sở hữu, ghi chú tham khảo, `manifest.json` | Không |

## 2. Hai loại agent

**Agent đề xuất** (`idea`, `layout`, `text`, `retouch`, `color`, và `critic` khi kèm đề
xuất): không bao giờ ghi thẳng vào thiết kế. Trả về:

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

**Agent thực thi** (`brief`, `cutout`, `research`, `test`, `export`, `copyright`): làm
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

## 4. Chạy cả đội

| Nút | Thứ tự | Kết quả |
|---|---|---|
| Create with AI (bước 1) | brief → cutout → research → idea | 3 phương án |
| Run the whole team (bước 2) | text → retouch → color → critic | 1 đề xuất gộp, duyệt một lần |
| Fix everything with AI (bước 3) | layout → retouch → text → color, chỉ agent nào có tiêu chí chưa đạt | 1 đề xuất gộp; giữ thì chấm lại |
| Export (bước 4) | export → copyright | file zip |

Tiêu chí nào thuộc agent nào: One clear focal point → layout; Face and emotion → retouch;
Readable at phone size và Makes you curious → text; Contrast và Different from competitors →
color. Matches the channel style và Technical không có agent sửa. Khi sửa, agent nhận nguyên
văn điểm và lý do của critic cho các tiêu chí của mình (`critique` trong input của run).

Một agent trong chuỗi lỗi thì chuỗi dừng, giữ kết quả các agent trước.

## 5. Ô chat ở bước 2

Người dùng gõ tự do. Một bước phân loại chọn `agentId` phù hợp, rồi chạy như bấm Run.
Câu người dùng gõ được ghi vào lịch sử ("Asked: …") vì đó là bằng chứng người ra yêu cầu.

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

## 7. Ràng buộc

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
  ảnh theo 8 tiêu chí với điểm tối đa, hướng dẫn và hai mức điểm cao, thấp của chủ đề, không được xem tên ảnh và
  số liệu. Code giữ điểm trong khoảng 0 đến tối đa; ảnh thiếu tiêu chí không có tổng. Điểm
  của agent giả ghi rõ là giả lập (`isSimulated`).
- `critic` chấm theo bộ tiêu chuẩn của dự án ở phiên bản mới nhất và ghi `standardVersionId`
  vào lần chấm. Dự án chưa chọn chủ đề thì chấm bằng bộ tiêu chí mặc định v1.
- Khi `research` lỗi trong đội "Create with AI" (mô hình không trả lời), thẻ research báo
  lỗi, điểm ảnh tham chiếu cũ giữ nguyên và đội vẫn làm tiếp các bước sau. Dự án chưa chọn
  chủ đề hoặc chủ đề chưa có ảnh thì research xong ngay và nói rõ lý do.
- Mọi thứ agent tạo ra mang `provenance.origin = 'agent'` và `agentId`. Không đổi được.
