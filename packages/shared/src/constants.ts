/** Agents the app runs. */
export const ACTIVE_AGENT_IDS = [
  'brief',
  'cutout',
  'research',
  'idea',
  'layout',
  'text',
  'retouch',
  'color',
  'critic',
  'test',
  'export',
  'copyright',
  'coach',
] as const;

/**
 * Agents that were removed from the app. Their ids stay readable because old agent runs and
 * history rows name them, and history is never rewritten.
 */
export const RETIRED_AGENT_IDS = ['upload'] as const;

export const AGENT_IDS = [...ACTIVE_AGENT_IDS, ...RETIRED_AGENT_IDS] as const;

export type AgentId = (typeof AGENT_IDS)[number];
export type ActiveAgentId = (typeof ACTIVE_AGENT_IDS)[number];

export function isActiveAgentId(id: AgentId): id is ActiveAgentId {
  return (ACTIVE_AGENT_IDS as readonly string[]).includes(id);
}

/** Agents that return a Proposal instead of a result. They never write to the document. */
export const PROPOSAL_AGENT_IDS = ['idea', 'layout', 'text', 'retouch', 'color', 'critic'] as const satisfies readonly ActiveAgentId[];

export type ProposalAgentId = (typeof PROPOSAL_AGENT_IDS)[number];

export const AGENT_META: Record<AgentId, { label: string; job: string }> = {
  brief: { label: 'Brief agent', job: 'Đọc yêu cầu và tiêu đề, rút ra cảm xúc, số từ, màu chính.' },
  cutout: { label: 'Cutout agent', job: 'Cắt nền từng ảnh gốc, tách thành layer nhân vật, bối cảnh, đạo cụ.' },
  research: { label: 'Research agent', job: 'Chấm ảnh tham chiếu của chủ đề theo cùng bộ tiêu chí với thiết kế.' },
  idea: { label: 'Idea agent', job: 'Đề xuất phương án bố cục và chữ.' },
  layout: { label: 'Layout agent', job: 'Sắp xếp bố cục.' },
  text: { label: 'Text agent', job: 'Viết và dàn chữ.' },
  retouch: { label: 'Retouch agent', job: 'Chỉnh mặt, biểu cảm.' },
  color: { label: 'Color agent', job: 'Màu và ánh sáng.' },
  critic: { label: 'Critic agent', job: 'Chấm 8 tiêu chí, kiểm tra ở cỡ điện thoại.' },
  test: { label: 'Test agent', job: 'Chuẩn bị ảnh cho YouTube test. Take turns đang là mô phỏng.' },
  export: { label: 'Export agent', job: 'Đóng gói file, dựng PSD theo layer, kiểm tra kích thước.' },
  copyright: { label: 'Copyright agent', job: 'Lập hồ sơ: lịch sử, nguồn từng layer, tuyên bố sở hữu.' },
  coach: { label: 'Coach agent', job: 'Rút bài học từ thumbnail vừa làm: đề xuất nào bạn giữ, bỏ, điểm nào yếu. Bạn duyệt từng bài học.' },
  upload: { label: 'Upload agent', job: 'Đã gỡ khỏi phần mềm. Chỉ còn trong lịch sử cũ.' },
};

/** Team runs, in order (docs/02-ai-agents.md section 4). */
export const TEAMS = {
  create: ['brief', 'cutout', 'research', 'idea'],
  design: ['text', 'retouch', 'color', 'critic'],
  fix: ['layout', 'retouch', 'text', 'color'],
  export: ['export', 'copyright'],
} as const satisfies Record<string, readonly ActiveAgentId[]>;

export type TeamId = keyof typeof TEAMS;

/**
 * Agents that read the lessons the user approved (docs/02 §8): the ones whose model decides
 * something about the design. Scoring agents (critic, research) never read lessons: what a
 * score means is set by the topic standard and its versions, so a score stays comparable.
 * Retouch is not here because its model only finds the face; code does the rest.
 */
export const LESSON_AGENT_IDS = ['brief', 'idea', 'layout', 'text', 'color'] as const satisfies readonly ActiveAgentId[];
export type LessonAgentId = (typeof LESSON_AGENT_IDS)[number];

/** Most lessons one prompt carries, newest first, so prompts stay short. */
export const MAX_LESSONS_IN_PROMPT = 12;
/** Most lessons the coach proposes from one thumbnail. */
export const MAX_LESSONS_PER_RUN = 5;
/** Most lessons in use for one channel or one topic; the user retires old ones to add more. */
export const MAX_LESSONS_PER_SCOPE = 30;

/**
 * The zones a source picture is uploaded into. `graphic` is a ready-made piece (a logo, a
 * sticker, an icon, a badge): it is used exactly as uploaded and never cut out.
 */
