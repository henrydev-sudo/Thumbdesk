import { createHash } from 'node:crypto';
import { defineResearchAgent } from './references.js';

function madeUpScore(fileId: string, index: number, max: number): number {
  const digest = createHash('sha256').update(fileId).digest();
  return Math.round(max * (0.55 + ((digest[index] ?? 0) % 41) / 100));
}

/**
 * Fake: gives each reference picture made-up scores derived from its file id, so the same
 * picture always gets the same numbers. Rows are marked simulated. The real agent (real.ts)
 * has a vision model score the pictures.
 */
export const researchAgent = defineResearchAgent({
  isSimulated: true,
  async score(_ctx, rubric, references) {
    return references.map((r) => rubric.criteria.map((c, i) => ({ id: c.id, score: madeUpScore(r.fileId, i, c.max) })));
  },
  async scoreIdeaReference(_ctx, rubric, reference) {
    return rubric.criteria.map((c, i) => ({ id: c.id, score: madeUpScore(reference.fileId, i, c.max), note: 'Điểm giả lập, chưa chấm từ ảnh.' }));
  },
});
