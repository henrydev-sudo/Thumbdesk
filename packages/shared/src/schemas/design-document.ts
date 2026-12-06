import { z } from 'zod';
import { ACTIVE_AGENT_IDS, AGENT_IDS, CANVAS_HEIGHT, CANVAS_WIDTH, type AgentId } from '../constants.js';

export const agentIdSchema = z.enum(AGENT_IDS);
export const activeAgentIdSchema = z.enum(ACTIVE_AGENT_IDS);

export const provenanceSchema = z.object({
  origin: z.enum(['user_photo', 'user', 'agent']),
  /** Set when the layer comes from an uploaded source image. */
  sourceImageId: z.string().optional(),
  /** Set when an agent created the layer, or did the AI step on a user photo (e.g. cut-out). */
  agentId: agentIdSchema.optional(),
  /** The user who pressed Keep on the agent's proposal. */
  approvedByUserId: z.string().optional(),
  /** Short fixed label such as "AI cut-out" or "Simulated cut-out". */
  note: z.string().optional(),
  /** Who changed the layer after it was made, in order, without repeats. Server-managed. */
  editedBy: z.array(z.union([z.literal('user'), agentIdSchema])).optional(),
  /** Id of the layer this one was duplicated from. Server-managed. */
  copyOf: z.string().optional(),
});

export type Provenance = z.infer<typeof provenanceSchema>;

export const transformSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  scaleX: z.number().finite().refine((v) => v !== 0, 'scale cannot be 0'),
  scaleY: z.number().finite().refine((v) => v !== 0, 'scale cannot be 0'),
  /** Degrees, clockwise, around the layer's top-left corner. */
  rotation: z.number().finite(),
});

export type Transform = z.infer<typeof transformSchema>;

const layerBaseShape = {
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  isVisible: z.boolean(),
  isLocked: z.boolean(),
  opacity: z.number().min(0).max(1),
  transform: transformSchema,
  provenance: provenanceSchema,
};

export const shadowSchema = z.object({
  color: z.string(),
  blur: z.number().min(0).max(200),
  x: z.number().finite(),
  y: z.number().finite(),
});

/** Most marks (eraser strokes, cut areas, smoothing strokes, brush strokes) one layer may carry. */
export const MAX_MARKS_PER_LAYER = 120;
/** Most points in one mark. Strokes are simplified to fit before they are saved. */
export const MAX_MARK_POINTS = 240;

/** A line or an outline as x,y pairs, in the layer's own units (before its transform). */
const pointListSchema = (minPoints: number) =>
  z
    .array(z.number().finite())
    .min(minPoints * 2)
    .max(MAX_MARK_POINTS * 2)
    .refine((v) => v.length % 2 === 0, 'points come in x,y pairs');

/**
 * A part of a layer (photo, text, shape or brush drawing) the user removed by hand. A
 * stored photo is never changed (CLAUDE.md trust rule 1): the renderers hide these parts
 * every time they draw the layer, so text stays editable and shapes stay resizable.
 * Every cut only ever hides more, so the order of the cuts does not change the result.
 * `stroke` is an eraser line; `area` is an outline from the Lasso or Pen tool, which either
 * removes what is inside it or keeps only what is inside it.
 */
export const cutSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('stroke'), points: pointListSchema(2), width: z.number().min(0.001).max(4000) }),
  z.object({ type: z.literal('area'), points: pointListSchema(3), isKept: z.boolean() }),
]);
export type Cut = z.infer<typeof cutSchema>;

/** A line along which a photo layer is softened (the Retouch tool). `blur` is the softening radius in the photo's pixels. */
export const smoothSchema = z.object({ points: pointListSchema(2), width: z.number().min(0.5).max(4000), blur: z.number().min(0.5).max(400) });
export type Smooth = z.infer<typeof smoothSchema>;

/**
 * A line along which a photo layer is painted over with another part of the same photo
 * (the Retouch tool's Clone mode): each point on the line shows the photo `dx`, `dy` away,
 * in whole photo pixels. Used to cover a scratch, a spot or a stray object with what is
 * next to it.
 */
export const cloneSchema = z.object({
  points: pointListSchema(2),
  width: z.number().min(0.5).max(4000),
  dx: z.number().int().min(-20000).max(20000),
  dy: z.number().int().min(-20000).max(20000),
});
export type Clone = z.infer<typeof cloneSchema>;

