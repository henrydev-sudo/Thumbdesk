import * as z4 from 'zod/v4';
import { CRITERION_IDS } from '@thumbdesk/shared';
import { readFileBytes } from '../../files/files.service.js';
import { rubricName } from '../../standards/standards.service.js';
import { getTextProvider, type ProviderImage } from '../providers/index.js';
import { describeProject, SYSTEM_BASE } from '../shared/agent-inputs.js';
import { rubricText } from '../shared/rubric-text.js';
import { checkScores, defineResearchAgent, type CriterionScores } from './references.js';

/** Pictures sent in one model request. */
const BATCH = 8;

const scoreAnswer = z4.object({
  pictures: z4.array(
    z4.object({
      index: z4.number().int(),
      criteria: z4.array(z4.object({ id: z4.enum(CRITERION_IDS), score: z4.number().int() })),
    }),
  ),
});

/**
 * Real: a vision model scores the topic standard's reference pictures on the same criteria,
 * points and guidance as the designs. It sees pictures only, no names or numbers, so a score
 * is not swayed by the views.
 */
export const researchAgent = defineResearchAgent({
  isSimulated: false,
  async score(ctx, rubric, references) {
    const project = await describeProject(ctx);
    const out: Array<CriterionScores | null> = [];
    for (let start = 0; start < references.length; start += BATCH) {
      const batch = references.slice(start, start + BATCH);
      const images: ProviderImage[] = [];
      for (const [i, r] of batch.entries()) {
        const { row, data } = await readFileBytes(ctx.tx, ctx.storage, r.fileId);
        const mediaType = row.mimeType === 'image/jpeg' || row.mimeType === 'image/webp' ? row.mimeType : 'image/png';
        images.push({ caption: `Picture ${i}:`, mediaType, data });
      }
      const answer = await getTextProvider().generate({
        purpose: 'research.score',
        system: `${SYSTEM_BASE}\nYou are the research agent scoring reference thumbnails of one topic with the same criteria the critic uses for our designs.`,
        images,
        prompt: `${project}\n\nScore each of the ${batch.length} pictures on every criterion of ${rubricName(rubric)}, using whole numbers from 0 to the criterion's max, and follow each criterion's guidance for this topic:\n${rubricText(rubric.criteria)}\n\nFor "channel style", judge whether the picture looks consistent and branded. Return one entry per picture with its index and every criterion exactly once.`,
        schema: scoreAnswer,
        effort: 'medium',
      });
      for (const [i] of batch.entries()) out.push(checkScores(rubric, answer.pictures.find((p) => p.index === i)?.criteria));
    }
    return out;
  },
});
