export const AGENT_IDS = [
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
  'upload',
] as const;

export type AgentId = (typeof AGENT_IDS)[number];

/** Agents that return a Proposal instead of a result. They never write to the document. */
export const PROPOSAL_AGENT_IDS = ['idea', 'layout', 'text', 'retouch', 'color', 'critic'] as const satisfies readonly AgentId[];

export type ProposalAgentId = (typeof PROPOSAL_AGENT_IDS)[number];

export const AGENT_META: Record<AgentId, { label: string; job: string }> = {
  brief: { label: 'Brief agent', job: 'Đọc yêu cầu và tiêu đề, rút ra cảm xúc, số từ, màu chính.' },
  cutout: { label: 'Cutout agent', job: 'Cắt nền từng ảnh gốc, tách thành layer nhân vật, bối cảnh, đạo cụ.' },
  research: { label: 'Research agent', job: 'Lấy thumbnail đối chiếu cùng chủ đề từ TubeIQ và từ kênh.' },
  idea: { label: 'Idea agent', job: 'Đề xuất phương án bố cục và chữ.' },
  layout: { label: 'Layout agent', job: 'Sắp xếp bố cục.' },
  text: { label: 'Text agent', job: 'Viết và dàn chữ.' },
  retouch: { label: 'Retouch agent', job: 'Chỉnh mặt, biểu cảm.' },
  color: { label: 'Color agent', job: 'Màu và ánh sáng.' },
  critic: { label: 'Critic agent', job: 'Chấm 8 tiêu chí, kiểm tra ở cỡ điện thoại.' },
  test: { label: 'Test agent', job: 'Chạy A/B trên kênh.' },
  export: { label: 'Export agent', job: 'Đóng gói file, dựng PSD theo layer, kiểm tra kích thước.' },
  copyright: { label: 'Copyright agent', job: 'Lập hồ sơ: lịch sử, nguồn từng layer, tuyên bố sở hữu.' },
  upload: { label: 'Upload agent', job: 'Đẩy thumbnail lên video trên kênh.' },
};

/** Team runs, in order (docs/02-ai-agents.md section 4). */
export const TEAMS = {
  create: ['brief', 'cutout', 'research', 'idea'],
  design: ['text', 'retouch', 'color', 'critic'],
  fix: ['text', 'color'],
  export: ['export', 'copyright'],
} as const satisfies Record<string, readonly AgentId[]>;

export type TeamId = keyof typeof TEAMS;

export const LAYER_KINDS = ['character', 'background', 'prop'] as const;

/** How a photo's cut-out mask was made. */
export const CUTOUT_METHODS = ['simulated', 'model'] as const;
export type CutoutMethod = (typeof CUTOUT_METHODS)[number];

/** Provenance note on a cut-out photo layer; shown in the editor, the export page and PSD layer names. */
export const CUTOUT_NOTES: Record<CutoutMethod, string> = {
  model: 'AI cut-out',
  simulated: 'Simulated cut-out',
};
export type LayerKind = (typeof LAYER_KINDS)[number];

export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;

export const APPROVAL_THRESHOLD = 75;
export const RUBRIC_VERSION = 1;

export const RUBRIC_V1 = [
  { id: 'focal_point', label: 'One clear focal point', max: 20, fixAgent: null },
  { id: 'phone_readable', label: 'Readable at phone size', max: 20, fixAgent: 'text' },
  { id: 'curiosity', label: 'Makes you curious, with the title', max: 15, fixAgent: null },
  { id: 'contrast', label: 'Contrast, subject vs background', max: 15, fixAgent: null },
  { id: 'face_emotion', label: 'Face and emotion', max: 10, fixAgent: null },
  { id: 'different', label: 'Different from competitors', max: 10, fixAgent: 'color' },
  { id: 'channel_style', label: 'Matches the channel style', max: 5, fixAgent: null },
  { id: 'technical', label: 'Technical', max: 5, fixAgent: null },
] as const satisfies ReadonlyArray<{ id: string; label: string; max: number; fixAgent: AgentId | null }>;

export type CriterionId = (typeof RUBRIC_V1)[number]['id'];

export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'CONFLICT',
  'DOCUMENT_VERSION_CONFLICT',
  'SCORE_BELOW_THRESHOLD',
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

export const EXPORT_FILE_IDS = ['jpg', 'png', 'psd', 'originals', 'history', 'ownership', 'reference'] as const;
export type ExportFileId = (typeof EXPORT_FILE_IDS)[number];

export const OWNER_NAME = 'DIGINOVATE';
