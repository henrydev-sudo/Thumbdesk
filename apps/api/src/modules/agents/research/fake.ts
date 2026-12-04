import { createHash } from 'node:crypto';
import { defineResearchAgent } from './references.js';

/**
 * Fake: gives each reference picture made-up scores derived from its file id, so the same
 * picture always gets the same numbers. Rows are marked simulated. The real agent (real.ts)
 * has a vision model score the pictures.
 */
export const researchAgent = defineResearchAgent({
  isSimulated: true,
  async score(_ctx, rubric, references) {
    return references.map((r) => {
      const digest = createHash('sha256').update(r.fileId).digest();
      return rubric.criteria.map((c, i) => ({ id: c.id, score: Math.round(c.max * (0.55 + ((digest[i] ?? 0) % 41) / 100)) }));
    });
  },
});
