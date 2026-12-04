import { z } from 'zod';
import { CUTOUT_METHODS, DEFAULT_YOUTUBE_OPTIONS, EXPORT_FILE_IDS, LAYER_KINDS, TEAMS, YOUTUBE_IMAGE_FORMATS, YOUTUBE_IMAGE_SIZES, YOUTUBE_SIZE_TARGETS } from '../constants.js';
import { activeAgentIdSchema, agentIdSchema, designDocumentSchema, documentPatchSchema } from './design-document.js';

const id = z.string().min(1);
const isoDate = z.string();

// ---------- Shared objects ----------

export const userSchema = z.object({ id, name: z.string(), initials: z.string() });
export type User = z.infer<typeof userSchema>;

export const channelSchema = z.object({ id, name: z.string(), youtubeChannelId: z.string().nullable(), styleNotes: z.string() });
export type Channel = z.infer<typeof channelSchema>;

export const briefSchema = z.object({
  emotion: z.string(),
  maxWords: z.number().int().min(1).max(10),
  mainColor: z.string(),
  mustHave: z.array(z.string()),
  summary: z.string(),
});
export type Brief = z.infer<typeof briefSchema>;

export const projectSchema = z.object({
  id,
  channelId: id,
  fileName: z.string(),
  description: z.string(),
  videoTitle: z.string(),
  youtubeVideoId: z.string().nullable(),
  brief: briefSchema.nullable(),
  selectedOptionId: z.string().nullable(),
  approvedAt: isoDate.nullable(),
  approvedBy: z.string().nullable(),
  approvedOptionId: z.string().nullable(),
  approvedDocumentVersion: z.number().int().nullable(),
  createdAt: isoDate,
  createdBy: z.string(),
  updatedAt: isoDate,
});
export type Project = z.infer<typeof projectSchema>;

export const layerKindSchema = z.enum(LAYER_KINDS);

export const sourceImageSchema = z.object({
  id,
  projectId: id,
  layerKind: layerKindSchema,
  originalFileName: z.string(),
  fileId: id,
  sha256: z.string(),
  byteSize: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
  cutoutFileId: z.string().nullable(),
  maskFileId: z.string().nullable(),
  /** model: a background-removal model made the mask; simulated: the fake cutout agent did. */
  cutoutMethod: z.enum(CUTOUT_METHODS).nullable(),
  uploadedAt: isoDate,
});
export type SourceImage = z.infer<typeof sourceImageSchema>;

export const benchmarkSchema = z.object({
  id,
  source: z.enum(['tubeiq', 'own_channel']),
  label: z.string(),
  thumbnailFileId: id,
  metricKind: z.enum(['views_multiple', 'ctr']),
  /** Integer, 1/10000 units: 4.2× = 42000, CTR 9.8% = 980. */
  metricValueBp: z.number().int(),
  scoreTotal: z.number().int().nullable(),
  rubricVersion: z.number().int().nullable(),
  /** The video on YouTube, for benchmarks read from TubeIQ. */
  youtubeVideoId: z.string().nullable(),
  channelTitle: z.string().nullable(),
  viewCount: z.number().int().nonnegative().nullable(),
  /** Made-up sample from the fake research agent, not a real video. */
  isSimulated: z.boolean(),
});
export type Benchmark = z.infer<typeof benchmarkSchema>;

export const ideaReferenceSchema = z.object({ id, fileId: id, learnNote: z.string(), createdAt: isoDate });
export type IdeaReference = z.infer<typeof ideaReferenceSchema>;

export const optionLabelSchema = z.enum(['A', 'B', 'C']);
export type OptionLabel = z.infer<typeof optionLabelSchema>;

export const designOptionSchema = z.object({
  id,
  projectId: id,
  label: optionLabelSchema,
  document: designDocumentSchema,
  documentVersion: z.number().int(),
});
export type DesignOption = z.infer<typeof designOptionSchema>;

