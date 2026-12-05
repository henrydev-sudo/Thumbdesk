import { z } from 'zod';
import * as z4 from 'zod/v4';
import { RUBRIC_VERSION, uuidv7, type CriterionResult, type DocumentPatch } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { insertEvaluation } from '../agents.queries.js';
import { getTextProvider } from '../providers/index.js';
import { resolveProjectRubric, rubricName } from '../../standards/standards.service.js';
import { rubricText } from '../shared/rubric-text.js';
import { agentLabel, benchmarkImages, describeLayers, describeProject, designImages, PHONE_WIDTH, SYSTEM_BASE, userRequest } from '../shared/agent-inputs.js';
import { mainText } from '../shared/design-helpers.js';

const inputSchema = z.object({ mode: z.enum(['check', 'score']).default('check'), request: z.string().optional() }).passthrough();

const scoreAnswer = z4.object({
  criteria: z4.array(
    z4.object({
      id: z4.string(),
      score: z4.number().int(),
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
  | { mode: 'score'; criteria: CriterionResult[]; standardVersionId: string | null; rubricName: string }
  | { mode: 'check'; patch: DocumentPatch | null; note: string; isReadable: boolean };

/**
 * Real critic: a vision model scores the rendered design on the topic's criteria, with their
 * max points and guidance, and a reason for each; and checks readability at phone size (docs/02 §1, §7).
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
    if (input.mode === 'score') {
      const rubric = await resolveProjectRubric(ctx.tx, ctx.project.standardId);
      const benchmarks = await benchmarkImages(ctx, { withIdeaReferences: true });
      // The standards read from the user's idea references, on this same rubric version, as the bar to score against.
      const bars = ctx.benchmarks
        .filter((b) => b.source === 'idea' && !b.isSimulated && b.criteria && b.standardVersionId === rubric.standardVersionId)
        .slice(0, 4)
        .map((b) => `- "${b.label}": ${b.scoreTotal} of 100. ${(b.criteria ?? []).map((c) => `${c.id} ${c.score}${c.note ? ` (${c.note})` : ''}`).join('; ')}`);
      const calibration =
        bars.length > 0
          ? `\n\nThe user chose these thumbnails of other videos as the bar to reach. The research agent scored them on this same rubric:\n${bars.join('\n')}\nUse them to calibrate: on a criterion where the design is at the same level as a reference, give a similar score; where it is clearly weaker, score it lower and say what the reference does that the design does not.`
          : '';
      const answer = await getTextProvider().generate({
        purpose: 'critic.score',
        system: `${SYSTEM_BASE}\nYou are the critic agent. You score thumbnails honestly against a fixed rubric; a weak design must get a low score.`,
        images: [...images, ...benchmarks],
        prompt: `${project}\n\nScore the design on every criterion of ${rubricName(rubric)}, using whole numbers from 0 to the criterion's max, and follow each criterion's guidance for this topic:\n${rubricText(rubric.criteria)}\n\nScore exactly the criteria listed, nothing else; the list is this topic's own, so judge each one from its name, guidance and the two ends of its scale. Judge readability on the phone-size picture.${rubric.criteria.some((c) => c.id === 'different') ? ' Compare with the reference pictures for "different" when there are any.' : ''} Give each criterion one short reason in Vietnamese that names what you see, so the user knows what to fix. Return each criterion exactly once.${calibration}`,
        schema: scoreAnswer,
        effort: 'high',
      });
      const criteria = rubric.criteria.map((c): CriterionResult => {
        const found = answer.criteria.find((a) => a.id === c.id);
        if (!found || !found.reason.trim()) throw new AgentFailure('Critic trả điểm thiếu tiêu chí hoặc thiếu lý do. Chạy lại.');
        return { id: c.id, label: c.label, max: c.max, score: Math.max(0, Math.min(c.max, found.score)), reason: found.reason.trim(), fixAgent: c.fixAgent };
      });
      return { mode: 'score', criteria, standardVersionId: rubric.standardVersionId, rubricName: rubricName(rubric) };
    }
    const text = mainText(doc);
    const answer = await getTextProvider().generate({
      purpose: 'critic.check',
      system: `${SYSTEM_BASE}\nYou are the critic agent doing the phone-size check.`,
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
    if (prepared.mode === 'score') {
      const total = prepared.criteria.reduce((sum, c) => sum + c.score, 0);
      const row = await insertEvaluation(ctx.tx, {
        id: uuidv7(),
        optionId: ctx.option.id,
        documentVersion: ctx.option.documentVersion,
        rubricVersion: RUBRIC_VERSION,
        standardVersionId: prepared.standardVersionId,
        criteria: prepared.criteria,
        total,
        updatedBy: 'system',
      });
      return {
        resultNote: `Option ${ctx.option.label}: ${total}/100`,
        output: { evaluationId: row.id, total },
        event: { summary: `Scored option ${ctx.option.label}: ${total} of 100 on ${prepared.criteria.length} criteria (${prepared.rubricName})`, optionId: ctx.option.id },
      };
    }
    return {
      resultNote: prepared.isReadable && !prepared.patch ? 'Đọc được ở cỡ điện thoại' : 'Chữ hơi nhỏ ở cỡ điện thoại',
      output: {},
      proposal: { label: agentLabel('critic', 'phone size check'), note: prepared.note, patch: prepared.patch },
    };
  },
});
