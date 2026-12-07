import { z } from 'zod';
import { CANVAS_HEIGHT, CANVAS_WIDTH, CRITERION_LABEL_MAX, CUTOUT_METHODS, DEFAULT_YOUTUBE_OPTIONS, EXPORT_FILE_IDS, FIX_AGENT_IDS, LAYER_KINDS, LESSON_AGENT_IDS, OPTION_LABELS, RUBRIC_TOTAL, TEAMS, TEMPLATE_STARTER_KEYS, YOUTUBE_IMAGE_FORMATS, YOUTUBE_IMAGE_SIZES, YOUTUBE_SIZE_TARGETS , criteriaProblem } from '../constants.js';
import { activeAgentIdSchema, agentIdSchema, designDocumentSchema, documentPatchSchema } from './design-document.js';
import { copySourceSchema } from './reuse.js';
import { photoEditSchema } from '../lib/photo-edits.js';
import { fontFamilySchema, fontLabel, isOrgFontRef, type OrgFontInfo } from '../lib/fonts.js';

const id = z.string().min(1);
const isoDate = z.string();
const percentBp = z.number().int().min(0).max(10000);

// ---------- Shared objects ----------

export const userSchema = z.object({ id, name: z.string(), initials: z.string() });
export type User = z.infer<typeof userSchema>;

export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Màu phải có dạng #RRGGBB');

/**
 * How a channel's thumbnails look, saved once and used for every later project on the
 * channel: the text style the idea agent builds options with, and notes every agent reads.
 */
export const channelIdentitySchema = z.object({
  /** A bundled font or one the organisation uploaded (docs/12 #3); the API checks the upload is the organisation's. */
  fontFamily: fontFamilySchema,
  textFill: hexColorSchema,
  textStroke: hexColorSchema,
  /** The channel's own colour; a second choice for the text, and what the colour agent keeps. */
  accentColor: hexColorSchema,
  maxWords: z.number().int().min(1).max(10),
  textCase: z.enum(['upper', 'as_typed']),
  notes: z.string().trim().max(600),
});
export type ChannelIdentity = z.infer<typeof channelIdentitySchema>;

export const DEFAULT_CHANNEL_IDENTITY: ChannelIdentity = {
  fontFamily: 'Anton',
  textFill: '#FFD23F',
  textStroke: '#000000',
  accentColor: '#E53935',
  maxWords: 3,
  textCase: 'upper',
  notes: '',
};

/** The identity in one line, as agents read it and as the history records it. */
export function describeChannelIdentity(identity: ChannelIdentity, orgFonts: readonly Pick<OrgFontInfo, 'ref' | 'family'>[] = []): string {
  return [
    `font ${isOrgFontRef(identity.fontFamily) ? `"${fontLabel(identity.fontFamily, orgFonts)}" (uploaded by the team)` : identity.fontFamily}`,
    `text colour ${identity.textFill} with outline ${identity.textStroke}`,
    `channel colour ${identity.accentColor}`,
    `at most ${identity.maxWords} words${identity.textCase === 'upper' ? ', in capitals' : ''}`,
    identity.notes ? `notes from the user: ${identity.notes}` : '',
  ]
    .filter(Boolean)
    .join('; ');
}

export const channelSchema = z.object({
  id,
  name: z.string(),
  youtubeChannelId: z.string().nullable(),
  styleNotes: z.string(),
  /** Null: the user chose not to save an identity for this channel. */
  identity: channelIdentitySchema.nullable(),
  /** The topic standard the channel's last project used; a new project on the channel starts with it. */
  defaultStandardId: z.string().nullable(),
});
export type Channel = z.infer<typeof channelSchema>;

/** Channels are matched by name: surrounding spaces and letter case do not make a new channel. */
export function isSameChannelName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export const briefSchema = z.object({
  emotion: z.string(),
  maxWords: z.number().int().min(1).max(10),
  mainColor: z.string(),
  mustHave: z.array(z.string()),
  summary: z.string(),
  /** sha256 of the request (title and description) the brief was written from. Absent on briefs written before it was kept. */
  requestHash: z.string().optional(),
});
export type Brief = z.infer<typeof briefSchema>;

