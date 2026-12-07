import type { RubricCriterion } from '@thumbdesk/shared';

/**
 * The criteria as the critic and the research agent read them: id, max, label, the topic's
 * guidance, and the two ends of the scale when the topic wrote them.
 */
export function rubricText(criteria: RubricCriterion[]): string {
  return criteria
    .map((c) => {
      const parts = [
        `- ${c.id} (max ${c.max}): ${c.label}.`,
        c.guidance.trim() ? `Guidance: ${c.guidance.trim()}` : '',
        c.high.trim() ? `Near ${c.max} points when: ${c.high.trim()}` : '',
        c.low.trim() ? `Near 0 points when: ${c.low.trim()}` : '',
      ];
      return parts.filter(Boolean).join(' ');
    })
    .join('\n');
}
