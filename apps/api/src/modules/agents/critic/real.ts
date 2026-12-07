import { z } from 'zod';
import * as z4 from 'zod/v4';
import { RUBRIC_VERSION, uuidv7, type CriterionResult, type DocumentPatch, type MustHaveResult } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { insertEvaluation } from '../agents.queries.js';
import { getTextProvider } from '../providers/index.js';
import { resolveProjectRubric, rubricName } from '../../standards/standards.service.js';
import { rubricText } from '../shared/rubric-text.js';
import { agentLabel, benchmarkImages, describeLayers, describeProject, designImages, PHONE_WIDTH, userRequest } from '../shared/agent-inputs.js';
import { mainText } from '../shared/design-helpers.js';
import { systemPrompt } from '../system-prompts.js';
import type { ProviderImage } from '../providers/text-provider.js';
import { resizePng } from '../../../lib/render/render-document.js';
import { findLatestEvaluation } from '../../evaluations/evaluations.queries.js';
import { briefHashOf, findKeptScore, scoreChange, scoreChangeNote } from '../../evaluations/score-state.js';

const inputSchema = z.object({ mode: z.enum(['check', 'score']).default('check'), isDraft: z.boolean().optional(), request: z.string().optional() }).passthrough();

/** A draft score looks at the design this wide, plus the phone-size picture. */
const DRAFT_WIDTH = 640;

const scoreAnswer = z4.object({
  criteria: z4.array(
    z4.object({
      id: z4.string(),
      score: z4.number().int(),
      reason: z4.string(),
    }),
  ),
  /** One entry per must-have of the brief, in its order; empty when the brief has none. */
  mustHaves: z4.array(
    z4.object({
      item: z4.string(),
      isShown: z4.boolean(),
      reason: z4.string(),
    }),
  ),
});

const checkAnswer = z4.object({
  isReadableOnPhone: z4.boolean(),
  /** New font size for the main text layer, or 0 for no change. */
  suggestedFontSize: z4.number().int(),
  note: z4.string(),
});

type Prepared =
  | { mode: 'score'; criteria: CriterionResult[]; mustHaves: MustHaveResult[]; standardVersionId: string | null; rubricName: string; isDraft: boolean }
  | { mode: 'kept'; evaluationId: string; total: number }
  | { mode: 'check'; patch: DocumentPatch | null; note: string; isReadable: boolean };

/**
 * Real critic: a vision model scores the rendered design on the topic's criteria, with their
 * max points and guidance, and a reason for each; and checks readability at phone size (docs/02 §1, §7).
 * A draft score (`isDraft`, docs/12 #13) looks at a smaller picture without the references, with
 * low effort and the critic's draft model when one is set; it never counts for approval.
 */