/**
 * none: no brief yet. current: written from the request as it is now. stale: the title or
 * description changed after it was written; the brief agent runs again before the next agent
 * that reads it.
 */
export const BRIEF_STATES = ['none', 'current', 'stale'] as const;
export type BriefState = (typeof BRIEF_STATES)[number];

export const projectSchema = z.object({
  id,
  channelId: id,
  fileName: z.string(),
  description: z.string(),
  videoTitle: z.string(),
  youtubeVideoId: z.string().nullable(),
  /** The topic standard the project is scored on; null means the built-in rubric v1. */
  standardId: z.string().nullable(),
  /** The topic's design template the options are built on; null lets the idea agent pick one per option. */
  templateId: z.string().nullable(),
  brief: briefSchema.nullable(),
  briefState: z.enum(BRIEF_STATES),
  selectedOptionId: z.string().nullable(),
  approvedAt: isoDate.nullable(),
  approvedBy: z.string().nullable(),
  approvedOptionId: z.string().nullable(),
  approvedDocumentVersion: z.number().int().nullable(),
  /** Set when the project started from an earlier project's design (docs/12 #4). */
  copiedFromProjectId: z.string().nullable(),
  copiedFromOptionId: z.string().nullable(),
  createdAt: isoDate,
  createdBy: z.string(),
  updatedAt: isoDate,
});
export type Project = z.infer<typeof projectSchema>;

export const layerKindSchema = z.enum(LAYER_KINDS);

/** Moves a source picture to another zone. The stored original does not change. */
export const updateSourceImageRequestSchema = z.object({ layerKind: layerKindSchema });

/** A picture taken from a public https link (NextEp, a CDN, a shared image) into one zone. */
export const sourceImageFromLinkRequestSchema = z.object({ url: z.string().trim().min(1).max(2000), layerKind: layerKindSchema });
export type SourceImageFromLinkRequest = z.infer<typeof sourceImageFromLinkRequestSchema>;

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
  /**
   * model: a background-removal model made the mask; simulated: the fake cutout agent drew a
   * placeholder; user: the photo was uploaded with a transparent background and is used as it is.
   */
  cutoutMethod: z.enum(CUTOUT_METHODS).nullable(),
  uploadedAt: isoDate,
  /** Where the picture came from when it is not a plain upload: a video frame, a channel asset, an earlier project. */
  originNote: z.string().nullable(),
  /** The earlier project whose original this record points at (the same file and sha256). */
  copiedFromProjectId: z.string().nullable(),
  channelAssetId: z.string().nullable(),
});
export type SourceImage = z.infer<typeof sourceImageSchema>;

/** A ready-made criterion's id, or `custom_…` for one written for a topic. Scores keep the id they were made on. */
export const criterionIdSchema = z.string().regex(/^[a-z][a-z0-9_]{2,39}$/);
export const fixAgentIdSchema = z.enum(FIX_AGENT_IDS);

/**
 * A scored picture to compare with. 'standard': a reference picture of the project's topic
 * standard, scored by the research agent. 'tubeiq' and 'own_channel' are older rows from
 * before topic standards; they stay readable.
 */
export const benchmarkSchema = z.object({
  id,
  /** 'idea' is one of the project's idea references, scored on the project's criteria. */
  source: z.enum(['standard', 'idea', 'tubeiq', 'own_channel']),
  label: z.string(),
  thumbnailFileId: id,
  /** The real result, when known. Null when the user entered none. */
  metricKind: z.enum(['views_multiple', 'ctr']).nullable(),
  /** Integer, 1/10000 units: 4.2× = 42000, CTR 9.8% = 980. */
  metricValueBp: z.number().int().nullable(),
  scoreTotal: z.number().int().nullable(),
  rubricVersion: z.number().int().nullable(),
  /** Score per criterion, for the per-criterion comparison; null on older rows. */
  criteria: z.array(z.object({ id: z.string(), score: z.number().int(), /** What the picture does on this criterion (idea references). */ note: z.string().optional() })).nullable(),
  /** The topic standard version the score used, and the reference it came from. */
  standardVersionId: z.string().nullable(),
  standardReferenceId: z.string().nullable(),
  /** The idea reference this score belongs to (source 'idea'). */
  ideaReferenceId: z.string().nullable(),
  /** The video on YouTube, when the picture is a video's thumbnail. */
  youtubeVideoId: z.string().nullable(),
  channelTitle: z.string().nullable(),
  viewCount: z.number().int().nonnegative().nullable(),
  /** Made-up sample from the fake research agent, not a real video. */
  isSimulated: z.boolean(),
});
export type Benchmark = z.infer<typeof benchmarkSchema>;