/** Most effects one layer may carry. */
export const MAX_EFFECTS_PER_LAYER = 8;
export const EFFECT_KINDS = ['stroke', 'shadow', 'glow', 'rimLight', 'light'] as const;
export type EffectKind = (typeof EFFECT_KINDS)[number];

const effectBase = { id: z.string().min(1).max(60), isVisible: z.boolean() };
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const strength = z.number().min(0).max(1);

/**
 * A sub-layer of one layer (docs/10): drawn again from the layer's own pixels every time, so
 * the photo underneath is never changed (CLAUDE.md trust rule 1). Sizes are in design units.
 */
export const layerEffectSchema = z.discriminatedUnion('kind', [
  /** An outline outside the layer's edge: the white "sticker" border around a cut-out person. */
  z.object({ ...effectBase, kind: z.literal('stroke'), color: hexColor, size: z.number().min(1).max(60), opacity: strength }),
  /** The layer's shape, blurred and moved, under the layer. Angle in degrees, 90 is straight down. */
  z.object({ ...effectBase, kind: z.literal('shadow'), color: hexColor, opacity: strength, angle: z.number().min(-180).max(180), distance: z.number().min(0).max(200), blur: z.number().min(0).max(100) }),
  /** A soft light around the layer's edge, under the layer. */
  z.object({ ...effectBase, kind: z.literal('glow'), color: hexColor, opacity: strength, size: z.number().min(1).max(100) }),
  /** Light along the inside of the layer's edge (Inner Glow in Photoshop): a rim light on a person. */
  z.object({ ...effectBase, kind: z.literal('rimLight'), color: hexColor, opacity: strength, size: z.number().min(1).max(100) }),
  /** Light and colour of this layer only (an adjustment clipped to the layer in Photoshop). */
  z.object({
    ...effectBase,
    kind: z.literal('light'),
    brightness: z.number().min(-100).max(100),
    contrast: z.number().min(-100).max(100),
    saturation: z.number().min(-100).max(100),
    hue: z.number().min(-180).max(180),
  }),
]);
export type LayerEffect = z.infer<typeof layerEffectSchema>;
const effectsSchema = z.array(layerEffectSchema).max(MAX_EFFECTS_PER_LAYER);

export const imageLayerSchema = z.object({
  ...layerBaseShape,
  kind: z.literal('image'),
  fileId: z.string().min(1),
  maskFileId: z.string().min(1).optional(),
  /**
   * The photo with earlier hand edits (and the cut-out mask) merged in: a new file the server
   * made, so the layer could take more marks. The original stays in fileId, untouched.
   * Renderers draw this file in its place and do not apply the mask again.
   */
  editedFileId: z.string().min(1).optional(),
  /** Parts removed by hand, applied after the cut-out mask, the smoothing and the cloning. */
  cuts: z.array(cutSchema).max(MAX_MARKS_PER_LAYER).optional(),
  smooths: z.array(smoothSchema).max(MAX_MARKS_PER_LAYER).optional(),
  clones: z.array(cloneSchema).max(MAX_MARKS_PER_LAYER).optional(),
  /** Outline, shadow, glow, rim light and light of this layer (docs/10). Absent: none. */
  effects: effectsSchema.optional(),
});

export const TEXT_ALIGNS = ['left', 'center', 'right'] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];
/** Line height as a multiple of the font size when a text layer does not set its own. */
export const DEFAULT_TEXT_LINE_HEIGHT = 1.12;
/**
 * Italic text is the font slanted 12° to the right around each line's baseline (x moves by
 * ITALIC_SLANT × height above the baseline). The fonts ship no italic files, so every
 * renderer slants the same way and the browser, the server and the PSD agree.
 */
export const ITALIC_SLANT = Math.tan((12 * Math.PI) / 180);

