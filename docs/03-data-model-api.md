# 03 · Dữ liệu và API

Mọi bảng có `id` (uuid v7), `created_at`, `updated_at`, `updated_by`; bảng nào người dùng
xoá được thì có `deleted_at`. Thời gian lưu UTC. Tên bảng và cột dùng snake_case.

## 1. File thiết kế (`DesignDocument`)

Đây là kiểu dữ liệu trung tâm. Canvas vẽ từ nó, PSD xuất từ nó, lịch sử ghi thay đổi của
nó. Định nghĩa bằng Zod trong `packages/shared/src/schemas/design-document.ts`.

```ts
type Provenance = {
  origin: 'user_photo' | 'user' | 'agent';
  sourceImageId?: string;   // khi layer đến từ ảnh gốc
  agentId?: AgentId;        // khi agent tạo hoặc sửa
  approvedByUserId?: string;// người đã bấm Keep
  note?: string;            // "AI cut-out", "AI resized"
  editedBy?: ('user' | AgentId)[]; // ai đã sửa layer sau khi tạo, theo thứ tự; máy chủ ghi
  copyOf?: string;          // id layer gốc khi layer là bản nhân bản; máy chủ ghi
};

type LayerBase = {
  id: string;
  name: string;             // tên hiện trong PSD
  isVisible: boolean;
  isLocked: boolean;
  opacity: number;          // 0..1
  transform: { x: number; y: number; scaleX: number; scaleY: number; rotation: number };
  provenance: Provenance;
  groupId?: string;         // nhóm do người dùng tạo (docs/11), trỏ vào DesignDocument.groups
};

// Thêm 12/2026 (docs/11) cho layer ảnh, chữ, hình và Drawing. Trình duyệt và máy chủ dùng
// chung phép tính điểm ảnh trong packages/shared/src/lib/compositing.ts.
type PixelLayerFields = {
  blendMode?: 'normal' | 'multiply' | 'screen' | 'overlay' | 'softLight' | 'hardLight' | 'darken' | 'lighten'
    | 'colorDodge' | 'colorBurn' | 'linearDodge' | 'difference' | 'hue' | 'saturation' | 'color' | 'luminosity';
  isClipped?: boolean;      // chỉ hiện trong phần có hình của layer ảnh, chữ, hình gần nhất bên dưới
  fades?: Fade[];           // tối đa 4, nhân với nhau
};
// Mờ dần theo hộp của layer (0 = mép trái hoặc trên, 1 = mép phải hoặc dưới), nên đi theo khi dời, đổi cỡ.
type Fade =
  | { kind: 'linear'; x1: number; y1: number; x2: number; y2: number } // hiện đủ ở (x1, y1), mất hẳn ở (x2, y2)
  | { kind: 'radial'; cx: number; cy: number; rx: number; ry: number; inner: number };
type Gradient = { from: string; to: string; angle: number }; // 0 trái sang phải, 90 trên xuống dưới
// Vài chữ màu riêng. start, end đếm theo đơn vị UTF-16 của text (end không tính), gồm cả dấu xuống dòng.
type TextStyle = { start: number; end: number; fill?: string; strokeColor?: string }; // tối đa 40

// Sửa tay trên ảnh là dữ liệu của layer, tính theo đơn vị riêng của layer (điểm ảnh của file
// gốc, trước transform); file ảnh không đổi. Thứ tự vẽ: mask cắt nền → smooths → clones → cuts.
// points là dãy x, y nối tiếp. Mỗi loại nét trên một layer tối đa 120 nét, mỗi nét tối đa 240 điểm.
// Đủ số thì server gộp các nét vào một file mới (merge-edits, mục 3): layer ảnh giữ fileId gốc
// và trỏ editedFileId vào ảnh đã gộp (đã có mask và các nét cũ, nên không áp mask lại);
// layer chữ, hình, nét vẽ thành layer ảnh cùng id, tên, vị trí trong danh sách và provenance.
type Cut =
  | { type: 'stroke'; points: number[]; width: number; softness?: number } // một nét tẩy; softness 0..1 làm mép mờ dần
  | { type: 'area'; points: number[]; isKept: boolean };      // vùng khép kín: giữ phần trong, hoặc xoá phần trong
type Smooth = { points: number[]; width: number; blur: number }; // một nét làm mịn
// Một nét sao chép (Retouch, Clone): dọc nét, ảnh hiện phần ảnh cách đó dx, dy điểm ảnh (số nguyên).
// Các nét liền nhau cùng dx, dy dùng chung một bản chụp của ảnh.
type Clone = { points: number[]; width: number; dx: number; dy: number };
type ImageLayer = LayerBase & PixelLayerFields & { kind: 'image'; fileId: string; maskFileId?: string; editedFileId?: string; cuts?: Cut[]; smooths?: Smooth[]; clones?: Clone[] };
type TextLayer = LayerBase & PixelLayerFields & {
  // fontFamily: tên font có sẵn (TEXT_FONTS) hoặc 'org-font:<file id>', font tổ chức tải lên
  // (docs/12 #3). Schema đọc vẫn nhận mọi chuỗi để thiết kế cũ còn hợp lệ; API chỉ cho chọn
  // font có sẵn, font tổ chức còn trong danh sách, hoặc font layer đã dùng từ trước.
  kind: 'text'; text: string; fontFamily: string; fontSize: number; fill: string;
  strokeColor?: string; strokeWidth?: number; shadow?: { color: string; blur: number; x: number; y: number };
  cuts?: Cut[];                        // phần xoá tay, đơn vị là cỡ chữ (1 = fontSize), nên đi theo khi đổi cỡ
  align?: 'left' | 'center' | 'right'; // mặc định left
  letterSpacing?: number;              // -20..200, đơn vị thiết kế
  lineHeight?: number;                 // 0.6..3 lần cỡ chữ, mặc định 1.12
  italic?: boolean;                    // nghiêng 12° quanh đường chân chữ (ITALIC_SLANT), mọi renderer như nhau
  styles?: TextStyle[];                // chữ màu riêng; chữ còn lại theo fill và strokeColor
  fillGradient?: Gradient;             // tô chữ bằng gradient thay cho fill; chữ màu riêng giữ màu riêng
};
// Hình vẽ. Hình lấp đầy hộp width × height (đơn vị riêng của layer, trước transform); mũi tên
// chỉ từ cạnh trái sang cạnh phải, hướng là rotation. Đổi cỡ là đổi width và height, không đổi scale.
type ShapeLayer = LayerBase & PixelLayerFields & {
  kind: 'shape'; shape: 'rectangle' | 'ellipse' | 'arrow' | 'polygon' | 'icon' | 'emoji' | 'curvedArrow';
  width: number; height: number;
  isFilled: boolean; fill: string; strokeColor: string; strokeWidth: number; // 0 = không viền
  points?: number[]; // polygon: các đỉnh, mỗi toạ độ là phần của hộp (0..1); curvedArrow: đầu, giữa, cuối
  cuts?: Cut[];      // phần xoá tay, toạ độ là phần của hộp (x theo width, y theo height)
  fillGradient?: Gradient;
  glyphId?: string;  // icon (Lucide) hoặc emoji (Twemoji), id trong lib/elements; icon vẽ bằng strokeColor/strokeWidth, emoji giữ màu gốc
  thickness?: number;     // curvedArrow: độ dày nét (2..200), bắt buộc với curvedArrow
  isHandDrawn?: boolean;  // curvedArrow: nét vẽ tay, dày mỏng không đều
};
// Thêm 12/2026 (docs/12 #7, #14): icon, emoji và mũi tên cong là hình thường, không cần migration.
// Nhãn (NEW, FREE, LIVE, 99K, TOP 1, SALE), "Magnify this area" và "Before / after split" là
// các layer thường gom thành nhóm.
// Nét cọ vẽ tay. Nét tẩy (isEraser) chỉ xoá các nét đứng trước nó trong cùng layer.
type PaintLayer = LayerBase & PixelLayerFields & {
  kind: 'paint'; width: number; height: number;
  strokes: { points: number[]; width: number; color: string; isEraser: boolean }[];
  cuts?: Cut[];      // vùng cắt bằng Lasso hoặc Pen; nét Eraser là strokes
};
type AdjustmentLayer = LayerBase & {
  kind: 'adjustment'; brightness: number; contrast: number; saturation: number; hue: number;
  region?: { x: number; y: number; width: number; height: number }; // có: chỉ đổi vùng này; không: cả canvas
  // Thêm 12/2026 (docs/11). Thứ tự: blur, sharpen, sáng và màu, vignette, rồi opacity.
  exposure?: number; vibrance?: number; temperature?: number; shadows?: number; highlights?: number; // -100..100
  vignette?: number; sharpen?: number; // 0..100
  blur?: number;                       // 0..40, bán kính theo đơn vị thiết kế
};
type GroupLayer = LayerBase & { kind: 'group'; children: Layer[] };
type Layer = ImageLayer | TextLayer | ShapeLayer | PaintLayer | AdjustmentLayer | GroupLayer;

type DesignDocument = {
  width: 1280; height: 720; layers: Layer[]; // layers[0] nằm trên cùng
  groups?: { id: string; name: string }[];   // tối đa 50; các layer của một nhóm nằm liền nhau
};
```