export const criticAgent = defineAgent<z.infer<typeof inputSchema>, { evaluationId?: string; total?: number }, Prepared>({
  id: 'critic',
  needsOption: true,
  inputSchema,
  outputSchema: z.object({ evaluationId: z.string().optional(), total: z.number().int().optional() }),
  async prepare(input, ctx) {
    const doc = ctx.document;
    if (!doc || !ctx.option) throw new AgentFailure('Chưa có thiết kế để chấm.');
    const { images } = await designImages(doc, ctx, `Option ${ctx.option.label}`);
    const project = await describeProject(ctx);
    const isDraft = input.mode === 'score' && input.isDraft === true;
    if (input.mode === 'score') {
      // A version with a kept real score is not sent to the model again (docs/08 #9, #10).
      const kept = await findKeptScore(ctx.tx, ctx.option, ctx.project);
      if (kept) return { mode: 'kept', evaluationId: kept.id, total: kept.total };
      const rubric = await resolveProjectRubric(ctx.tx, ctx.project.standardId);
      const mustHave = ctx.project.brief?.mustHave ?? [];
      const benchmarks = isDraft ? [] : await benchmarkImages(ctx, { withIdeaReferences: true });
      // The standards read from the user's idea references, on this same rubric version, as the bar to score against.
      const bars = (isDraft ? [] : ctx.benchmarks)
        .filter((b) => b.source === 'idea' && !b.isSimulated && b.criteria && b.standardVersionId === rubric.standardVersionId)
        .slice(0, 4)
        .map((b) => `- "${b.label}": ${b.scoreTotal} of 100. ${(b.criteria ?? []).map((c) => `${c.id} ${c.score}${c.note ? ` (${c.note})` : ''}`).join('; ')}`);
      const calibration =
        bars.length > 0
          ? `\n\nThe user chose these thumbnails of other videos as the bar to reach. The research agent scored them on this same rubric:\n${bars.join('\n')}\nUse them to calibrate: on a criterion where the design is at the same level as a reference, give a similar score; where it is clearly weaker, score it lower and say what the reference does that the design does not.`
          : '';
      const shown = isDraft ? await draftImages(images, ctx.option.label) : images;
      const answer = await getTextProvider().generate({
        purpose: isDraft ? 'critic.draft' : 'critic.score',
        system: systemPrompt('critic.score'),
        images: [...shown, ...benchmarks],
        prompt: `${project}\n\nScore the design on every criterion of ${rubricName(rubric)}, using whole numbers from 0 to the criterion's max, and follow each criterion's guidance for this topic:\n${rubricText(rubric.criteria)}\n\nScore exactly the criteria listed, nothing else; the list is this topic's own, so judge each one from its name, guidance and the two ends of its scale. Judge readability on the phone-size picture.${rubric.criteria.some((c) => c.id === 'different') ? ' Compare with the reference pictures for "different" when there are any.' : ''} Give each criterion one short reason in Vietnamese that names what you see, so the user knows what to fix. Return each criterion exactly once.${calibration}\n\n${
          mustHave.length > 0
            ? `The brief says these must be visible:\n${mustHave.map((m, i) => `${i + 1}. ${m}`).join('\n')}\nFor each, in this order and with the same words in "item", say whether a viewer can see it on the design (isShown) and give one short reason in Vietnamese naming what you see or what is missing. A score can be high while a must-have is missing; judge them apart.`
            : 'The brief lists no must-haves: return an empty mustHaves list.'
        }`,
        schema: scoreAnswer,
        effort: isDraft ? 'low' : 'high',
        isDraft,
      });
      const criteria = rubric.criteria.map((c): CriterionResult => {
        const found = answer.criteria.find((a) => a.id === c.id);
        if (!found || !found.reason.trim()) throw new AgentFailure('Critic trả điểm thiếu tiêu chí hoặc thiếu lý do. Chạy lại.');
        return { id: c.id, label: c.label, max: c.max, score: Math.max(0, Math.min(c.max, found.score)), reason: found.reason.trim(), fixAgent: c.fixAgent };
      });
      const mustHaves = mustHave.map((item, i): MustHaveResult => {
        const found = answer.mustHaves.find((m) => m.item.trim() === item.trim()) ?? answer.mustHaves[i];
        if (!found || !found.reason.trim()) throw new AgentFailure('Critic trả thiếu phần kiểm tra "phải có" của brief. Chạy lại.');
        return { item, isShown: found.isShown, reason: found.reason.trim() };
      });
      return { mode: 'score', criteria, mustHaves, standardVersionId: rubric.standardVersionId, rubricName: rubricName(rubric), isDraft };
    }
    const text = mainText(doc);
    const answer = await getTextProvider().generate({
      purpose: 'critic.check',
      system: systemPrompt('critic.check'),
      images,
      prompt: `${project}\n\nLayers:\n${describeLayers(doc, ctx)}\n\nLook at the ${PHONE_WIDTH}-px picture. Can a viewer read the main text and see the subject at that size? If the main text (layer ${text?.id ?? 'none'}, font size ${text?.fontSize ?? 0}) is too small, suggest a new font size between ${text?.fontSize ?? 0} and 300; otherwise answer 0. Note: one or two sentences in Vietnamese.${userRequest(input)}`,
      schema: checkAnswer,
      effort: 'medium',
    });
    const size = Math.round(answer.suggestedFontSize);
    const patch: DocumentPatch | null =
      text && !text.isLocked && size > text.fontSize && size <= 300 ? [{ op: 'updateLayer', layerId: text.id, changes: { fontSize: size } }] : null;
    return { mode: 'check', patch, note: answer.note.trim() || 'Đã kiểm tra ở cỡ điện thoại.', isReadable: answer.isReadableOnPhone };
  },
  async run(_input, ctx, prepared) {
    if (!ctx.option) throw new AgentFailure('Chưa có thiết kế để chấm.');
    if (prepared.mode === 'kept') {
      return { resultNote: `Option ${ctx.option.label}: giữ điểm ${prepared.total}/100 đã chấm cho bản này`, output: { evaluationId: prepared.evaluationId, total: prepared.total } };
    }
    if (prepared.mode === 'score') {
      const total = prepared.criteria.reduce((sum, c) => sum + c.score, 0);
      const previous = await findLatestEvaluation(ctx.tx, ctx.option.id);
      const row = await insertEvaluation(ctx.tx, {
        id: uuidv7(),
        optionId: ctx.option.id,
        documentVersion: ctx.option.documentVersion,
        rubricVersion: RUBRIC_VERSION,
        standardVersionId: prepared.standardVersionId,
        criteria: prepared.criteria,
        total,
        briefHash: briefHashOf(ctx.project.brief),
        mustHaves: prepared.mustHaves,
        isDraft: prepared.isDraft,
        updatedBy: 'system',
      });
      const missing = prepared.mustHaves.filter((m) => !m.isShown).map((m) => m.item);
      return {
        resultNote: `Option ${ctx.option.label}: ${total}/100${prepared.isDraft ? ' (điểm nháp)' : ''}${missing.length > 0 ? ` · thiếu: ${missing.join(', ')}` : ''}`,
        output: { evaluationId: row.id, total },
        event: {
          summary: `${prepared.isDraft ? 'Draft-scored' : 'Scored'} option ${ctx.option.label}: ${total} of 100 on ${prepared.criteria.length} criteria (${prepared.rubricName})${missing.length > 0 ? `; must-haves not seen: ${missing.join(', ')}` : ''}${scoreChangeNote(scoreChange(previous, row))}`,
          optionId: ctx.option.id,
        },
      };
    }
    return {
      resultNote: prepared.isReadable && !prepared.patch ? 'Đọc được ở cỡ điện thoại' : 'Chữ hơi nhỏ ở cỡ điện thoại',
      output: {},
      proposal: { label: agentLabel('critic', 'phone size check'), note: prepared.note, patch: prepared.patch },
    };
  },
});

/** The draft's pictures: the design at DRAFT_WIDTH instead of full size, and the phone-size one. */
async function draftImages(images: ProviderImage[], label: string): Promise<ProviderImage[]> {
  const [full, phone] = images;
  if (!full) return images;
  return [{ caption: `Option ${label}, ${DRAFT_WIDTH} px wide (a quick draft score):`, mediaType: 'image/png', data: await resizePng(full.data, DRAFT_WIDTH) }, ...(phone ? [phone] : [])];
}