export const designEventSchema = z.object({
  id,
  projectId: id,
  optionId: z.string().nullable(),
  seq: z.number().int(),
  actorType: z.enum(['user', 'agent']),
  actorUserId: z.string().nullable(),
  agentId: agentIdSchema.nullable(),
  action: z.string(),
  summary: z.string(),
  patch: documentPatchSchema.nullable(),
  approvedBy: z.string().nullable(),
  documentVersion: z.number().int().nullable(),
  prevHash: z.string(),
  hash: z.string(),
  createdAt: isoDate,
});
export type DesignEvent = z.infer<typeof designEventSchema>;

export const proposalSchema = z.object({
  agentId: agentIdSchema,
  label: z.string(),
  note: z.string(),
  optionId: id,
  baseVersion: z.number().int(),
  patch: documentPatchSchema.nullable(),
});
export type Proposal = z.infer<typeof proposalSchema>;

export const agentRunStatusSchema = z.enum(['idle', 'running', 'done', 'failed']);
export type AgentRunStatus = z.infer<typeof agentRunStatusSchema>;

export const agentRunSchema = z.object({
  id,
  projectId: id,
  agentId: agentIdSchema,
  teamRunId: z.string().nullable(),
  status: agentRunStatusSchema,
  /** One short line for the agent card. */
  resultNote: z.string().nullable(),
  output: z.unknown(),
  proposal: proposalSchema.nullable(),
  decision: z.enum(['kept', 'discarded']).nullable(),
  errorMessage: z.string().nullable(),
  startedAt: isoDate.nullable(),
  finishedAt: isoDate.nullable(),
});
export type AgentRun = z.infer<typeof agentRunSchema>;

export const teamIdSchema = z.enum(Object.keys(TEAMS) as [keyof typeof TEAMS, ...Array<keyof typeof TEAMS>]);

export const teamRunSchema = z.object({
  id,
  projectId: id,
  team: teamIdSchema,
  status: agentRunStatusSchema,
  currentAgentId: agentIdSchema.nullable(),
  runIds: z.array(id),
  /** Combined proposal for the design and fix teams. */
  proposal: proposalSchema.nullable(),
  decision: z.enum(['kept', 'discarded']).nullable(),
  errorMessage: z.string().nullable(),
  startedAt: isoDate,
  finishedAt: isoDate.nullable(),
});
export type TeamRun = z.infer<typeof teamRunSchema>;

export const criterionResultSchema = z.object({
  id: z.string(),
  label: z.string(),
  score: z.number().int().min(0),
  max: z.number().int(),
  reason: z.string().min(1),
  fixAgent: agentIdSchema.nullable(),
});
export type CriterionResult = z.infer<typeof criterionResultSchema>;

export const evaluationSchema = z.object({
  id,
  optionId: id,
  documentVersion: z.number().int(),
  rubricVersion: z.number().int(),
  criteria: z.array(criterionResultSchema),
  total: z.number().int(),
  createdAt: isoDate,
});
export type Evaluation = z.infer<typeof evaluationSchema>;

export const abTestDaySchema = z.object({
  day: z.number().int(),
  optionId: id,
  impressions: z.number().int(),
  ctrBp: z.number().int(),
  watchTimeShareBp: z.number().int(),
});
export type AbTestDay = z.infer<typeof abTestDaySchema>;

/**
 * One thumbnail in a test. For a YouTube test (run by the user in YouTube Studio) it holds
 * the image prepared for upload and the results the user typed in; null until entered.
 */
export const abTestArmSchema = z.object({
  optionId: id,
  imageFileId: id.nullable(),
  imageBytes: z.number().int().nullable(),
  watchTimeShareBp: z.number().int().nullable(),
  impressions: z.number().int().nullable(),
  ctrBp: z.number().int().nullable(),
});
export type AbTestArm = z.infer<typeof abTestArmSchema>;