`DocumentPatch` là danh sách thao tác nhỏ: `addLayer`, `removeLayer`, `updateLayer`,
`reorderLayer`, và cho nhóm `addGroup`, `updateGroup` (đổi tên), `removeGroup`. Thao tác tay
và đề xuất của agent dùng chung một kiểu patch. Trong `updateLayer`, `groupId: null` đưa layer
ra khỏi nhóm và `fillGradient: null` bỏ gradient. Patch làm một layer trỏ vào nhóm không có,
hoặc xoá một nhóm còn layer, bị từ chối. Hàm dựng patch cho nhóm và thứ tự layer nằm ở
`packages/shared/src/lib/layer-groups.ts` và `layer-order.ts`, dùng chung cho editor và agent.

Nhân bản: `addLayer` nhận thêm `copyOf` (id của layer gốc). Máy chủ so layer mới với layer
gốc, chỉ cho khác `id`, `name`, `transform`, `isVisible`, `isLocked`; khác nội dung thì trả
`VALIDATION_FAILED`. Bản sao hợp lệ nhận `provenance` của layer gốc cộng `editedBy: user` và
`copyOf` (id layer gốc), nên bản sao của layer agent vẫn ghi là của agent. `addLayer` không có `copyOf` luôn được ghi
là của người dùng, và không được mang mask hay trỏ tới file ngoài ảnh gốc của dự án.

## 2. Bảng

