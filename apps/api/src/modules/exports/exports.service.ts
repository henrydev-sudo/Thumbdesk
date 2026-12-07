import { CANVAS_HEIGHT, CANVAS_WIDTH, uuidv7, YOUTUBE_IMAGE_SIZES, type Export, type HumanWork } from '@thumbdesk/shared';
import type { z } from 'zod';
import type { createExportRequestSchema } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { storage } from '../../deps.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { startExportTeam } from '../agents/agents.service.js';
import { findTeamRun } from '../agents/agents.queries.js';
import { requireOption } from '../design/design.service.js';
import { findLatestFullEvaluationForVersion, isSimulatedEvaluation } from '../evaluations/evaluations.queries.js';
import { SIMULATED_SCORE_MESSAGE } from '../evaluations/evaluations.service.js';
import { findFile } from '../files/files.queries.js';
import { countHumanWork, listProjectEvents, toEventDto } from '../history/history.service.js';
import { listSourceImages, requireProject } from '../projects/projects.service.js';
import { pngProblem, psdProblem } from './artefact-checks.js';
import { findExport, findLatestExport, insertExport, updateExport, type ExportRow } from './exports.queries.js';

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
    youtubeOptions: row.youtubeOptions,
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
  // The records print the latest score of the approved version; a simulated one is never printed as real.
  const evaluation = await findLatestFullEvaluationForVersion(db, option.id, option.documentVersion);
  if (evaluation && (await isSimulatedEvaluation(db, evaluation.id))) throw new AppError('SCORE_SIMULATED', SIMULATED_SCORE_MESSAGE);
  const composite = await findFile(db, body.compositeFileId);
  if (!composite || composite.mimeType !== 'image/png') throw new AppError('VALIDATION_FAILED', 'compositeFileId must be an uploaded PNG');
  // The browser made these files; nothing goes into the zip before they are read back and checked.
  const compositeProblem = await pngProblem(await storage.get(composite.storageKey), CANVAS_WIDTH, CANVAS_HEIGHT);
  if (compositeProblem) throw new AppError('VALIDATION_FAILED', compositeProblem);
  const needsHd = body.selectedFiles.includes('youtube') && body.youtubeOptions.sizes.includes('1920x1080');
  if (needsHd) {
    const hd = body.hdCompositeFileId ? await findFile(db, body.hdCompositeFileId) : undefined;
    if (!hd || hd.mimeType !== 'image/png') throw new AppError('VALIDATION_FAILED', 'hdCompositeFileId must be an uploaded PNG when 1920x1080 is chosen');
    const size = YOUTUBE_IMAGE_SIZES['1920x1080'];
    const hdProblem = await pngProblem(await storage.get(hd.storageKey), size.width, size.height);
    if (hdProblem) throw new AppError('VALIDATION_FAILED', hdProblem);
  }
  if (body.selectedFiles.includes('psd')) {
    const psd = body.psdFileId ? await findFile(db, body.psdFileId) : undefined;
    if (!psd || psd.mimeType !== 'image/vnd.adobe.photoshop') throw new AppError('VALIDATION_FAILED', 'psdFileId must be an uploaded PSD');
    const filePsdProblem = psdProblem(await storage.get(psd.storageKey), CANVAS_WIDTH, CANVAS_HEIGHT);
    if (filePsdProblem) throw new AppError('VALIDATION_FAILED', filePsdProblem);
  }
  const row = await insertExport(db, {
    id: uuidv7(),
    projectId,
    optionId: option.id,
    psdOptions: body.psdOptions,
    youtubeOptions: body.youtubeOptions,
    selectedFiles: body.selectedFiles,
    compositeFileId: body.compositeFileId,
    hdCompositeFileId: needsHd ? (body.hdCompositeFileId ?? null) : null,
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

export async function getLatestExport(projectId: string): Promise<Export | null> {
  await requireProject(db, projectId);
  const row = await findLatestExport(db, projectId);
  return row ? toDto(row) : null;
}

export async function openDownload(id: string) {
  const row = await findExport(db, id);
  if (!row || row.status !== 'active' || !row.zipFileId) throw notFound('Export file');
  const file = await findFile(db, row.zipFileId);
  if (!file) throw notFound('Export file');
  return { fileName: row.zipFileName ?? 'thumbnail.zip', byteSize: file.byteSize, stream: storage.stream(file.storageKey) };
}

/** One image for YouTube from a finished export; only paths the export staged are served. */
export async function openYoutubeImage(id: string, name: string) {
  const row = await findExport(db, id);
  const entry = row?.status === 'active' ? row.contents.find((c) => c.path === name) : undefined;
  if (!entry) throw notFound('Image');
  const file = await findFile(db, entry.fileId);
  if (!file) throw notFound('Image');
  return { fileName: name, mimeType: file.mimeType, byteSize: file.byteSize, stream: storage.stream(file.storageKey) };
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