// ---------- Topic standards ----------

export const standardCriterionSchema = z.object({
  id: criterionIdSchema,
  /** The name the user reads. Absent on versions saved before criteria were flexible: the ready-made label is used. */
  label: z.string().trim().min(1).max(CRITERION_LABEL_MAX).optional(),
  max: z.number().int().min(0).max(RUBRIC_TOTAL),
  guidance: z.string().trim().max(600),
  /** What earns the criterion's points, and what loses them. Empty on versions saved before these existed. */
  high: z.string().trim().max(400).default(''),
  low: z.string().trim().max(400).default(''),
  /** The agent "Fix with AI" sends a weak score to; null: the user fixes it by hand. Absent on older versions: the ready-made one. */
  fixAgent: fixAgentIdSchema.nullable().optional(),
});
export type StandardCriterion = z.infer<typeof standardCriterionSchema>;

/**
 * A topic's own list of criteria: 3 to 12 of them, each once, at least 1 point each, adding up
 * to 100. Ready-made criteria and criteria written for the topic (`custom_…`, with a name) mix freely.
 */
export const standardCriteriaSchema = z.array(standardCriterionSchema).superRefine((list, ctx) => {
  const problem = criteriaProblem(list);
  if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
});

/** A criterion as the API returns it: the name and the fix agent are always filled in. */
export const rubricCriterionSchema = standardCriterionSchema.extend({ label: z.string(), fixAgent: fixAgentIdSchema.nullable() });

export const standardReferenceSchema = z.object({
  id,
  standardId: id,
  fileId: id,
  label: z.string(),
  channelTitle: z.string().nullable(),
  viewCount: z.number().int().nonnegative().nullable(),
  ctrBp: percentBp.nullable(),
  createdAt: isoDate,
});
export type StandardReference = z.infer<typeof standardReferenceSchema>;

const slotBox = z.object({
  x: z.number().min(-CANVAS_WIDTH).max(CANVAS_WIDTH * 2),
  y: z.number().min(-CANVAS_HEIGHT).max(CANVAS_HEIGHT * 2),
  width: z.number().min(40).max(CANVAS_WIDTH * 2),
  height: z.number().min(40).max(CANVAS_HEIGHT * 2),
});

/**
 * Where a design template puts things on the 1280 × 720 canvas. The background photo always
 * covers the canvas. A photo is fitted inside its slot, standing on the slot's bottom edge.
 * The text is sized down from `fontSize` until it fits `width`, and aligned inside it.
 */
export const templateLayoutSchema = z.object({
  text: z.object({
    x: z.number().min(0).max(CANVAS_WIDTH),
    y: z.number().min(0).max(CANVAS_HEIGHT),
    width: z.number().min(120).max(CANVAS_WIDTH),
    align: z.enum(['left', 'center', 'right']),
    fontSize: z.number().min(48).max(240),
  }),
  /** Null: the template has no slot for that kind of photo, so none is placed. */
  character: slotBox.nullable(),
  prop: slotBox.nullable(),
  /** A colour block behind the text. */
  band: slotBox.extend({ fill: hexColorSchema, opacity: z.number().min(0.05).max(1) }).nullable(),
  /** The template's own text style. Null: the channel identity's, or the idea agent's choice. */
  textStyle: z.object({ fontFamily: fontFamilySchema, fill: hexColorSchema, strokeColor: hexColorSchema }).nullable(),
});
export type TemplateLayout = z.infer<typeof templateLayoutSchema>;

