import { z } from 'zod';
import * as z4 from 'zod/v4';
import { applyPatch, FADE_PRESETS, fadePreset, groupPatch, isPixelLayer, uuidv7, type DesignDocument, type DocumentPatch, type FadePreset, type Layer, type SourceImage } from '@thumbdesk/shared';
import { AgentFailure, defineAgent, type AgentContext } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { agentLabel, criticNotes, describeLayers, describeProject, designImages, userRequest } from '../shared/agent-inputs.js';
import { clamp, clampX, clampY } from '../shared/patch-guards.js';
import { T, imageSize, photoLayer } from '../shared/design-helpers.js';
import { systemPrompt } from '../system-prompts.js';
import { focusLayerIdOf, onlyFocus, requireFocusLayer } from './focus.js';

const answerSchema = z4.object({
  label: z4.string(),
  note: z4.string(),
  moves: z4.array(z4.object({ layerId: z4.string(), x: z4.number(), y: z4.number(), scaleFactor: z4.number() })),
  addPhotos: z4.array(z4.object({ photoId: z4.string(), x: z4.number(), y: z4.number(), width: z4.number() })),
  /** Soft edges: the layer melts away towards one side ("none" removes its fades). */
  fades: z4.array(z4.object({ layerId: z4.string(), side: z4.string(), size: z4.number() })),
  /** Layers that belong together, listed as one named group in the Layers panel. */
  groups: z4.array(z4.object({ name: z4.string(), layerIds: z4.array(z4.string()) })),
  /** Show a layer only inside the layer right under it (a photo inside big text), or release it. */
  clips: z4.array(z4.object({ layerId: z4.string(), isClipped: z4.boolean() })),
});

/** Layer name prefix for a photo the agent places, by its zone. */
const PHOTO_NAMES: Record<SourceImage['layerKind'], string> = { background: 'Background', character: 'Character', prop: 'Props', graphic: 'Graphic' };

/** Image layers anywhere in the design, groups included. */
function fileIdsIn(layers: Layer[]): string[] {
  return layers.flatMap((l) => (l.kind === 'image' ? [l.fileId] : l.kind === 'group' ? fileIdsIn(l.children) : []));
}

type Prepared = { label: string; note: string; patch: DocumentPatch | null };

/** The moves of the answer as ops, for the layers that may move; the scale stays within 0.5 to 2 (4 when placing one photo). */
function moveOps(moves: z4.infer<typeof answerSchema>['moves'], movable: Layer[], ctx: Pick<AgentContext, 'sourceImages' | 'pictureSizes'>, maxFactor = 2): DocumentPatch {
  const patch: DocumentPatch = [];
  for (const move of moves) {
    const layer = movable.find((l) => l.id === move.layerId);
    if (!layer) continue;
    const f = clamp(move.scaleFactor || 1, 1 / maxFactor, maxFactor);
    const t = layer.transform;
    // The model answers with the new left edge; a mirrored photo is anchored at its right edge.
    const mirroredWidth = layer.kind === 'image' && t.scaleX < 0 ? imageSize(layer, ctx.sourceImages, ctx.pictureSizes).width * Math.abs(t.scaleX) * f : 0;
    const transform = { ...t, x: clampX(move.x) + mirroredWidth, y: clampY(move.y), scaleX: t.scaleX * f, scaleY: t.scaleY * f };
    if (transform.x !== t.x || transform.y !== t.y || f !== 1) patch.push({ op: 'updateLayer', layerId: layer.id, changes: { transform } });
  }
  return patch;
}

/** Fades, groups and clipping from the answer, checked against the design after the moves. */
function addLookOps(doc: DesignDocument, patch: DocumentPatch, answer: Pick<z4.infer<typeof answerSchema>, 'fades' | 'groups' | 'clips'>): void {
  const editable = (id: string) => doc.layers.find((l) => l.id === id && !l.isLocked && isPixelLayer(l));
  const fades = new Map<string, ReturnType<typeof fadePreset>[]>();
  for (const f of answer.fades ?? []) {
    const layer = editable(f.layerId);
    if (!layer) continue;
    if (f.side === 'none') fades.set(layer.id, []);
    else if ((FADE_PRESETS as readonly string[]).includes(f.side)) fades.set(layer.id, [...(fades.get(layer.id) ?? []), fadePreset(f.side as FadePreset, clamp(f.size, 0.1, 0.8))].slice(0, 4));
  }
  for (const [layerId, list] of fades) patch.push({ op: 'updateLayer', layerId, changes: { fades: list } });
  let working = applyPatch(doc, patch);
  for (const c of answer.clips ?? []) {
    const layer = working.layers.find((l) => l.id === c.layerId && !l.isLocked && isPixelLayer(l));
    const below = layer ? working.layers[working.layers.indexOf(layer) + 1] : undefined;
    if (!layer || ('isClipped' in layer && Boolean(layer.isClipped) === c.isClipped)) continue;
    if (c.isClipped && (!below || !isPixelLayer(below))) continue;
    patch.push({ op: 'updateLayer', layerId: layer.id, changes: { isClipped: c.isClipped } });
  }
  working = applyPatch(doc, patch);
  for (const g of answer.groups ?? []) {
    const ids = g.layerIds.filter((id) => working.layers.some((l) => l.id === id && !l.isLocked));
    const ops = ids.length >= 2 ? groupPatch(working, ids, { id: uuidv7(), name: g.name.trim().slice(0, 120) || 'Group' }) : null;
    if (!ops) continue;
    patch.push(...ops);
    working = applyPatch(working, ops);
  }
}