export const abTestSchema = z.object({
  id,
  projectId: id,
  method: z.enum(['take_turns', 'youtube_test']),
  optionAId: id,
  optionBId: id,
  optionCId: id.nullable(),
  durationDays: z.number().int(),
  status: z.enum(['active', 'pending', 'archived', 'failed']),
  isSimulated: z.boolean(),
  startedAt: isoDate,
  finishedAt: isoDate.nullable(),
  winnerOptionId: z.string().nullable(),
  /** When the user entered the YouTube test results; null otherwise. */
  resultsEnteredAt: isoDate.nullable(),
  days: z.array(abTestDaySchema),
  arms: z.array(abTestArmSchema),
});
export type AbTest = z.infer<typeof abTestSchema>;

export const exportFileIdSchema = z.enum(EXPORT_FILE_IDS);

export const psdOptionsSchema = z.object({
  embedOriginals: z.boolean(),
  keepTextEditable: z.boolean(),
  keepMasks: z.boolean(),
});
export type PsdOptions = z.infer<typeof psdOptionsSchema>;

const enumKeys = <T extends Record<string, unknown>>(o: T) => Object.keys(o) as [keyof T & string, ...Array<keyof T & string>];

/** Which images for YouTube to make: every size in every format, each fitted under the size target. */
export const youtubeImageOptionsSchema = z.object({
  sizes: z.array(z.enum(enumKeys(YOUTUBE_IMAGE_SIZES))).min(1, 'Chọn ít nhất một kích thước').refine((v) => new Set(v).size === v.length, 'Trùng kích thước'),
  formats: z.array(z.enum(YOUTUBE_IMAGE_FORMATS)).min(1, 'Chọn ít nhất một định dạng').refine((v) => new Set(v).size === v.length, 'Trùng định dạng'),
  target: z.enum(enumKeys(YOUTUBE_SIZE_TARGETS)),
});
export type YoutubeImageOptions = z.infer<typeof youtubeImageOptionsSchema>;

export const manifestSchema = z.object({
  project: z.string(),
  owner: z.string(),
  designer: z.string(),
  createdAt: isoDate,
  exportedAt: isoDate,
  rubricVersion: z.number().int(),
  score: z.number().int(),
  files: z.array(z.object({ path: z.string(), sha256: z.string(), bytes: z.number().int() })),
  historyHeadHash: z.string(),
  humanWork: z.object({
    originalPhotos: z.number().int(),
    manualEdits: z.number().int(),
    decisions: z.number().int(),
    agentSteps: z.number().int(),
  }),
});
export type Manifest = z.infer<typeof manifestSchema>;

export const exportSchema = z.object({
  id,
  projectId: id,
  optionId: id,
  status: z.enum(['pending', 'active', 'failed']),
  psdOptions: psdOptionsSchema,
  youtubeOptions: youtubeImageOptionsSchema,
  selectedFiles: z.array(exportFileIdSchema),
  manifest: manifestSchema.nullable(),
  zipFileName: z.string().nullable(),
  zipBytes: z.number().int().nullable(),
  errorMessage: z.string().nullable(),
  createdAt: isoDate,
});
export type Export = z.infer<typeof exportSchema>;

export const humanWorkSchema = manifestSchema.shape.humanWork;
export type HumanWork = z.infer<typeof humanWorkSchema>;

/** Everything the four screens need about one project. */
export const projectBundleSchema = z.object({
  project: projectSchema,
  channel: channelSchema,
  me: userSchema,
  users: z.array(userSchema),
  sourceImages: z.array(sourceImageSchema),
  benchmarks: z.array(benchmarkSchema),
  benchmarksPartial: z.boolean(),
  ideaReferences: z.array(ideaReferenceSchema),
  options: z.array(designOptionSchema),
  /** Upload limits from the server configuration, shown in the Resources screen. */
  limits: z.object({ maxImageBytes: z.number().int(), maxImagesPerZone: z.number().int() }),
});
export type ProjectBundle = z.infer<typeof projectBundleSchema>;

export const agentStateSchema = z.object({
  runningAgentId: agentIdSchema.nullable(),
  /** Latest run per agent. */
  latest: z.array(agentRunSchema),
  activeTeamRun: teamRunSchema.nullable(),
});
export type AgentState = z.infer<typeof agentStateSchema>;

