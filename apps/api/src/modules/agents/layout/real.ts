import { z } from 'zod';
import * as z4 from 'zod/v4';
import type { DocumentPatch, Layer, SourceImage } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { agentLabel, criticNotes, describeLayers, describeProject, designImages, userRequest } from '../shared/agent-inputs.js';
import { clamp, clampX, clampY } from '../shared/patch-guards.js';
import { T, imageSize, photoLayer } from '../shared/design-helpers.js';
import { systemPrompt } from '../system-prompts.js';

const answerSchema = z4.object({
  label: z4.string(),
  note: z4.string(),
  moves: z4.array(z4.object({ layerId: z4.string(), x: z4.number(), y: z4.number(), scaleFactor: z4.number() })),
  addPhotos: z4.array(z4.object({ photoId: z4.string(), x: z4.number(), y: z4.number(), width: z4.number() })),
});

/** Layer name prefix for a photo the agent places, by its zone. */
const PHOTO_NAMES: Record<SourceImage['layerKind'], string> = { background: 'Background', character: 'Character', prop: 'Props', graphic: 'Graphic' };

/** Image layers anywhere in the design, groups included. */
function fileIdsIn(layers: Layer[]): string[] {
  return layers.flatMap((l) => (l.kind === 'image' ? [l.fileId] : l.kind === 'group' ? fileIdsIn(l.children) : []));
}

type Prepared = { label: string; note: string; patch: DocumentPatch | null };

/**
 * Real layout agent: moves and resizes unlocked image and text layers, and places the user's
 * own photos that the design does not use yet (docs/08 #6: a photo the user has comes before
 * a drawn one).
 */
export const layoutAgent = defineAgent<Record<string, unknown>, Record<string, never>, Prepared>({
  id: 'layout',
  needsOption: true,
  inputSchema: z.object({ request: z.string().optional() }).passthrough(),
  outputSchema: z.object({}),
  async prepare(input, ctx) {
    const doc = ctx.document;
    if (!doc) throw new AgentFailure('Chưa có thiết kế để sắp bố cục.');
    const movable = doc.layers.filter((l) => !l.isLocked && (l.kind === 'image' || l.kind === 'text'));
    const used = new Set(fileIdsIn(doc.layers));
    // Backgrounds are the idea agent's to swap; the other zones can be added.
    const unused = ctx.sourceImages.filter((s) => s.layerKind !== 'background' && !used.has(s.fileId));
    if (movable.length === 0 && unused.length === 0) throw new AgentFailure('Không có layer nào di chuyển được. Mở khoá layer rồi chạy lại.');
    const photos = unused.length > 0
      ? `\n\nThe user's own photos that are not in the design yet:\n${unused.map((s) => `- photoId ${s.id}: ${s.layerKind}, "${s.originalFileName}", ${s.width}×${s.height}${s.maskFileId ? ', cut out' : ''}`).join('\n')}\nWhen the request asks for something one of these shows, add that photo with "addPhotos" (top-left x and y, and its width on the canvas) instead of anything else; otherwise leave addPhotos empty.`
      : '';
    const { images } = await designImages(doc, ctx);
    const answer = await getTextProvider().generate({
      purpose: 'layout',
      system: systemPrompt('layout'),
      images,
      prompt: `${await describeProject(ctx, 'layout')}\n\nLayers:\n${describeLayers(doc, ctx)}\n\nPropose a stronger layout: one clear focal point, the face big, text not covering the face, nothing important in the bottom-right corner (YouTube puts the duration label there).
For each layer you move, give its new top-left x and y and a scaleFactor (1 keeps the size, 0.5 to 2). Only unlocked image and text layers. When the user asks for a size ("45% of the height", "twice as big"), work the scaleFactor out from the layer's size and keep to it. label: 2 to 5 English words. note: one sentence in Vietnamese.${photos}${criticNotes(input)}${userRequest(input)}`,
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
    // New photos go under the texts, shapes and drawings at the top, above the other pictures.
    let index = doc.layers.findIndex((l) => l.kind === 'image' || l.kind === 'group' || l.kind === 'adjustment');
    if (index < 0) index = doc.layers.length;
    for (const add of answer.addPhotos) {
      const source = unused.find((s) => s.id === add.photoId);
      if (!source || patch.some((op) => op.op === 'addLayer' && op.layer.kind === 'image' && op.layer.fileId === source.fileId)) continue;
      const scale = clamp(add.width, 60, 1280) / Math.max(1, source.width);
      patch.push({ op: 'addLayer', layer: photoLayer(source, PHOTO_NAMES[source.layerKind], T(clampX(add.x), clampY(add.y), scale)), index });
      index += 1;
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