export const textLayerSchema = z.object({
  ...layerBaseShape,
  kind: z.literal('text'),
  text: z.string().max(200),
  fontFamily: z.string().min(1),
  fontSize: z.number().min(4).max(600),
  fill: z.string(),
  strokeColor: z.string().optional(),
  strokeWidth: z.number().min(0).max(80).optional(),
  shadow: shadowSchema.optional(),
  /** Parts removed by hand with the Eraser, Lasso or Pen, in multiples of the font size (see cutScale), so they follow a resize. */
  cuts: z.array(cutSchema).max(MAX_MARKS_PER_LAYER).optional(),
  /** How the lines sit inside the layer's box. Absent: left. */
  align: z.enum(TEXT_ALIGNS).optional(),
  /** Extra space between letters, in font pixels. Absent: 0. */
  letterSpacing: z.number().min(-20).max(200).optional(),
  /** Line height as a multiple of the font size. Absent: DEFAULT_TEXT_LINE_HEIGHT. */
  lineHeight: z.number().min(0.6).max(3).optional(),
  /** Slanted letters, drawn as a 12° skew of the font (every renderer and the PSD use the same slant). Absent: upright. */
  italic: z.boolean().optional(),
  effects: effectsSchema.optional(),
});

export const SHAPE_KINDS = ['rectangle', 'ellipse', 'arrow', 'polygon'] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];

/**
 * A drawn shape. It fills its width × height box (local units, before the transform); an
 * arrow points from the left edge to the right edge, so its direction is the rotation.
 * Resizing changes width and height, not the scale, so the outline keeps its width.
 */
export const shapeLayerSchema = z.object({
  ...layerBaseShape,
  kind: z.literal('shape'),
  shape: z.enum(SHAPE_KINDS),
  width: z.number().min(1).max(4000),
  height: z.number().min(1).max(4000),
  /** False draws the outline only (a frame or a ring). */
  isFilled: z.boolean(),
  fill: z.string(),
  strokeColor: z.string(),
  /** 0 means no outline. */
  strokeWidth: z.number().min(0).max(80),
  /** A polygon's corners as fractions (0 to 1) of the box, so resizing the box resizes the outline. */
  points: pointListSchema(3).optional(),
  /** Parts removed by hand, as fractions of the box (see cutScale), so they follow a resize. */
  cuts: z.array(cutSchema).max(MAX_MARKS_PER_LAYER).optional(),
  effects: effectsSchema.optional(),
});

/** One brush line. An eraser line removes what earlier lines of the same layer painted. */
export const paintStrokeSchema = z.object({ points: pointListSchema(2), width: z.number().min(0.5).max(400), color: z.string(), isEraser: z.boolean() });
export type PaintStroke = z.infer<typeof paintStrokeSchema>;

/**
 * Freehand drawing made with the Brush tool: lines in the layer's own units, drawn in order.
 * `width` and `height` are the box around the painted lines, kept by the editor so the
 * selection frame fits the drawing.
 */
export const paintLayerSchema = z.object({
  ...layerBaseShape,
  kind: z.literal('paint'),
  width: z.number().min(1).max(4000),
  height: z.number().min(1).max(4000),
  strokes: z.array(paintStrokeSchema).min(1).max(MAX_MARKS_PER_LAYER),
  /** Outlined areas removed or kept with the Lasso or Pen. Eraser lines are strokes. */
  cuts: z.array(cutSchema).max(MAX_MARKS_PER_LAYER).optional(),
  effects: effectsSchema.optional(),
});

/** A rectangle on the canvas, in design units. */
export const regionSchema = z.object({
  x: z.number().min(0).max(CANVAS_WIDTH),
  y: z.number().min(0).max(CANVAS_HEIGHT),
  width: z.number().min(1).max(CANVAS_WIDTH),
  height: z.number().min(1).max(CANVAS_HEIGHT),
});

export type Region = z.infer<typeof regionSchema>;

