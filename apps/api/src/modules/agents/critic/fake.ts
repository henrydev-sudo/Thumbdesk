import { z } from 'zod';
import { RUBRIC_VERSION, uuidv7, type DocumentPatch } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { insertEvaluation } from '../agents.queries.js';
import { mainText } from '../shared/design-helpers.js';
import { findChannel } from '../../projects/projects.queries.js';
import { scoreDocument } from './scoring.js';
import { resolveProjectRubric, rubricName } from '../../standards/standards.service.js';

const inputSchema = z.object({ mode: z.enum(['check', 'score']).default('check') }).passthrough();

/**
 * Fake critic. "check" (Design screen): phone-size check, may propose a bigger text.
 * "score" (Evaluate screen): scores the topic's criteria with a reason each and stores an evaluation.
 * The run output marks that evaluation as simulated; the approval gate reads the mark
 * (evaluations.queries.ts) and refuses the score, whatever its total.
 */
export const criticAgent = defineAgent({
  id: 'critic',
  needsOption: true,
  inputSchema,
  outputSchema: z.object({ evaluationId: z.string().optional(), total: z.number().int().optional(), isSimulated: z.boolean().optional() }),
  async run(input, ctx) {
    const doc = ctx.document;
    if (!doc || !ctx.option) throw new AgentFailure('Chưa có thiết kế để chấm.');
    if (input.mode === 'score') {
      const channel = await findChannel(ctx.tx, ctx.project.channelId);
      const rubric = await resolveProjectRubric(ctx.tx, ctx.project.standardId);
      const criteria = scoreDocument(ctx.option.label, doc, ctx.sourceImages, channel?.name ?? 'kênh', rubric.criteria);
      if (criteria.some((c) => !c.reason.trim())) throw new AgentFailure('Critic trả điểm thiếu lý do.');
      const total = criteria.reduce((sum, c) => sum + c.score, 0);
      const row = await insertEvaluation(ctx.tx, {
        id: uuidv7(),
        optionId: ctx.option.id,
        documentVersion: ctx.option.documentVersion,
        rubricVersion: RUBRIC_VERSION,
        standardVersionId: rubric.standardVersionId,
        criteria,
        total,
        updatedBy: 'system',
      });
      return {
        resultNote: `Option ${ctx.option.label}: ${total}/100 (điểm giả lập)`,
        output: { evaluationId: row.id, total, isSimulated: true },
        event: { summary: `Scored option ${ctx.option.label}: ${total} of 100 on ${criteria.length} criteria (${rubricName(rubric)}, simulated score)`, optionId: ctx.option.id },
      };
    }
    const text = mainText(doc);
    const isSmall = Boolean(text && text.fontSize < 150);
    const patch: DocumentPatch | null = text && isSmall ? [{ op: 'updateLayer', layerId: text.id, changes: { fontSize: 160 } }] : null;
    return {
      resultNote: isSmall ? 'Chữ hơi nhỏ ở cỡ điện thoại' : 'Đọc được ở cỡ điện thoại',
      output: {},
      proposal: {
        label: 'Critic agent · phone size check',
        note: isSmall ? 'Chữ hơi nhỏ ở cỡ điện thoại. Đề xuất tăng cỡ chữ.' : 'Chữ đã đọc được ở cỡ điện thoại. Không cần đổi.',
        patch,
      },
    };
  },
});
