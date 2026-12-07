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
  'image',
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
export const PROPOSAL_AGENT_IDS = ['idea', 'layout', 'text', 'retouch', 'color', 'critic', 'image'] as const satisfies readonly ActiveAgentId[];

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
  critic: { label: 'Critic agent', job: 'Chấm theo các tiêu chí của chủ đề, kiểm tra ở cỡ điện thoại.' },
  image: { label: 'Image agent', job: 'Vẽ ảnh mới theo mô tả của bạn (ảnh nền, đồ vật, hiệu ứng) rồi đưa ra một layer ảnh để bạn giữ hoặc bỏ.' },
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
/** Provenance notes for pictures the Image agent drew. */
export const AI_PICTURE_NOTES = { model: 'AI picture', illustration: 'AI illustration', simulated: 'Simulated AI picture' } as const;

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

/**
 * Fonts bundled with the app (web and server renderer), all SIL Open Font License with full
 * Vietnamese (docs/12 #3). A text layer uses one of these or a font its organisation uploaded
 * (lib/fonts.ts). The first three came first; the display fonts follow.
 */
export const TEXT_FONTS = [
  'Anton',
  'Inter',
  'JetBrains Mono',
  'Be Vietnam Pro Black',
  'Montserrat Black',
  'Oswald Bold',
  'Roboto Condensed Bold',
  'Bangers',
  'Barlow Condensed ExtraBold',
  'Saira Condensed Black',
  'Kanit Black',
  'Paytone One',
  'Bungee',
] as const;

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
  // A criterion worth no points has nothing to fix.
  return c.max <= 0 || c.score / c.max >= GOOD_CRITERION_RATIO;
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

/** The ids of rubric v1. A topic's own list may drop some of these and hold other ids. */
export type CriterionId = (typeof RUBRIC_V1)[number]['id'];
/** The agents that can fix a weak criterion. */
export const FIX_AGENT_IDS = ['layout', 'text', 'color', 'retouch'] as const satisfies ReadonlyArray<AgentId>;
export type FixAgentId = (typeof FIX_AGENT_IDS)[number];

export const CRITERION_IDS = RUBRIC_V1.map((c) => c.id) as [CriterionId, ...CriterionId[]];

/** Every rubric and every topic standard adds up to this. */
export const RUBRIC_TOTAL = 100;

/** A topic scores on its own list of criteria: at least this many, at most MAX_CRITERIA. */
export const MIN_CRITERIA = 3;
export const MAX_CRITERIA = 12;
/** A criterion the user (or the research agent) wrote for one topic has an id that starts with this. */
export const CUSTOM_CRITERION_PREFIX = 'custom_';
export const CRITERION_LABEL_MAX = 60;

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

/**
 * One criterion as a design is scored on it: its name, the agent that can fix a weak score
 * (null: the user fixes it by hand), and the topic's max, guidance and the two ends of its
 * scale (`high`: what earns the points, `low`: what loses them; empty when not written).
 */
export type RubricCriterion = { id: string; label: string; max: number; guidance: string; high: string; low: string; fixAgent: FixAgentId | null };

/** A ready-made criterion a topic can use: `suggestedMax` is the points it starts with when added. */
export type ReadyMadeCriterion = { id: string; label: string; suggestedMax: number; fixAgent: FixAgentId | null; guidance: string; high: string; low: string; isInRubricV1: boolean };

/**
 * Ready-made criteria that are not in rubric v1. Kinds of content differ: a topic adds the
 * ones that fit it, and drops rubric v1 criteria that do not (a topic with no people has no
 * use for "Face and emotion").
 */
