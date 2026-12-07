import { sql } from 'drizzle-orm';
import { bigint, boolean, check, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, index, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type {
  ActiveAgentId,
  AgentId,
  Brief,
  ChannelIdentity,
  CriterionResult,
  MustHaveResult,
  DesignDocument,
  DocumentPatch,
  ExportFileId,
  FontShape,
  Manifest,
  Proposal,
  PsdOptions,
  ReferenceIdea,
  RemovedCriterion,
  StandardCriterion,
  TemplateGuide,
  TemplateLayout,
  LessonAgentId,
  SavedTextStyle,
  TrainingExample,
  YoutubeImageOptions,
} from '@thumbdesk/shared';
import { currentOrganizationId } from '../lib/request-context.js';
import { ACCOUNT_ROLES, AGENT_MODES, CHANNEL_ASSET_KINDS, DEFAULT_YOUTUBE_OPTIONS, LAYER_KINDS, OPTION_LABELS } from '@thumbdesk/shared';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Audit fields on every table (CLAUDE.md). `updated_by` is a user id or 'system'. */
const audit = {
  id: uuid('id').primaryKey(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  updatedBy: text('updated_by').notNull(),
};

/** A customer of the commercial edition (docs/09). A person belongs to exactly one. */
export const organizations = pgTable('organizations', {
  ...audit,
  name: text('name').notNull(),
  status: text('status', { enum: ['active', 'suspended'] }).notNull().default('active'),
  plan: text('plan').notNull().default('standard'),
  /**
   * The organisation's own AI keys (docs/09 section 8, question 4), AES-256-GCM with
   * TOTP_ENCRYPTION_KEY (lib/secret-box.ts). Work done with them costs only the software fee.
   * The hint is the key's last four characters, shown to the owner instead of the key.
   */
  anthropicKeyEnc: text('anthropic_key_enc'),
  anthropicKeyHint: text('anthropic_key_hint'),
  falKeyEnc: text('fal_key_enc'),
  falKeyHint: text('fal_key_hint'),
});

/**
 * The organisation that owns a row (docs/09 section 2). Filled from the request context on
 * insert, so a row can never be made without one; reads filter on it in the *.queries.ts files.
 */
const ownedBy = () =>
  uuid('organization_id')
    .notNull()
    .references((): AnyPgColumn => organizations.id)
    .$defaultFn(() => currentOrganizationId());

export const users = pgTable(
  'users',
  {
    ...audit,
    name: text('name').notNull(),
    initials: text('initials').notNull(),
    /** Null only for a platform admin. */
    organizationId: uuid('organization_id').references(() => organizations.id),
    role: text('role', { enum: ACCOUNT_ROLES }).notNull().default('member'),
    /** Stored lower-case. Null for the single-user account that never signs in. */
    email: text('email'),
    /** Argon2id (m = 64 MB, t = 3, p = 1). Null: the account cannot sign in. */
    passwordHash: text('password_hash'),
    passwordChangedAt: ts('password_changed_at'),
    isDisabled: boolean('is_disabled').notNull().default(false),
    /** Set with a temporary password; cleared when the person picks their own. */
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    /** A temporary password stops working after this time, changed or not. */
    tempPasswordExpiresAt: ts('temp_password_expires_at'),
    /** AES-256-GCM with TOTP_ENCRYPTION_KEY; see lib/secret-box.ts. */
    totpSecretEnc: text('totp_secret_enc'),
    /** A secret shown in setup and not confirmed with a code yet. */
    totpPendingEnc: text('totp_pending_enc'),
    totpEnabledAt: ts('totp_enabled_at'),
    /** The last 30-second step a code was accepted for: a code works once. */
    totpLastStep: bigint('totp_last_step', { mode: 'number' }),
    lastLoginAt: ts('last_login_at'),
    /** The owner set a credit allowance for this member; their runs then also spend from it. */
    hasCreditLimit: boolean('has_credit_limit').notNull().default(false),
    /** With a limit: the allowance is topped back up to this on the first day of each month (UTC). */
    monthlyAllowanceMc: integer('monthly_allowance_mc'),
    /** The month (YYYY-MM, UTC) the allowance was last topped up for, by the owner or the monthly refill. */
    allowanceRefreshedFor: text('allowance_refreshed_for'),
  },
  (t) => [
    uniqueIndex('users_email_unique').on(t.email),
    check('users_role_org', sql`(${t.role} = 'platform_admin') = (${t.organizationId} IS NULL)`),
    check('users_email_lower', sql`${t.email} IS NULL OR ${t.email} = lower(${t.email})`),
  ],
);

/** A signed-in browser. The cookie holds a random token; only its sha256 is stored. */
export const sessions = pgTable(
  'sessions',
  {
    ...audit,
    userId: uuid('user_id').notNull().references(() => users.id),
    tokenHash: text('token_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    lastSeenAt: ts('last_seen_at').notNull(),
    revokedAt: ts('revoked_at'),
    /** The account's sign-in before this one: notices cover what happened since. */
    previousLoginAt: ts('previous_login_at'),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [uniqueIndex('sessions_token_hash_unique').on(t.tokenHash), index('sessions_user_idx').on(t.userId)],
);

/**
 * A password reset sent by email (docs/09 section 3). The link carries a random token; only its
 * sha256 is stored. Usable once, for 30 minutes; a newer request ends the older ones.
 */
export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    ...audit,
    userId: uuid('user_id').notNull().references(() => users.id),
    tokenHash: text('token_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
    ip: text('ip'),
  },
  (t) => [uniqueIndex('password_reset_tokens_hash_unique').on(t.tokenHash), index('password_reset_tokens_user_idx').on(t.userId)],
);

/** Failed sign-in counters per email and per IP address (docs/09 section 3). */
export const authAttempts = pgTable(
  'auth_attempts',
  {
    ...audit,
    /** 'email:<address>' or 'ip:<address>'. */
    key: text('key').notNull(),
    failures: integer('failures').notNull().default(0),
    lastFailureAt: ts('last_failure_at'),
    lockedUntil: ts('locked_until'),
  },
  (t) => [uniqueIndex('auth_attempts_key_unique').on(t.key)],
);

/** Recovery codes for two-step sign-in: sha256 of each code, usable once. */
export const totpRecoveryCodes = pgTable(
  'totp_recovery_codes',
  {
    ...audit,
    userId: uuid('user_id').notNull().references(() => users.id),
    codeHash: text('code_hash').notNull(),
    usedAt: ts('used_at'),
    /** Set when a new set replaces this one. */
    replacedAt: ts('replaced_at'),
  },
  (t) => [index('totp_recovery_codes_user_idx').on(t.userId)],
);

/** Append-only log of sign-ins and account changes. A trigger rejects UPDATE and DELETE. */
export const accountEvents = pgTable(
  'account_events',
  {
    ...audit,
    organizationId: uuid('organization_id').references(() => organizations.id),
    /** The account the event is about; null for a sign-in with an unknown email. */
    userId: uuid('user_id').references(() => users.id),
    /** Who did it: the same person, an owner, a platform admin, or null for the system. */
    actorUserId: uuid('actor_user_id').references(() => users.id),
    kind: text('kind').notNull(),
    ip: text('ip'),
    details: jsonb('details').$type<Record<string, string | number | boolean | null>>().notNull().default({}),
  },
  (t) => [index('account_events_user_idx').on(t.userId, t.createdAt), index('account_events_org_idx').on(t.organizationId, t.createdAt)],
);

export const channels = pgTable('channels', {
  ...audit,
  organizationId: ownedBy(),
  name: text('name').notNull(),
  youtubeChannelId: text('youtube_channel_id'),
  styleNotes: text('style_notes').notNull().default(''),
  /** The channel's saved design identity; null when the user chose not to save one. */
  identity: jsonb('identity').$type<ChannelIdentity>(),
  /** The topic standard the channel's last project used; a new project starts with it. */
  defaultStandardId: uuid('default_standard_id').references((): AnyPgColumn => standards.id),
});

/** A channel's named text styles (docs/12 #8): a text layer's look, applied to other text in one click. */
export const channelTextStyles = pgTable(
  'channel_text_styles',
  {
    ...audit,
    organizationId: ownedBy(),
    channelId: uuid('channel_id').notNull().references(() => channels.id),
    name: text('name').notNull(),
    style: jsonb('style').$type<SavedTextStyle>().notNull(),
    /** Who saved it; never changed. */
    createdBy: uuid('created_by').notNull().references(() => users.id),
    deletedAt: ts('deleted_at'),
  },
  (t) => [uniqueIndex('channel_text_styles_name_unique').on(t.channelId, sql`lower(${t.name})`).where(sql`${t.deletedAt} IS NULL`)],
);

/** A topic standard: how thumbnails on one topic are scored, and pictures to compare with. */
export const standards = pgTable('standards', {
  ...audit,
  organizationId: ownedBy(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  deletedAt: ts('deleted_at'),
});

/**
 * The criteria of a topic standard. Rows are never changed: saving the criteria adds a new
 * version, so an evaluation always points at the exact maxes and guidance it was scored on.
 */
export const standardVersions = pgTable(
  'standard_versions',
  {
    ...audit,
    organizationId: ownedBy(),
    standardId: uuid('standard_id').notNull().references(() => standards.id),
    version: integer('version').notNull(),
    criteria: jsonb('criteria').$type<StandardCriterion[]>().notNull(),
    /** Set when the research agent proposed these criteria and the user kept them (`updated_by`). */
    analysisId: uuid('analysis_id').references((): AnyPgColumn => standardAnalyses.id),
  },
  (t) => [uniqueIndex('standard_versions_unique').on(t.standardId, t.version)],
);

/** Reference pictures of a topic standard, uploaded by the user, with the real results they know. */
export const standardReferences = pgTable(
  'standard_references',
  {
    ...audit,
    organizationId: ownedBy(),
    standardId: uuid('standard_id').notNull().references(() => standards.id),
    fileId: uuid('file_id').notNull().references(() => files.id),
    label: text('label').notNull(),
    channelTitle: text('channel_title'),
    viewCount: bigint('view_count', { mode: 'number' }),
    ctrBp: integer('ctr_bp'),
    deletedAt: ts('deleted_at'),
  },
  (t) => [index('standard_references_standard_idx').on(t.standardId)],
);

/** Design templates of a topic standard: layouts the idea agent builds options on. */
export const standardTemplates = pgTable(
  'standard_templates',
  {
    ...audit,
    organizationId: ownedBy(),
    standardId: uuid('standard_id').notNull().references(() => standards.id),
    name: text('name').notNull(),
    note: text('note').notNull().default(''),
    layout: jsonb('layout').$type<TemplateLayout>().notNull(),
    /** What goes in each part, in words. Null on templates made before guides existed. */
    guide: jsonb('guide').$type<TemplateGuide>(),
    /** Who made it; never changed. An agent's template the user kept is "agent, approved by user". */
    origin: text('origin', { enum: ['user', 'agent'] }).notNull().default('user'),
    /** Only `kept` templates are used for designs. The research agent's start as `proposed`. */
    status: text('status', { enum: ['proposed', 'kept', 'discarded'] }).notNull().default('kept'),
    decidedBy: text('decided_by'),
    decidedAt: ts('decided_at'),
    analysisId: uuid('analysis_id').references((): AnyPgColumn => standardAnalyses.id),
    /** The standard thumbnail an agent read the layout from. */
    sourceReferenceId: uuid('source_reference_id').references(() => standardReferences.id),
    deletedAt: ts('deleted_at'),
  },
  (t) => [index('standard_templates_standard_idx').on(t.standardId)],
);

/**
 * One reading of a topic's standard thumbnails by the research agent. It holds the proposed
 * criteria; proposed templates are `standard_templates` rows that point here. Nothing is in
 * use until the user keeps it, and both decisions are recorded.
 */
export const standardAnalyses = pgTable(
  'standard_analyses',
  {
    ...audit,
    organizationId: ownedBy(),
    standardId: uuid('standard_id').notNull().references(() => standards.id),
    status: text('status', { enum: ['running', 'done', 'failed'] }).notNull().default('running'),
    isSimulated: boolean('is_simulated').notNull().default(false),
    /** The thumbnails the agent looked at. */
    referenceIds: jsonb('reference_ids').$type<string[]>().notNull().default([]),
    /** The criteria version the proposal was written against. */
    basedOnVersionId: uuid('based_on_version_id').notNull().references(() => standardVersions.id),
    summary: text('summary').notNull().default(''),
    criteria: jsonb('criteria').$type<Array<StandardCriterion & { reason: string }>>(),
    /** Criteria of the version the proposal was written against that it leaves out, each with the reason. */
    removedCriteria: jsonb('removed_criteria').$type<RemovedCriterion[]>(),
    criteriaDecision: text('criteria_decision', { enum: ['kept', 'discarded'] }),
    criteriaDecidedBy: text('criteria_decided_by'),
    criteriaDecidedAt: ts('criteria_decided_at'),
    errorMessage: text('error_message'),
    startedAt: ts('started_at').notNull().defaultNow(),
    finishedAt: ts('finished_at'),
    /** Real cost, as on agent_runs (docs/09 section 4.4). */
    model: text('model'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    cacheReadTokens: integer('cache_read_tokens'),
    costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }),
    creditMc: integer('credit_mc'),
    /** Done with the organisation's own AI key: the model cost is theirs, not DIGINOVATE's. */
    usesOwnKey: boolean('uses_own_key').notNull().default(false),
  },
  (t) => [index('standard_analyses_standard_idx').on(t.standardId)],
);

export const projects = pgTable('projects', {
  ...audit,
  organizationId: ownedBy(),
  channelId: uuid('channel_id').notNull().references(() => channels.id),
  fileName: text('file_name').notNull(),
  description: text('description').notNull().default(''),
  videoTitle: text('video_title').notNull().default(''),
  youtubeVideoId: text('youtube_video_id'),
  standardId: uuid('standard_id').references(() => standards.id),
  /** The topic's template the options are built on; null lets the idea agent pick. */
  templateId: uuid('template_id').references(() => standardTemplates.id),
  brief: jsonb('brief').$type<Brief>(),
  selectedOptionId: uuid('selected_option_id'),
  approvedAt: ts('approved_at'),
  approvedBy: uuid('approved_by').references(() => users.id),
  approvedOptionId: uuid('approved_option_id'),
  approvedDocumentVersion: integer('approved_document_version'),
  /** Set when the project started from an earlier project's design (docs/12 #4). */
  copiedFromProjectId: uuid('copied_from_project_id').references((): AnyPgColumn => projects.id),
  copiedFromOptionId: uuid('copied_from_option_id'),
  createdBy: uuid('created_by').notNull().references(() => users.id),
  deletedAt: ts('deleted_at'),
});

export const files = pgTable(
  'files',
  {
    ...audit,
    organizationId: ownedBy(),
    storageKey: text('storage_key').notNull(),
    mimeType: text('mime_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256: text('sha256').notNull(),
    width: integer('width'),
    height: integer('height'),
  },
  (t) => [uniqueIndex('files_org_sha256_mime_unique').on(t.organizationId, t.sha256, t.mimeType)],
);

/**
 * Fonts an organisation uploaded (docs/12 #3). The file is stored once (files, with its
 * sha256) and never changed; removing a font sets deleted_at, so designs that use it keep
 * drawing. The facts are read and measured from the file once, at upload.
 */
export const orgFonts = pgTable(
  'org_fonts',
  {
    ...audit,
    organizationId: ownedBy(),
    fileId: uuid('file_id').notNull().references(() => files.id),
    family: text('family').notNull(),
    postscriptName: text('postscript_name').notNull(),
    format: text('format', { enum: ['ttf', 'otf'] }).notNull(),
    facts: jsonb('facts').$type<{ ascent: number; descent: number; shape: FontShape; glyphWidth: number; missingVietnamese: string[] }>().notNull(),
    /** Who uploaded it; never changed. */
    createdBy: uuid('created_by').notNull().references(() => users.id),
    deletedAt: ts('deleted_at'),
  },
  (t) => [uniqueIndex('org_fonts_file_unique').on(t.organizationId, t.fileId).where(sql`${t.deletedAt} IS NULL`)],
);

export const sourceImages = pgTable(
  'source_images',
  {
    ...audit,
    projectId: uuid('project_id').notNull().references(() => projects.id),
    fileId: uuid('file_id').notNull().references(() => files.id),
    layerKind: text('layer_kind', { enum: LAYER_KINDS }).notNull(),
    originalFileName: text('original_file_name').notNull(),
    cutoutFileId: uuid('cutout_file_id').references(() => files.id),
    maskFileId: uuid('mask_file_id').references(() => files.id),
    /** How the mask was made: a background-removal model, the simulated cutout agent, or the user's own transparent upload. */
    cutoutMethod: text('cutout_method', { enum: ['simulated', 'model', 'user'] }),
    /**
     * Where the picture came from when it is not a plain upload (docs/12 #2, #4, #5): a frame of
     * a video file ("frame 01:23.4 of interview.mp4"), a channel asset, or an earlier project.
     */
    originNote: text('origin_note'),
    /** Set when the record points at an original of an earlier project: the same file, never new bytes. */
    copiedFromProjectId: uuid('copied_from_project_id').references((): AnyPgColumn => projects.id),
    /** Set when the picture was placed from the channel's asset shelf. */
    channelAssetId: uuid('channel_asset_id').references((): AnyPgColumn => channelAssets.id),
    deletedAt: ts('deleted_at'),
  },
  (t) => [index('source_images_project_idx').on(t.projectId)],
);

/**
 * The channel's asset shelf (docs/12 #5): logos, the host's photos, recurring stickers. Each is
 * an original stored once with its sha256. A person photo is cut out once; the cut-out is reused
 * by every project the asset is placed in.
 */
export const channelAssets = pgTable(
  'channel_assets',
  {
    ...audit,
    organizationId: ownedBy(),
    channelId: uuid('channel_id').notNull().references(() => channels.id),
    kind: text('kind', { enum: CHANNEL_ASSET_KINDS }).notNull(),
    name: text('name').notNull(),
    fileId: uuid('file_id').notNull().references(() => files.id),
    originalFileName: text('original_file_name').notNull(),
    cutoutFileId: uuid('cutout_file_id').references(() => files.id),
    maskFileId: uuid('mask_file_id').references(() => files.id),
    cutoutMethod: text('cutout_method', { enum: ['simulated', 'model', 'user'] }),
    deletedAt: ts('deleted_at'),
  },
  (t) => [index('channel_assets_channel_idx').on(t.channelId)],
);

export const benchmarks = pgTable(
  'benchmarks',
  {
    ...audit,
    organizationId: ownedBy(),
    projectId: uuid('project_id').notNull().references(() => projects.id),
    source: text('source', { enum: ['standard', 'idea', 'tubeiq', 'own_channel'] }).notNull(),
    label: text('label').notNull(),
    thumbnailFileId: uuid('thumbnail_file_id').notNull().references(() => files.id),
    metricKind: text('metric_kind', { enum: ['views_multiple', 'ctr'] }),
    metricValueBp: integer('metric_value_bp'),
    scoreTotal: integer('score_total'),
    rubricVersion: integer('rubric_version'),
    criteria: jsonb('criteria').$type<Array<{ id: string; score: number; note?: string }>>(),
    standardVersionId: uuid('standard_version_id').references(() => standardVersions.id),
    standardReferenceId: uuid('standard_reference_id').references(() => standardReferences.id),
    /** The idea reference this row scores (source 'idea'). */
    ideaReferenceId: uuid('idea_reference_id').references((): AnyPgColumn => ideaReferences.id),
    /** The video on YouTube, when the picture is a video's thumbnail. */
    youtubeVideoId: text('youtube_video_id'),
    channelTitle: text('channel_title'),
    viewCount: bigint('view_count', { mode: 'number' }),
    /** True for the fake research agent's made-up samples. */
    isSimulated: boolean('is_simulated').notNull().default(false),
    deletedAt: ts('deleted_at'),
  },
  (t) => [index('benchmarks_project_idx').on(t.projectId)],
);

export const ideaReferences = pgTable(
  'idea_references',
  {
    ...audit,
    projectId: uuid('project_id').notNull().references(() => projects.id),
    fileId: uuid('file_id').notNull().references(() => files.id),
    /** The user's own note on what to learn. Empty when the idea agent's reading is enough. */
    learnNote: text('learn_note').notNull().default(''),
    /** Set when the thumbnail came from a YouTube link. */
    youtubeVideoId: text('youtube_video_id'),
    title: text('title'),
    channelTitle: text('channel_title'),
    /** What the idea agent read in the picture, in words. */
    idea: jsonb('idea').$type<ReferenceIdea>(),
    deletedAt: ts('deleted_at'),
  },
  (t) => [index('idea_references_project_idx').on(t.projectId)],
);

/**
 * Videos the user put in the project's YouTube feed simulation, from a video link or a
 * channel link. The thumbnail is fetched once and stored as a file (never overwritten).
 */
export const feedVideos = pgTable(
  'feed_videos',
  {
    ...audit,
    organizationId: ownedBy(),
    projectId: uuid('project_id').notNull().references(() => projects.id),
    youtubeVideoId: text('youtube_video_id').notNull(),
    title: text('title'),
    channelTitle: text('channel_title'),
    thumbnailFileId: uuid('thumbnail_file_id').notNull().references(() => files.id),
    /** From the channel feed when known; a single video link gives none. */
    viewCount: bigint('view_count', { mode: 'number' }),
    publishedAt: ts('published_at'),
    /** The link the user pasted. */
    sourceUrl: text('source_url').notNull(),
    deletedAt: ts('deleted_at'),
  },
  (t) => [uniqueIndex('feed_videos_project_video_unique').on(t.projectId, t.youtubeVideoId).where(sql`deleted_at is null`)],
);

export const designOptions = pgTable(
  'design_options',
  {
    ...audit,
    projectId: uuid('project_id').notNull().references(() => projects.id),
    label: text('label', { enum: OPTION_LABELS }).notNull(),
    document: jsonb('document').$type<DesignDocument>().notNull(),
    documentVersion: integer('document_version').notNull().default(1),
  },
  (t) => [uniqueIndex('design_options_project_label_unique').on(t.projectId, t.label)],
);

/** Append-only. A database trigger rejects UPDATE and DELETE (see migration 0001). */
export const designEvents = pgTable(
  'design_events',
  {
    ...audit,
    projectId: uuid('project_id').notNull().references(() => projects.id),
    optionId: uuid('option_id').references(() => designOptions.id),
    seq: integer('seq').notNull(),
    actorType: text('actor_type', { enum: ['user', 'agent'] }).notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    agentId: text('agent_id').$type<AgentId>(),
    action: text('action').notNull(),
    summary: text('summary').notNull(),
    patch: jsonb('patch').$type<DocumentPatch>(),
    /** Full document after this step, for events that change a document. Undo/redo restore these. */
    documentAfter: jsonb('document_after').$type<DesignDocument>(),
    approvedBy: uuid('approved_by').references(() => users.id),
    documentVersion: integer('document_version'),
    prevHash: text('prev_hash').notNull(),
    hash: text('hash').notNull(),
  },
  (t) => [
    uniqueIndex('design_events_project_seq_unique').on(t.projectId, t.seq),
    check('design_events_agent_has_id', sql`${t.actorType} <> 'agent' OR ${t.agentId} IS NOT NULL`),
    check('design_events_user_has_id', sql`${t.actorType} <> 'user' OR ${t.actorUserId} IS NOT NULL`),
  ],
);

/**
 * Pictures the server made by merging a layer's hand edits into a new file, so the layer
 * can take more marks. The file the layer showed before is never changed (trust rule 1);
 * a document may point at a result file only through one of these rows.
 */
export const mergedPictures = pgTable(
  'merged_pictures',
  {
    ...audit,
    projectId: uuid('project_id').notNull().references(() => projects.id),
    optionId: uuid('option_id').notNull().references(() => designOptions.id),
    layerId: text('layer_id').notNull(),
    /** The layer's kind before the merge: an image keeps its photo; text, shapes and drawings become a picture. */
    layerKind: text('layer_kind', { enum: ['image', 'text', 'shape', 'paint'] }).notNull(),
    /** The picture the layer showed before: the original photo or an earlier merge. Empty for text, shapes and drawings. */
    fromFileId: uuid('from_file_id').references(() => files.id),
    maskFileId: uuid('mask_file_id').references(() => files.id),
    resultFileId: uuid('result_file_id').notNull().references(() => files.id),
    marksMerged: integer('marks_merged').notNull(),
  },
  (t) => [index('merged_pictures_option_idx').on(t.optionId)],
);

export const teamRuns = pgTable(
  'team_runs',
  {
    ...audit,
    projectId: uuid('project_id').notNull().references(() => projects.id),
    team: text('team', { enum: ['create', 'design', 'fix', 'export'] }).notNull(),
    optionId: uuid('option_id').references(() => designOptions.id),
    status: text('status', { enum: ['idle', 'running', 'done', 'failed'] }).notNull(),
    currentAgentId: text('current_agent_id').$type<AgentId>(),
    runIds: jsonb('run_ids').$type<string[]>().notNull().default([]),
    proposal: jsonb('proposal').$type<Proposal>(),
    decision: text('decision', { enum: ['kept', 'discarded'] }),
    decidedBy: uuid('decided_by').references(() => users.id),
    errorMessage: text('error_message'),
    startedAt: ts('started_at').notNull(),
    finishedAt: ts('finished_at'),
  },
  (t) => [uniqueIndex('team_runs_one_running').on(t.projectId).where(sql`${t.status} = 'running'`)],
);

export const agentRuns = pgTable(
  'agent_runs',
  {
    ...audit,
    projectId: uuid('project_id').notNull().references(() => projects.id),
    agentId: text('agent_id').$type<AgentId>().notNull(),
    teamRunId: uuid('team_run_id').references(() => teamRuns.id),
    optionId: uuid('option_id').references(() => designOptions.id),
    status: text('status', { enum: ['idle', 'running', 'done', 'failed'] }).notNull(),
    input: jsonb('input').$type<Record<string, unknown>>().notNull().default({}),
    output: jsonb('output'),
    resultNote: text('result_note'),
    proposal: jsonb('proposal').$type<Proposal>(),
    decision: text('decision', { enum: ['kept', 'discarded'] }),
    decidedBy: uuid('decided_by').references(() => users.id),
    errorMessage: text('error_message'),
    /** The approved lessons this run had in its prompt (docs/02 §8). */
    lessonIds: jsonb('lesson_ids').$type<string[]>().notNull().default([]),
    /** The agent_settings version the run used; 0 is the built-in settings. Null on older runs. */
    settingsVersion: integer('settings_version'),
    startedAt: ts('started_at'),
    finishedAt: ts('finished_at'),
    /** Real cost (docs/09 section 4.4): the model that answered and its tokens, summed over the run. */
    model: text('model'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    cacheReadTokens: integer('cache_read_tokens'),
    /** What the tokens cost DIGINOVATE in millionths of a USD, from the admin's model prices; null when unknown. */
    costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }),
    /** Credits charged for the run, as booked in credit_entries; null when it was free. */
    creditMc: integer('credit_mc'),
    /** Done with the organisation's own AI key: the model cost is theirs, not DIGINOVATE's. */
    usesOwnKey: boolean('uses_own_key').notNull().default(false),
  },
  (t) => [
    // One agent at a time per project (docs/02-ai-agents.md section 3).
    uniqueIndex('agent_runs_one_running').on(t.projectId).where(sql`${t.status} = 'running'`),
    index('agent_runs_project_idx').on(t.projectId, t.agentId),
  ],
);

/**
 * How each agent runs, set on the Agents page. Append-only: a save inserts the next version,
 * so every run can point to the settings it used. The highest version is in force.
 */
export const agentSettings = pgTable(
  'agent_settings',
  {
    ...audit,
    organizationId: ownedBy(),
    agentId: text('agent_id').$type<ActiveAgentId>().notNull(),
    version: integer('version').notNull(),
    mode: text('mode', { enum: AGENT_MODES }).notNull(),
    textModel: text('text_model'),
    imageModel: text('image_model'),
    /** Critic only: the model of a draft score (docs/12 #13); null uses the agent's model. */
    draftModel: text('draft_model'),
    instructions: text('instructions').notNull().default(''),
    examples: jsonb('examples').$type<TrainingExample[]>().notNull().default([]),
    /** System prompts the team replaced, by prompt id; a missing id uses the built-in prompt. */
    promptOverrides: jsonb('prompt_overrides').$type<Record<string, string>>().notNull().default({}),
  },
  (t) => [uniqueIndex('agent_settings_org_agent_version').on(t.organizationId, t.agentId, t.version)],
);

/**
 * Lessons for the AI team, for one channel or one topic. The coach agent proposes them and
 * the user decides (trust rule 4); `origin` is never changed (trust rule 3). A lesson is
 * retired with `deleted_at`, never edited.
 */
export const agentLessons = pgTable(
  'agent_lessons',
  {
    ...audit,
    organizationId: ownedBy(),
    channelId: uuid('channel_id').references(() => channels.id),
    standardId: uuid('standard_id').references(() => standards.id),
    agentId: text('agent_id').$type<LessonAgentId>(),
    text: text('text').notNull(),
    evidence: text('evidence').notNull().default(''),
    origin: text('origin', { enum: ['agent', 'user'] }).notNull(),
    status: text('status', { enum: ['proposed', 'kept', 'discarded'] }).notNull(),
    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: ts('decided_at'),
    sourceProjectId: uuid('source_project_id').references(() => projects.id),
    sourceRunId: uuid('source_run_id').references(() => agentRuns.id),
    deletedAt: ts('deleted_at'),
  },
  (t) => [
    // A lesson belongs to a channel or to a topic, never both and never neither.
    check('agent_lessons_one_scope', sql`(${t.channelId} is null) <> (${t.standardId} is null)`),
    index('agent_lessons_channel_idx').on(t.channelId),
    index('agent_lessons_standard_idx').on(t.standardId),
  ],
);

export const evaluations = pgTable(
  'evaluations',
  {
    ...audit,
    optionId: uuid('option_id').notNull().references(() => designOptions.id),
    documentVersion: integer('document_version').notNull(),
    rubricVersion: integer('rubric_version').notNull(),
    standardVersionId: uuid('standard_version_id').references(() => standardVersions.id),
    criteria: jsonb('criteria').$type<CriterionResult[]>().notNull(),
    total: integer('total').notNull(),
    /** sha256 of the brief scored against (docs/08 #12); null without a brief and on older rows. */
    briefHash: text('brief_hash'),
    /** The brief's must-haves, each seen or not (docs/08 #11); null on older rows. */
    mustHaves: jsonb('must_haves').$type<MustHaveResult[]>(),
    /** A quick draft score (docs/12 #13): shown, never accepted by the approval gate. */
    isDraft: boolean('is_draft').notNull().default(false),
  },
  (t) => [index('evaluations_option_idx').on(t.optionId)],
);

export const abTests = pgTable('ab_tests', {
  ...audit,
  organizationId: ownedBy(),
  projectId: uuid('project_id').notNull().references(() => projects.id),
  method: text('method', { enum: ['take_turns', 'youtube_test'] }).notNull(),
  optionAId: uuid('option_a_id').notNull().references(() => designOptions.id),
  optionBId: uuid('option_b_id').notNull().references(() => designOptions.id),
  /** YouTube test only: the third thumbnail, when three are compared. */
  optionCId: uuid('option_c_id').references(() => designOptions.id),
  durationDays: integer('duration_days').notNull(),
  status: text('status', { enum: ['active', 'pending', 'archived', 'failed'] }).notNull(),
  isSimulated: boolean('is_simulated').notNull(),
  startedAt: ts('started_at').notNull(),
  finishedAt: ts('finished_at'),
  winnerOptionId: uuid('winner_option_id').references(() => designOptions.id),
  resultsEnteredAt: ts('results_entered_at'),
});

/**
 * The thumbnails of a YouTube test: the image prepared for upload to YouTube Studio and the
 * results the user typed in from it (null until entered).
 */
export const abTestArms = pgTable(
  'ab_test_arms',
  {
    ...audit,
    abTestId: uuid('ab_test_id').notNull().references(() => abTests.id),
    optionId: uuid('option_id').notNull().references(() => designOptions.id),
    imageFileId: uuid('image_file_id').references(() => files.id),
    watchTimeShareBp: integer('watch_time_share_bp'),
    impressions: integer('impressions'),
    ctrBp: integer('ctr_bp'),
  },
  (t) => [uniqueIndex('ab_test_arms_unique').on(t.abTestId, t.optionId)],
);

export const abTestDays = pgTable(
  'ab_test_days',
  {
    ...audit,
    abTestId: uuid('ab_test_id').notNull().references(() => abTests.id),
    day: integer('day').notNull(),
    optionId: uuid('option_id').notNull().references(() => designOptions.id),
    impressions: integer('impressions').notNull(),
    ctrBp: integer('ctr_bp').notNull(),
    watchTimeShareBp: integer('watch_time_share_bp').notNull(),
  },
  (t) => [uniqueIndex('ab_test_days_unique').on(t.abTestId, t.day, t.optionId)],
);

export const exports = pgTable('exports', {
  ...audit,
  projectId: uuid('project_id').notNull().references(() => projects.id),
  optionId: uuid('option_id').notNull().references(() => designOptions.id),
  psdOptions: jsonb('psd_options').$type<PsdOptions>().notNull(),
  youtubeOptions: jsonb('youtube_options').$type<YoutubeImageOptions>().notNull().default(DEFAULT_YOUTUBE_OPTIONS),
  selectedFiles: jsonb('selected_files').$type<ExportFileId[]>().notNull(),
  /** Flattened PNG and PSD written in the browser, uploaded before the export starts. */
  compositeFileId: uuid('composite_file_id').notNull().references(() => files.id),
  psdFileId: uuid('psd_file_id').references(() => files.id),
  /** The composite rendered at 1920 × 1080, when that size for YouTube is chosen. */
  hdCompositeFileId: uuid('hd_composite_file_id').references(() => files.id),
  teamRunId: uuid('team_run_id').references(() => teamRuns.id),
  /** Files staged by the Export agent for the zip: path inside the zip → file id. */
  contents: jsonb('contents').$type<Array<{ path: string; fileId: string }>>().notNull().default([]),
  manifest: jsonb('manifest').$type<Manifest>(),
  zipFileId: uuid('zip_file_id').references(() => files.id),
  zipFileName: text('zip_file_name'),
  status: text('status', { enum: ['pending', 'active', 'failed'] }).notNull(),
  errorMessage: text('error_message'),
});


/**
 * Credit prices (docs/09 section 4.1), versioned: every hold records the version it used. The
 * platform admin saves a new version; old ones are kept. Version 0 is the built-in trial table.
 */
export const creditPrices = pgTable(
  'credit_prices',
  {
    ...audit,
    version: integer('version').notNull(),
    prices: jsonb('prices').$type<Record<string, number>>().notNull(),
    modelPrices: jsonb('model_prices')
      .$type<Record<string, { inputUsdPerMTok: number; outputUsdPerMTok: number; cacheReadUsdPerMTok: number; usdPerCall?: number }>>()
      .notNull()
      .default({}),
    /** Work done with an organisation's own AI key costs this percent of the price: the software fee. */
    ownKeyPercent: integer('own_key_percent').notNull().default(20),
  },
  (t) => [uniqueIndex('credit_prices_version_unique').on(t.version)],
);

/**
 * The credit ledger (docs/09 section 4.2): rows are only added, never changed or removed (a
 * trigger refuses it), and each row keeps the hash of the organisation's previous row. A
 * balance is a sum of rows. `wallet` organization is credit bought; member is an allowance the
 * owner set, spent alongside the organisation's wallet.
 */
export const creditEntries = pgTable(
  'credit_entries',
  {
    ...audit,
    /** Order of the organisation's chain. */
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity(),
    organizationId: ownedBy(),
    wallet: text('wallet', { enum: ['organization', 'member'] }).notNull(),
    /** The member whose allowance this row moves (wallet member), or who started the run. */
    memberUserId: uuid('member_user_id').references(() => users.id),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    kind: text('kind', { enum: ['grant', 'adjust', 'allocate', 'reclaim', 'hold', 'release', 'spend'] }).notNull(),
    /** Signed: what the row adds to its wallet. */
    amountMc: bigint('amount_mc', { mode: 'number' }).notNull(),
    agentRunId: uuid('agent_run_id').references(() => agentRuns.id),
    standardAnalysisId: uuid('standard_analysis_id').references(() => standardAnalyses.id),
    priceKey: text('price_key'),
    priceVersion: integer('price_version'),
    /** Bank transfer reference of a grant. */
    reference: text('reference'),
    /** Why an adjustment was made. */
    reason: text('reason'),
    /** One row per intent: the same key twice books nothing the second time. */
    idempotencyKey: text('idempotency_key').notNull(),
    prevHash: text('prev_hash'),
    hash: text('hash').notNull(),
  },
  (t) => [
    uniqueIndex('credit_entries_org_key_unique').on(t.organizationId, t.idempotencyKey),
    index('credit_entries_org_seq_idx').on(t.organizationId, t.seq),
    index('credit_entries_run_idx').on(t.agentRunId),
    index('credit_entries_analysis_idx').on(t.standardAnalysisId),
  ],
);
