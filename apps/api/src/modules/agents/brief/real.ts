import { z } from 'zod';
import * as z4 from 'zod/v4';
import { briefSchema, type Brief } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { setProjectBrief } from '../agents.queries.js';
import { getTextProvider } from '../providers/index.js';
import { describeProject, SYSTEM_BASE } from '../shared/agent-inputs.js';

const answerSchema = z4.object({
  emotion: z4.string(),
  maxWords: z4.number().int(),
  mainColor: z4.string(),
  mustHave: z4.array(z4.string()),
  summary: z4.string(),
});

/** Real brief agent: a language model reads the request and title (docs/02 §1). */
export const briefAgent = defineAgent<Record<string, unknown>, Brief, Brief>({
  id: 'brief',
  needsOption: false,
  inputSchema: z.object({}).passthrough(),
  outputSchema: briefSchema,
  async prepare(_input, ctx) {
    if (!ctx.project.description.trim()) throw new AgentFailure('Chưa có mô tả. Viết yêu cầu ở thẻ 1 rồi chạy lại.');
    const answer = await getTextProvider().generate({
      purpose: 'brief',
      system: `${SYSTEM_BASE}\nYou are the brief agent. You turn the user's free-text request into a short design brief.`,
      prompt: `${await describeProject(ctx, 'brief')}\n\nWrite the brief:
- emotion: one English word for the feeling the thumbnail must show (e.g. surprised, curious, scared, happy).
- maxWords: the most words of text on the thumbnail, 1 to 10; use what the user asked for in the request, else the limit of the channel design identity when one is saved, else 3.
- mainColor: one English colour name.
- mustHave: things that must be visible, in Vietnamese, short noun phrases, from the request only.
- summary: one line in Vietnamese like "ngạc nhiên · tối đa 3 từ · màu đỏ".`,
      schema: answerSchema,
      effort: 'low',
    });
    const parsed = briefSchema.safeParse({ ...answer, maxWords: Math.min(10, Math.max(1, answer.maxWords)) });
    if (!parsed.success) throw new AgentFailure('Brief agent trả kết quả không đúng mẫu. Chạy lại.');
    return parsed.data;
  },
  async run(_input, ctx, brief) {
    await setProjectBrief(ctx.tx, ctx.project.id, brief);
    return {
      resultNote: `Đã hiểu: ${brief.summary}`,
      output: brief,
      event: { summary: `Wrote the brief: ${brief.emotion}, max ${brief.maxWords} words, ${brief.mainColor}` },
    };
  },
});