/** Keeps a rectangle on the canvas and at least 1 unit wide and high. */
export function clampRegion(r: Region): Region {
  const left = Math.min(Math.max(0, r.x), CANVAS_WIDTH - 1);
  const top = Math.min(Math.max(0, r.y), CANVAS_HEIGHT - 1);
  const right = Math.min(Math.max(left + 1, r.x + r.width), CANVAS_WIDTH);
  const bottom = Math.min(Math.max(top + 1, r.y + r.height), CANVAS_HEIGHT);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export const adjustmentLayerSchema = z.object({
  ...layerBaseShape,
  kind: z.literal('adjustment'),
  /** Set when the adjustment only changes one area of the canvas. Absent: the whole canvas. */
  region: regionSchema.optional(),
  /** -100..100 */
  brightness: z.number().min(-100).max(100),
  /** -100..100 */
  contrast: z.number().min(-100).max(100),
  /** -100..100 */
  saturation: z.number().min(-100).max(100),
  /** -180..180 degrees */
  hue: z.number().min(-180).max(180),
});

export type ImageLayer = z.infer<typeof imageLayerSchema>;
export type TextLayer = z.infer<typeof textLayerSchema>;
export type ShapeLayer = z.infer<typeof shapeLayerSchema>;
export type AdjustmentLayer = z.infer<typeof adjustmentLayerSchema>;
export type PaintLayer = z.infer<typeof paintLayerSchema>;
export type GroupLayer = z.infer<z.ZodObject<typeof layerBaseShape>> & { kind: 'group'; children: Layer[] };
export type Layer = ImageLayer | TextLayer | ShapeLayer | AdjustmentLayer | PaintLayer | GroupLayer;

export const layerSchema: z.ZodType<Layer> = z.lazy(() =>
  z.union([
    imageLayerSchema,
    textLayerSchema,
    shapeLayerSchema,
    adjustmentLayerSchema,
    paintLayerSchema,
    z.object({ ...layerBaseShape, kind: z.literal('group'), children: z.array(layerSchema) }),
  ]),
);

export const designDocumentSchema = z.object({
  width: z.literal(CANVAS_WIDTH),
  height: z.literal(CANVAS_HEIGHT),
  /** layers[0] is the top layer. */
  layers: z.array(layerSchema),
});

export type DesignDocument = z.infer<typeof designDocumentSchema>;

/** Fields a patch may change. Never id, kind or provenance: provenance is set by the server. */
export const layerChangesSchema = z
  .object({
    name: z.string().min(1).max(120),
    isVisible: z.boolean(),
    isLocked: z.boolean(),
    opacity: z.number().min(0).max(1),
    transform: transformSchema,
    fileId: z.string().min(1),
    maskFileId: z.string().min(1),
    editedFileId: z.string().min(1),
    text: z.string().max(200),
    fontFamily: z.string().min(1),
    fontSize: z.number().min(4).max(600),
    fill: z.string(),
    strokeColor: z.string(),
    strokeWidth: z.number().min(0).max(80),
    shadow: shadowSchema,
    width: z.number().min(1).max(4000),
    height: z.number().min(1).max(4000),
    isFilled: z.boolean(),
    region: regionSchema,
    brightness: z.number().min(-100).max(100),
    contrast: z.number().min(-100).max(100),
    saturation: z.number().min(-100).max(100),
    hue: z.number().min(-180).max(180),
    cuts: z.array(cutSchema).max(MAX_MARKS_PER_LAYER),
    smooths: z.array(smoothSchema).max(MAX_MARKS_PER_LAYER),
    clones: z.array(cloneSchema).max(MAX_MARKS_PER_LAYER),
    align: z.enum(TEXT_ALIGNS),
    letterSpacing: z.number().min(-20).max(200),
    lineHeight: z.number().min(0.6).max(3),
    italic: z.boolean(),
    points: pointListSchema(3),
    strokes: z.array(paintStrokeSchema).min(1).max(MAX_MARKS_PER_LAYER),
    effects: effectsSchema,
  })
  .partial()
  .strict();

export type LayerChanges = z.infer<typeof layerChangesSchema>;

export const patchOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('addLayer'),
    layer: layerSchema,
    index: z.number().int().min(0),
    /** Set when the user duplicates a layer: the id of the layer this one copies. The server checks it and keeps that layer's provenance. */
    copyOf: z.string().min(1).optional(),
  }),
  z.object({ op: z.literal('removeLayer'), layerId: z.string() }),
  z.object({ op: z.literal('updateLayer'), layerId: z.string(), changes: layerChangesSchema }),
  z.object({ op: z.literal('reorderLayer'), layerId: z.string(), toIndex: z.number().int().min(0) }),
]);

export type PatchOp = z.infer<typeof patchOpSchema>;

export const documentPatchSchema = z.array(patchOpSchema).min(1).max(200);
export type DocumentPatch = z.infer<typeof documentPatchSchema>;

export class PatchError extends Error {
  override name = 'PatchError';
}

/** Patches act on top-level layers. Groups are written whole (addLayer/removeLayer). */
function indexOf(layers: Layer[], layerId: string): number {
  const index = layers.findIndex((l) => l.id === layerId);
  if (index < 0) throw new PatchError(`Layer ${layerId} not found`);
  return index;
}