/**
 * What goes in each part of a design template, in words, so neither a person nor an agent
 * has to guess from the boxes. An empty line means the template says nothing about that part.
 */
export const templateGuideSchema = z.object({
  /** The words: how many, what they say, how they look. */
  text: z.string().trim().max(240),
  /** The person: who, which expression, how large. */
  character: z.string().trim().max(240),
  /** The object: what it is and how it is shown. */
  prop: z.string().trim().max(240),
  /** The background: what kind of picture, light or dark. */
  background: z.string().trim().max(240),
});
export type TemplateGuide = z.infer<typeof templateGuideSchema>;

/** A design template of a topic standard: a layout the idea agent builds options on. */
export const standardTemplateSchema = z.object({
  id,
  standardId: id,
  name: z.string(),
  /** When to use it; the idea agent reads it when it picks a template. */
  note: z.string(),
  layout: templateLayoutSchema,
  guide: templateGuideSchema.nullable(),
  /** Who made it. An agent's template the user kept stays `agent` (approved by the user). */
  origin: z.enum(['user', 'agent']),
  /** Only `kept` templates are used for designs. */
  status: z.enum(['proposed', 'kept', 'discarded']),
  /** The standard thumbnail the research agent read the layout from, and its picture. */
  sourceReferenceId: id.nullable(),
  sourceFileId: id.nullable(),
  createdAt: isoDate,
});
export type StandardTemplate = z.infer<typeof standardTemplateSchema>;

/** A criterion as the research agent proposes it, with the reason in one sentence. */
export const proposedCriterionSchema = rubricCriterionSchema.extend({ reason: z.string() });
export type ProposedCriterion = z.infer<typeof proposedCriterionSchema>;

/** A criterion the research agent proposes to drop from the topic's list, with the reason. */
export const removedCriterionSchema = z.object({ id: z.string(), label: z.string(), reason: z.string() });
export type RemovedCriterion = z.infer<typeof removedCriterionSchema>;

/**
 * One reading of a topic's standard thumbnails by the research agent: proposed criteria and
 * proposed design templates. Nothing is in use until the user keeps it.
 */
export const standardAnalysisSchema = z.object({
  id,
  standardId: id,
  status: z.enum(['running', 'done', 'failed']),
  /** True when the research agent is not a real model here: nothing was read, nothing is proposed. */
  isSimulated: z.boolean(),
  /** The thumbnails the agent looked at. */
  referenceIds: z.array(id),
  /** The criteria version the proposal was written against. */
  basedOnVersion: z.number().int(),
  /** What the thumbnails have in common, for the user. */
  summary: z.string(),
  /** Null: no criteria were proposed. */
  criteria: z.array(proposedCriterionSchema).nullable(),
  /** Criteria of the current list that the proposal leaves out. Keeping the proposal drops them. */
  removedCriteria: z.array(removedCriterionSchema),
  criteriaDecision: z.enum(['kept', 'discarded']).nullable(),
  /** The topic's proposed templates that still wait for a decision, from this analysis or an earlier one. */
  proposedTemplates: z.array(standardTemplateSchema),
  errorMessage: z.string().nullable(),
  startedAt: isoDate,
  finishedAt: isoDate.nullable(),
});
export type StandardAnalysis = z.infer<typeof standardAnalysisSchema>;