const OPTIONAL_CRITERIA: ReadonlyArray<Omit<ReadyMadeCriterion, 'isInRubricV1'>> = [
  {
    id: 'result_shown',
    label: 'Result or change is visible',
    suggestedMax: 10,
    fixAgent: 'layout',
    guidance: 'Ảnh cho thấy kết quả hoặc sự thay đổi mà video mang lại. Hợp video trước và sau, hướng dẫn, phục chế.',
    high: 'Nhìn là thấy ngay kết quả cuối, hoặc hai trạng thái trước và sau đặt cạnh nhau và khác nhau rõ ở cỡ nhỏ.',
    low: 'Chỉ thấy quá trình hoặc dụng cụ, không biết video dẫn tới kết quả gì.',
  },
  {
    id: 'object_clear',
    label: 'Product or object is clear',
    suggestedMax: 10,
    fixAgent: 'layout',
    guidance: 'Sản phẩm hoặc vật chính của video được nhận ra ngay. Hợp video đánh giá, mở hộp, món ăn, xe, đồ vật.',
    high: 'Vật chính chiếm khoảng một phần ba khung trở lên, đủ sáng, thấy rõ hình dáng và chi tiết làm nó đặc biệt.',
    low: 'Vật chính nhỏ, bị che, bị cắt mất phần quan trọng hoặc lẫn vào nền.',
  },
  {
    id: 'story_moment',
    label: 'Shows one story moment',
    suggestedMax: 10,
    fixAgent: null,
    guidance: 'Ảnh là một khoảnh khắc của câu chuyện, có việc đang xảy ra. Hợp vlog, phim tài liệu, kể chuyện.',
    high: 'Thấy rõ ai đang làm gì hoặc việc gì vừa xảy ra, và người xem đoán được điều gì sắp thay đổi.',
    low: 'Ảnh tĩnh như ảnh chân dung hoặc ảnh sản phẩm, không có việc gì đang diễn ra.',
  },
  {
    id: 'number_or_fact',
    label: 'A number or fact stands out',
    suggestedMax: 10,
    fixAgent: 'text',
    guidance: 'Có một con số hoặc dữ kiện cụ thể làm điểm nhấn. Hợp video xếp hạng, tài chính, tin tức, thử thách.',
    high: 'Một con số hoặc dữ kiện duy nhất, to nhất trong phần chữ, đọc được ở cỡ điện thoại và đúng với nội dung video.',
    low: 'Không có số liệu nào, hoặc có nhiều con số ngang nhau nên không số nào nổi lên.',
  },
  {
    id: 'few_words',
    label: 'Few, strong words',
    suggestedMax: 10,
    fixAgent: 'text',
    guidance: 'Chữ trên ảnh ngắn và mạnh.',
    high: 'Không quá bốn từ, từ nào cũng cần, đọc xong trong một giây.',
    low: 'Một câu dài, hoặc nhiều dòng chữ nhỏ dần.',
  },
  {
    id: 'mood_fits',
    label: 'Mood fits the content',
    suggestedMax: 10,
    fixAgent: 'color',
    guidance: 'Màu và ánh sáng tạo đúng không khí của video. Hợp nhạc, thư giãn, kinh dị, thiếu nhi.',
    high: 'Tông màu, ánh sáng và nét mặt cùng tạo một không khí, đúng với thể loại của video.',
    low: 'Không khí của ảnh ngược với nội dung, ví dụ ảnh tươi sáng cho một video căng thẳng.',
  },
];

/** Every ready-made criterion: rubric v1's eight first, then the optional ones. */
export const READY_MADE_CRITERIA: ReadonlyArray<ReadyMadeCriterion> = [
  ...RUBRIC_V1.map((c) => ({ id: c.id, label: c.label, suggestedMax: c.max, fixAgent: c.fixAgent, guidance: DEFAULT_GUIDANCE[c.id], ...DEFAULT_LEVELS[c.id], isInRubricV1: true })),
  ...OPTIONAL_CRITERIA.map((c) => ({ ...c, isInRubricV1: false })),
];

export function findReadyMadeCriterion(criterionId: string): ReadyMadeCriterion | undefined {
  return READY_MADE_CRITERIA.find((c) => c.id === criterionId);
}

export function isCustomCriterionId(criterionId: string): boolean {
  return criterionId.startsWith(CUSTOM_CRITERION_PREFIX);
}

/** The criteria a new topic standard starts with: rubric v1's points and the default wording. */
export function defaultStandardCriteria(): RubricCriterion[] {
  return READY_MADE_CRITERIA.filter((c) => c.isInRubricV1).map((c) => ({ id: c.id, label: c.label, max: c.suggestedMax, guidance: c.guidance, high: c.high, low: c.low, fixAgent: c.fixAgent }));
}

/** A criterion as a standard version stores it. Versions saved before criteria were flexible have no label and no fix agent. */
type StoredCriterion = { id: string; label?: string; max: number; guidance: string; high?: string; low?: string; fixAgent?: FixAgentId | null };

/**
 * The rubric a design is scored on. With no topic standard it is rubric v1 as built in; with
 * one, it is the topic's own list, in the topic's order. Older versions hold rubric v1's eight
 * ids without a label or fix agent: those come from the ready-made criterion of the same id.
 */
