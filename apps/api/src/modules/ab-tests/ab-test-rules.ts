import { APPROVAL_THRESHOLD } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import type { OptionRow } from '../design/design.queries.js';
import { findLatestFullEvaluationForVersion, findSimulatedEvaluationIds } from '../evaluations/evaluations.queries.js';

export type GateFailure = { code: 'SCORE_BELOW_THRESHOLD' | 'SCORE_SIMULATED'; message: string };

/**
 * A YouTube test puts each thumbnail on the live video, so every option in it passes the
 * same gate as an export: a real score of at least 75 for the version being tested.
 * Returns why the options do not pass, or null when they all do.
 */
export async function youtubeTestGate(db: DbOrTx, options: OptionRow[]): Promise<GateFailure | null> {
  const below: string[] = [];
  const scored: Array<{ label: string; evaluationId: string }> = [];
  for (const option of options) {
    const evaluation = await findLatestFullEvaluationForVersion(db, option.id, option.documentVersion);
    if (!evaluation || evaluation.total < APPROVAL_THRESHOLD) below.push(option.label);
    else scored.push({ label: option.label, evaluationId: evaluation.id });
  }
  if (below.length > 0) {
    return { code: 'SCORE_BELOW_THRESHOLD', message: `Phương án ${below.join(', ')} chưa đạt ${APPROVAL_THRESHOLD} điểm ở bản hiện tại. Bạn chấm lại hoặc bỏ phương án đó khỏi test.` };
  }
  const simulatedIds = await findSimulatedEvaluationIds(db, scored.map((s) => s.evaluationId));
  const simulated = scored.filter((s) => simulatedIds.has(s.evaluationId)).map((s) => s.label);
  if (simulated.length > 0) {
    return {
      code: 'SCORE_SIMULATED',
      message: `Điểm của phương án ${simulated.join(', ')} là điểm giả lập. Ảnh sẽ lên video thật nên cần điểm thật. Bạn nhờ người cài ThumbDesk bật Critic agent thật rồi chấm lại.`,
    };
  }
  return null;
}

/** Download name of a test image, e.g. thumbnail-option-B.jpg. */
export function testImageName(label: string): string {
  return `thumbnail-option-${label}.jpg`;
}