/** A topic standard at its latest version, with its reference pictures and design templates. */
export const standardSchema = z.object({
  id,
  name: z.string(),
  description: z.string(),
  versionId: id,
  version: z.number().int(),
  /** `agent`: the research agent proposed these criteria and the user kept them. */
  versionOrigin: z.enum(['user', 'agent']),
  criteria: z.array(rubricCriterionSchema),
  references: z.array(standardReferenceSchema),
  templates: z.array(standardTemplateSchema),
  isDeleted: z.boolean(),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type Standard = z.infer<typeof standardSchema>;

export const standardSummarySchema = z.object({ id, name: z.string(), version: z.number().int(), referenceCount: z.number().int(), templateCount: z.number().int(), updatedAt: isoDate });
export type StandardSummary = z.infer<typeof standardSummarySchema>;

/**
 * What the idea agent read in a reference thumbnail: ideas in words, to learn from and not
 * to copy. Design agents get this text, never the picture.
 */
export const referenceIdeaSchema = z.object({
  hook: z.string(),
  composition: z.string(),
  text: z.string(),
  color: z.string(),
  emotion: z.string(),
  /** What to take from it for this video. */
  takeaways: z.array(z.string()),
  /** Made up by the simulated agent, not read from the picture. */
  isSimulated: z.boolean(),
  readAt: isoDate,
});
export type ReferenceIdea = z.infer<typeof referenceIdeaSchema>;

export const ideaReferenceSchema = z.object({
  id,
  fileId: id,
  /** The user's own note on what to learn; may be empty when the idea agent reads the picture. */
  learnNote: z.string(),
  /** Set when the thumbnail was fetched from a YouTube link. */
  youtubeVideoId: z.string().nullable(),
  title: z.string().nullable(),
  channelTitle: z.string().nullable(),
  idea: referenceIdeaSchema.nullable(),
  createdAt: isoDate,
});
export type IdeaReference = z.infer<typeof ideaReferenceSchema>;

/** A video in the project's YouTube feed simulation (from a pasted video or channel link). */
export const feedVideoSchema = z.object({
  id,
  youtubeVideoId: z.string(),
  title: z.string().nullable(),
  channelTitle: z.string().nullable(),
  thumbnailFileId: id,
  viewCount: z.number().int().nullable(),
  publishedAt: isoDate.nullable(),
  sourceUrl: z.string(),
  createdAt: isoDate,
});
export type FeedVideo = z.infer<typeof feedVideoSchema>;

/** Videos one link adds at most: a channel gives its latest uploads. */
export const FEED_VIDEOS_PER_CHANNEL = 12;
/** Videos a project's feed holds at most. */
export const MAX_FEED_VIDEOS = 60;

export const addFeedVideosRequestSchema = z.object({ url: z.string().trim().min(1).max(500) });
export const addFeedVideosResultSchema = z.object({
  added: z.array(feedVideoSchema),
  /** Already in the feed. */
  alreadyIn: z.number().int(),
  /** Videos whose thumbnail could not be fetched. */
  failed: z.number().int(),
  /** Set when the link was a channel. */
  channelTitle: z.string().nullable(),
});
export type AddFeedVideosResult = z.infer<typeof addFeedVideosResultSchema>;

/** How a reference is named in lists, history and prompts. */
export function ideaReferenceLabel(reference: { title: string | null; learnNote: string; youtubeVideoId: string | null }): string {
  return reference.title?.trim() || reference.learnNote.trim() || (reference.youtubeVideoId ? `YouTube video ${reference.youtubeVideoId}` : 'Uploaded thumbnail');
}

export const optionLabelSchema = z.enum(OPTION_LABELS);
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
  /** The idea reference the run read or scored, when it was about one. */
  ideaReferenceId: z.string().nullable(),
  /** The AI photo edit an Image agent run made or tried, so "Try again" can run the same edit. */
  photoEdit: photoEditSchema.nullable().optional(),
  startedAt: isoDate.nullable(),
  finishedAt: isoDate.nullable(),
});
export type AgentRun = z.infer<typeof agentRunSchema>;

export const lessonScopeSchema = z.enum(['channel', 'topic']);
export type LessonScope = z.infer<typeof lessonScopeSchema>;

const lessonText = z.string().trim().min(8, 'Bài học quá ngắn. Bạn viết thành một câu rõ việc cần làm.').max(240);

/**
 * Something the AI team should do or avoid next time, for one channel or one topic. The
 * coach agent proposes lessons from a finished thumbnail and the user keeps or discards
 * each; the user can also write one. Kept lessons are added to the design agents' prompts.
 */
