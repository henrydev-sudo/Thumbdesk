import * as z4 from 'zod/v4';
import { readFileBytes } from '../../files/files.service.js';
import { rubricName } from '../../standards/standards.service.js';
import { getTextProvider, type ProviderImage } from '../providers/index.js';
import { describeProject, SYSTEM_BASE } from '../shared/agent-inputs.js';
import { rubricText } from '../shared/rubric-text.js';
import { checkNotedScores, checkScores, defineResearchAgent, type CriterionScores } from './references.js';

/** These pictures come from other channels, so the channel criterion (when the topic has it) is read as "looks branded". */
const hasChannelStyle = (rubric: { criteria: Array<{ id: string }> }): boolean => rubric.criteria.some((c) => c.id === 'channel_style');

/** Pictures sent in one model request. */
const BATCH = 8;

const scoreAnswer = z4.object({
  pictures: z4.array(
    z4.object({
      index: z4.number().int(),
      criteria: z4.array(z4.object({ id: z4.string(), score: z4.number().int() })),
    }),
  ),
});

const standardAnswer = z4.object({
  criteria: z4.array(z4.object({ id: z4.string(), score: z4.number().int(), note: z4.string() })),
});

/**
 * Real: a vision model scores the topic standard's reference pictures on the same criteria,
 * points and guidance as the designs. It sees pictures only, no names or numbers, so a score
 * is not swayed by the views.
 */
export const researchAgent = defineResearchAgent({
  isSimulated: false,
  /** One idea reference: the same scoring, plus a sentence per criterion the user reads as the bar to reach. */
  async scoreIdeaReference(ctx, rubric, reference) {
    const { row, data } = await readFileBytes(ctx.tx, ctx.storage, reference.fileId);
    const mediaType = row.mimeType === 'image/jpeg' || row.mimeType === 'image/webp' ? row.mimeType : 'image/png';
    const answer = await getTextProvider().generate({
      purpose: 'research.standard',
      system: `${SYSTEM_BASE}\nYou are the research agent. You score a reference thumbnail the user chose, with the same criteria the critic uses for our designs, and say what it does on each one.`,
      images: [{ caption: 'The reference thumbnail:', mediaType, data }],
      prompt: `Our own video, for context only:\n${await describeProject(ctx)}\n\nThe picture is a thumbnail of another video. Score the picture on every criterion of ${rubricName(rubric)}, using whole numbers from 0 to the criterion's max, and follow each criterion's guidance for this topic:\n${rubricText(rubric.criteria)}\n\n${reference.title ? `The picture belongs to a video titled "${reference.title}"; judge any criterion about curiosity together with that title.` : 'Judge any criterion about curiosity on the picture alone, as a viewer who does not know the video.'}${hasChannelStyle(rubric) ? ' For "channel_style", judge whether the picture looks consistent and branded.' : ''} Score honestly: a reference can be weak on a criterion. note: for each criterion one short Vietnamese sentence that names what this picture does on it, concrete enough that a designer can aim for the same level. Return every criterion exactly once.`,
      schema: standardAnswer,
      effort: 'medium',
    });
    return checkNotedScores(rubric, answer.criteria);
  },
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
        prompt: `${project}\n\nScore each of the ${batch.length} pictures on every criterion of ${rubricName(rubric)}, using whole numbers from 0 to the criterion's max, and follow each criterion's guidance for this topic:\n${rubricText(rubric.criteria)}\n\n${hasChannelStyle(rubric) ? 'For "channel_style", judge whether the picture looks consistent and branded. ' : ''}Return one entry per picture with its index and every criterion exactly once.`,
        schema: scoreAnswer,
        effort: 'medium',
      });
      for (const [i] of batch.entries()) out.push(checkScores(rubric, answer.pictures.find((p) => p.index === i)?.criteria));
    }
    return out;
  },
});