| Bảng | Cột chính | Ghi chú |
|---|---|---|
| `channels` | `name`, `youtube_channel_id`, `style_notes`, `identity` (jsonb: `{ fontFamily, textFill, textStroke, accentColor, maxWords, textCase, notes }`, null khi không lưu), `default_standard_id` | Kênh đang làm thumbnail, nhận diện thiết kế đã lưu và chủ đề dùng lần gần nhất |
| `projects` | `channel_id`, `file_name`, `description`, `video_title`, `youtube_video_id`, `standard_id`, `template_id`, `brief` (jsonb), `selected_option_id`, `approved_at`, `approved_by`, `copied_from_project_id`, `copied_from_option_id` (dự án làm từ thiết kế cũ, docs/12 #4; migration 0022) | Một dự án là một thumbnail. `standard_id` null nghĩa là bộ tiêu chí mặc định v1. `template_id` null nghĩa là Idea agent chọn mẫu cho từng phương án. `brief.requestHash` là sha256 của tiêu đề và mô tả brief được viết từ; DTO thêm `briefState` (`none`, `current`, `stale`) tính từ nó. `file_name` mới là "New thumbnail"; khi `video_title` đổi mà tên vẫn là tên mặc định hoặc tên lấy từ tiêu đề cũ, tên theo tiêu đề mới (docs/08 #16) |
| `standards` | `name`, `description`, `deleted_at` | Bộ tiêu chuẩn của một chủ đề |
| `standard_versions` | `standard_id`, `version`, `criteria` (jsonb: 3 đến 12 × `{ id, label, max, guidance, high, low, fixAgent }`, tổng `max` = 100; `id` là id của tiêu chí có sẵn hoặc `custom_…` cho tiêu chí viết riêng; `fixAgent` là `layout` \| `text` \| `color` \| `retouch` \| null; phiên bản lưu trước khi có danh sách linh hoạt giữ 8 id mặc định và không có `label`, `fixAgent`: khi đọc lấy từ tiêu chí có sẵn cùng id; `high` và `low` là hai đầu thang điểm, trống ở phiên bản cũ), `analysis_id` (có khi tiêu chí do Research agent đề xuất và người dùng giữ; `updated_by` là người duyệt) | Không sửa, không xoá (trigger chặn). Lưu tiêu chí mới là thêm một phiên bản |
| `standard_references` | `standard_id`, `file_id`, `label`, `channel_title`, `view_count`, `ctr_bp`, `deleted_at` | Ảnh tham chiếu người dùng tải lên; kênh, lượt xem, CTR không bắt buộc |
| `standard_templates` | `standard_id`, `name`, `note` (khi nào dùng), `layout` (jsonb: `{ text: { x, y, width, align, fontSize }, character, prop, band, textStyle }`; khung ảnh là `{ x, y, width, height }` hoặc null), `guide` (jsonb: `{ text, character, prop, background }`, phần nào đặt gì; null ở mẫu cũ), `origin` (`user` \| `agent`, không đổi), `status` (`proposed` \| `kept` \| `discarded`; chỉ `kept` được dùng), `decided_by`, `decided_at`, `analysis_id`, `source_reference_id` (thumbnail chuẩn agent đọc bố cục), `deleted_at` | Mẫu thiết kế của chủ đề, tối đa 12 mẫu đang dùng. Chỉ có bố cục, kiểu chữ và mô tả, không có ảnh hay nội dung chữ. Không theo phiên bản tiêu chí |
| `standard_analyses` | `standard_id`, `status` (`running` \| `done` \| `failed`), `is_simulated`, `reference_ids` (jsonb: các thumbnail agent đã xem), `based_on_version_id`, `summary`, `criteria` (jsonb: cả danh sách tiêu chí đề xuất kèm `reason`; null khi không đề xuất), `removed_criteria` (jsonb: `{ id, label, reason }` của các tiêu chí đề xuất bỏ), `criteria_decision` (`kept` \| `discarded`), `criteria_decided_by`, `criteria_decided_at`, `error_message`, `started_at`, `finished_at`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cost_micro_usd`, `credit_mc`, `uses_own_key` (chi phí như `agent_runs`, migration 0021) | Mỗi lần Research agent đọc thumbnail chuẩn của một chủ đề. Mẫu nó đề xuất là các dòng `standard_templates` trỏ về đây |
| `files` | `storage_key`, `mime_type`, `byte_size`, `sha256`, `width`, `height` | Mọi file nhị phân. Không sửa, không ghi đè |
| `source_images` | `project_id`, `file_id`, `layer_kind` (`character` \| `background` \| `prop` \| `graphic`; graphic không bao giờ bị cắt nền), `original_file_name`, `cutout_file_id`, `mask_file_id`, `origin_note` (ảnh từ đâu, ví dụ "frame 01:23.4 of interview.mp4", "from channel assets: Logo", "from project \"Tập 1\""), `copied_from_project_id`, `channel_asset_id` | Ảnh gốc và kết quả tách nền. Nhiều dòng (nhiều dự án) có thể trỏ cùng một `file_id`: dùng lại ảnh không tạo file mới. Migration 0022 |
| `channel_assets` | `channel_id`, `kind` (`logo` \| `person` \| `prop` \| `graphic`), `name`, `file_id`, `original_file_name`, `cutout_file_id`, `mask_file_id`, `cutout_method`, `deleted_at` | Kho ảnh dùng chung của kênh (docs/12 #5), tối đa 40 ảnh mỗi kênh. Lần đầu ảnh người hoặc đồ vật được cắt nền trong một dự án, phần cắt được lưu vào đây và dùng lại (bản cắt thật thay bản giả lập, không ngược lại). Migration 0022 |
| `benchmarks` | `project_id`, `source` (`standard`; `tubeiq` \| `own_channel` là dòng cũ), `label`, `thumbnail_file_id`, `metric_kind` (`views_multiple` \| `ctr`, null khi chưa nhập), `metric_value_bp`, `score_total`, `criteria` (jsonb: điểm từng tiêu chí), `standard_version_id`, `standard_reference_id`, `channel_title`, `view_count`, `is_simulated` | Ảnh tham chiếu của chủ đề đã được chấm cho dự án. Chỉ số lưu dạng số nguyên phần vạn. `is_simulated` đánh dấu điểm của agent giả |
| `idea_references` | `project_id`, `file_id`, `learn_note` (có thể trống), `youtube_video_id`, `title`, `channel_title`, `idea` (jsonb: bảng ý tưởng Idea agent đọc) | Mẫu ý tưởng. Điểm theo các tiêu chí của dự án nằm ở `benchmarks` (`source = 'idea'`, `idea_reference_id`) |
| `feed_videos` | `project_id`, `youtube_video_id` (một video một lần mỗi dự án, chỉ tính hàng chưa xoá), `title`, `channel_title`, `thumbnail_file_id`, `view_count`, `published_at`, `source_url`, `deleted_at` | Video trong Feed test của màn Evaluate, lấy từ link video hoặc link kênh người dùng dán. Thumbnail được tải một lần và lưu thành file |
| `design_options` | `project_id`, `label` (`A` \| `B` \| `C`), `document` (jsonb), `document_version` | Ba phương án |
| `merged_pictures` | `project_id`, `option_id`, `layer_id`, `layer_kind` (`image` \| `text` \| `shape` \| `paint`, loại layer trước khi gộp), `from_file_id` (ảnh layer đang hiện trước khi gộp; trống với chữ, hình, nét vẽ), `mask_file_id`, `result_file_id`, `marks_merged` | Mỗi lần gộp nét sửa tay thành file mới. File cũ không đổi. Thiết kế chỉ trỏ được tới `result_file_id` qua lần gộp ghi ở đây; thao tác tay không đặt được `editedFileId` hay thêm layer bằng file này |
| `design_events` | `option_id`, `seq`, `actor_type` (`user` \| `agent`), `actor_user_id`, `agent_id`, `action`, `summary`, `patch` (jsonb), `approved_by`, `prev_hash`, `hash` | Chỉ thêm, không sửa, không xoá |
| `agent_runs` | `project_id`, `agent_id`, `status` (`idle` \| `running` \| `done` \| `failed`), `input` (jsonb), `output` (jsonb), `proposal` (jsonb), `decision` (`kept` \| `discarded`), `decided_by`, `error_message`, `started_at`, `finished_at`, `lesson_ids` (jsonb: các bài học có trong prompt của lần chạy), `settings_version` (version của `agent_settings` lúc chạy; 0 là cài đặt gốc; null ở lần chạy cũ), `model`, `input_tokens`, `output_tokens`, `cache_read_tokens` (tổng các lần gọi Claude của lần chạy; cổng MCP không có số token), `cost_micro_usd` (chi phí thật theo bảng giá model của admin, phần triệu USD; null khi model chưa có giá), `credit_mc` (credit đã trừ; null khi không trừ), `uses_own_key` (chạy bằng khoá AI của tổ chức: chi phí mô hình không tính vào chi phí của DIGINOVATE) | Mỗi lần agent chạy. Migration 0020 thêm các cột chi phí |
| `agent_settings` | `agent_id`, `version` (duy nhất theo agent), `mode` (`auto` \| `real` \| `simulated`), `text_model`, `image_model`, `instructions`, `examples` (jsonb: `{ situation, goodAnswer }[]`, tối đa 8), `prompt_overrides` (jsonb: id khung lệnh → bản sửa; thiếu id là dùng khung gốc), `draft_model` (chỉ Critic: model của điểm nháp; null là dùng `text_model`; migration 0023) | Cài đặt của từng agent ở trang Agents. Chỉ thêm, không sửa; version cao nhất đang có hiệu lực |
| `agent_lessons` | `channel_id` hoặc `standard_id` (đúng một trong hai, có ràng buộc trong cơ sở dữ liệu), `agent_id` (null là mọi agent thiết kế), `text`, `evidence`, `origin` (`agent` \| `user`), `status` (`proposed` \| `kept` \| `discarded`), `decided_by`, `decided_at`, `source_project_id`, `source_run_id`, `deleted_at` | Bài học của vòng học (`docs/02`, mục 8). Chỉ bài `kept` chưa cho nghỉ mới vào prompt. Không sửa nội dung; cho nghỉ bằng xoá mềm |
| `evaluations` | `option_id`, `document_version`, `rubric_version`, `standard_version_id`, `criteria` (jsonb), `total`, `brief_hash`, `must_haves` (jsonb), `is_draft` (điểm nháp, không dùng để duyệt; migration 0023) | Mỗi lần chấm là một dòng mới. Cổng duyệt, YouTube test và hồ sơ xuất chỉ đọc dòng `is_draft = false`. Điểm chỉ còn hiệu lực khi `document_version`, `standard_version_id` và `brief_hash` khớp với hiện tại (`brief_hash` null ở dòng cũ được coi là khớp). Migration 0017 |
| `ab_tests` | `project_id`, `method` (`take_turns` \| `youtube_test`), `option_a_id`, `option_b_id`, `option_c_id`, `duration_days`, `status`, `is_simulated`, `started_at`, `finished_at`, `winner_option_id`, `results_entered_at` | |
| `ab_test_arms` | `ab_test_id`, `option_id`, `image_file_id`, `watch_time_share_bp`, `impressions`, `ctr_bp` | YouTube test: ảnh cho từng phương án và kết quả người dùng nhập |
| `ab_test_days` | `ab_test_id`, `day`, `option_id`, `impressions`, `ctr_bp`, `watch_time_share_bp` | Số liệu từng ngày |
| `org_fonts` | `file_id` (tệp TTF hoặc OTF trong `files`, lưu một lần với sha256), `family`, `postscript_name`, `format` (`ttf` \| `otf`), `facts` (jsonb: `ascent`, `descent`, `shape` (độ cao dấu đo trên font), `glyphWidth`, `missingVietnamese`), `created_by`, `deleted_at` | Font của tổ chức (docs/12 #3). Một tệp một dòng đang dùng trong tổ chức (unique `organization_id`, `file_id` khi chưa xoá). Xoá mềm; tệp không bao giờ bị xoá nên thiết kế cũ vẫn vẽ được. Migration 0024 |
| `channel_text_styles` | `channel_id`, `name`, `style` (jsonb: `fontFamily`, `fill`, `fillGradient`, `strokeColor`, `strokeWidth`, `shadow`, `effects`, `letterSpacing`, `italic`, `textCase`), `created_by`, `deleted_at` | Kiểu chữ có tên của kênh (docs/12 #8). Tên không trùng trong kênh (unique `channel_id`, `lower(name)` khi chưa xoá), tối đa 40 kiểu. Migration 0024 |
| `exports` | `project_id`, `option_id`, `psd_options` (jsonb), `youtube_options` (jsonb: `sizes`, `formats`, `target`), `selected_files` (jsonb), `composite_file_id`, `hd_composite_file_id`, `manifest` (jsonb), `zip_file_id`, `status` | Mỗi lần xuất |

| `organizations` | `name`, `status` (`active` \| `suspended`), `plan`, `anthropic_key_enc`, `anthropic_key_hint`, `fal_key_enc`, `fal_key_hint` | Một khách hàng. Khoá AI riêng mã hoá AES-256-GCM bằng `TOTP_ENCRYPTION_KEY`; `*_hint` là 4 ký tự cuối, thứ duy nhất hiện lại cho chủ tổ chức (migration 0021). Dữ liệu có từ trước bản thương mại thuộc tổ chức DIGINOVATE (migration 0018). Mọi bảng dữ liệu có `organization_id`, lọc ở lớp queries (migration 0019) |
| `users` | `name`, `initials`, `organization_id` (null với platform admin), `role` (`platform_admin` \| `org_owner` \| `member`), `email`, `password_hash` (Argon2id), `password_changed_at`, `is_disabled`, `must_change_password`, `temp_password_expires_at`, `totp_secret_enc`, `totp_pending_enc`, `totp_enabled_at`, `totp_last_step`, `last_login_at`, `has_credit_limit`, `monthly_allowance_mc`, `allowance_refreshed_for` | Tài khoản (`docs/09`, mục 1 và 3). `has_credit_limit` bật hạn mức credit của nhân viên; `monthly_allowance_mc` là số hạn mức về lại ngày 1 mỗi tháng (UTC), `allowance_refreshed_for` là tháng (YYYY-MM) đã nạp |
| `password_reset_tokens` | `user_id`, `token_hash`, `expires_at`, `used_at`, `ip` | Đường dẫn quên mật khẩu gửi qua email: chỉ lưu sha256 của mã, dùng một lần trong 30 phút, yêu cầu mới làm hết hạn các mã cũ |
| `sessions` | `user_id`, `token_hash`, `expires_at`, `last_seen_at`, `revoked_at`, `previous_login_at`, `ip`, `user_agent` | Phiên đăng nhập; chỉ lưu sha256 của token trong cookie |
| `auth_attempts` | `key` (email hoặc IP), `failures`, `last_failure_at`, `locked_until` | Đếm lần đăng nhập sai để khoá tạm |
| `totp_recovery_codes` | `user_id`, `code_hash`, `used_at`, `replaced_at` | Mã dự phòng của xác thực 2 bước, mỗi mã dùng một lần |
| `account_events` | `organization_id`, `user_id`, `actor_user_id`, `kind`, `ip`, `details` (jsonb) | Nhật ký tài khoản. Chỉ thêm (trigger chặn sửa, xoá) |
| `credit_prices` | `version` (duy nhất), `prices` (jsonb: việc → millicredit), `model_prices` (jsonb: model → `{ inputUsdPerMTok, outputUsdPerMTok, cacheReadUsdPerMTok, usdPerCall? }`; `usdPerCall` cho model tính theo lượt như fal.ai), `own_key_percent` (phần trăm giá tính khi tổ chức dùng khoá AI riêng, mặc định 20) | Bảng giá có phiên bản (`docs/09`, mục 4.1). Chỉ thêm (trigger chặn). Chưa lưu lần nào thì dùng bảng đo thử, phiên bản 0 |
| `credit_entries` | `seq`, `organization_id`, `wallet` (`organization` \| `member`), `member_user_id` (ví của nhân viên, hoặc người bấm chạy), `actor_user_id`, `kind` (`grant` \| `adjust` \| `allocate` \| `reclaim` \| `hold` \| `release` \| `spend`), `amount_mc` (có dấu), `agent_run_id`, `standard_analysis_id`, `price_key`, `price_version`, `reference` (số chứng từ của `grant`), `reason` (bắt buộc với `adjust`), `idempotency_key` (duy nhất theo tổ chức), `prev_hash`, `hash` | Sổ credit (`docs/09`, mục 4.2). Chỉ thêm (trigger chặn sửa, xoá, truncate). Số dư là tổng các dòng của ví. Chuỗi mã băm theo từng tổ chức, ghi dưới khoá advisory của tổ chức. Một lần chạy: `hold` −giá khi tạo run (cùng giao dịch); xong thì `release` +giá và `spend` −giá; lỗi, dừng, khởi động lại thì chỉ `release`. Migration 0020 |

`design_events.hash` = sha256 của (`prev_hash` + nội dung dòng). Nhờ vậy sửa một dòng cũ
sẽ làm sai toàn bộ chuỗi phía sau và phát hiện được.

Trạng thái bản ghi dùng bộ từ chung của hệ sinh thái (`active`, `paused`, `pending`,
`failed`, `archived`). Riêng `agent_runs.status` dùng bộ `idle`, `running`, `done`,
`failed` vì đó là trạng thái của một lần chạy, giao diện hiện Ready, Working, Done, Failed.

## 3. API

REST JSON. Thành công trả `{ data }`, lỗi trả `{ error: { code, message } }`. Mọi đầu vào
qua Zod. Tiền tố `/api`.

**Dự án và tài nguyên**

| Phương thức | Đường dẫn | Việc |
|---|---|---|
| POST | `/projects` | Tạo dự án |
| GET | `/projects/:id` | Lấy dự án kèm tài nguyên |
| PATCH | `/projects/:id` | Sửa mô tả, tiêu đề, video, `channelId` (chọn kênh đã lưu), `standardId` (đổi chủ đề: xoá điểm ảnh tham chiếu cũ, bỏ duyệt nếu đã duyệt, ghi lịch sử; kênh nhớ chủ đề này), `templateId` (mẫu của chủ đề dự án đang dùng, hoặc `null` để Idea agent chọn; mẫu của chủ đề khác trả 404; ghi lịch sử `template_chosen`) |
| GET | `/channels` | Các kênh để chọn: kênh đang có dự án và kênh đã lưu nhận diện |
| POST | `/channels` | Thêm kênh: `{ name, identity }`, `identity: null` là không lưu nhận diện; trùng tên trả 409 |
| PATCH | `/channels/:id` | Sửa tên, lưu, đổi hoặc bỏ (`null`) nhận diện. Font nhận diện là font có sẵn hoặc font tổ chức; font lạ trả 400 |
| GET | `/channels/:id/text-styles` | Kiểu chữ của kênh, cũ trước. Kênh của tổ chức khác trả 404 |
| POST | `/channels/:id/text-styles` | `{ name, style }`: lưu kiểu chữ. Font được kiểm như trên; tên trùng trả 409; quá 40 kiểu trả 409 |
| DELETE | `/text-styles/:id` | Xoá mềm một kiểu chữ. Chữ đã dùng kiểu đó giữ nguyên |
| GET | `/org-fonts` | Font tổ chức đã tải lên, kèm số đo và người tải |
| POST | `/org-fonts` | Thân là tệp font (`application/octet-stream`), tối đa 5 MB. Máy chủ đọc chữ ký đầu tệp (TTF hoặc OTF, không nhận WOFF hay tệp khác), lấy tên họ font từ bảng name, đo độ cao dấu tiếng Việt. Tệp sai trả 415, quá cỡ 413, font đã có trả 409. Thành viên và chủ tổ chức đều tải được |
| DELETE | `/org-fonts/:id` | Chỉ chủ tổ chức: bỏ font khỏi danh sách (xoá mềm). Thành viên trả 403 |
| GET | `/files/:id` | Đọc một tệp của tổ chức. Font tải lên đọc qua đây; trình duyệt nạp bằng `FontFace` dưới tên `TDF<id>` (`renderFontFamily`) |
| POST | `/projects/:id/source-images` | Tải ảnh gốc (multipart), tham số `layerKind` |
| POST | `/projects/:id/source-images/from-link` | `{ url, layerKind }`: máy chủ tải ảnh từ link https công khai (kiểm tra lại sau mỗi chuyển hướng, từ chối địa chỉ nội bộ, tối đa `MAX_IMAGE_BYTES`, phải là JPG/PNG/WebP thật) rồi lưu như ảnh tải lên; lịch sử ghi link. Vùng đầy trả 409 trước khi tải |
| PATCH | `/source-images/:id` | `{ layerKind }`: chuyển ảnh sang vùng khác; file gốc không đổi, vùng đầy trả 409, ghi lịch sử `source_image_moved` |
| DELETE | `/source-images/:id` | Gỡ ảnh khỏi dự án (xoá mềm, file gốc vẫn giữ) |
| POST | `/projects/:id/source-images?note=` | `note` (không bắt buộc, tối đa 200 ký tự) ghi ảnh từ đâu vào `origin_note` và dòng lịch sử, ví dụ khung hình lấy từ video trong trình duyệt (docs/12 #2) |
| POST | `/projects/:id/copy` | "Start a new thumbnail from this design" (docs/12 #4): tạo một dự án mới cùng kênh và chủ đề, phương án A là bản chép của phương án đã duyệt (đúng bản lúc duyệt), chưa duyệt thì phương án đang chọn. Nguồn gốc layer giữ nguyên; ảnh gốc gắn vào dự án mới trỏ cùng file. Dự án chưa có thiết kế trả 400; dự án của tổ chức khác trả 404. `GET /projects` có thêm `copySource` (`{ optionId, optionLabel, isApproved }` hoặc null) |
| GET | `/channels/:id/assets` | Kho ảnh của kênh (docs/12 #5) |
| POST | `/channels/:id/assets?kind&name&fileName` | Thêm ảnh vào kho (thân là byte ảnh như tải ảnh gốc); đủ 40 ảnh trả 409 |
| PATCH | `/channel-assets/:id` | `{ name?, kind? }` |
| DELETE | `/channel-assets/:id` | Gỡ ảnh khỏi kho (xoá mềm; dự án đã dùng vẫn giữ) |
| POST | `/projects/:id/source-images/from-channel-asset` | `{ assetId, layerKind? }`: gắn ảnh trong kho vào dự án, cùng file, nguồn gốc `user_photo`, lịch sử ghi "from channel assets"; ảnh đã có trong dự án thì trả dòng cũ |
| POST | `/projects/:id/idea-references` | Thêm mẫu ý tưởng: `{ fileId }` (ảnh đã tải lên) hoặc `{ url }` (link YouTube, máy chủ tự lấy thumbnail), `learnNote` không bắt buộc |
| GET | `/projects/:id/feed-videos` | Video trong Feed test, theo thứ tự thêm |
| POST | `/projects/:id/feed-videos` | `{ url }`: link video thêm một video (tên lấy qua oEmbed); link kênh (`@ten`, `/channel/UC…`, `/c/…`, `/user/…`) thêm tối đa 12 video mới nhất từ feed công khai của kênh, không lấy Shorts. Trả `{ added, alreadyIn, failed, channelTitle }`. Tối đa 60 video mỗi dự án |
| DELETE | `/projects/:id/feed-videos` | Gỡ hết video khỏi Feed test (xoá mềm) |
| DELETE | `/feed-videos/:id` | Gỡ một video (xoá mềm) |
| GET | `/projects/:id/benchmarks` | Ảnh tham chiếu đã chấm của dự án |

**Bộ tiêu chuẩn theo chủ đề**

| Phương thức | Đường dẫn | Việc |
|---|---|---|
| GET | `/standards` | Danh sách chủ đề (phiên bản mới nhất, số ảnh) |
| POST | `/standards` | `{ name, description? }`; tạo phiên bản 1 từ điểm mặc định |
| GET | `/standards/:id` | Chủ đề ở phiên bản mới nhất, kèm ảnh tham chiếu và mẫu thiết kế |
| PATCH | `/standards/:id` | Đổi tên, mô tả |
| DELETE | `/standards/:id` | Bỏ khỏi danh sách (xoá mềm) |
| POST | `/standards/:id/versions` | `{ criteria }`: 3 đến 12 tiêu chí, mỗi tiêu chí một lần và ít nhất 1 điểm, tổng 100; id phải là tiêu chí có sẵn hoặc `custom_…` kèm `label`; thêm một phiên bản |
| POST | `/standards/:id/references` | `{ fileId, label, channelTitle?, viewCount?, ctrBp? }`; ảnh tải trước qua `POST /files` |
| GET | `/standards/:id/analysis` | Lần Research agent đọc thumbnail chuẩn gần nhất (hoặc `null`): trạng thái, tóm tắt, tiêu chí đề xuất, quyết định, và `proposedTemplates` (mọi mẫu của chủ đề còn chờ duyệt) |
| POST | `/standards/:id/analyses` | Cho Research agent đọc tối đa 6 thumbnail chuẩn có kết quả tốt nhất; chạy nền, giao diện hỏi lại mỗi 1,5 giây. Chưa có ảnh trả 400; đang đọc trả 409 `AGENT_BUSY` |
| POST | `/standard-analyses/:id/criteria-decision` | `{ decision: 'kept' \| 'discarded' }`; `kept` lưu tiêu chí đề xuất thành phiên bản mới có `analysis_id`; đã quyết rồi trả 409 `PROPOSAL_ALREADY_DECIDED` |
| POST | `/standard-templates/:id/decision` | `{ decision }` cho một mẫu agent đề xuất; `kept` đưa mẫu vào dùng (đủ 12 mẫu trả 409); mẫu không ở trạng thái chờ trả 409 |
| POST | `/standards/:id/templates` | `{ from: 'starter', starter }` (một trong sáu bố cục có sẵn) hoặc `{ from: 'design', optionId, name }` (bố cục và kiểu chữ của một phương án); quá 12 mẫu trả 409 |
| PATCH | `/standard-templates/:id` | Sửa `name`, `note`, `layout`, `guide` |
| DELETE | `/standard-templates/:id` | Bỏ mẫu khỏi chủ đề (xoá mềm) |
| PATCH | `/standard-references/:id` | Sửa tên, kênh, lượt xem, CTR |
| DELETE | `/standard-references/:id` | Bỏ ảnh khỏi chủ đề (file vẫn giữ) |

**Agent**

| Phương thức | Đường dẫn | Việc |
|---|---|---|
| POST | `/projects/:id/agent-runs` | Chạy một agent: `{ agentId, input }` |
| POST | `/projects/:id/team-runs` | Chạy cả đội: `{ team: 'create' \| 'design' \| 'fix' \| 'export' }` |
| GET | `/agent-runs/:id` | Trạng thái và kết quả |
| POST | `/agent-runs/:id/decision` | `{ decision: 'kept' \| 'discarded' }`; `kept` áp patch và ghi lịch sử |
| POST | `/projects/:id/chat` | `{ message, optionId, layerId? }` → chọn agent, tạo một lần chạy. `layerId` là layer người dùng đang chọn: tên và id của nó được ghi vào yêu cầu gửi agent và vào dòng lịch sử; id không có trong thiết kế thì bỏ qua |

**Bài học**

| Phương thức | Đường dẫn | Việc |
|---|---|---|
| GET | `/projects/:id/lessons` | Bài học của kênh và chủ đề của dự án: `inUse`, `proposed`, và `scopes` (nơi có thể thêm bài học). Mỗi bài kèm số lần dùng, số đề xuất được giữ và bị bỏ |
| POST | `/projects/:id/lessons` | Người dùng tự viết: `{ scope: 'channel' \| 'topic', agentId?, text }` (8–240 ký tự); dùng ngay; đủ 30 bài trả 409 |
| POST | `/lessons/:id/decision` | `{ decision: 'kept' \| 'discarded' }` cho bài coach đề xuất; đã quyết rồi trả 409 `PROPOSAL_ALREADY_DECIDED` |
| DELETE | `/lessons/:id` | Cho một bài học nghỉ (xoá mềm) |
| GET | `/agents` | Mọi agent: cài đặt đang dùng, `isReal` và lý do, model mặc định, khung lệnh đã gửi, số lần chạy, giữ, bỏ, lỗi |
| GET | `/agents/:agentId/activity` | 20 lần chạy gần nhất (đề xuất, quyết định, version cài đặt), bài học agent đọc, các version đã lưu |
| PUT | `/agents/:agentId/settings` | `{ baseVersion, mode, textModel, imageModel, instructions, examples, promptOverrides }`; lưu thành version mới; id khung của agent khác trả 400; `baseVersion` cũ trả 409 `CONFLICT`; agent làm bằng code trả 400 |

Coach agent chạy qua `POST /projects/:id/agent-runs` với `{ agentId: 'coach' }`.

Sửa ảnh bằng AI (docs/02 §6, Image agent) chạy qua `POST /projects/:id/agent-runs` với
`{ agentId: 'image', optionId, input: { edit } }`. `edit` là
`{ kind: 'expand' | 'remove' | 'sharpen' | 'expression' | 'relight', layerId, area?, expression?, request? }`:
`area` là đường Lasso hoặc Pen (x, y nối tiếp, đơn vị canvas, 6 đến 4000 số), bắt buộc với
`remove`; `expression` là một trong `surprised`, `happy`, `angry`, `scared`, `sad`,
`confident`, `request` là chữ tự gõ (tối đa 200 ký tự), `expression` cần ít nhất một trong
hai. Không có khoá fal.ai khi Image agent chạy thật, layer không phải ảnh, bị khoá, bị ẩn, hoặc sửa mặt trên ảnh không
do người dùng tải lên thì trả 400 trước khi tạo lần chạy và giữ credit. Giá: `photo_edit`
(expand, remove, sharpen) và `face_edit` (expression, relight). `GET /projects/:id/agent-state`
có thêm `photoEdits: { isAvailable, isSimulated, reason }` để giao diện bật hoặc tắt nút.
Kết quả lần chạy (`output`): `{ edit, layerId, fileId, isSimulated, prompt }`. `AgentRun` có
thêm `photoEdit` (việc sửa của lần chạy, hoặc null) để "Try again" chạy lại đúng việc đó.
Sửa mặt chỉ nhận layer từ ảnh ở ô `character`.

**Thiết kế**

| Phương thức | Đường dẫn | Việc |
|---|---|---|
| GET | `/design-options/:id` | Lấy thiết kế và phiên bản |
| POST | `/design-options/:id/patches` | Áp thao tác tay: `{ baseVersion, patch, summary }`; ghi lịch sử |
| POST | `/design-options/:id/paste-layers` | `{ baseVersion, fromOptionId, layerIds }` (docs/12 #6): dán layer của một phương án (cùng phương án, phương án khác, hoặc dự án khác cùng tổ chức) lên trên cùng. Máy chủ đọc layer từ thiết kế đã lưu, không nhận layer từ trình duyệt; nguồn gốc giữ nguyên, thêm `copyOf`; ảnh gốc được gắn như `/projects/:id/copy`. Phương án của tổ chức khác trả 404; lịch sử `manual_edit` "Pasted … from …" |
| POST | `/design-options/:id/layers/:layerId/merge-edits` | `{ baseVersion }`. Server vẽ layer cùng các nét sửa tay thành file PNG mới (ảnh: cỡ gốc; chữ, hình, nét vẽ: gấp đôi cỡ thiết kế, cắt sát phần có hình), ghi `merged_pictures` và một dòng lịch sử |
| POST | `/design-options/:id/undo` | Hoàn tác bước cuối |
| GET | `/design-options/:id/events` | Lịch sử, phân trang |
| POST | `/projects/:id/select-option` | Chọn phương án đang làm |

`baseVersion` cũ hơn phiên bản hiện tại thì trả lỗi `DOCUMENT_VERSION_CONFLICT`; giao diện
tải lại rồi áp lại.

**Đánh giá và A/B**

| Phương thức | Đường dẫn | Việc |
|---|---|---|
| POST | `/design-options/:id/evaluations` | Body `{ isDraft?: boolean }`. Chấm điểm (chạy `critic`); `isDraft: true` là điểm nháp, giá `critic_draft`; 409 `ALREADY_SCORED` khi phương án đã có điểm thật đầy đủ còn hiệu lực và đã kiểm tra must-have |
| GET | `/design-options/:id/evaluations/latest` | `{ evaluation, isCurrent, isKept }`: điểm đầy đủ mới nhất khi còn hiệu lực, không thì điểm mới nhất; `evaluation` có `isDraft`, `mustHaves`, `briefHash` và `change: { previousTotal, cause: 'brief' \| 'criteria' } \| null` |
| POST | `/projects/:id/approve` | Body `{ acceptMissingMustHaves?: boolean }`. Duyệt để xuất; lỗi `EVALUATION_MISSING` nếu chưa chấm bản hiện tại hoặc brief đã đổi sau lần chấm, `SCORE_SIMULATED` nếu điểm do critic giả lập chấm, 422 `SCORE_DRAFT` nếu bản hiện tại chỉ có điểm nháp (điểm nháp không bao giờ được tính), `SCORE_BELOW_THRESHOLD` nếu dưới 75, 422 `MUST_HAVE_MISSING` (kèm danh sách thiếu) nếu còn thiếu điều brief yêu cầu mà không gửi `acceptMissingMustHaves: true` |
| POST | `/projects/:id/ab-tests` | Bắt đầu test: `{ method, optionAId, optionBId, optionCId?, durationDays, compositeFileIds? }`; YouTube test lỗi `SCORE_BELOW_THRESHOLD` nếu có phương án dưới 75 |
| GET | `/ab-tests/:id` | Trạng thái và số liệu từng ngày |
| POST | `/ab-tests/:id/stop` | Dừng test (YouTube test: huỷ, không có bản thắng) |
| POST | `/ab-tests/:id/results` | YouTube test: `{ results: [{ optionId, watchTimeShareBp, impressions?, ctrBp? }], winnerOptionId }` |
| GET | `/ab-tests/:id/images/:optionId` | Tải JPG của một phương án để đưa vào YouTube Studio |

**Xuất**

| Phương thức | Đường dẫn | Việc |
|---|---|---|
| POST | `/projects/:id/exports` | `{ selectedFiles, psdOptions, youtubeOptions, compositeFileId, hdCompositeFileId?, psdFileId? }`; lỗi `PROJECT_NOT_APPROVED` nếu chưa duyệt |
| GET | `/exports/:id` | Trạng thái, danh sách file, manifest |
| GET | `/exports/:id/download` | Tải file zip |
| GET | `/exports/:id/youtube-images/:name` | Tải riêng một ảnh cho YouTube, ví dụ `thumbnail-1280x720.jpg` |

**Tài khoản, tổ chức và credit** (chỉ khi `AUTH_MODE=accounts`; `docs/09`)

| Method | Path | Ghi chú |
|---|---|---|
| GET, POST | `/auth/session`, `/auth/login`, `/auth/logout`, `/auth/password`, `/auth/totp/*` | Đăng nhập, đổi mật khẩu, xác thực 2 bước. `/auth/session` có `canResetByEmail` |
| POST | `/auth/password-reset/request`, `/auth/password-reset/confirm` | Quên mật khẩu: `{ email }` luôn trả 202 dù email có tài khoản hay không (tối đa 3 thư một giờ cho một email); `{ token, newPassword }` trả 204, kết thúc mọi phiên. Chỉ khi máy chủ có `SMTP_URL` |
| GET, POST, PATCH | `/team`, `/team/members`, `/team/members/:id`, `/team/members/:id/reset-password` | Chỉ owner |
| PUT | `/team/members/:id/allowance` | Owner đặt hạn mức: `{ hasLimit: false }` hoặc `{ hasLimit: true, balanceMc, isMonthly }` (đặt số dư, ghi phần chênh; `isMonthly` thì ngày 1 mỗi tháng về lại số này) |
| GET, PUT, DELETE | `/team/ai-keys`, `/team/ai-keys/:provider` (`anthropic` \| `fal`) | Owner đặt khoá AI riêng `{ key }`; chỉ trả 4 ký tự cuối và phần trăm phí |
| GET, POST, PATCH | `/admin/organizations`, `/admin/organizations/:id`, `/admin/organizations/:id/reset-owner-password` | Chỉ platform admin |
| POST | `/admin/organizations/:id/credits` | `{ kind: 'grant', amountMc, reference, idempotencyKey }` hoặc `{ kind: 'adjust', amountMc, reason, idempotencyKey }`. Cùng khoá gửi lại không ghi lần hai |
| GET, PUT | `/admin/credit-prices` | Bảng giá đang dùng; lưu là thêm phiên bản (`baseVersion` cũ bị từ chối) |
| GET | `/admin/usage?from&to` | Credit thu so với chi phí model, theo tổ chức và agent, kèm kết quả đối soát sổ |
| GET | `/credits/summary` | Số dư, hạn mức, giá từng việc, việc nào miễn phí (chạy giả lập), `isLow` |
| GET | `/usage?from&to`, `/usage.csv?from&to` | Owner xem cả tổ chức (thêm theo nhân viên, kênh); member xem việc của mình. CSV chặn công thức |
| GET | `/projects/:id/credits` | Credit thumbnail này đã dùng, theo agent (màn Export) |

Hết credit: mã `CREDITS_EXHAUSTED` (HTTP 402) kèm câu nói còn bao nhiêu, cần bao nhiêu, nhờ ai cấp thêm.

## 4. Kết nối ngoài

| Hệ thống | Dùng để | Ghi chú |
|---|---|---|
| YouTube Data API v3 | `thumbnails.set` để đổi thumbnail khi chạy A/B Take turns | Khoảng 50 đơn vị quota mỗi lần; có giới hạn số lần đặt, lỗi `uploadRateLimitExceeded`. Không dùng để đăng thumbnail khi xuất |
| YouTube Analytics API | CTR hiển thị thumbnail, watch time theo ngày | Có metric `videoThumbnailImpressionsClickRate`; phải thử xem lấy được theo ngày, theo video không |
| Nhà cung cấp AI | Tách nền, tạo ảnh, mô hình ngôn ngữ | Chưa chốt |

Khoá API và token OAuth nằm trong biến môi trường, đọc qua `env.ts`. Token YouTube của
từng kênh lưu mã hoá; phần này làm theo skill bảo mật của DIGINOVATE.

## 5. Lưu file

Bản đầu lưu trên ổ đĩa của máy chủ qua một lớp `Storage` (`put`, `get`, `exists`), khoá
lưu trữ là sha256 của nội dung. Cùng nội dung thì cùng khoá, nên không thể ghi đè file cũ.
Khi cần thì đổi lớp này sang kho lưu trữ đối tượng mà không sửa phần còn lại.
