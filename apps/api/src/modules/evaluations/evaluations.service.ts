import { APPROVAL_THRESHOLD, type AgentRun, type Evaluation, type Project } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { startAgentRun } from '../agents/agents.service.js';
import { requireOption } from '../design/design.service.js';
import { findOptions, findProject, updateProjectRow } from '../projects/projects.queries.js';
import { resolveProjectRubric } from '../standards/standards.service.js';
import { requireProject, toProjectDto } from '../projects/projects.service.js';
import { appendEvent } from '../history/history.service.js';
import { findLatestEvaluation, findLatestEvaluationForVersion, findSimulatedEvaluationIds, isSimulatedEvaluation, type EvaluationRow } from './evaluations.queries.js';

/** Said wherever a simulated score is refused: what is wrong and who can fix it, without setting names. */
export const SIMULATED_SCORE_MESSAGE =
  'Điểm này là điểm giả lập, chưa phải điểm do Critic agent thật chấm. Cần điểm thật mới duyệt được. Bạn nhờ người cài ThumbDesk bật Critic agent thật rồi chấm lại.';

export function toEvaluationDto(row: EvaluationRow, isSimulated: boolean): Evaluation {
  return {
    id: row.id,
    optionId: row.optionId,
    documentVersion: row.documentVersion,
    rubricVersion: row.rubricVersion,
    standardVersionId: row.standardVersionId,
    criteria: row.criteria,
    total: row.total,
    isSimulated,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Scoring is a Critic agent run; poll the run, then read the latest evaluation. */
export async function startEvaluation(optionId: string, userId: string): Promise<AgentRun> {
  const option = await requireOption(db, optionId);
  return startAgentRun({ projectId: option.projectId, agentId: 'critic', optionId, input: { mode: 'score' }, userId });
}

/** The project's current standard version; null for the built-in rubric v1. */
async function currentStandardVersionId(standardId: string | null): Promise<string | null> {
  return (await resolveProjectRubric(db, standardId)).standardVersionId;
}

/**
 * A score counts for the design as it is now and the topic standard as it is now. Editing the
 * design, choosing another standard or saving new criteria makes it out of date.
 */
function isCurrentScore(row: EvaluationRow | undefined, documentVersion: number, standardVersionId: string | null): boolean {
  return Boolean(row && row.documentVersion === documentVersion && (row.standardVersionId ?? null) === standardVersionId);
}

export async function getLatestEvaluation(optionId: string): Promise<{ evaluation: Evaluation | null; isCurrent: boolean }> {
  const option = await requireOption(db, optionId);
  const project = await findProject(db, option.projectId);
  const versionId = await currentStandardVersionId(project?.standardId ?? null);
  const row = await findLatestEvaluation(db, optionId);
  const evaluation = row ? toEvaluationDto(row, await isSimulatedEvaluation(db, row.id)) : null;
  return { evaluation, isCurrent: isCurrentScore(row, option.documentVersion, versionId) };
}

export async function listProjectEvaluations(projectId: string): Promise<Array<{ optionId: string; evaluation: Evaluation | null; isCurrent: boolean }>> {
  const project = await requireProject(db, projectId);
  const versionId = await currentStandardVersionId(project.standardId);
  const options = await findOptions(db, projectId);
  const rows = await Promise.all(options.map((o) => findLatestEvaluation(db, o.id)));
  const simulated = await findSimulatedEvaluationIds(db, rows.flatMap((r) => (r ? [r.id] : [])));
  return options.map((o, i) => {
    const row = rows[i];
    return { optionId: o.id, evaluation: row ? toEvaluationDto(row, simulated.has(row.id)) : null, isCurrent: isCurrentScore(row, o.documentVersion, versionId) };
  });
}

/**
 * The approval gate (CLAUDE.md trust rule 5), enforced here and not only in the UI:
 * the selected option must have a score for its current version, on the project's current
 * topic standard, of at least 75, made by the real critic. A simulated score is refused
 * whatever its total: its numbers do not come from looking at the design.
 */
export async function approveProject(projectId: string, userId: string): Promise<Project> {
  const project = await requireProject(db, projectId);
  if (!project.selectedOptionId) throw new AppError('VALIDATION_FAILED', 'Chọn một phương án trước khi duyệt.');
  const option = await requireOption(db, project.selectedOptionId);
  const evaluation = await findLatestEvaluationForVersion(db, option.id, option.documentVersion);
  if (!evaluation) throw new AppError('EVALUATION_MISSING', 'Bản hiện tại chưa được chấm điểm. Chấm lại rồi duyệt.');
  if ((evaluation.standardVersionId ?? null) !== (await currentStandardVersionId(project.standardId))) {
    throw new AppError('EVALUATION_MISSING', 'Điểm này chấm theo bộ tiêu chuẩn cũ. Chấm lại theo chủ đề hiện tại rồi duyệt.');
  }
  if (await isSimulatedEvaluation(db, evaluation.id)) throw new AppError('SCORE_SIMULATED', SIMULATED_SCORE_MESSAGE);
  if (evaluation.total < APPROVAL_THRESHOLD) {
    throw new AppError('SCORE_BELOW_THRESHOLD', `Điểm ${evaluation.total} dưới ngưỡng ${APPROVAL_THRESHOLD}. Sửa thiết kế rồi chấm lại.`);
  }
  const row = await db.transaction(async (tx) => {
    const updated = await updateProjectRow(tx, projectId, {
      approvedAt: new Date(),
      approvedBy: userId,
      approvedOptionId: option.id,
      approvedDocumentVersion: option.documentVersion,
      updatedBy: userId,
    });
    await appendEvent(tx, {
      projectId,
      optionId: option.id,
      actorType: 'user',
      actorUserId: userId,
      action: 'approved',
      summary: `Approved option ${option.label} for export (score ${evaluation.total} of 100)`,
    });
    return updated;
  });
  if (!row) throw notFound('Project');
  return toProjectDto(row);
}
