import {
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
import { AppError, notFound } from '../../lib/app-error.js';
import { softDeleteBenchmarks } from '../agents/agents.queries.js';
import { appendEvent } from '../history/history.service.js';
import { loadStandard } from '../standards/standards.service.js';
import {
  findBenchmarks,
  findChannel,
  findFirstChannel,
  findIdeaReferences,
  findOptions,
  findProject,
  findRecentProjects,
  findSourceImagesWithFiles,
  findUsers,
  insertProject,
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

export async function createProject(userId: string, fileName: string | undefined): Promise<Project> {
  const channel = await findFirstChannel(db);
  if (!channel) throw new AppError('CONFLICT', 'No channel set up yet. Run the seed first.');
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
  const { standardId, ...fields } = changes;
  if (standardId === undefined || standardId === project.standardId) {
    const row = await updateProjectRow(db, projectId, { ...fields, updatedBy: userId });
    return toProjectDto(row);
  }
  const standard = standardId ? await loadStandard(db, standardId) : null;
  if (standardId && (!standard || standard.isDeleted)) throw notFound('Standard');
  const row = await db.transaction(async (tx) => {
    const wasApproved = project.approvedAt !== null;
    const updated = await updateProjectRow(tx, projectId, {
      ...fields,
      standardId,
      // Scores on another standard no longer count, so neither does an approval made with them.
      ...(wasApproved ? { approvedAt: null, approvedBy: null, approvedOptionId: null, approvedDocumentVersion: null } : {}),
      updatedBy: userId,
    });
    // The pictures scored for the old topic go; the research agent scores the new topic's.
    await softDeleteBenchmarks(tx, projectId);
    await appendEvent(tx, {
      projectId,
      actorType: 'user',
      actorUserId: userId,
      action: 'standard_chosen',
      summary: `${standard ? `Chose topic standard "${standard.name}" (v${standard.version})` : 'Removed the topic standard (scored on rubric v1)'}${wasApproved ? '; approval cleared, score again' : ''}`,
    });
    return updated;
  });
  return toProjectDto(row);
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
    youtubeVideoId: b.youtubeVideoId,
    channelTitle: b.channelTitle,
    viewCount: b.viewCount,
    isSimulated: b.isSimulated,
  }));
}

export async function listIdeaReferences(dbx: DbOrTx, projectId: string): Promise<IdeaReference[]> {
  const rows = await findIdeaReferences(dbx, projectId);
  return rows.map((r) => ({ id: r.id, fileId: r.fileId, learnNote: r.learnNote, createdAt: r.createdAt.toISOString() }));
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
  return {
    project: toProjectDto(project),
    channel: toChannelDto(channel),
    me,
    users,
    sourceImages,
    standard,
    benchmarks,
    ideaReferences,
    options: options.map(toOptionDto),
    limits: { maxImageBytes: env.MAX_IMAGE_BYTES, maxImagesPerZone: env.MAX_IMAGES_PER_ZONE },
  };
}