export const projectSummarySchema = z.object({ id, fileName: z.string(), updatedAt: isoDate });
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

// ---------- Requests ----------

export const createProjectRequestSchema = z.object({
  fileName: z.string().trim().min(1).max(80).optional(),
});

export const updateProjectRequestSchema = z
  .object({
    fileName: z.string().trim().min(1).max(80),
    description: z.string().max(2000),
    videoTitle: z.string().max(100),
    youtubeVideoId: z.string().max(32).nullable(),
  })
  .partial();

export const createIdeaReferenceRequestSchema = z.object({
  fileId: id,
  learnNote: z.string().trim().min(3, 'Ghi rõ học điều gì từ mẫu này').max(200),
});

export const runAgentRequestSchema = z.object({
  agentId: activeAgentIdSchema,
  /** Optional per-agent input. The design option the agent works on, when it needs one. */
  optionId: id.optional(),
  input: z.record(z.unknown()).optional(),
});

export const runTeamRequestSchema = z.object({ team: teamIdSchema, optionId: id.optional() });

export const decisionRequestSchema = z.object({ decision: z.enum(['kept', 'discarded']) });

export const chatRequestSchema = z.object({ message: z.string().trim().min(1).max(500), optionId: id });

export const applyPatchRequestSchema = z.object({
  baseVersion: z.number().int().min(0),
  patch: documentPatchSchema,
  summary: z.string().trim().min(1).max(200),
});

export const selectOptionRequestSchema = z.object({ optionId: id });

export const startAbTestRequestSchema = z
  .object({
    method: z.enum(['take_turns', 'youtube_test']),
    optionAId: id,
    optionBId: id,
    /** YouTube test only: YouTube Studio compares up to three thumbnails. */
    optionCId: id.optional(),
    durationDays: z.number().int().min(2).max(28).default(14),
    /**
     * YouTube test only: option id → the option rendered in the browser at 1280 × 720 PNG,
     * uploaded first through POST /files. The server makes the JPG for YouTube from it.
     */
    compositeFileIds: z.record(id, id).optional(),
  })
  .superRefine((v, ctx) => {
    const ids = [v.optionAId, v.optionBId, ...(v.optionCId ? [v.optionCId] : [])];
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Chọn các phương án khác nhau để test.' });
    if (v.method === 'take_turns' && v.optionCId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['optionCId'], message: 'Take turns chỉ so hai phương án.' });
    if (v.method === 'youtube_test' && ids.some((i) => !v.compositeFileIds?.[i])) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['compositeFileIds'], message: 'Thiếu ảnh của một phương án.' });
    }
  });

const percentBp = z.number().int().min(0).max(10000);

/** Results of a YouTube test, typed in from YouTube Studio. */
export const abTestResultsRequestSchema = z.object({
  results: z
    .array(
      z.object({
        optionId: id,
        /** Watch time share YouTube Studio reports for the thumbnail, in basis points. */
        watchTimeShareBp: percentBp,
        impressions: z.number().int().min(0).nullable().default(null),
        ctrBp: percentBp.nullable().default(null),
      }),
    )
    .min(2)
    .max(3),
  /** The thumbnail YouTube named the winner; null when it reports they performed the same. */
  winnerOptionId: id.nullable(),
});

export const createExportRequestSchema = z.object({
  selectedFiles: z.array(exportFileIdSchema).min(1),
  psdOptions: psdOptionsSchema,
  youtubeOptions: youtubeImageOptionsSchema.default(DEFAULT_YOUTUBE_OPTIONS),
  /** Uploaded first through POST /files: the composite PNG rendered in the browser, 1280 × 720. */
  compositeFileId: id,
  /** The same composite rendered at 1920 × 1080; needed when that size is chosen. */
  hdCompositeFileId: id.optional(),
  /** Uploaded first through POST /files: the PSD written in the browser worker. */
  psdFileId: id.optional(),
});

export const ApiErrorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
