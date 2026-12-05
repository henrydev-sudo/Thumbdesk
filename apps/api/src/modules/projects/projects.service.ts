import {
  isSameChannelName,
  visibleOptions,
  uuidv7,
  type Benchmark,
  type Channel,
  type DesignOption,
  type IdeaReference,
  type Project,
  type ProjectBundle,
  type ProjectSummary,
  type SourceImage,
  type User,
} from '@thumbdesk/shared';
import type { z } from 'zod';
import type { updateProjectRequestSchema } from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { env } from '../../env.js';
import { notFound } from '../../lib/app-error.js';
import { softDeleteBenchmarks } from '../agents/agents.queries.js';
import { appendEvent } from '../history/history.service.js';
import { loadStandard } from '../standards/standards.service.js';
import {
  findBenchmarks,
  findChannel,
  findChannelIdsInUse,
  findChannels,
  findFirstChannel,
  findIdeaReferences,
  findOptions,
  findProject,
  findRecentProjects,
  findSourceImagesWithFiles,
  findUsers,
  insertChannel,
  insertProject,
  softDeleteProject,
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
    brief: row.brief ?? null,
    selectedOptionId: row.selectedOptionId,
    approvedAt: iso(row.approvedAt),
    approvedBy: row.approvedBy,
    approvedOptionId: row.approvedOptionId,
    approvedDocumentVersion: row.approvedDocumentVersion,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toChannelDto(row: ChannelRow): Channel {
  return { id: row.id, name: row.name, youtubeChannelId: row.youtubeChannelId, styleNotes: row.styleNotes };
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

/** Channels the user's projects are on, by name, to pick from on the Resources screen. */
export async function listChannelsInUse(): Promise<Channel[]> {
  const [all, inUse] = await Promise.all([findChannels(db), findChannelIdsInUse(db)]);
  return all
    .filter((c) => inUse.includes(c.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(toChannelDto);
}

/** A new project continues on the channel of the project worked on last; the user can change it. */
export async function createProject(userId: string, fileName: string | undefined): Promise<Project> {
  const [latest] = await findRecentProjects(db, 1);
  const channel =
    (latest ? await findChannel(db, latest.channelId) : undefined) ??
    (await findFirstChannel(db)) ??
    (await insertChannel(db, { id: uuidv7(), name: DEFAULT_CHANNEL_NAME, updatedBy: userId }));
  const row = await insertProject(db, {
    id: uuidv7(),
    channelId: channel.id,
    fileName: fileName ?? 'New thumbnail',
    createdBy: userId,
    updatedBy: userId,
  });
  return toProjectDto(row);
}

export async function listRecentProjects(): Promise<ProjectSummary[]> {
  const rows = await findRecentProjects(db, 12);
  return rows.map((r) => ({ id: r.id, fileName: r.fileName, updatedAt: r.updatedAt.toISOString() }));
}

export async function updateProject(
  projectId: string,
  userId: string,
  changes: z.infer<typeof updateProjectRequestSchema>,
): Promise<Project> {
  const project = await requireProject(db, projectId);
  const { standardId, channelName, ...fields } = changes;
  const isStandardChange = standardId !== undefined && standardId !== project.standardId;
  if (!isStandardChange && channelName === undefined) {
    const row = await updateProjectRow(db, projectId, { ...fields, updatedBy: userId });
    return toProjectDto(row);
  }
  const standard = isStandardChange && standardId ? await loadStandard(db, standardId) : null;
  if (isStandardChange && standardId && (!standard || standard.isDeleted)) throw notFound('Standard');
  const row = await db.transaction(async (tx) => {
    const channel = channelName === undefined ? null : await findOrCreateChannel(tx, channelName, userId);
    const newChannel = channel && channel.id !== project.channelId ? channel : null;
    const wasApproved = isStandardChange && project.approvedAt !== null;
    const updated = await updateProjectRow(tx, projectId, {
      ...fields,
      ...(newChannel ? { channelId: newChannel.id } : {}),
      ...(isStandardChange ? { standardId } : {}),
      // Scores on another standard no longer count, so neither does an approval made with them.
      ...(wasApproved ? { approvedAt: null, approvedBy: null, approvedOptionId: null, approvedDocumentVersion: null } : {}),
      updatedBy: userId,
    });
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
    if (isStandardChange) {
      // The pictures scored for the old topic go; the research agent scores the new topic's.
      await softDeleteBenchmarks(tx, projectId);
      await appendEvent(tx, {
        projectId,
        actorType: 'user',
        actorUserId: userId,
        action: 'standard_chosen',
        summary: `${standard ? `Chose topic standard "${standard.name}" (v${standard.version})` : 'Removed the topic standard (scored on rubric v1)'}${wasApproved ? '; approval cleared, score again' : ''}`,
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