function applyOp(layers: Layer[], op: PatchOp): Layer[] {
  const next = [...layers];
  switch (op.op) {
    case 'addLayer': {
      if (next.some((l) => l.id === op.layer.id)) throw new PatchError(`Layer ${op.layer.id} already exists`);
      next.splice(Math.min(op.index, next.length), 0, op.layer);
      return next;
    }
    case 'removeLayer': {
      next.splice(indexOf(next, op.layerId), 1);
      return next;
    }
    case 'updateLayer': {
      const i = indexOf(next, op.layerId);
      const current = next[i] as Layer;
      for (const key of Object.keys(op.changes)) {
        if (!(key in current) && !isOptionalKeyFor(current, key)) {
          throw new PatchError(`Field ${key} does not apply to a ${current.kind} layer`);
        }
      }
      const updated = { ...current, ...op.changes } as Layer;
      // A merged picture belongs to the photo it was made from: another photo drops it.
      if (updated.kind === 'image' && current.kind === 'image' && updated.fileId !== current.fileId && op.changes.editedFileId === undefined) {
        delete updated.editedFileId;
      }
      next[i] = updated;
      return next;
    }
    case 'reorderLayer': {
      const i = indexOf(next, op.layerId);
      const [moved] = next.splice(i, 1);
      next.splice(Math.min(op.toIndex, next.length), 0, moved as Layer);
      return next;
    }
  }
}

const OPTIONAL_KEYS: Record<Layer['kind'], string[]> = {
  image: ['maskFileId', 'editedFileId', 'cuts', 'smooths', 'clones', 'effects'],
  text: ['strokeColor', 'strokeWidth', 'shadow', 'align', 'letterSpacing', 'lineHeight', 'italic', 'cuts', 'effects'],
  shape: ['points', 'cuts', 'effects'],
  adjustment: ['region'],
  paint: ['cuts', 'effects'],
  group: [],
};

function isOptionalKeyFor(layer: Layer, key: string): boolean {
  return OPTIONAL_KEYS[layer.kind].includes(key);
}

export function applyPatch(doc: DesignDocument, patch: DocumentPatch): DesignDocument {
  let layers = doc.layers;
  for (const op of patch) layers = applyOp(layers, op);
  return { ...doc, layers };
}

/** Builds the patch that undoes `patch` when applied to applyPatch(doc, patch). */
export function invertPatch(doc: DesignDocument, patch: DocumentPatch): DocumentPatch {
  const inverse: PatchOp[] = [];
  let layers = doc.layers;
  for (const op of patch) {
    switch (op.op) {
      case 'addLayer':
        inverse.unshift({ op: 'removeLayer', layerId: op.layer.id });
        break;
      case 'removeLayer': {
        const i = indexOf(layers, op.layerId);
        inverse.unshift({ op: 'addLayer', layer: layers[i] as Layer, index: i });
        break;
      }
      case 'updateLayer': {
        const current = layers[indexOf(layers, op.layerId)] as Record<string, unknown>;
        const previous: Record<string, unknown> = {};
        for (const key of Object.keys(op.changes)) previous[key] = current[key];
        const restorable = Object.fromEntries(Object.entries(previous).filter(([, v]) => v !== undefined));
        inverse.unshift({ op: 'updateLayer', layerId: op.layerId, changes: restorable as LayerChanges });
        // Keys that were absent before cannot be "unset" by updateLayer; restore the whole layer instead.
        if (Object.keys(restorable).length !== Object.keys(previous).length) {
          const i = indexOf(layers, op.layerId);
          inverse.shift();
          inverse.unshift(
            { op: 'removeLayer', layerId: op.layerId },
            { op: 'addLayer', layer: layers[i] as Layer, index: i },
          );
        }
        break;
      }
      case 'reorderLayer':
        inverse.unshift({ op: 'reorderLayer', layerId: op.layerId, toIndex: indexOf(layers, op.layerId) });
        break;
    }
    layers = applyOp(layers, op);
  }
  return inverse;
}

export function findLayer(doc: DesignDocument, layerId: string): Layer | undefined {
  return doc.layers.find((l) => l.id === layerId);
}

