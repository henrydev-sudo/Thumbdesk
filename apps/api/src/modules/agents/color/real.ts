import { z } from 'zod';
import * as z4 from 'zod/v4';
import { applyPatch, BLEND_MODES, cleanCurves, hasCurves, isPixelLayer, MAX_CURVE_POINTS, uuidv7, type BlendMode, type DesignDocument, type DocumentPatch, type Layer, type LayerChanges, type SourceImage } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { criticNotes, agentLabel, benchmarkImages, describeLayers, describeProject, designImages, userRequest } from '../shared/agent-inputs.js';
import { adjustment, backgroundBlur } from '../shared/design-helpers.js';
import { clamp, editableLayer, hexOrUndefined } from '../shared/patch-guards.js';
import { systemPrompt } from '../system-prompts.js';

const inputSchema = z.object({ mode: z.enum(['design', 'fix']).default('design'), request: z.string().optional(), critique: z.string().optional() }).passthrough();

const curvePoint = z4.object({ x: z4.number(), y: z4.number() });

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
      exposure: z4.number().nullable(),
      vibrance: z4.number().nullable(),
      temperature: z4.number().nullable(),
      shadows: z4.number().nullable(),
      highlights: z4.number().nullable(),
      vignette: z4.number().nullable(),
      sharpen: z4.number().nullable(),
      /** Tone curves as points from input level x to output level y (0 to 255); null keeps the current curves, all channels null removes them. */
      curves: z4
        .object({
          rgb: z4.array(curvePoint).nullable(),
          red: z4.array(curvePoint).nullable(),
          green: z4.array(curvePoint).nullable(),
          blue: z4.array(curvePoint).nullable(),
        })
        .nullable(),
    })
    .nullable(),
  /** Blur of the background photo only, 0 to 40; null keeps it, 0 removes it. */
  backgroundBlur: z4.number().nullable(),
  blends: z4.array(z4.object({ layerId: z4.string(), blendMode: z4.string() })),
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

/**
 * Adds, changes or removes the blur-only adjustment right above the background photo, so only
 * the background goes soft. Positions are worked out on the design after the earlier ops.
 */