export const LAYER_KINDS = ['character', 'background', 'prop', 'graphic'] as const;

/** How a photo's cut-out mask was made. */
export const CUTOUT_METHODS = ['simulated', 'model', 'user'] as const;
export type CutoutMethod = (typeof CUTOUT_METHODS)[number];

/** Provenance note on a cut-out photo layer; shown in the editor, the export page and PSD layer names. */
export const CUTOUT_NOTES: Record<CutoutMethod, string> = {
  model: 'AI cut-out',
  simulated: 'Simulated cut-out',
  user: 'Your cut-out',
};
export type LayerKind = (typeof LAYER_KINDS)[number];

export const LAYER_KIND_LABELS: Record<LayerKind, string> = { character: 'Character', background: 'Background', prop: 'Props', graphic: 'Graphics' };

/** Photos the Cutout agent lifts off their background. Backgrounds and graphics stay whole. */
export function isCutKind(kind: LayerKind): boolean {
  return kind === 'character' || kind === 'prop';
}

/**
 * The smallest size a picture should have in its zone to stay sharp at 1280 × 720: a
 * background fills the canvas, a person stands about 560 px tall, an object about 400 px
 * wide. Smaller pictures are accepted and flagged, never refused.
 */
export function lowResolutionNote(kind: LayerKind, width: number, height: number): string | null {
  if (kind === 'background') return width < CANVAS_WIDTH || height < CANVAS_HEIGHT ? `Ảnh nền ${width}×${height}, nhỏ hơn 1280×720 nên bị phóng to và mờ.` : null;
  if (kind === 'character') return height < 500 ? `Ảnh cao ${height} px. Nên từ 500 px để mặt người còn nét khi đặt lớn.` : null;
  if (kind === 'prop') return Math.max(width, height) < 400 ? `Ảnh ${width}×${height}. Nên có cạnh dài từ 400 px để đồ vật còn nét.` : null;
  return Math.max(width, height) < 120 ? `Ảnh ${width}×${height}. Nên có cạnh dài từ 120 px để logo còn nét.` : null;
}

export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;

/** Fonts bundled with the app (web and server renderer). A text layer made by hand uses one of these. */
export const TEXT_FONTS = ['Anton', 'Inter', 'JetBrains Mono'] as const;

/**
 * Design options are labelled in the order they were made. Each "Create with AI" adds
 * OPTIONS_PER_ROUND options with the next labels; earlier options are never removed.
 */
export const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X'] as const;
type Label = (typeof OPTION_LABELS)[number];
export const OPTIONS_PER_ROUND = 3;

/** The screens list the newest options; older ones stay stored with their history. */
export const MAX_VISIBLE_OPTIONS = 6;

/** A, B or C: the place of an option within its round (D is the "A" of the second round). */
export function optionSlot(label: Label): 'A' | 'B' | 'C' {
  return (['A', 'B', 'C'] as const)[OPTION_LABELS.indexOf(label) % OPTIONS_PER_ROUND] ?? 'A';
}

/**
 * The options the screens show: the newest MAX_VISIBLE_OPTIONS by label, plus any option
 * in `keepIds` (the selected and the approved one), in label order.
 */
export function visibleOptions<T extends { id: string; label: Label }>(options: readonly T[], keepIds: ReadonlyArray<string | null>): T[] {
  const sorted = [...options].sort((a, b) => OPTION_LABELS.indexOf(a.label) - OPTION_LABELS.indexOf(b.label));
  const newest = new Set(sorted.slice(-MAX_VISIBLE_OPTIONS).map((o) => o.id));
  return sorted.filter((o) => newest.has(o.id) || keepIds.includes(o.id));
}

export const APPROVAL_THRESHOLD = 75;

/** A criterion is "good" (green bar) from 80% of its max; under that, "Fix everything with AI" works on it. */
export const GOOD_CRITERION_RATIO = 0.8;

export function isCriterionGood(c: { score: number; max: number }): boolean {
  return c.max > 0 && c.score / c.max >= GOOD_CRITERION_RATIO;
}
export const RUBRIC_VERSION = 1;

export const RUBRIC_V1 = [
  { id: 'focal_point', label: 'One clear focal point', max: 20, fixAgent: 'layout' },
  { id: 'phone_readable', label: 'Readable at phone size', max: 20, fixAgent: 'text' },
  { id: 'curiosity', label: 'Makes you curious, with the title', max: 15, fixAgent: 'text' },
  { id: 'contrast', label: 'Contrast, subject vs background', max: 15, fixAgent: 'color' },
  { id: 'face_emotion', label: 'Face and emotion', max: 10, fixAgent: 'retouch' },
  { id: 'different', label: 'Different from competitors', max: 10, fixAgent: 'color' },
  { id: 'channel_style', label: 'Matches the channel style', max: 5, fixAgent: null },
  { id: 'technical', label: 'Technical', max: 5, fixAgent: null },
] as const satisfies ReadonlyArray<{ id: string; label: string; max: number; fixAgent: AgentId | null }>;

