import { z } from 'zod';
import * as z4 from 'zod/v4';
import type { DocumentPatch } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { agentLabel, criticNotes, describeLayers, describeProject, designImages, SYSTEM_BASE, userRequest } from '../shared/agent-inputs.js';
import { clamp, clampX, clampY } from '../shared/patch-guards.js';
import { imageSize } from '../shared/design-helpers.js';

const answerSchema = z4.object({
  label: z4.string(),
  note: z4.string(),
  moves: z4.array(z4.object({ layerId: z4.string(), x: z4.number(), y: z4.number(), scaleFactor: z4.number() })),
});

type Prepared = { label: string; note: string; patch: DocumentPatch | null };

/** Real layout agent: moves and resizes unlocked image and text layers. */
export const layoutAgent = defineAgent<Record<string, unknown>, Record<string, never>, Prepared>({
  id: 'layout',
  needsOption: true,
  inputSchema: z.object({ request: z.string().optional() }).passthrough(),
  outputSchema: z.object({}),
  async prepare(input, ctx) {
    const doc = ctx.document;
    if (!doc) throw new AgentFailure('Chưa có thiết kế để sắp bố cục.');
    const movable = doc.layers.filter((l) => !l.isLocked && (l.kind === 'image' || l.kind === 'text'));
    if (movable.length === 0) throw new AgentFailure('Không có layer nào di chuyển được. Mở khoá layer rồi chạy lại.');
    const { images } = await designImages(doc, ctx);
    const answer = await getTextProvider().generate({
      purpose: 'layout',
      system: `${SYSTEM_BASE}\nYou are the layout agent. You move and resize layers; you do not change text, colours or pictures.`,
      images,
      prompt: `${await describeProject(ctx, 'layout')}\n\nLayers:\n${describeLayers(doc, ctx)}\n\nPropose a stronger layout: one clear focal point, the face big, text not covering the face, nothing important in the bottom-right corner (YouTube puts the duration label there).
For each layer you move, give its new top-left x and y and a scaleFactor (1 keeps the size, 0.5 to 2). Only unlocked image and text layers. label: 2 to 5 English words. note: one sentence in Vietnamese.${criticNotes(input)}${userRequest(input)}`,
      schema: answerSchema,
      effort: 'medium',
    });
    const patch: DocumentPatch = [];
    for (const move of answer.moves) {
      const layer = movable.find((l) => l.id === move.layerId);
      if (!layer) continue;
      const f = clamp(move.scaleFactor || 1, 0.5, 2);
      const t = layer.transform;
      // The model answers with the new left edge; a mirrored photo is anchored at its right edge.
      const mirroredWidth = layer.kind === 'image' && t.scaleX < 0 ? imageSize(layer, ctx.sourceImages, ctx.pictureSizes).width * Math.abs(t.scaleX) * f : 0;
      const transform = { ...t, x: clampX(move.x) + mirroredWidth, y: clampY(move.y), scaleX: t.scaleX * f, scaleY: t.scaleY * f };
      if (transform.x !== t.x || transform.y !== t.y || f !== 1) patch.push({ op: 'updateLayer', layerId: layer.id, changes: { transform } });
    }
    return { label: agentLabel('layout', answer.label.trim().slice(0, 60) || 'new layout'), note: answer.note.trim(), patch: patch.length > 0 ? patch : null };
  },
  async run(_input, _ctx, prepared) {
    return {
      resultNote: prepared.patch ? 'Đã đề xuất bố cục mới' : 'Bố cục hiện tại đã ổn, không đề xuất đổi',
      output: {},
      proposal: prepared,
    };
  },
});