/**
 * Real layout agent: moves and resizes unlocked image and text layers, and places the user's
 * own photos that the design does not use yet (docs/08 #6: a photo the user has comes before
 * a drawn one). With `{ focusLayerId }` ("Place with AI", docs/12 #15) it places only that
 * photo, just added by the user: its position and size, and a fade or clipping for it.
 */
export const layoutAgent = defineAgent<Record<string, unknown>, Record<string, never>, Prepared>({
  id: 'layout',
  needsOption: true,
  inputSchema: z.object({ request: z.string().optional() }).passthrough(),
  outputSchema: z.object({}),
  async prepare(input, ctx) {
    const doc = ctx.document;
    if (!doc) throw new AgentFailure('Chưa có thiết kế để sắp bố cục.');
    const focusLayerId = focusLayerIdOf(input);
    if (focusLayerId) return placeOne(doc, requireFocusLayer(doc, focusLayerId).id, input, ctx);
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
For each layer you move, give its new top-left x and y and a scaleFactor (1 keeps the size, 0.5 to 2). Only unlocked image and text layers.
Further tools, each optional (empty list when not needed):
- fades: a photo's hard edge melts into the background. side is one of ${FADE_PRESETS.join(', ')} or none; size is the share of the layer that fades, 0.1 to 0.8. Typical: a person cut off at the bottom edge gets side "bottom", size 0.25.
- groups: name a set of layers that belong together (the person and the glow behind them, a text and its badge) so the user can move them as one. At least two unlocked layers per group.
- clips: isClipped true shows a photo or shape only inside the layer right under it, e.g. a texture photo right above big text fills the letters. Only when that layer is right under it. When the user asks for a size ("45% of the height", "twice as big"), work the scaleFactor out from the layer's size and keep to it. label: 2 to 5 English words. note: one sentence in Vietnamese.${photos}${criticNotes(input)}${userRequest(input)}`,
      schema: answerSchema,
      effort: 'medium',
    });
    const patch = moveOps(answer.moves, movable, ctx);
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
    addLookOps(doc, patch, answer);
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

/**
 * "Place with AI": the model sees the design and places the one photo the user just added.
 * Whatever it answers, only ops on that layer reach the proposal.
 */
async function placeOne(doc: DesignDocument, layerId: string, input: Record<string, unknown>, ctx: AgentContext): Promise<Prepared> {
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer || layer.kind !== 'image') throw new AgentFailure('Place with AI chỉ đặt layer ảnh.');
  const size = imageSize(layer, ctx.sourceImages, ctx.pictureSizes);
  const { images } = await designImages(doc, ctx);
  const answer = await getTextProvider().generate({
    purpose: 'layout.place',
    system: systemPrompt('layout'),
    images,
    prompt: `${await describeProject(ctx, 'layout')}\n\nLayers:\n${describeLayers(doc, ctx)}\n\nThe user just added the photo layer ${layer.id} ("${layer.name}", ${Math.round(size.width * Math.abs(layer.transform.scaleX))}×${Math.round(size.height * Math.abs(layer.transform.scaleY))} on the canvas now). Place only this layer so it works with the rest of the design: give one entry in "moves" for it with its new top-left x and y and a scaleFactor (0.25 to 4; 1 keeps the size). Keep the face big and clear of the text, nothing important in the bottom-right corner (YouTube puts the duration label there). Do not move or change any other layer.
Optional, for this layer only (empty lists otherwise): fades (side one of ${FADE_PRESETS.join(', ')} or none, size 0.1 to 0.8) when its hard edge should melt into the background; clips (isClipped true) only when the layer right under it should frame it. Leave addPhotos and groups empty. label: 2 to 5 English words. note: one sentence in Vietnamese.${userRequest(input)}`,
    schema: answerSchema,
    effort: 'medium',
  });
  const patch = moveOps(answer.moves.filter((m) => m.layerId === layerId), [layer], ctx, 4);
  addLookOps(doc, patch, { fades: answer.fades.filter((f) => f.layerId === layerId), clips: answer.clips.filter((c) => c.layerId === layerId), groups: [] });
  const kept = onlyFocus(patch, layerId);
  return { label: agentLabel('layout', `placed ${layer.name}`.slice(0, 60)), note: answer.note.trim(), patch: kept.length > 0 ? kept : null };
}