export type CriterionId = (typeof RUBRIC_V1)[number]['id'];
/** The agents that can fix a weak criterion. */
export type FixAgentId = NonNullable<(typeof RUBRIC_V1)[number]['fixAgent']>;

export const CRITERION_IDS = RUBRIC_V1.map((c) => c.id) as [CriterionId, ...CriterionId[]];

/** Every rubric and every topic standard adds up to this. */
export const RUBRIC_TOTAL = 100;

/** Built-in layouts a topic's design template can start from (lib/templates.ts). */
export const TEMPLATE_STARTER_KEYS = ['classic', 'big_face', 'object_hero', 'text_band', 'split', 'text_only'] as const;

/** Design templates one topic standard holds. */
export const MAX_TEMPLATES_PER_STANDARD = 12;
/** Standard thumbnails the research agent looks at in one analysis of a topic: the ones with the best results first. */
export const MAX_ANALYSIS_PICTURES = 6;
/** Design templates one analysis may propose. */
export const MAX_TEMPLATES_PER_ANALYSIS = 3;

/** Reference pictures one topic standard holds. */
export const MAX_REFERENCES_PER_STANDARD = 24;

/**
 * Starting guidance for a new topic standard. The user rewrites it per topic; the critic and
 * the research agent read it next to each criterion.
 */
export const DEFAULT_GUIDANCE: Record<CriterionId, string> = {
  focal_point: 'Mắt người xem dừng ở một chủ thể trước tiên, không có hai thứ tranh nhau.',
  phone_readable: 'Ở cỡ điện thoại vẫn đọc được chữ và nhận ra chủ thể.',
  curiosity: 'Ảnh và tiêu đề cùng gợi một câu hỏi, không lặp lại nhau.',
  contrast: 'Chủ thể tách rõ khỏi nền nhờ sáng tối hoặc màu.',
  face_emotion: 'Có khuôn mặt với cảm xúc rõ, đủ lớn ở cỡ nhỏ.',
  different: 'Khác các thumbnail cùng chủ đề về màu, bố cục hoặc góc nhìn.',
  channel_style: 'Đúng font, màu và kiểu viền chữ của kênh.',
  technical: '1280 × 720, nét, không bị nhãn thời lượng che chữ hay mặt.',
};

/**
 * Starting wording for the two ends of each criterion's scale: what earns the points and what
 * loses them. The user rewrites both per topic; they are stored with the criteria version.
 */
export const DEFAULT_LEVELS: Record<CriterionId, { high: string; low: string }> = {
  focal_point: {
    high: 'Nhìn một giây là biết chủ thể chính. Chủ thể chiếm khoảng một phần ba khung trở lên và không có chi tiết nào khác giành sự chú ý.',
    low: 'Có hai, ba thứ to ngang nhau, hoặc chủ thể nhỏ và lẫn vào nền.',
  },
  phone_readable: {
    high: 'Ở cỡ điện thoại vẫn đọc hết chữ trong một lần nhìn và nhận ra ngay chủ thể.',
    low: 'Chữ nhỏ, mảnh hoặc dài nên phải nheo mắt; chi tiết quan trọng biến mất khi thu nhỏ.',
  },
  curiosity: {
    high: 'Ảnh và chữ gợi ra một câu hỏi mà tiêu đề chưa trả lời, người xem muốn bấm để biết kết quả.',
    low: 'Chữ chỉ lặp lại tiêu đề, hoặc ảnh đã cho thấy hết kết quả.',
  },
  contrast: {
    high: 'Chủ thể và chữ tách hẳn khỏi nền nhờ sáng tối hoặc màu đối nhau.',
    low: 'Chủ thể cùng tông với nền, chữ chìm vào ảnh.',
  },
  face_emotion: {
    high: 'Có một khuôn mặt chiếm khoảng một phần tư khung trở lên, cảm xúc rõ, ánh mắt hướng về điều đáng chú ý.',
    low: 'Không có mặt người, hoặc mặt quá nhỏ, bị che, vô cảm.',
  },
  different: {
    high: 'Đặt cạnh các thumbnail cùng chủ đề vẫn nhận ra ngay nhờ màu, bố cục hoặc góc nhìn riêng.',
    low: 'Dùng đúng màu, bố cục và kiểu chữ mà các kênh cùng chủ đề đang dùng.',
  },
  channel_style: {
    high: 'Đúng font, màu chữ, kiểu viền và cách đặt chữ trong nhận diện của kênh.',
    low: 'Font hoặc màu khác hẳn các thumbnail khác của kênh.',
  },
  technical: {
    high: 'Đúng 1280 × 720, ảnh nét, cắt nền sạch, góc dưới phải trống cho nhãn thời lượng.',
    low: 'Ảnh mờ hoặc vỡ, viền cắt nham nhở, chữ hay mặt bị nhãn thời lượng che.',
  },
};

