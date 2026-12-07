# 06 · Kế hoạch code

Làm theo thứ tự. Mỗi giai đoạn có tiêu chí xong việc và một prompt mở đầu để dán vào
Claude Code hoặc Cursor. Prompt viết bằng tiếng Anh vì công cụ làm việc tốt hơn với tiếng
Anh và `CLAUDE.md` cũng bằng tiếng Anh.

Nguyên tắc: làm xong toàn bộ giao diện và luồng dữ liệu với **agent giả** trước, rồi thay
từng agent giả bằng agent thật. Như vậy anh Henry bấm thử được sản phẩm thật sớm, và việc
chọn nhà cung cấp AI không chặn tiến độ.

## Giai đoạn 0 · Làm thử ba chỗ rủi ro

Ba việc này quyết định thiết kế có khả thi không. Làm trước khi dựng repo chính.

| Làm thử | Câu hỏi cần trả lời | Xong khi |
|---|---|---|
| PSD | `ag-psd` ghi được file có chữ sửa được, mask, layer chỉnh màu, nhóm ẩn không | Mở bằng Photoshop và qua 6 mục kiểm tra ở `04-psd-export.md` mục 7 |
| YouTube | Đặt thumbnail bằng `thumbnails.set` và đọc CTR theo ngày cho một video được không | Đổi được thumbnail một video thử và đọc được CTR của hôm trước |
| Canvas | `react-konva` đủ cho di chuyển, đổi cỡ, xoay, chữ có viền và bóng, mask không | Một trang thử có 4 layer, kéo thả mượt ở 1280 × 720 |

```
Read CLAUDE.md and docs/04-psd-export.md. Create a throwaway folder spikes/psd with a
small TypeScript script that uses ag-psd to write a 1280x720 PSD containing, top to
bottom: an editable text layer "It runs" with its rendered bitmap attached, a
brightness/contrast adjustment layer, an image layer with a separate layer mask, two
plain image layers, a hidden group "Rejected options" with two flat image layers, and a
hidden group "Originals" with two image layers. Layer names must follow the
"<Group> · <name> [<provenance>]" rule from the doc. Use generated solid-color
placeholder images. Also write the flattened composite into the file. Output
spikes/psd/out/design.psd and a short NOTES.md listing every ag-psd limitation you hit.
Do not scaffold the main repo yet.
```

## Giai đoạn 1 · Khung repo và màn Resources

Xong khi: tạo được dự án, tải ảnh gốc lên (có sha256), thêm mẫu ý tưởng, bấm
"Create with AI" chạy bốn agent giả và ra ba phương án.

```
Read CLAUDE.md, docs/01-product-spec.md (sections 1-3), docs/02-ai-agents.md,
docs/03-data-model-api.md and docs/05-design-tokens.md. Open prototype/S1-Resources.dc.html
and prototype/AppBar.dc.html as the visual reference.

1. Scaffold the pnpm monorepo exactly as CLAUDE.md describes, with env.ts, AppError,
   error-mapping plugin, request logging and docker-compose (api + postgres).
2. Add Drizzle schema and the first migration for: channels, projects, files,
   source_images, benchmarks, idea_references, design_options, design_events, agent_runs.
3. Implement the Storage layer keyed by sha256 and the endpoints in the "Dự án và tài
   nguyên" and "Agent" tables.
4. Implement the agent framework (AgentHandler interface, one run at a time per project,
   polling) with FAKE handlers for brief, cutout, research and idea that return fixed
   results after 1 second. The idea handler creates three design_options from seed data.
5. Build the AppBar and the Resources screen to match the prototype, including the four
   list states and the validation rules in the spec's acceptance list.
6. Seed the fictional channel Garage Zero and the sample benchmarks.

Stop after this phase and list what you built and how to run it.
```

## Giai đoạn 2 · Màn Design

Xong khi: chỉnh được thiết kế bằng tay, mọi thay đổi vào lịch sử, agent giả đưa đề xuất
và Keep / Discard hoạt động, hoàn tác đúng.

```
Read docs/01-product-spec.md section 4 and docs/03-data-model-api.md section 1. Open
prototype/S2-Design.dc.html as the reference for layout and for the proposal flow.

Build the Design screen:
- Canvas with react-konva rendering a DesignDocument (image, text, adjustment, group
  layers). Manual tools for v1: move, resize, rotate, edit text (content, size, fill,
  stroke, shadow), show/hide, reorder, lock, crop locked to 16:9, zoom.
- Layers panel with provenance labels, History panel reading design_events.
- Patch endpoint with baseVersion conflict handling, undo, and the append-only hash
  chain on design_events.
- AI team column: six agents with FAKE handlers that return a Proposal. Preview on the
  canvas with the "not kept yet" label, Before/After thumbnails, Keep and Discard. Both
  decisions write a design_event. Add "Run the whole team" and the chat box (keyword
  routing for now, behind a function that can later call a model).
- Live phone-size preview and the A/B/C option switcher.

The remaining toolbar tools (lasso, brush, eraser, retouch, pen) were first shipped as
disabled buttons. Henry approved building them in 12/2026; see `docs/01-product-spec.md`
section 4 for what each one does.

Added after phase 5, on Henry's request: Select area (an adjustment limited to a dragged
rectangle), Shape (arrow, frame, circle, box as a `shape` layer) and Color picker (sample
the canvas, apply to the selected text or shape). They use Konva and the Canvas 2D renderer
already in place; no new dependency. See `docs/01-product-spec.md` section 4.
```

