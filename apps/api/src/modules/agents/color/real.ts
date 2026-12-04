import { z } from 'zod';
import * as z4 from 'zod/v4';
import { uuidv7, type DocumentPatch } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { agentLabel, benchmarkImages, describeLayers, describeProject, designImages, SYSTEM_BASE, userRequest } from '../shared/agent-inputs.js';
import { adjustment, textLayers } from '../shared/design-helpers.js';
import { clamp, editableLayer, hexOrUndefined } from '../shared/patch-guards.js';

const inputSchema = z.object({ mode: z.enum(['design', 'fix']).default('design'), request: z.string().optional() }).passthrough();

const answerSchema = z4.object({
  label: z4.string(),
  note: z4.string(),
  adjustment: z4.object({ brightness: z4.number(), contrast: z4.number(), saturation: z4.number(), hue: z4.number() }).nullable(),
  textColors: z4.array(z4.object({ layerId: z4.string(), fill: z4.string().nullable(), strokeColor: z4.string().nullable() })),
});

type Prepared = { label: string; note: string; patch: DocumentPatch | null };

/** Real color agent: tunes the "light and color" adjustment layer and text colours. */
export const colorAgent = defineAgent<z.infer<typeof inputSchema>, Record<string, never>, Prepared>({
  id: 'color',
  needsOption: true,
  inputSchema,
  outputSchema: z.object({}),
  async prepare(input, ctx) {
    const doc = ctx.document;
    if (!doc) throw new AgentFailure('Chưa có thiết kế để chỉnh màu.');
    const { images } = await designImages(doc, ctx);
    const benchmarks = await benchmarkImages(ctx);
    const task =
      input.mode === 'fix'
        ? 'The critic said the design looks too much like the competitor thumbnails. Change the colour mood so it stands apart from the benchmark pictures.'
        : 'Make light and colour work: the subject should pop from the background, colours should match the brief.';
    const answer = await getTextProvider().generate({
      purpose: `color.${input.mode}`,
      system: `${SYSTEM_BASE}\nYou are the color agent. You change only the adjustment layer and text colours.`,
      images: [...images, ...benchmarks],
      prompt: `${await describeProject(ctx)}\n\nLayers:\n${describeLayers(doc, ctx)}\n\n${task}
The adjustment layer applies to everything under it: brightness, contrast and saturation from -100 to 100, hue rotation from -180 to 180 degrees; null means do not touch it. Small values (under 30) usually look best. Text colours as #RRGGBB, null to keep. label: 2 to 5 English words. note: one sentence in Vietnamese.${userRequest(input)}`,
      schema: answerSchema,
      effort: 'medium',
    });
    const patch: DocumentPatch = [];
    if (answer.adjustment) {
      const values = {
        brightness: Math.round(clamp(answer.adjustment.brightness, -100, 100)),
        contrast: Math.round(clamp(answer.adjustment.contrast, -100, 100)),
        saturation: Math.round(clamp(answer.adjustment.saturation, -100, 100)),
        hue: Math.round(clamp(answer.adjustment.hue, -180, 180)),
      };
      const existing = adjustment(doc);
      if (existing && !existing.isLocked) patch.push({ op: 'updateLayer', layerId: existing.id, changes: values });
      else if (!existing) {
        patch.push({
          op: 'addLayer',
          // Under the text layers, so it changes the picture and not the words.
          index: textLayers(doc).length,
          layer: {
            id: uuidv7(),
            kind: 'adjustment',
            name: 'Adjustment · light and color',
            isVisible: true,
            isLocked: false,
            opacity: 1,
            transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
            provenance: { origin: 'agent', agentId: 'color' },
            ...values,
          },
        });
      }
    }
    for (const c of answer.textColors) {
      const layer = editableLayer(doc, c.layerId, 'text');
      const fill = hexOrUndefined(c.fill);
      const strokeColor = hexOrUndefined(c.strokeColor);
      if (layer && (fill || strokeColor)) patch.push({ op: 'updateLayer', layerId: layer.id, changes: { ...(fill ? { fill } : {}), ...(strokeColor ? { strokeColor } : {}) } });
    }
    return { label: agentLabel('color', answer.label.trim().slice(0, 60) || 'light and color'), note: answer.note.trim(), patch: patch.length > 0 ? patch : null };
  },
  async run(input, _ctx, prepared) {
    return {
      resultNote: prepared.patch ? (input.mode === 'fix' ? 'Đề xuất đổi tông cho khác đối thủ' : 'Đề xuất chỉnh sáng và màu') : 'Màu hiện tại đã ổn, không đề xuất đổi',
      output: {},
      proposal: prepared,
    };
  },
});