export const lessonSchema = z.object({
  id,
  scope: lessonScopeSchema,
  /** The channel's or the topic's name, for display. */
  scopeName: z.string(),
  /** The agent the lesson is for; null means every design agent. */
  agentId: z.enum(LESSON_AGENT_IDS).nullable(),
  text: z.string(),
  /** What it was learned from, in one sentence. Empty for a lesson the user wrote. */
  evidence: z.string(),
  /** Who wrote it. A lesson an agent proposed stays "agent" after the user keeps it. */
  origin: z.enum(['agent', 'user']),
  status: z.enum(['proposed', 'kept', 'discarded']),
  sourceProjectId: z.string().nullable(),
  /** Agent runs that had this lesson in their prompt, and how their proposals were decided. */
  usedInRuns: z.number().int(),
  keptProposals: z.number().int(),
  discardedProposals: z.number().int(),
  createdAt: isoDate,
  decidedAt: isoDate.nullable(),
});
export type Lesson = z.infer<typeof lessonSchema>;

/** The lessons that apply to a project: its channel's and its topic's. */
export const projectLessonsSchema = z.object({
  /** Kept and in use, newest first. */
  inUse: z.array(lessonSchema),
  /** Proposed by the coach and waiting for the user's decision. */
  proposed: z.array(lessonSchema),
  /** The scopes a new lesson can be written for; `topic` is missing when the project has no topic. */
  scopes: z.array(z.object({ scope: lessonScopeSchema, name: z.string() })),
});
export type ProjectLessons = z.infer<typeof projectLessonsSchema>;

export const createLessonRequestSchema = z.object({ scope: lessonScopeSchema, agentId: z.enum(LESSON_AGENT_IDS).nullable().default(null), text: lessonText });
export const decideLessonRequestSchema = z.object({ decision: z.enum(['kept', 'discarded']) });
/**
 * Keep or discard several proposed lessons at once (docs/08 #18). Still one decision per
 * lesson, each logged like a single one; the whole batch is refused if one cannot be decided.
 */
export const decideLessonsRequestSchema = z.object({
  ids: z
    .array(z.string().uuid())
    .min(1, 'Chọn ít nhất một bài học.')
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, 'Một bài học được chọn hai lần.'),
  decision: z.enum(['kept', 'discarded']),
});
export type DecideLessonsRequest = z.infer<typeof decideLessonsRequestSchema>;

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

/** One thing the brief says must be visible, checked by the critic on the design. */
export const mustHaveResultSchema = z.object({
  item: z.string(),
  isShown: z.boolean(),
  reason: z.string(),
});
export type MustHaveResult = z.infer<typeof mustHaveResultSchema>;

/** Why a score differs from the option's previous one while the design stayed the same. */
export const SCORE_CHANGE_CAUSES = ['brief', 'criteria'] as const;
export type ScoreChangeCause = (typeof SCORE_CHANGE_CAUSES)[number];

export const evaluationSchema = z.object({
  id,
  optionId: id,
  documentVersion: z.number().int(),
  rubricVersion: z.number().int(),
  /** The topic standard version the score used; null for the built-in rubric v1. */
  standardVersionId: z.string().nullable(),
  criteria: z.array(criterionResultSchema),
  total: z.number().int(),
  /** True when the simulated critic made the score: shown as such, never accepted by the approval gate. */
  isSimulated: z.boolean(),
  /** A quick draft score (docs/12 #13): labelled "Draft score" and never accepted by the approval gate. */
  isDraft: z.boolean(),
  /** The brief's must-haves, each seen or not on the design. Null on scores made before the check existed. */
  mustHaves: z.array(mustHaveResultSchema).nullable(),
  /** sha256 of the brief the score was made against; null when there was no brief or on older scores. */
  briefHash: z.string().nullable(),
  /** The design is the one scored before, but the brief or the criteria changed: the previous total and why it moved. */
  change: z.object({ previousTotal: z.number().int(), cause: z.enum(SCORE_CHANGE_CAUSES) }).nullable(),
  createdAt: isoDate,
});
export type Evaluation = z.infer<typeof evaluationSchema>;

/**
 * An option's latest score. `isCurrent`: made on the design, brief and criteria as they are
 * now. `isKept`: a current real score, kept for this version; scoring again is refused until
 * the design, the brief or the criteria change (one paid call per version).
 */
