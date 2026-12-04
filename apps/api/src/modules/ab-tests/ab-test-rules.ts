import { APPROVAL_THRESHOLD } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import type { OptionRow } from '../design/design.queries.js';
import { findLatestEvaluationForVersion } from '../evaluations/evaluations.queries.js';

/**
 * A YouTube test puts each thumbnail on the live video, so every option in it passes the
 * same gate as an export: a score of at least 75 for the version being tested.
 * Returns the labels of the options that do not pass.
 */
export async function optionsBelowGate(db: DbOrTx, options: OptionRow[]): Promise<string[]> {
  const failing: string[] = [];
  for (const option of options) {
    const evaluation = await findLatestEvaluationForVersion(db, option.id, option.documentVersion);
    if (!evaluation || evaluation.total < APPROVAL_THRESHOLD) failing.push(option.label);
  }
  return failing;
}

export function gateMessage(labels: string[]): string {
  return `Phương án ${labels.join(', ')} chưa đạt ${APPROVAL_THRESHOLD} điểm ở bản hiện tại. Bạn chấm lại hoặc bỏ phương án đó khỏi test.`;
}

/** Download name of a test image, e.g. thumbnail-option-B.jpg. */
export function testImageName(label: string): string {
  return `thumbnail-option-${label}.jpg`;
}
