import { z } from 'zod';
import { briefSchema, type Brief } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { setProjectBrief } from '../agents.queries.js';
import { findChannel } from '../../projects/projects.queries.js';

const EMOTIONS: Array<[RegExp, string, string]> = [
  [/ngạc nhiên|bất ngờ|surpris|shock/i, 'surprised', 'ngạc nhiên'],
  [/vui|happy|cười/i, 'happy', 'vui'],
  [/sợ|scared|fear/i, 'scared', 'sợ hãi'],
  [/tò mò|curious/i, 'curious', 'tò mò'],
];
const COLORS: Array<[RegExp, string, string]> = [
  [/đỏ|red/i, 'red', 'đỏ'],
  [/xanh lá|green/i, 'green', 'xanh lá'],
  [/xanh|blue/i, 'blue', 'xanh'],
  [/vàng|yellow/i, 'yellow', 'vàng'],
  [/cam|orange/i, 'orange', 'cam'],
];

/** Fake: reads the request with simple patterns. The real agent uses a language model. */
export const briefAgent = defineAgent({
  id: 'brief',
  needsOption: false,
  inputSchema: z.object({}).passthrough(),
  outputSchema: briefSchema,
  async run(_input, ctx) {
    const text = `${ctx.project.description}\n${ctx.project.videoTitle}`;
    if (!ctx.project.description.trim()) throw new AgentFailure('Chưa có mô tả. Viết yêu cầu ở thẻ 1 rồi chạy lại.');
    const emotion = EMOTIONS.find(([re]) => re.test(text));
    const color = COLORS.find(([re]) => re.test(text));
    const words = /tối đa\s*(\d+)\s*từ|max(?:imum)?\s*(\d+)\s*words?/i.exec(text);
    // What this request says wins; else the channel's saved limit; else 3.
    const usual = (await findChannel(ctx.tx, ctx.project.channelId))?.identity?.maxWords ?? 3;
    const maxWords = Math.min(10, Math.max(1, Number(words?.[1] ?? words?.[2] ?? usual)));
    const mustHave = [/khói|smoke/i.test(text) ? 'khói ống xả' : '', /mặt|face/i.test(text) ? 'khuôn mặt nhân vật' : '', /xe|truck|car/i.test(text) ? 'chiếc xe' : '']
      .filter(Boolean);
    const brief: Brief = {
      emotion: emotion?.[1] ?? 'curious',
      maxWords,
      mainColor: color?.[1] ?? 'red',
      mustHave,
      summary: `${emotion?.[2] ?? 'tò mò'} · tối đa ${maxWords} từ · màu ${color?.[2] ?? 'đỏ'}`,
    };
    await setProjectBrief(ctx.tx, ctx.project.id, brief);
    return {
      resultNote: `Đã hiểu: ${brief.summary}`,
      output: brief,
      event: { summary: `Wrote the brief: ${brief.emotion}, max ${brief.maxWords} words, ${brief.mainColor}` },
    };
  },
});