export const latestEvaluationSchema = z.object({
  evaluation: evaluationSchema.nullable(),
  isCurrent: z.boolean(),
  isKept: z.boolean(),
});
export type LatestEvaluation = z.infer<typeof latestEvaluationSchema>;

/** Score the option (Evaluate), or make a quick draft score that never counts for approval (docs/12 #13). */
export const startEvaluationRequestSchema = z.object({ isDraft: z.boolean().optional() });
export type StartEvaluationRequest = z.infer<typeof startEvaluationRequestSchema>;

export const approveRequestSchema = z.object({
  /** The user saw which must-haves the critic did not find and approves anyway; written in the history. */
  acceptMissingMustHaves: z.boolean().optional(),
});
export type ApproveRequest = z.infer<typeof approveRequestSchema>;

/** The must-haves the critic did not see on the design. */
export function missingMustHaves(evaluation: { mustHaves: ReadonlyArray<MustHaveResult> | null }): MustHaveResult[] {
  return (evaluation.mustHaves ?? []).filter((m) => !m.isShown);
}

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

/** One uploaded original in the zip: where it is, what it was called, its hash and upload time. */
export const manifestOriginalSchema = z.object({
  path: z.string(),
  originalFileName: z.string(),
  sha256: z.string(),
  uploadedAt: isoDate,
  /** Where the original came from when it was not uploaded to this project: an earlier project, the channel's assets, a video frame. */
  origin: z.string().optional(),
});
export type ManifestOriginal = z.infer<typeof manifestOriginalSchema>;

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
  /**
   * The uploaded originals in the zip, as two lists (docs/08 #19): the ones the approved design
   * uses, and the project's other photos. Each file is byte-identical to the upload. Absent in
   * exports made before the split, and when originals were not chosen.
   */
  originals: z
    .object({
      usedInDesign: z.array(manifestOriginalSchema),
      otherProjectPhotos: z.array(manifestOriginalSchema),
    })
    .optional(),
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
  /** The project's topic standard at its latest version, or null. */
  standard: standardSchema.nullable(),
  benchmarks: z.array(benchmarkSchema),
  ideaReferences: z.array(ideaReferenceSchema),
  /** The newest options, plus the selected and the approved one (visibleOptions). */
  options: z.array(designOptionSchema),
  /** Older options that are stored but not listed. */
  olderOptionCount: z.number().int().min(0),
  /** Upload limits from the server configuration, shown in the Resources screen. */
  limits: z.object({ maxImageBytes: z.number().int(), maxImagesPerZone: z.number().int() }),
});
export type ProjectBundle = z.infer<typeof projectBundleSchema>;

export const agentStateSchema = z.object({
  runningAgentId: agentIdSchema.nullable(),
  /** Latest run per agent. */
  latest: z.array(agentRunSchema),
  activeTeamRun: teamRunSchema.nullable(),
  /**
   * Whether AI photo edits (Expand, Remove, Sharpen, face edits) can run now. isSimulated: the
   * Image agent is simulated and the edits give labelled stand-ins. reason: why the buttons are
   * off (no fal.ai key), one line in Vietnamese.
   */
  photoEdits: z.object({ isAvailable: z.boolean(), isSimulated: z.boolean(), reason: z.string().nullable() }).optional(),
});
export type AgentState = z.infer<typeof agentStateSchema>;

export const projectSummarySchema = z.object({
  id,
  fileName: z.string(),
  updatedAt: isoDate,
  /** The design "Start a new thumbnail from this design" would copy; null when there is none yet. */
  copySource: copySourceSchema.nullable(),
});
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
    /** The project's YouTube channel, by name. A name not used before makes a new channel. */
    channelName: z.string().trim().min(1, 'Nhập tên kênh').max(80),
    /** The project's channel, picked from the saved ones. */
    channelId: z.string().uuid(),
    /** Choosing another topic standard makes earlier scores out of date. */
    standardId: z.string().uuid().nullable(),
    /** One of the project's topic's design templates, or null for the idea agent's pick. */
    templateId: z.string().uuid().nullable(),
  })
  .partial();

const channelName = z.string().trim().min(1, 'Nhập tên kênh').max(80);