function addBackgroundBlur(doc: DesignDocument, patch: DocumentPatch, blur: number, sources: SourceImage[]): void {
  const existing = backgroundBlur(doc);
  if (existing) {
    if (existing.isLocked || ((existing.blur ?? 0) === blur && existing.isVisible)) return;
    patch.push(blur > 0 ? { op: 'updateLayer', layerId: existing.id, changes: { blur, isVisible: true } } : { op: 'updateLayer', layerId: existing.id, changes: { isVisible: false } });
    return;
  }
  if (blur === 0) return;
  const working = applyPatch(doc, patch);
  const backgroundFiles = new Set(sources.filter((s) => s.layerKind === 'background').map((s) => s.fileId));
  const index = working.layers.findIndex((l) => l.kind === 'image' && backgroundFiles.has(l.fileId));
  // Without a known background photo a blur would soften the person too.
  if (index < 0) return;
  patch.push({
    op: 'addLayer',
    index,
    layer: {
      id: uuidv7(),
      kind: 'adjustment',
      name: 'Adjustment · background blur',
      isVisible: true,
      isLocked: false,
      opacity: 1,
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
      provenance: { origin: 'agent', agentId: 'color' },
      brightness: 0,
      contrast: 0,
      saturation: 0,
      hue: 0,
      blur,
    },
  });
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
      system: systemPrompt('color'),
      images: [...images, ...benchmarks],
      prompt: `${await describeProject(ctx, 'color')}\n\nLayers:\n${describeLayers(doc, ctx)}\n\n${task}
The adjustment layer applies to everything under it. appliesTo: "background" puts it right above the background photo, so only the background changes and the person and props keep their light; "under_text" puts it under the text, so the whole picture changes. Brightness, contrast and saturation from -100 to 100, hue rotation from -180 to 180 degrees. Also: exposure, vibrance (saturation that spares skin), temperature (positive warm, negative cool), shadows (lift or deepen dark parts), highlights (from -100 to 100 each), vignette (darker edges, 0 to 100) and sharpen (0 to 100); null means do not touch it. Small values (under 30) usually look best.
curves: optional tone curves, like Photoshop Curves: each channel is 2 to ${MAX_CURVE_POINTS} points {x, y} from input level x to output level y (0 to 255), left to right, usually starting near {0,0} and ending near {255,255}. "rgb" bends all colours; "red", "green", "blue" bend one colour and act first. A gentle S (e.g. {0,0},{64,52},{192,206},{255,255}) adds punch; lifting the first point (e.g. {0,30}) fades the blacks for a film look. null keeps the current curves; all four channels null removes them.
backgroundBlur (0 to 40) softens only the background photo, so the person stands out like a shallow-focus photo; 6 to 14 is usually enough; 0 removes it; null keeps it.
blends: optional blend modes for photo, shape, drawing or text layers by id (${BLEND_MODES.join(', ')}), e.g. "screen" for a light or fire overlay photo, "multiply" for a dark texture, "overlay" for a colour wash; normal puts a layer back. Use them only when a layer is such an overlay. Text colours as #RRGGBB, null to keep. label: 2 to 5 English words. note: one sentence in Vietnamese.${criticNotes(input)}${userRequest(input)}`,
      schema: answerSchema,
      effort: 'medium',
    });
    const patch: DocumentPatch = [];
    if (answer.adjustment) {
      const a = answer.adjustment;
      const extra = (v: number | null | undefined, min: number, max: number) => (typeof v === 'number' ? Math.round(clamp(v, min, max)) : undefined);
      const extras = Object.fromEntries(
        Object.entries({
          exposure: extra(a.exposure, -100, 100),
          vibrance: extra(a.vibrance, -100, 100),
          temperature: extra(a.temperature, -100, 100),
          shadows: extra(a.shadows, -100, 100),
          highlights: extra(a.highlights, -100, 100),
          vignette: extra(a.vignette, 0, 100),
          sharpen: extra(a.sharpen, 0, 100),
        }).filter(([, v]) => v !== undefined),
      );
      const existing = adjustment(doc);
      // Curves are checked like every number: sorted, on 0 to 255, at most MAX_CURVE_POINTS per channel.
      const curves = a.curves ? cleanCurves(a.curves) : undefined;
      const curveChange: Pick<LayerChanges, 'curves'> = curves ? { curves } : a.curves && hasCurves(existing?.curves) ? { curves: null } : {};
      const values = {
        brightness: Math.round(clamp(a.brightness, -100, 100)),
        contrast: Math.round(clamp(a.contrast, -100, 100)),
        saturation: Math.round(clamp(a.saturation, -100, 100)),
        hue: Math.round(clamp(a.hue, -180, 180)),
        ...extras,
      };
      const { appliesTo } = answer.adjustment;
      if (existing && !existing.isLocked) {
        patch.push({ op: 'updateLayer', layerId: existing.id, changes: { ...values, ...curveChange } });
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
            ...(curves ? { curves } : {}),
          },
        });
      }
    }
    if (typeof answer.backgroundBlur === 'number') addBackgroundBlur(doc, patch, Math.round(clamp(answer.backgroundBlur, 0, 40)), ctx.sourceImages);
    for (const b of answer.blends ?? []) {
      const layer = doc.layers.find((l) => l.id === b.layerId && !l.isLocked);
      const mode = (BLEND_MODES as readonly string[]).includes(b.blendMode) ? (b.blendMode as BlendMode) : undefined;
      if (layer && mode && isPixelLayer(layer) && ('blendMode' in layer ? (layer.blendMode ?? 'normal') : 'normal') !== mode) {
        patch.push({ op: 'updateLayer', layerId: layer.id, changes: { blendMode: mode } });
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
