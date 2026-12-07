import { APPROVAL_THRESHOLD, missingMustHaves, type AgentRun, type ApproveRequest, type Evaluation, type LatestEvaluation, type Project } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { briefStateOf } from '../../lib/brief-request.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { startAgentRun } from '../agents/agents.service.js';
import { requireOption } from '../design/design.service.js';
import { findOptions, findProject, updateProjectRow } from '../projects/projects.queries.js';
import { requireProject, toProjectDto } from '../projects/projects.service.js';
import { appendEvent } from '../history/history.service.js';
import { findOptionEvaluations, findSimulatedEvaluationIds, isSimulatedEvaluation, type EvaluationRow } from './evaluations.queries.js';
import { ALREADY_SCORED_MESSAGE, findKeptScore, isCurrentScore, isKeptScore, scoreBasis, scoreChange, type ScoreBasis } from './score-state.js';

/** Said when the newest score of the version is a draft: approval needs a full score. */
export const DRAFT_SCORE_MESSAGE = 'Điểm này là điểm nháp, chỉ để xem nhanh nên không dùng để duyệt. Bạn bấm Score để Critic chấm đầy đủ rồi duyệt.';

/** Said wherever a simulated score is refused: what is wrong and who can fix it, without setting names. */
export const SIMULATED_SCORE_MESSAGE =
  'Điểm này là điểm giả lập, chưa phải điểm do Critic agent thật chấm. Cần điểm thật mới duyệt được. Bạn nhờ người cài ThumbDesk bật Critic agent thật rồi chấm lại.';