export function buildRubric(criteria?: ReadonlyArray<StoredCriterion> | null): RubricCriterion[] {
  if (!criteria) return RUBRIC_V1.map((c) => ({ id: c.id, label: c.label, max: c.max, guidance: '', high: '', low: '', fixAgent: c.fixAgent }));
  return criteria.map((own) => {
    const known = findReadyMadeCriterion(own.id);
    return {
      id: own.id,
      label: own.label?.trim() || known?.label || own.id,
      max: own.max,
      guidance: own.guidance,
      // Versions saved before the scale ends existed have none; they are never filled in afterwards.
      high: own.high ?? '',
      low: own.low ?? '',
      fixAgent: own.fixAgent !== undefined ? own.fixAgent : (known?.fixAgent ?? null),
    };
  });
}

/** Why a list of criteria cannot be saved as a topic's version; null when it can. The message is for the user. */
export function criteriaProblem(list: ReadonlyArray<{ id: string; label?: string; max: number }>): string | null {
  if (list.length < MIN_CRITERIA) return `Cần ít nhất ${MIN_CRITERIA} tiêu chí.`;
  if (list.length > MAX_CRITERIA) return `Tối đa ${MAX_CRITERIA} tiêu chí. Bạn bỏ bớt tiêu chí ít quan trọng.`;
  const ids = new Set<string>();
  const labels = new Set<string>();
  for (const c of list) {
    if (ids.has(c.id)) return 'Mỗi tiêu chí chỉ có một lần.';
    ids.add(c.id);
    const known = findReadyMadeCriterion(c.id);
    if (!known && !isCustomCriterionId(c.id)) return `Không có tiêu chí "${c.id}".`;
    const label = (c.label?.trim() || known?.label || '').toLowerCase();
    if (!label) return 'Tiêu chí bạn tự thêm cần có tên.';
    if (labels.has(label)) return `Hai tiêu chí trùng tên "${c.label?.trim() || known?.label}". Bạn đổi tên một tiêu chí.`;
    labels.add(label);
    if (!Number.isInteger(c.max) || c.max < 1) return 'Mỗi tiêu chí cần ít nhất 1 điểm. Tiêu chí không dùng thì bạn bỏ khỏi danh sách.';
  }
  const total = list.reduce((sum, c) => sum + c.max, 0);
  if (total !== RUBRIC_TOTAL) return `Tổng điểm tối đa phải là ${RUBRIC_TOTAL}, đang là ${total}.`;
  return null;
}

/**
 * Whole numbers that keep the given proportions, add up to exactly 100 and leave every
 * criterion at least 1 point (largest remainders get the leftover points).
 */
export function pointsTo100(maxes: ReadonlyArray<number>): number[] {
  if (maxes.length === 0) return [];
  const safe = maxes.map((m) => (Number.isFinite(m) && m > 0 ? m : 0));
  const sum = safe.reduce((a, b) => a + b, 0);
  const out = sum === 0 ? safe.map((_, i) => Math.floor(RUBRIC_TOTAL / safe.length) + (i < RUBRIC_TOTAL % safe.length ? 1 : 0)) : safe.map((m) => Math.floor((m * RUBRIC_TOTAL) / sum));
  if (sum > 0) {
    const order = safe.map((m, i) => ({ i, rest: (m * RUBRIC_TOTAL) / sum - Math.floor((m * RUBRIC_TOTAL) / sum) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
    for (let k = 0, left = RUBRIC_TOTAL - out.reduce((a, b) => a + b, 0); k < left; k++) {
      const slot = order[k % order.length];
      if (slot) out[slot.i] = (out[slot.i] ?? 0) + 1;
    }
  }
  // A criterion left with no points takes one from the biggest.
  for (let i = 0; i < out.length && out.length <= RUBRIC_TOTAL; i++) {
    if ((out[i] ?? 0) >= 1) continue;
    const biggest = out.indexOf(Math.max(...out));
    out[biggest] = (out[biggest] ?? 0) - 1;
    out[i] = 1;
  }
  return out;
}

export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'FORBIDDEN',
  'CONFLICT',
  'DOCUMENT_VERSION_CONFLICT',
  'SCORE_BELOW_THRESHOLD',
  'SCORE_SIMULATED',
  'SCORE_DRAFT',
  'EVALUATION_MISSING',
  'ALREADY_SCORED',
  'MUST_HAVE_MISSING',
  'PROJECT_NOT_APPROVED',
  'AGENT_BUSY',
  'AGENT_FAILED',
  'NOTHING_TO_UNDO',
  'NOTHING_TO_REDO',
  'UNSUPPORTED_FILE',
  'FILE_TOO_LARGE',
  'ZONE_FULL',
  'PROPOSAL_ALREADY_DECIDED',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'INVALID_CODE',
  'TOO_MANY_ATTEMPTS',
  'ACCOUNT_DISABLED',
  'ACCOUNT_SETUP_REQUIRED',
  'CREDITS_EXHAUSTED',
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