/** The criteria a new topic standard starts with: rubric v1's points and the default wording. */
export function defaultStandardCriteria(): Array<{ id: CriterionId; max: number; guidance: string; high: string; low: string }> {
  return RUBRIC_V1.map((c) => ({ id: c.id, max: c.max, guidance: DEFAULT_GUIDANCE[c.id], ...DEFAULT_LEVELS[c.id] }));
}

/**
 * One criterion as a design is scored on it: the fixed label and fix agent, and the topic's
 * max, guidance and the two ends of its scale (`high`: what earns the points, `low`: what
 * loses them; empty when the topic has not written them).
 */
export type RubricCriterion = { id: CriterionId; label: string; max: number; guidance: string; high: string; low: string; fixAgent: AgentId | null };

/**
 * The rubric a design is scored on. With no topic standard it is rubric v1 as built in;
 * with one, the same 8 criteria take the standard's max points and guidance.
 */
export function buildRubric(criteria?: ReadonlyArray<{ id: string; max: number; guidance: string; high?: string; low?: string }> | null): RubricCriterion[] {
  return RUBRIC_V1.map((c) => {
    const own = criteria?.find((x) => x.id === c.id);
    // Versions saved before the scale ends existed have none; they are never filled in afterwards.
    return { id: c.id, label: c.label, max: own ? own.max : c.max, guidance: own ? own.guidance : '', high: own?.high ?? '', low: own?.low ?? '', fixAgent: c.fixAgent };
  });
}

export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'FORBIDDEN',
  'CONFLICT',
  'DOCUMENT_VERSION_CONFLICT',
  'SCORE_BELOW_THRESHOLD',
  'SCORE_SIMULATED',
  'EVALUATION_MISSING',
  'PROJECT_NOT_APPROVED',
  'AGENT_BUSY',
  'AGENT_FAILED',
  'NOTHING_TO_UNDO',
  'NOTHING_TO_REDO',
  'UNSUPPORTED_FILE',
  'FILE_TOO_LARGE',
  'ZONE_FULL',
  'PROPOSAL_ALREADY_DECIDED',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const EXPORT_FILE_IDS = ['youtube', 'png', 'psd', 'originals', 'history', 'ownership', 'reference'] as const;
export type ExportFileId = (typeof EXPORT_FILE_IDS)[number];

export const OWNER_NAME = 'DIGINOVATE';

/**
 * Image sizes YouTube takes for a thumbnail. 1280 × 720 is YouTube's recommendation;
 * 1920 × 1080 looks sharper on large screens and is rendered from the same layers.
 */
export const YOUTUBE_IMAGE_SIZES = {
  '1280x720': { width: 1280, height: 720, label: '1280 × 720' },
  '1920x1080': { width: 1920, height: 1080, label: '1920 × 1080' },
} as const;
export type YoutubeImageSize = keyof typeof YOUTUBE_IMAGE_SIZES;

/** Thumbnail formats YouTube Studio accepts that suit a still design. */
export const YOUTUBE_IMAGE_FORMATS = ['jpg', 'png'] as const;
export type YoutubeImageFormat = (typeof YOUTUBE_IMAGE_FORMATS)[number];

/**
 * Largest file each choice allows. YouTube Studio refuses thumbnails over 2 MB; smaller
 * files upload faster and keep the same look at the sizes thumbnails are seen.
 */
export const YOUTUBE_SIZE_TARGETS = {
  limit: { maxBytes: 2_000_000, label: 'Best quality · under 2 MB' },
  balanced: { maxBytes: 1_000_000, label: 'Balanced · under 1 MB' },
  light: { maxBytes: 400_000, label: 'Light · under 400 KB' },
} as const;
export type YoutubeSizeTarget = keyof typeof YOUTUBE_SIZE_TARGETS;

export const DEFAULT_YOUTUBE_OPTIONS: { sizes: YoutubeImageSize[]; formats: YoutubeImageFormat[]; target: YoutubeSizeTarget } = {
  sizes: ['1280x720'],
  formats: ['jpg'],
  target: 'limit',
};

/** Path of an image for YouTube inside the export zip, also its download name. */
export function youtubeImagePath(size: YoutubeImageSize, format: YoutubeImageFormat): string {
  return `thumbnail-${size}.${format}`;
}
