import { buildRubric, MAX_ANALYSIS_PICTURES, MAX_TEMPLATES_PER_STANDARD, uuidv7, type StandardAnalysis, type StandardTemplate } from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { storage } from '../../deps.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { AgentFailure } from '../agents/agent-types.js';
import { resolveAgent, usesOwnKeys } from '../agents/registry.js';
import { runScope } from '../agents/run-scope.js';
import { analyzeStandardThumbnails, type AnalysisPicture } from '../agents/research/analyze-standard.js';
import { holdFor, recordAnalysisCost, settle } from '../credits/credits.service.js';
import { takeRunUsage } from '../agents/usage-meter.js';
import { readFileBytes } from '../files/files.service.js';
import {
  countTemplates,
  findProposedTemplates,
  findReferences,
  findStandard,
  findStandardForUpdate,
  findTemplateForUpdate,
  findTemplates,
  findVersion,
  insertTemplate,
  insertVersion,
  updateStandardRow,
  updateTemplateRow,
  type StandardReferenceRow,
} from '../standards/standards.queries.js';
import { requireActiveStandard, requireLatestVersion, sameCriteria, toTemplateDtos } from '../standards/standards.service.js';
import {
  failInterruptedAnalyses,
  findAnalysis,
  findAnalysisForUpdate,
  findLatestAnalysis,
  findRunningAnalysis,
  insertAnalysis,
  updateAnalysis,
  type StandardAnalysisRow,
} from './standard-analyses.queries.js';

type Decision = 'kept' | 'discarded';

const SIMULATED_NOTE = 'Research agent đang chạy giả lập nên chưa đọc được ảnh. Bạn bật AI thật rồi chạy lại.';

