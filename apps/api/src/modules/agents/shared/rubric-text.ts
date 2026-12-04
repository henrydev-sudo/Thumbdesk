import type { RubricCriterion } from '@thumbdesk/shared';

/** The criteria as the critic and the research agent read them: id, max, label and the topic's guidance. */
export function rubricText(criteria: RubricCriterion[]): string {
  return criteria.map((c) => `- ${c.id} (max ${c.max}): ${c.label}.${c.guidance.trim() ? ` Guidance: ${c.guidance.trim()}` : ''}`).join('\n');
}
