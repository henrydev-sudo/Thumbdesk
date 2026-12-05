import { z } from 'zod';
import { defineAgent } from '../agent-types.js';
import { coachOutputSchema } from './save-lessons.js';

/**
 * Fake: no model reads the project, so no lesson is proposed. Made-up lessons would steer
 * later designs, so this agent says plainly that it has nothing (docs/02 §8).
 */
export const coachAgent = defineAgent({
  id: 'coach',
  needsOption: false,
  inputSchema: z.object({}).passthrough(),
  outputSchema: coachOutputSchema,
  async run() {
    return {
      resultNote: 'Coach agent chưa nối AI thật nên chưa rút được bài học. Bạn vẫn tự viết bài học được.',
      output: { proposedCount: 0, lessonIds: [] },
    };
  },
});
