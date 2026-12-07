import { assertUsableFonts } from '../org-fonts/org-fonts.service.js';
import { briefStateOf } from '../../lib/brief-request.js';
import {
  DEFAULT_PROJECT_NAME,
  isSameChannelName,
  nameAfterTitleChange,
  visibleOptions,
  uuidv7,
  type Benchmark,
  type Channel,
  type CopySource,
  type DesignOption,
  type IdeaReference,
  type Project,
  type ProjectBundle,
  type ProjectSummary,
  type SourceImage,
  type Standard,
  type User,
} from '@thumbdesk/shared';
import type { z } from 'zod';
import type { createChannelRequestSchema, updateChannelRequestSchema, updateProjectRequestSchema } from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { env } from '../../env.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { softDeleteBenchmarks } from '../agents/agents.queries.js';
import { appendEvent } from '../history/history.service.js';
import { findTemplate } from '../standards/standards.queries.js';
import { loadStandard } from '../standards/standards.service.js';
import {
  findBenchmarks,
  findChannel,
  findChannelIdsInUse,
  findChannels,
  findFirstChannel,
  findIdeaReferences,
  findOptionLabels,
  findOptions,
  findProject,
  findRecentProjects,
  findSourceImagesWithFiles,
  findUsers,
  insertChannel,
  insertProject,
  softDeleteProject,
  updateChannelRow,
  updateProjectRow,
  type ChannelRow,
  type OptionRow,
  type ProjectRow,
} from './projects.queries.js';

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toProjectDto(row: ProjectRow): Project {
  return {
    id: row.id,
    channelId: row.channelId,
    fileName: row.fileName,
    description: row.description,
    videoTitle: row.videoTitle,
    youtubeVideoId: row.youtubeVideoId,
    standardId: row.standardId,
    templateId: row.templateId,
    brief: row.brief ?? null,
    briefState: briefStateOf({ description: row.description, videoTitle: row.videoTitle, brief: row.brief ?? null }),
    selectedOptionId: row.selectedOptionId,
    approvedAt: iso(row.approvedAt),
    approvedBy: row.approvedBy,
    approvedOptionId: row.approvedOptionId,
    approvedDocumentVersion: row.approvedDocumentVersion,
    copiedFromProjectId: row.copiedFromProjectId,
    copiedFromOptionId: row.copiedFromOptionId,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toChannelDto(row: ChannelRow): Channel {
  return { id: row.id, name: row.name, youtubeChannelId: row.youtubeChannelId, styleNotes: row.styleNotes, identity: row.identity ?? null, defaultStandardId: row.defaultStandardId };
}

export function toOptionDto(row: OptionRow): DesignOption {
  return { id: row.id, projectId: row.projectId, label: row.label, document: row.document, documentVersion: row.documentVersion };
}

export async function requireProject(dbx: DbOrTx, projectId: string): Promise<ProjectRow> {
  const project = await findProject(dbx, projectId);
  if (!project) throw notFound('Project');
  return project;
}

/** The name a channel gets when the very first project is made before any channel exists. */
const DEFAULT_CHANNEL_NAME = 'My channel';

/** The channel with this name; a name no channel has yet makes a new channel. */
async function findOrCreateChannel(dbx: DbOrTx, name: string, userId: string): Promise<ChannelRow> {
  const existing = (await findChannels(dbx)).find((c) => isSameChannelName(c.name, name));
  return existing ?? insertChannel(dbx, { id: uuidv7(), name: name.trim(), updatedBy: userId });
}

/** The channels to pick from: those a project is on, and those saved with an identity. */
export async function listChannels(): Promise<Channel[]> {
  const [all, inUse] = await Promise.all([findChannels(db), findChannelIdsInUse(db)]);
  return all
    .filter((c) => inUse.includes(c.id) || c.identity !== null)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(toChannelDto);
}

async function requireChannel(dbx: DbOrTx, channelId: string): Promise<ChannelRow> {
  const channel = await findChannel(dbx, channelId);
  if (!channel) throw notFound('Channel');
  return channel;
}

const CHANNEL_EXISTS = 'Đã có kênh tên này. Bạn chọn kênh đó trong danh sách, hoặc đặt tên khác.';

/** Adds a channel, with or without a saved design identity: the user chooses when adding. */
export async function createChannel(userId: string, input: z.infer<typeof createChannelRequestSchema>): Promise<Channel> {
  if ((await findChannels(db)).some((c) => isSameChannelName(c.name, input.name))) throw new AppError('CONFLICT', CHANNEL_EXISTS);
  if (input.identity) await assertUsableFonts(db, [input.identity.fontFamily]);
  return toChannelDto(await insertChannel(db, { id: uuidv7(), name: input.name, identity: input.identity, updatedBy: userId }));
}

/** Renames the channel, or saves, changes or removes (`identity: null`) its design identity. */
export async function updateChannel(channelId: string, userId: string, changes: z.infer<typeof updateChannelRequestSchema>): Promise<Channel> {
  const channel = await requireChannel(db, channelId);
  if (changes.name !== undefined && !isSameChannelName(changes.name, channel.name)) {
    if ((await findChannels(db)).some((c) => c.id !== channelId && isSameChannelName(c.name, changes.name ?? ''))) throw new AppError('CONFLICT', CHANNEL_EXISTS);
  }
  // The channel's font: a bundled font or one in the organisation's list (docs/12 #3); a removed upload it already has stays allowed.
  if (changes.identity) await assertUsableFonts(db, [changes.identity.fontFamily], channel.identity ? [channel.identity.fontFamily] : []);
  const row = await updateChannelRow(db, channelId, { ...changes, updatedBy: userId });
  return toChannelDto(row ?? channel);
}

/** The id when it names a standard still on the list; a removed or unknown one is not offered again. */
async function activeStandard(dbx: DbOrTx, standardId: string | null): Promise<Standard | null> {
  const standard = standardId ? await loadStandard(dbx, standardId) : null;
  return standard && !standard.isDeleted ? standard : null;
}

/**
 * A new project continues where the last one stopped: on the same channel, and on the topic
 * standard that channel used last. The user can change both.
 */
export async function createProject(userId: string, fileName: string | undefined): Promise<Project> {
  const [latest] = await findRecentProjects(db, 1);
  const channel =
    (latest ? await findChannel(db, latest.channelId) : undefined) ??
    (await findFirstChannel(db)) ??
    (await insertChannel(db, { id: uuidv7(), name: DEFAULT_CHANNEL_NAME, updatedBy: userId }));
  const standard = await activeStandard(db, channel.defaultStandardId);
  const row = await db.transaction(async (tx) => {
    const inserted = await insertProject(tx, {
      id: uuidv7(),
      channelId: channel.id,
      standardId: standard?.id ?? null,
      fileName: fileName ?? DEFAULT_PROJECT_NAME,
      createdBy: userId,
      updatedBy: userId,
    });
    if (standard) {
      await appendEvent(tx, {
        projectId: inserted.id,
        actorType: 'user',
        actorUserId: userId,
        action: 'standard_chosen',
        summary: `Started on topic standard "${standard.name}" (v${standard.version}), the one channel "${channel.name}" used last`,
      });
    }
    return inserted;
  });
  return toProjectDto(row);
}

/**
 * The design a new thumbnail would start from (docs/12 #4): the approved one, else the option
 * being worked on. Null when the project has no design yet.
 */
export function copySourceOf(project: Pick<ProjectRow, 'approvedOptionId' | 'selectedOptionId'>, labels: ReadonlyMap<string, string>): CopySource | null {
  const approved = project.approvedOptionId ? labels.get(project.approvedOptionId) : undefined;
  if (project.approvedOptionId && approved) return { optionId: project.approvedOptionId, optionLabel: approved, isApproved: true };
  const selected = project.selectedOptionId ? labels.get(project.selectedOptionId) : undefined;
  return project.selectedOptionId && selected ? { optionId: project.selectedOptionId, optionLabel: selected, isApproved: false } : null;
}

export async function listRecentProjects(): Promise<ProjectSummary[]> {
  const rows = await findRecentProjects(db, 12);
  const optionIds = rows.flatMap((r) => [r.approvedOptionId, r.selectedOptionId].filter((x): x is string => x !== null));
  const labels = new Map((await findOptionLabels(db, optionIds)).map((o) => [o.id, o.label]));
  return rows.map((r) => ({ id: r.id, fileName: r.fileName, updatedAt: r.updatedAt.toISOString(), copySource: copySourceOf(r, labels) }));
}

export async function updateProject(
  projectId: string,
  userId: string,
  changes: z.infer<typeof updateProjectRequestSchema>,
): Promise<Project> {
  const project = await requireProject(db, projectId);
  const { standardId: askedStandardId, channelName, channelId, templateId, ...asked } = changes;
  // A project still on its default name, or on a name taken from the old title, follows the video title (docs/08 #16).
  const followed = asked.videoTitle !== undefined && asked.fileName === undefined ? nameAfterTitleChange(project.fileName, project.videoTitle, asked.videoTitle) : project.fileName;
  const fields = followed !== project.fileName ? { ...asked, fileName: followed } : asked;
  if (askedStandardId === undefined && channelName === undefined && channelId === undefined && templateId === undefined) {
    const row = await updateProjectRow(db, projectId, { ...fields, updatedBy: userId });
    return toProjectDto(row);
  }
  const row = await db.transaction(async (tx) => {
    const channel = channelId !== undefined ? await requireChannel(tx, channelId) : channelName !== undefined ? await findOrCreateChannel(tx, channelName, userId) : null;
    const newChannel = channel && channel.id !== project.channelId ? channel : null;
    // A project with no topic yet takes the topic its new channel used last.
    const remembered = askedStandardId === undefined && newChannel && project.standardId === null ? await activeStandard(tx, newChannel.defaultStandardId) : null;
    const standardId = askedStandardId !== undefined ? askedStandardId : remembered ? remembered.id : undefined;
    const isStandardChange = standardId !== undefined && standardId !== project.standardId;
    const standard = isStandardChange && standardId ? await loadStandard(tx, standardId) : null;
    if (isStandardChange && standardId && (!standard || standard.isDeleted)) throw notFound('Standard');
    const wasApproved = isStandardChange && project.approvedAt !== null;
    // A template belongs to one topic: it must be one of the topic the project ends up on.
    const template = templateId ? await findTemplate(tx, templateId) : null;
    const topicAfter = isStandardChange ? (standardId ?? null) : project.standardId;
    if (templateId && (!template || template.status !== 'kept' || template.standardId !== topicAfter)) throw notFound('Template');
    const isTemplateChange = templateId !== undefined && templateId !== project.templateId;
    const updated = await updateProjectRow(tx, projectId, {
      ...fields,
      ...(newChannel ? { channelId: newChannel.id } : {}),
      // Another topic has other templates, so the choice goes back to the idea agent's pick.
      ...(isStandardChange ? { standardId, templateId: templateId ?? null } : isTemplateChange ? { templateId } : {}),
      // Scores on another standard no longer count, so neither does an approval made with them.
      ...(wasApproved ? { approvedAt: null, approvedBy: null, approvedOptionId: null, approvedDocumentVersion: null } : {}),
      updatedBy: userId,
    });
    // The channel remembers the topic for its next project.
    if (isStandardChange && standardId) await updateChannelRow(tx, newChannel?.id ?? project.channelId, { defaultStandardId: standardId, updatedBy: userId });
    if (newChannel) {
      // Agents and the ownership statement use the channel name, so the change is on record.
      await appendEvent(tx, {
        projectId,
        actorType: 'user',
        actorUserId: userId,
        action: 'channel_chosen',
        summary: `Set the channel to "${newChannel.name}"`,
      });
    }
    if (isTemplateChange) {
      await appendEvent(tx, {
        projectId,
        actorType: 'user',
        actorUserId: userId,
        action: 'template_chosen',
        summary: template ? `Chose design template "${template.name}" for new options` : 'Left the design template to the idea agent',
      });
    }
    if (isStandardChange) {
      // The pictures scored for the old topic go; the research agent scores the new topic's.
      await softDeleteBenchmarks(tx, projectId);
      await appendEvent(tx, {
        projectId,
        actorType: 'user',
        actorUserId: userId,
        action: 'standard_chosen',
        summary: `${standard ? `Chose topic standard "${standard.name}" (v${standard.version})${remembered ? `, the one channel "${newChannel?.name ?? ''}" used last` : ''}` : 'Removed the topic standard (scored on rubric v1)'}${wasApproved ? '; approval cleared, score again' : ''}`,
      });
    }
    return updated;
  });
  return toProjectDto(row);
}

/** Takes the project out of the recent list. Originals, files and history rows are kept. */
export async function removeProject(projectId: string, userId: string): Promise<void> {
  const project = await requireProject(db, projectId);
  await db.transaction(async (tx) => {
    await softDeleteProject(tx, projectId, userId);
    await appendEvent(tx, {
      projectId,
      actorType: 'user',
      actorUserId: userId,
      action: 'project_removed',
      summary: `Removed the project "${project.fileName}" (photos, files and history kept)`,
    });
  });
}

export async function listSourceImages(dbx: DbOrTx, projectId: string): Promise<SourceImage[]> {
  const rows = await findSourceImagesWithFiles(dbx, projectId);
  return rows.map(({ image, file }) => ({
    id: image.id,
    projectId: image.projectId,
    layerKind: image.layerKind,
    originalFileName: image.originalFileName,
    fileId: image.fileId,
    sha256: file.sha256,
    byteSize: file.byteSize,
    width: file.width ?? 0,
    height: file.height ?? 0,
    cutoutFileId: image.cutoutFileId,
    maskFileId: image.maskFileId,
    cutoutMethod: image.cutoutMethod,
    uploadedAt: image.createdAt.toISOString(),
    originNote: image.originNote,
    copiedFromProjectId: image.copiedFromProjectId,
    channelAssetId: image.channelAssetId,
  }));
}

export async function listBenchmarks(dbx: DbOrTx, projectId: string): Promise<Benchmark[]> {
  const rows = await findBenchmarks(dbx, projectId);
  return rows.map((b) => ({
    id: b.id,
    source: b.source,
    label: b.label,
    thumbnailFileId: b.thumbnailFileId,
    metricKind: b.metricKind,
    metricValueBp: b.metricValueBp,
    scoreTotal: b.scoreTotal,
    rubricVersion: b.rubricVersion,
    criteria: b.criteria,
    standardVersionId: b.standardVersionId,
    standardReferenceId: b.standardReferenceId,
    ideaReferenceId: b.ideaReferenceId,
    youtubeVideoId: b.youtubeVideoId,
    channelTitle: b.channelTitle,
    viewCount: b.viewCount,
    isSimulated: b.isSimulated,
  }));
}

export function toIdeaReference(row: Awaited<ReturnType<typeof findIdeaReferences>>[number]): IdeaReference {
  return {
    id: row.id,
    fileId: row.fileId,
    learnNote: row.learnNote,
    youtubeVideoId: row.youtubeVideoId,
    title: row.title,
    channelTitle: row.channelTitle,
    idea: row.idea ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listIdeaReferences(dbx: DbOrTx, projectId: string): Promise<IdeaReference[]> {
  const rows = await findIdeaReferences(dbx, projectId);
  return rows.map(toIdeaReference);
}

export async function listUsers(dbx: DbOrTx): Promise<User[]> {
  const rows = await findUsers(dbx);
  return rows.map((u) => ({ id: u.id, name: u.name, initials: u.initials }));
}

export async function getProjectBundle(projectId: string, userId: string): Promise<ProjectBundle> {
  const project = await requireProject(db, projectId);
  const [channel, users, sourceImages, benchmarks, ideaReferences, options, standard] = await Promise.all([
    findChannel(db, project.channelId),
    listUsers(db),
    listSourceImages(db, projectId),
    listBenchmarks(db, projectId),
    listIdeaReferences(db, projectId),
    findOptions(db, projectId),
    project.standardId ? loadStandard(db, project.standardId) : Promise.resolve(null),
  ]);
  if (!channel) throw notFound('Channel');
  const me = users.find((u) => u.id === userId);
  if (!me) throw notFound('User');
  // Every option stays stored; the screens list the newest ones and the one being worked on.
  const shown = visibleOptions(options, [project.selectedOptionId, project.approvedOptionId]);
  return {
    project: toProjectDto(project),
    channel: toChannelDto(channel),
    me,
    users,
    sourceImages,
    standard,
    benchmarks,
    ideaReferences,
    options: shown.map(toOptionDto),
    olderOptionCount: options.length - shown.length,
    limits: { maxImageBytes: env.MAX_IMAGE_BYTES, maxImagesPerZone: env.MAX_IMAGES_PER_ZONE },
  };
}