async function toDto(dbx: DbOrTx, row: StandardAnalysisRow): Promise<StandardAnalysis> {
  const [version, proposed] = await Promise.all([findVersion(dbx, row.basedOnVersionId), findProposedTemplates(dbx, row.standardId)]);
  return {
    id: row.id,
    standardId: row.standardId,
    status: row.status,
    isSimulated: row.isSimulated,
    referenceIds: row.referenceIds,
    basedOnVersion: version?.version ?? 1,
    summary: row.summary,
    // Proposals stored before criteria were flexible hold no name or fix agent: the ready-made ones are used.
    criteria: row.criteria ? buildRubric(row.criteria).map((c, i) => ({ ...c, reason: row.criteria?.[i]?.reason ?? '' })) : null,
    removedCriteria: row.removedCriteria ?? [],
    criteriaDecision: row.criteriaDecision,
    proposedTemplates: await toTemplateDtos(dbx, proposed),
    errorMessage: row.errorMessage,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

/** The pictures with the best known results first: CTR, then views, then the newest. */
export function pickPictures(references: StandardReferenceRow[]): StandardReferenceRow[] {
  return [...references]
    .sort((a, b) => (b.ctrBp ?? -1) - (a.ctrBp ?? -1) || (b.viewCount ?? -1) - (a.viewCount ?? -1) || b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, MAX_ANALYSIS_PICTURES);
}

/** The topic's latest analysis, or null when the research agent never read its thumbnails. */
export async function getLatestAnalysis(standardId: string): Promise<StandardAnalysis | null> {
  // Another organisation's topic is "not found", not "never analysed".
  if (!(await findStandard(db, standardId))) throw notFound('Standard');
  const row = await findLatestAnalysis(db, standardId);
  return row ? toDto(db, row) : null;
}

/**
 * Starts the research agent on the topic's standard thumbnails. The model works in the
 * background; the page polls the analysis until it is done or failed.
 */
export async function startAnalysis(standardId: string, userId: string): Promise<StandardAnalysis> {
  const row = await db.transaction(async (tx) => {
    // The lock makes two clicks at once start one analysis.
    const standard = await findStandardForUpdate(tx, standardId);
    if (!standard || standard.deletedAt) throw notFound('Standard');
    if (await findRunningAnalysis(tx, standardId)) throw new AppError('AGENT_BUSY', 'Research agent đang phân tích chủ đề này. Bạn chờ nó xong.');
    const references = pickPictures(await findReferences(tx, standardId));
    if (references.length === 0) throw new AppError('VALIDATION_FAILED', 'Chủ đề chưa có thumbnail chuẩn nào. Bạn thêm ít nhất một ảnh rồi chạy lại.');
    const version = await requireLatestVersion(tx, standardId);
    const inserted = await insertAnalysis(tx, {
      id: uuidv7(),
      standardId,
      basedOnVersionId: version.id,
      referenceIds: references.map((r) => r.id),
      isSimulated: !resolveAgent('research').isReal,
      updatedBy: userId,
    });
    // Without credits the analysis is never created (docs/09 section 4.3). Simulated ones are free.
    if (!inserted.isSimulated) await holdFor(tx, { standardAnalysisId: inserted.id }, 'standard_analysis', userId);
    return inserted;
  });
  void runAnalysis(row.id).catch((error: unknown) => console.error(`standard analysis ${row.id} crashed`, error));
  return toDto(db, row);
}

/** The usage meter's key for an analysis: apart from agent run ids. */
function usageKey(analysisId: string): string {
  return `analysis:${analysisId}`;
}

async function runAnalysis(analysisId: string): Promise<void> {
  try {
    const row = await findAnalysis(db, analysisId);
    if (!row) return;
    if (row.isSimulated) {
      await updateAnalysis(db, analysisId, { status: 'done', summary: SIMULATED_NOTE, finishedAt: new Date(), updatedBy: 'system' });
      return;
    }
    const standard = await requireActiveStandard(db, row.standardId);
    const [version, references, kept, proposed] = await Promise.all([
      findVersion(db, row.basedOnVersionId),
      findReferences(db, row.standardId),
      findTemplates(db, row.standardId),
      findProposedTemplates(db, row.standardId),
    ]);
    if (!version) throw new AgentFailure('Không tìm thấy phiên bản tiêu chí của chủ đề. Bạn chạy lại.');
    const pictures: AnalysisPicture[] = [];
    for (const id of row.referenceIds) {
      const reference = references.find((r) => r.id === id);
      if (!reference) continue;
      const file = await readFileBytes(db, storage, reference.fileId);
      const mediaType = file.row.mimeType === 'image/jpeg' || file.row.mimeType === 'image/webp' ? file.row.mimeType : 'image/png';
      pictures.push({ referenceId: reference.id, label: reference.label, channelTitle: reference.channelTitle, viewCount: reference.viewCount, ctrBp: reference.ctrBp, mediaType, data: file.data });
    }
    if (pictures.length === 0) throw new AgentFailure('Các thumbnail chuẩn đã bị gỡ trong lúc agent chuẩn bị. Bạn thêm ảnh rồi chạy lại.');
    // In the Research agent's scope, so its settings from the Agents page apply.
    // The run id tags its model requests, so the tokens are counted for this analysis.
    const proposal = await runScope.run({ agentId: 'research', runId: usageKey(analysisId) }, () =>
      analyzeStandardThumbnails({
        topic: { name: standard.name, description: standard.description },
        criteria: buildRubric(version.criteria),
        pictures,
        takenTemplateNames: [...kept, ...proposed].map((t) => t.name),
      }),
    );
    await db.transaction(async (tx) => {
      for (const t of proposal.templates) {
        await insertTemplate(tx, {
          id: uuidv7(),
          standardId: row.standardId,
          name: t.name,
          note: t.note,
          layout: t.layout,
          guide: t.guide,
          origin: 'agent',
          status: 'proposed',
          analysisId,
          sourceReferenceId: t.referenceId,
          updatedBy: 'system',
        });
      }
      const chargedMc = await settle(tx, { standardAnalysisId: analysisId }, true);
      await recordAnalysisCost(tx, analysisId, takeRunUsage(usageKey(analysisId)), chargedMc, usesOwnKeys('research'));
      await updateAnalysis(tx, analysisId, { status: 'done', summary: proposal.summary, criteria: proposal.criteria, removedCriteria: proposal.removedCriteria, finishedAt: new Date(), updatedBy: 'system' });
    });
  } catch (error) {
    if (!(error instanceof AgentFailure)) console.error(`standard analysis ${analysisId} failed`, error);
    const message = error instanceof AgentFailure ? error.message : 'Research agent gặp lỗi không mong muốn. Bạn thử chạy lại.';
    await db.transaction(async (tx) => {
      await settle(tx, { standardAnalysisId: analysisId }, false);
      await recordAnalysisCost(tx, analysisId, takeRunUsage(usageKey(analysisId)), null, usesOwnKeys('research'));
      await updateAnalysis(tx, analysisId, { status: 'failed', errorMessage: message, finishedAt: new Date(), updatedBy: 'system' });
    });
  }
}

/**
 * The user keeps or discards the proposed criteria. Keeping saves them as a new version that
 * points at the analysis, so the version stays "proposed by the agent, approved by the user".
 */
export async function decideCriteria(analysisId: string, decision: Decision, userId: string): Promise<StandardAnalysis> {
  const standardId = await db.transaction(async (tx) => {
    const row = await findAnalysisForUpdate(tx, analysisId);
    if (!row) throw notFound('Analysis');
    if (row.status !== 'done' || !row.criteria) throw new AppError('VALIDATION_FAILED', 'Lần phân tích này không có đề xuất tiêu chí.');
    if (row.criteriaDecision) throw new AppError('PROPOSAL_ALREADY_DECIDED', 'Đề xuất tiêu chí này đã được quyết định rồi.');
    await requireActiveStandard(tx, row.standardId);
    if (decision === 'kept') {
      // The whole proposed list becomes the version: criteria it leaves out are dropped, new ones are added.
      const criteria = buildRubric(row.criteria);
      const latest = await requireLatestVersion(tx, row.standardId);
      if (!sameCriteria(latest.criteria, criteria)) {
        await insertVersion(tx, { id: uuidv7(), standardId: row.standardId, version: latest.version + 1, criteria, analysisId, updatedBy: userId });
        await updateStandardRow(tx, row.standardId, { updatedBy: userId });
      }
    }
    await updateAnalysis(tx, analysisId, { criteriaDecision: decision, criteriaDecidedBy: userId, criteriaDecidedAt: new Date(), updatedBy: userId });
    return row.standardId;
  });
  const latest = await getLatestAnalysis(standardId);
  if (!latest) throw notFound('Analysis');
  return latest;
}

/** The user keeps or discards one proposed template. Only kept templates are used for designs. */
export async function decideTemplate(templateId: string, decision: Decision, userId: string): Promise<StandardTemplate> {
  const row = await db.transaction(async (tx) => {
    const template = await findTemplateForUpdate(tx, templateId);
    if (!template) throw notFound('Template');
    if (template.status !== 'proposed') throw new AppError('PROPOSAL_ALREADY_DECIDED', 'Mẫu này đã được quyết định rồi.');
    await requireActiveStandard(tx, template.standardId);
    if (decision === 'kept' && (await countTemplates(tx, template.standardId)) >= MAX_TEMPLATES_PER_STANDARD) {
      throw new AppError('ZONE_FULL', `Chủ đề này đã đủ ${MAX_TEMPLATES_PER_STANDARD} mẫu thiết kế. Bạn xoá bớt mẫu không dùng.`);
    }
    const updated = await updateTemplateRow(tx, templateId, { status: decision, decidedBy: userId, decidedAt: new Date(), updatedBy: userId });
    if (!updated) throw notFound('Template');
    if (decision === 'kept') await updateStandardRow(tx, template.standardId, { updatedBy: userId });
    return updated;
  });
  const [dto] = await toTemplateDtos(db, [row]);
  if (!dto) throw notFound('Template');
  return dto;
}

export async function recoverInterruptedAnalyses(): Promise<void> {
  await failInterruptedAnalyses(db, 'Máy chủ khởi động lại khi Research agent đang phân tích. Bạn chạy lại.');
}
