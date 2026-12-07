import type { Brief, ScoreChangeCause } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import { briefContentHash } from '../../lib/brief-request.js';
import { resolveProjectRubric } from '../standards/standards.service.js';
import { findLatestFullEvaluation, isSimulatedEvaluation, type EvaluationRow } from './evaluations.queries.js';

/**
 * What a score was made on (docs/08 #9–#12): the design version, the topic standard version
 * and the brief. Kept apart from evaluations.service so the agents module can use it without
 * importing the service that starts agent runs.
 */
export type ScoreBasis = { documentVersion: number; standardVersionId: string | null; briefHash: string; mustHaveCount: number };

/** Stored when there was no brief to score against; null is kept for rows written before the hash existed. */
export const NO_BRIEF_HASH = 'none';

export const ALREADY_SCORED_MESSAGE =
  'Bản này đã có điểm thật của Critic. Phần mềm giữ điểm đó cho đến khi bạn sửa thiết kế, brief hoặc tiêu chí, nên không chấm lại và không tốn thêm lượt gọi AI.';

export function briefHashOf(brief: Brief | null): string {
  return briefContentHash(brief) ?? NO_BRIEF_HASH;
}

export async function scoreBasis(db: DbOrTx, option: { documentVersion: number }, project: { standardId: string | null; brief: Brief | null }): Promise<ScoreBasis> {
  const rubric = await resolveProjectRubric(db, project.standardId);
  return { documentVersion: option.documentVersion, standardVersionId: rubric.standardVersionId, briefHash: briefHashOf(project.brief), mustHaveCount: project.brief?.mustHave.length ?? 0 };
}

/** Made on this design version, this standard version and this brief. A score older than the brief hash counts on the brief. */
export function isCurrentScore(row: EvaluationRow | undefined, basis: ScoreBasis): boolean {
  if (!row) return false;
  return row.documentVersion === basis.documentVersion && (row.standardVersionId ?? null) === basis.standardVersionId && (row.briefHash === null || row.briefHash === basis.briefHash);
}

/**
 * A current real full score that already checked the must-haves: it is kept, and scoring the
 * same version again is refused. A simulated score, a draft score, or one made before
 * must-haves were checked, can be replaced.
 */
export function isKeptScore(row: EvaluationRow | undefined, isSimulated: boolean, basis: ScoreBasis): boolean {
  return Boolean(row && !row.isDraft && isCurrentScore(row, basis) && !isSimulated && (row.mustHaves !== null || basis.mustHaveCount === 0));
}

/** The option's kept score, if it has one: the critic returns it instead of asking the model again. */
export async function findKeptScore(db: DbOrTx, option: { id: string; documentVersion: number }, project: { standardId: string | null; brief: Brief | null }): Promise<EvaluationRow | null> {
  const row = await findLatestFullEvaluation(db, option.id);
  if (!row) return null;
  const basis = await scoreBasis(db, option, project);
  return isKeptScore(row, await isSimulatedEvaluation(db, row.id), basis) ? row : null;
}

/** Why a score moved while the design stayed the same: the criteria or the brief changed in between. */
export function scoreChange(previous: Pick<EvaluationRow, 'documentVersion' | 'standardVersionId' | 'briefHash' | 'total'> | undefined, next: Pick<EvaluationRow, 'documentVersion' | 'standardVersionId' | 'briefHash'>): { previousTotal: number; cause: ScoreChangeCause } | null {
  if (!previous || previous.documentVersion !== next.documentVersion) return null;
  if ((previous.standardVersionId ?? null) !== (next.standardVersionId ?? null)) return { previousTotal: previous.total, cause: 'criteria' };
  if (previous.briefHash !== null && next.briefHash !== null && previous.briefHash !== next.briefHash) return { previousTotal: previous.total, cause: 'brief' };
  return null;
}

/** The history line's tail for a score that moved without a design change. */
export function scoreChangeNote(change: { previousTotal: number; cause: ScoreChangeCause } | null): string {
  if (!change) return '';
  return `; was ${change.previousTotal} on the same design before the ${change.cause === 'brief' ? 'brief' : 'criteria'} changed`;
}