/** Ids of top-level layers a patch touches, with what happened to each. */
export function touchedLayers(patch: DocumentPatch): Array<{ layerId: string; how: 'added' | 'removed' | 'updated' | 'moved' }> {
  return patch.map((op) =>
    op.op === 'addLayer'
      ? { layerId: op.layer.id, how: 'added' as const }
      : { layerId: op.layerId, how: op.op === 'removeLayer' ? ('removed' as const) : op.op === 'updateLayer' ? ('updated' as const) : ('moved' as const) },
  );
}

export type Actor = { type: 'user'; userId: string } | { type: 'agent'; agentId: AgentId; approvedByUserId: string };

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const keysB = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  return keysA.length === keysB.length && keysA.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * True when `copy` is `source` again under a new id: the same kind and content. A copy may
 * differ in name, place (transform), visibility and lock only. Groups are not copied.
 */
export function isLayerCopy(copy: Layer, source: Layer): boolean {
  if (copy.kind === 'group' || source.kind === 'group' || copy.id === source.id) return false;
  const content = (layer: Layer) => ({ ...layer, id: '', name: '', transform: null, provenance: null, isVisible: true, isLocked: false });
  return sameValue(content(copy), content(source));
}

function withEditor(p: Provenance, editor: 'user' | AgentId): Provenance {
  const editedBy = p.editedBy ?? [];
  return editedBy.includes(editor) ? p : { ...p, editedBy: [...editedBy, editor] };
}

/**
 * Sets provenance on every layer the patch adds or updates. Provenance is never taken from
 * the client and `agent` is never turned into `user` (CLAUDE.md trust rule 3).
 * `sourceImageByFileId` maps an uploaded original's file id to its source image id.
 */
export function stampProvenance(
  before: DesignDocument,
  after: DesignDocument,
  patch: DocumentPatch,
  actor: Actor,
  sourceImageByFileId: ReadonlyMap<string, string>,
): DesignDocument {
  const editor = actor.type === 'user' ? 'user' : actor.agentId;
  const layers = after.layers.map((layer) => {
    const touched = patch.filter((op) => (op.op === 'addLayer' ? op.layer.id : op.layerId) === layer.id);
    if (touched.length === 0) return layer;
    const existed = before.layers.find((l) => l.id === layer.id);
    if (existed && touched.every((op) => op.op === 'reorderLayer')) {
      return { ...layer, provenance: withEditor(existed.provenance, editor) };
    }
    if (existed) {
      // Updated (or removed and re-added by an undo): keep the original provenance.
      const restoredWhole = touched.some((op) => op.op === 'addLayer');
      if (restoredWhole) return { ...layer, provenance: existed.provenance };
      let provenance = withEditor(existed.provenance, editor);
      // Swapping the picture of a photo layer points the provenance at the new photo.
      if (layer.kind === 'image' && existed.kind === 'image' && layer.fileId !== existed.fileId) {
        const swapped = sourceImageByFileId.get(layer.fileId);
        if (swapped) provenance = { ...provenance, sourceImageId: swapped };
      }
      return { ...layer, provenance };
    }
    // Newly added layer.
    const sourceImageId = layer.kind === 'image' ? sourceImageByFileId.get(layer.fileId) : undefined;
    const incoming = layer.provenance;
    if (actor.type === 'user') {
      // A checked copy keeps the record of who made the layer it copies: an agent's layer
      // stays an agent's layer, and the copying is noted as the user's edit.
      const copyOf = touched.find((op) => op.op === 'addLayer')?.copyOf;
      const source = copyOf ? before.layers.find((l) => l.id === copyOf) : undefined;
      if (source && isLayerCopy(layer, source)) return { ...layer, provenance: { ...withEditor(source.provenance, 'user'), copyOf: source.id } };
      // Client-sent provenance is ignored. Undo/redo restore stored layers and are not stamped.
      return { ...layer, provenance: sourceImageId ? { origin: 'user_photo' as const, sourceImageId } : { origin: 'user' as const } };
    }
    if (sourceImageId) {
      return {
        ...layer,
        provenance: { ...incoming, origin: 'user_photo' as const, sourceImageId, agentId: actor.agentId, approvedByUserId: actor.approvedByUserId },
      };
    }
    return {
      ...layer,
      provenance: { ...incoming, origin: 'agent' as const, agentId: actor.agentId, approvedByUserId: actor.approvedByUserId },
    };
  });
  return { ...after, layers };
}