/** `identity: null` adds the channel without a saved identity. */
export const createChannelRequestSchema = z.object({ name: channelName, identity: channelIdentitySchema.nullable().default(null) });

export const updateChannelRequestSchema = z.object({ name: channelName, identity: channelIdentitySchema.nullable() }).partial();

export const createStandardRequestSchema = z.object({
  name: z.string().trim().min(1, 'Đặt tên chủ đề').max(80),
  description: z.string().trim().max(1000).default(''),
});

export const updateStandardRequestSchema = z
  .object({ name: z.string().trim().min(1, 'Đặt tên chủ đề').max(80), description: z.string().trim().max(1000) })
  .partial();

export const createStandardVersionRequestSchema = z.object({ criteria: standardCriteriaSchema });

const referenceFields = {
  label: z.string().trim().min(1, 'Đặt tên ảnh').max(80),
  channelTitle: z.string().trim().max(80).nullable(),
  viewCount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  ctrBp: percentBp.nullable(),
};

export const addStandardReferenceRequestSchema = z.object({
  fileId: id,
  label: referenceFields.label,
  channelTitle: referenceFields.channelTitle.default(null),
  viewCount: referenceFields.viewCount.default(null),
  ctrBp: referenceFields.ctrBp.default(null),
});

export const updateStandardReferenceRequestSchema = z.object(referenceFields).partial();

const templateName = z.string().trim().min(1, 'Đặt tên mẫu').max(60);

/** A template starts from a built-in layout, or from the layout of a design option. */
export const addStandardTemplateRequestSchema = z.discriminatedUnion('from', [
  z.object({ from: z.literal('starter'), starter: z.enum(TEMPLATE_STARTER_KEYS) }),
  z.object({ from: z.literal('design'), optionId: z.string().uuid(), name: templateName }),
]);

export const updateStandardTemplateRequestSchema = z.object({ name: templateName, note: z.string().trim().max(300), layout: templateLayoutSchema, guide: templateGuideSchema.nullable() }).partial();

/** One of `fileId` (an uploaded thumbnail) or `url` (a YouTube link; the server fetches its thumbnail). */
export const createIdeaReferenceRequestSchema = z
  .object({
    fileId: id.optional(),
    url: z.string().trim().min(1).max(500).optional(),
    learnNote: z.string().trim().max(200).default(''),
  })
  .refine((v) => Boolean(v.fileId) !== Boolean(v.url), { message: 'Gửi một ảnh hoặc một link YouTube' });

export const runAgentRequestSchema = z.object({
  agentId: activeAgentIdSchema,
  /** Optional per-agent input. The design option the agent works on, when it needs one. */
  optionId: id.optional(),
  input: z.record(z.unknown()).optional(),
});

export const runTeamRequestSchema = z.object({ team: teamIdSchema, optionId: id.optional() });

export const decisionRequestSchema = z.object({ decision: z.enum(['kept', 'discarded']) });

/** `layerId`: the layer the user has selected, so the request is read as being about it. */
export const chatRequestSchema = z.object({ message: z.string().trim().min(1).max(500), optionId: id, layerId: z.string().min(1).max(64).optional() });

export const applyPatchRequestSchema = z.object({
  baseVersion: z.number().int().min(0),
  patch: documentPatchSchema,
  summary: z.string().trim().min(1).max(200),
});

/** Merge one layer's hand edits into a new picture (see POST /design-options/:id/layers/:layerId/merge-edits). */
export const mergeLayerEditsRequestSchema = z.object({ baseVersion: z.number().int().min(0) });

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

/** What the running app is: used by the installer's updater and the "new version" notice. */
export const healthSchema = z.object({
  status: z.literal('ok'),
  /** Short commit id of the installed build; "dev" when started by hand. */
  version: z.string(),
  /** When that build was installed, ISO 8601; null when started by hand. */
  builtAt: z.string().nullable(),
  /** True while an agent or a team is working, so a restart would interrupt it. */
  isBusy: z.boolean(),
});
export type Health = z.infer<typeof healthSchema>;

export const ApiErrorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