## Giai đoạn 3 · Màn Evaluate

Xong khi: chấm được điểm theo 8 tiêu chí, khoá duyệt dưới 75 ở cả giao diện và API, so
được với benchmark, chạy được A/B kiểu Take turns ở chế độ mô phỏng.

```
Read docs/01-product-spec.md section 5. Open prototype/S3-Evaluate.dc.html.

Build the Evaluate screen and its API: evaluations (rubric version 1, eight criteria,
each with a reason), the benchmark comparison with rank, device preview sizes and blur
test, "Fix with AI" per fixable criterion, and the approve endpoint that rejects scores
under 75 with SCORE_BELOW_THRESHOLD. Add ab_tests and ab_test_days with a simulated
runner (one "day" per second in development) behind a TestRunner interface, so the real
YouTube runner can replace it. The critic handler is still fake: it returns the seed
scores plus the effect of applied fixes.
```

## Giai đoạn 4 · Màn Export

Xong khi: xuất được file zip thật có PSD mở được bằng Photoshop, qua 11 mục nghiệm thu ở
`04-psd-export.md`.

```
Read docs/04-psd-export.md fully and spikes/psd/NOTES.md. Open
prototype/S4-Export.dc.html.

Build the Export screen and pipeline: PSD written in a Web Worker from the approved
DesignDocument following the layer table and naming rule; JPG and PNG via sharp;
edit-history.json and .pdf, ownership-statement.pdf, reference-note.pdf via pdfkit;
manifest.json with sha256 for every file; zip via archiver. The "Proof of human work"
numbers must be computed from design_events and source_images. Exports are refused with
PROJECT_NOT_APPROVED unless the project is approved. Write an automated test that
verifies the hash chain and the manifest hashes for a seeded project.
```

## Giai đoạn 5 · Nối hệ thống thật

Làm từng cái một, mỗi cái thay một agent giả:

1. `research` → chấm ảnh tham chiếu của bộ tiêu chuẩn chủ đề bằng mô hình nhìn ảnh. Bản
   đọc TubeIQ qua MCP model bridge đã làm rồi bỏ (12/2026): anh Henry chọn tự đưa bộ tiêu
   chuẩn và ảnh tham chiếu cho từng chủ đề (trang Standards, `01-product-spec.md` mục 3a).
2. ~~`upload` → `thumbnails.set`~~: đã bỏ. Màn Export xuất ảnh tối ưu cho YouTube, người
   dùng tự đăng trong YouTube Studio.
3. `test` → bộ chạy Take turns thật: đổi thumbnail theo ngày, đọc số liệu hôm trước.
4. `cutout` → nhà cung cấp tách nền.
5. `critic` → mô hình có khả năng nhìn ảnh, chấm theo bộ tiêu chí và trả lý do.
6. `brief`, `text`, `layout`, `color`, `retouch`, `idea` → theo thứ tự này.

## Việc còn mở

| # | Việc | Ai quyết | Chặn giai đoạn |
|---|---|---|---|
| 1 | Xác nhận stack backend: Node, Fastify, PostgreSQL 16, Drizzle | Anh Henry | 1 |
| 2 | Duyệt thư viện mới: `konva`, `react-konva`, `ag-psd`, `sharp`, `archiver`, `pdfkit`, `@tanstack/react-query` | Anh Henry | 0, 1 |
| 3 | Nhà cung cấp AI cho tách nền, tạo và sửa ảnh, mô hình ngôn ngữ và nhìn ảnh | Anh Henry | 5 |
| 4 | Đăng nhập: dùng SSO nội bộ theo skill bảo mật, hay tạm một tài khoản | Anh Henry | 1 |
| 5 | Tên chính thức: tra nhãn hiệu ThumbDesk, dự phòng HookFrame | Anh Henry | Không chặn |
| 6 | "YouTube test": chưa tìm thấy API cho tính năng A/B của YouTube Studio. Đã làm cách dự phòng: phần mềm chuẩn bị sẵn 2–3 file, người dùng tự bật test trong Studio rồi nhập kết quả | Đã làm | — |
| 7 | YouTube Analytics có trả CTR theo ngày, theo từng video không, và trễ bao lâu | Đội code xác minh ở giai đoạn 0 | 3, 5 |
| 8 | Đổi thumbnail hằng ngày có vướng giới hạn số lần đặt thumbnail của kênh không | Đội code xác minh ở giai đoạn 0 | 5 |
| 9 | YouTube chấp nhận loại bằng chứng nào khi xét nội dung gốc | Người phụ trách chính sách kênh | Không chặn code |
| 10 | Có cần dấu thời gian từ bên thứ ba cho bộ hồ sơ không | Anh Henry | Không chặn |
| 11 | Bộ tiêu chí chấm điểm và ngưỡng 75 là bản tạm, cần chuyên gia thumbnail của công ty rà lại | Anh Henry | 3 |

## Ngoài phạm vi bốn màn, đã được duyệt

- Trang Standards (bộ tiêu chuẩn theo chủ đề): anh Henry yêu cầu và duyệt 12/2026, dù
  `CLAUDE.md` chỉ cho bốn màn. Spec ở `01-product-spec.md` mục 3a.

## Không làm ở bản đầu

Giao diện sáng, bản điện thoại, nhiều người cùng sửa một lúc, thư viện mẫu, sản xuất hàng
loạt, đọc file PSD có sẵn, phân quyền chi tiết. (Brush, Pen, Lasso, Eraser và Retouch tay
từng nằm ở đây; Henry duyệt làm trong 12/2026.)
