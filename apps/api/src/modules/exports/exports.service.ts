import {
  uuidv7,
  type AgentRun,
  type ChannelUpload,
  type Export,
  type HumanWork,
} from '@thumbdesk/shared';
import type { z } from 'zod';
import type { createExportRequestSchema } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { storage } from '../../deps.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { startAgentRun, startExportTeam } from '../agents/agents.service.js';
import { findTeamRun } from '../agents/agents.queries.js';
import { requireOption } from '../design/design.service.js';
import { findFile } from '../files/files.queries.js';
import { countHumanWork, listProjectEvents, toEventDto } from '../history/history.service.js';
import { listSourceImages, requireProject } from '../projects/projects.service.js';
import { findExport, findLatestChannelUpload, findLatestExport, insertExport, updateExport, type ExportRow } from './exports.queries.js';

async function toDto(row: ExportRow): Promise<Export> {
  let status = row.status;
  let errorMessage = row.errorMessage;
  if (status === 'pending' && row.teamRunId) {
    const team = await findTeamRun(db, row.teamRunId);
    if (team?.status === 'failed') {
      status = 'failed';
      errorMessage = team.errorMessage;
    }
  }
  const zip = row.zipFileId ? await findFile(db, row.zipFileId) : undefined;
  return {
    id: row.id,
    projectId: row.projectId,
    optionId: row.optionId,
    status,
    psdOptions: row.psdOptions,
    selectedFiles: row.selectedFiles,
    manifest: row.manifest ?? null,
    zipFileName: row.zipFileName,
    zipBytes: zip?.byteSize ?? null,
    errorMessage,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Starts an export. Refused with PROJECT_NOT_APPROVED unless the project is approved and the
 * approved option has not changed since (docs/04-psd-export.md section 7, item 11).
 */
export async function createExport(projectId: string, body: z.infer<typeof createExportRequestSchema>, userId: string) {
  const project = await requireProject(db, projectId);
  if (!project.approvedAt || !project.approvedOptionId) {
    throw new AppError('PROJECT_NOT_APPROVED', 'Thiết kế chưa được duyệt. Duyệt ở bước Evaluate (cần từ 75 điểm).');
  }
  const option = await requireOption(db, project.approvedOptionId);
  if (option.documentVersion !== project.approvedDocumentVersion) {
    throw new AppError('PROJECT_NOT_APPROVED', 'Thiết kế đã đổi sau khi duyệt. Chấm và duyệt lại.');
  }
  const composite = await findFile(db, body.compositeFileId);
  if (!composite || composite.mimeType !== 'image/png') throw new AppError('VALIDATION_FAILED', 'compositeFileId must be an uploaded PNG');
  if (body.selectedFiles.includes('psd')) {
    const psd = body.psdFileId ? await findFile(db, body.psdFileId) : undefined;
    if (!psd || psd.mimeType !== 'image/vnd.adobe.photoshop') throw new AppError('VALIDATION_FAILED', 'psdFileId must be an uploaded PSD');
  }
  const row = await insertExport(db, {
    id: uuidv7(),
    projectId,
    optionId: option.id,
    psdOptions: body.psdOptions,
    selectedFiles: body.selectedFiles,
    compositeFileId: body.compositeFileId,
    psdFileId: body.selectedFiles.includes('psd') ? (body.psdFileId ?? null) : null,
    status: 'pending',
    updatedBy: userId,
  });
  const team = await startExportTeam(projectId, option.id, row.id, userId);
  const updated = await updateExport(db, row.id, { teamRunId: team.id, updatedBy: userId });
  return { export: await toDto(updated), teamRun: team };
}

export async function getExport(id: string): Promise<Export> {
  const row = await findExport(db, id);
  if (!row) throw notFound('Export');
  return toDto(row);
}

export async function getLatestExport(projectId: string): Promise<{ export: Export | null; upload: ChannelUpload | null }> {
  await requireProject(db, projectId);
  const row = await findLatestExport(db, projectId);
  if (!row) return { export: null, upload: null };
  const upload = await findLatestChannelUpload(db, row.id);
  return {
    export: await toDto(row),
    upload: upload
      ? {
          id: upload.id,
          exportId: upload.exportId,
          youtubeVideoId: upload.youtubeVideoId,
          status: upload.status,
          isSimulated: upload.isSimulated,
          errorMessage: upload.errorMessage,
          createdAt: upload.createdAt.toISOString(),
        }
      : null,
  };
}

export async function openDownload(id: string) {
  const row = await findExport(db, id);
  if (!row || row.status !== 'active' || !row.zipFileId) throw notFound('Export file');
  const file = await findFile(db, row.zipFileId);
  if (!file) throw notFound('Export file');
  return { fileName: row.zipFileName ?? 'thumbnail.zip', byteSize: file.byteSize, stream: storage.stream(file.storageKey) };
}

export async function startChannelUpload(exportId: string, userId: string): Promise<AgentRun> {
  const row = await findExport(db, exportId);
  if (!row) throw notFound('Export');
  return startAgentRun({ projectId: row.projectId, agentId: 'upload', input: { exportId }, userId });
}

export async function getHumanWork(projectId: string): Promise<HumanWork> {
  await requireProject(db, projectId);
  const [events, images] = await Promise.all([listProjectEvents(db, projectId), listSourceImages(db, projectId)]);
  return countHumanWork(events, images.length);
}

export async function getProjectHistory(projectId: string) {
  await requireProject(db, projectId);
  return (await listProjectEvents(db, projectId)).map(toEventDto);
}