export function toEvaluationDto(row: EvaluationRow, isSimulated: boolean, previous?: EvaluationRow): Evaluation {
  return {
    id: row.id,
    optionId: row.optionId,
    documentVersion: row.documentVersion,
    rubricVersion: row.rubricVersion,
    standardVersionId: row.standardVersionId,
    criteria: row.criteria,
    total: row.total,
    isSimulated,
    isDraft: row.isDraft,
    mustHaves: row.mustHaves ?? null,
    briefHash: row.briefHash ?? null,
    change: scoreChange(previous, row),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Scoring is a Critic agent run; poll the run, then read the latest evaluation. A version with
 * a kept real score is not scored again (docs/08 #9, #10): the model would be paid again for a
 * number that only differs by chance. A draft score (docs/12 #13) is quicker and cheaper and
 * never counts for approval.
 */
export async function startEvaluation(optionId: string, userId: string, isDraft = false): Promise<AgentRun> {
  const option = await requireOption(db, optionId);
  const project = await requireProject(db, option.projectId);
  if (briefStateOf(project) !== 'stale' && (await findKeptScore(db, option, project))) throw new AppError('ALREADY_SCORED', ALREADY_SCORED_MESSAGE);
  return startAgentRun({ projectId: option.projectId, agentId: 'critic', optionId, input: isDraft ? { mode: 'score', isDraft: true } : { mode: 'score' }, userId });
}

/**
 * The score the screens show: the latest full score while it is current, so a draft made
 * after it does not hide it; otherwise the latest score, draft or full.
 */
function shownScore(history: EvaluationRow[], basis: ScoreBasis): EvaluationRow | undefined {
  const full = history.filter((r) => !r.isDraft).pop();
  return full && isCurrentScore(full, basis) ? full : history[history.length - 1];
}

/** Latest score of each option with whether it is current and kept, read in one pass over its scores. */
async function latestOf(optionIds: Array<{ id: string; documentVersion: number }>, project: Pick<Project, 'standardId' | 'brief' | 'description' | 'videoTitle'>): Promise<LatestEvaluation[]> {
  // A request changed after the brief was written: every score waits for the new brief.
  const isBriefStale = briefStateOf(project) === 'stale';
  const histories = await Promise.all(optionIds.map((o) => findOptionEvaluations(db, o.id)));
  const latest = histories.map((h) => h[h.length - 1]);
  const simulated = await findSimulatedEvaluationIds(db, latest.flatMap((r) => (r ? [r.id] : [])));
  return Promise.all(
    optionIds.map(async (o, i) => {
      const history = histories[i] ?? [];
      const basis = await scoreBasis(db, o, project);
      const row = shownScore(history, basis);
      if (!row) return { evaluation: null, isCurrent: false, isKept: false };
      const isSimulated = row === latest[i] ? simulated.has(row.id) : await isSimulatedEvaluation(db, row.id);
      return {
        evaluation: toEvaluationDto(row, isSimulated, history[history.indexOf(row) - 1]),
        isCurrent: !isBriefStale && isCurrentScore(row, basis),
        isKept: !isBriefStale && isKeptScore(row, isSimulated, basis),
      };
    }),
  );
}

export async function getLatestEvaluation(optionId: string): Promise<LatestEvaluation> {
  const option = await requireOption(db, optionId);
  const project = await requireProject(db, option.projectId);
  const [latest] = await latestOf([option], project);
  return latest ?? { evaluation: null, isCurrent: false, isKept: false };
}

export async function listProjectEvaluations(projectId: string): Promise<Array<{ optionId: string } & LatestEvaluation>> {
  const project = await requireProject(db, projectId);
  const options = await findOptions(db, projectId);
  const latest = await latestOf(options, project);
  return options.map((o, i) => ({ optionId: o.id, ...(latest[i] ?? { evaluation: null, isCurrent: false, isKept: false }) }));
}

/**
 * The approval gate (CLAUDE.md trust rule 5), enforced here and not only in the UI:
 * the selected option must have a score for its current version, on the project's current
 * topic standard, of at least 75, made by the real critic in a full score. A simulated score
 * is refused whatever its total: its numbers do not come from looking at the design. A draft
 * score (docs/12 #13) is refused too: it is a quick look, made on a smaller picture.
 */
export async function approveProject(projectId: string, userId: string, request: ApproveRequest = {}): Promise<Project> {
  const project = await requireProject(db, projectId);
  if (!project.selectedOptionId) throw new AppError('VALIDATION_FAILED', 'Chọn một phương án trước khi duyệt.');
  const option = await requireOption(db, project.selectedOptionId);
  const history = await findOptionEvaluations(db, option.id);
  const evaluation = history.filter((r) => !r.isDraft).pop();
  if (!evaluation || evaluation.documentVersion !== option.documentVersion) {
    // Only a draft for this version: say so, rather than "not scored".
    const newest = history[history.length - 1];
    if (newest?.isDraft && newest.documentVersion === option.documentVersion) throw new AppError('SCORE_DRAFT', DRAFT_SCORE_MESSAGE);
    throw new AppError('EVALUATION_MISSING', 'Bản hiện tại chưa được chấm điểm. Chấm lại rồi duyệt.');
  }
  const basis = await scoreBasis(db, option, project);
  if ((evaluation.standardVersionId ?? null) !== basis.standardVersionId) {
    throw new AppError('EVALUATION_MISSING', 'Điểm này chấm theo bộ tiêu chuẩn cũ. Chấm lại theo chủ đề hiện tại rồi duyệt.');
  }
  // docs/08 #12: a score made on another brief says nothing about this one.
  if (briefStateOf(project) === 'stale' || !isCurrentScore(evaluation, basis)) {
    throw new AppError('EVALUATION_MISSING', 'Brief đã đổi sau lần chấm này. Chấm lại theo brief hiện tại rồi duyệt.');
  }
  if (await isSimulatedEvaluation(db, evaluation.id)) throw new AppError('SCORE_SIMULATED', SIMULATED_SCORE_MESSAGE);
  if (evaluation.total < APPROVAL_THRESHOLD) {
    throw new AppError('SCORE_BELOW_THRESHOLD', `Điểm ${evaluation.total} dưới ngưỡng ${APPROVAL_THRESHOLD}. Sửa thiết kế rồi chấm lại.`);
  }
  // docs/08 #11: 75 points do not mean the brief's must-haves are there. The user decides, knowingly.
  const missing = missingMustHaves({ mustHaves: evaluation.mustHaves ?? null });
  if (missing.length > 0 && !request.acceptMissingMustHaves) {
    throw new AppError('MUST_HAVE_MISSING', `Critic không thấy trên thiết kế: ${missing.map((m) => m.item).join(', ')}. Bạn thêm vào rồi chấm lại, hoặc xác nhận duyệt khi thiếu.`, { missing: missing.map((m) => m.item) });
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
      summary: `Approved option ${option.label} for export (score ${evaluation.total} of 100${missing.length > 0 ? `; approved without must-haves: ${missing.map((m) => m.item).join(', ')}` : ''})`,
    });
    return updated;
  });
  if (!row) throw notFound('Project');
  return toProjectDto(row);
}
