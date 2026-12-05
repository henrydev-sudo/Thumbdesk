import { z } from 'zod';
import * as z4 from 'zod/v4';
import { uuidv7, type DocumentPatch, type Layer, type SourceImage } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { criticNotes, agentLabel, benchmarkImages, describeLayers, describeProject, designImages, SYSTEM_BASE, userRequest } from '../shared/agent-inputs.js';
import { adjustment } from '../shared/design-helpers.js';
import { clamp, editableLayer, hexOrUndefined } from '../shared/patch-guards.js';

const inputSchema = z.object({ mode: z.enum(['design', 'fix']).default('design'), request: z.string().optional(), critique: z.string().optional() }).passthrough();

const answerSchema = z4.object({
  label: z4.string(),
  note: z4.string(),
  adjustment: z4
    .object({
      /** background: only the background photo changes; under_text: the whole picture. */
      appliesTo: z4.enum(['background', 'under_text']),
      brightness: z4.number(),
      contrast: z4.number(),
      saturation: z4.number(),
      hue: z4.number(),
    })
    .nullable(),
  textColors: z4.array(z4.object({ layerId: z4.string(), fill: z4.string().nullable(), strokeColor: z4.string().nullable() })),
});

type Prepared = { label: string; note: string; patch: DocumentPatch | null };

/**
 * Where the adjustment layer goes (layers[0] is the top): right above the background photo,
 * so the person and props keep their light, or right under the lowest text layer.
 * `layers` must not contain the adjustment layer itself (reorder takes it out first).
 */
function adjustmentIndex(layers: Layer[], appliesTo: 'background' | 'under_text', sources: SourceImage[]): number {
  if (appliesTo === 'background') {
    const backgroundFiles = new Set(sources.filter((s) => s.layerKind === 'background').map((s) => s.fileId));
    const i = layers.findIndex((l) => l.kind === 'image' && backgroundFiles.has(l.fileId));
    if (i >= 0) return i;
  }
  let lastText = -1;
  layers.forEach((l, i) => {
    if (l.kind === 'text') lastText = i;
  });
  return lastText + 1;
}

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
        ? 'The critic found light and colour weak (its points are below). Make the subject stand out from the background, and when benchmark pictures are shown, give the design a colour mood that stands apart from them.'
        : 'Make light and colour work: the subject should pop from the background, colours should match the brief.';
    const answer = await getTextProvider().generate({
      purpose: `color.${input.mode}`,
      system: `${SYSTEM_BASE}\nYou are the color agent. You change only the adjustment layer and text colours.`,
      images: [...images, ...benchmarks],
      prompt: `${await describeProject(ctx, 'color')}\n\nLayers:\n${describeLayers(doc, ctx)}\n\n${task}
The adjustment layer applies to everything under it. appliesTo: "background" puts it right above the background photo, so only the background changes and the person and props keep their light; "under_text" puts it under the text, so the whole picture changes. Brightness, contrast and saturation from -100 to 100, hue rotation from -180 to 180 degrees; null means do not touch it. Small values (under 30) usually look best. Text colours as #RRGGBB, null to keep. label: 2 to 5 English words. note: one sentence in Vietnamese.${criticNotes(input)}${userRequest(input)}`,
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
      const { appliesTo } = answer.adjustment;
      if (existing && !existing.isLocked) {
        patch.push({ op: 'updateLayer', layerId: existing.id, changes: values });
        const others = doc.layers.filter((l) => l.id !== existing.id);
        const toIndex = adjustmentIndex(others, appliesTo, ctx.sourceImages);
        if (doc.layers.indexOf(existing) !== toIndex) patch.push({ op: 'reorderLayer', layerId: existing.id, toIndex });
      } else if (!existing) {
        patch.push({
          op: 'addLayer',
          index: adjustmentIndex(doc.layers, appliesTo, ctx.sourceImages),
          layer: {
            id: uuidv7(),
            kind: 'adjustment',
            name: appliesTo === 'background' ? 'Adjustment · background light' : 'Adjustment · light and color',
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
