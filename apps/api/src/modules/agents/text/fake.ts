import { z } from 'zod';
import { optionSlot, type DocumentPatch } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { mainText, OPTION_STYLE } from '../shared/design-helpers.js';

const inputSchema = z.object({ mode: z.enum(['design', 'fix']).default('design') }).passthrough();

/** Fake. Design mode: next wording, a bit bigger. Fix mode: bigger, thicker outline for phone size. */
export const textAgent = defineAgent({
  id: 'text',
  needsOption: true,
  inputSchema,
  outputSchema: z.object({}),
  async run(input, ctx) {
    const doc = ctx.document;
    const text = doc ? mainText(doc) : undefined;
    if (!doc || !ctx.option || !text) throw new AgentFailure('Thiết kế chưa có layer chữ.');
    const maxWords = ctx.project.brief?.maxWords ?? 3;
    if (input.mode === 'fix') {
      const fontSize = Math.min(240, Math.round(Math.max(text.fontSize * 1.3, 160)));
      const patch: DocumentPatch = [{ op: 'updateLayer', layerId: text.id, changes: { fontSize, strokeWidth: 12 } }];
      return {
        resultNote: `Đề xuất chữ cỡ ${fontSize}, viền dày hơn`,
        output: {},
        proposal: { label: 'Text agent · bigger text for phone size', note: 'Tăng cỡ chữ và viền để đọc được ở cỡ điện thoại.', patch },
      };
    }
    const words = OPTION_STYLE[optionSlot(ctx.option.label)].words;
    const index = words.indexOf(text.text);
    const next = (words[(index + 1) % words.length] ?? text.text).split(' ').slice(0, maxWords).join(' ');
    const fontSize = Math.min(220, Math.round(text.fontSize * 1.15));
    const patch: DocumentPatch = [{ op: 'updateLayer', layerId: text.id, changes: { text: next, name: `Text · ${next}`, fontSize } }];
    return {
      resultNote: `Đề xuất chữ mới: "${next}"`,
      output: {},
      proposal: { label: 'Text agent · new wording', note: `Chữ mới, vẫn không quá ${maxWords} từ.`, patch },
    };
  },
});
