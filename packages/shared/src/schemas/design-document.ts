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

export const imageLayerSchema = z.object({
  ...layerBaseShape,
  kind: z.literal('image'),
  fileId: z.string().min(1),
  maskFileId: z.string().min(1).optional(),
});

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
});

export const SHAPE_KINDS = ['rectangle', 'ellipse', 'arrow'] as const;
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
export type GroupLayer = z.infer<z.ZodObject<typeof layerBaseShape>> & { kind: 'group'; children: Layer[] };
export type Layer = ImageLayer | TextLayer | ShapeLayer | AdjustmentLayer | GroupLayer;

export const layerSchema: z.ZodType<Layer> = z.lazy(() =>
  z.union([
    imageLayerSchema,
    textLayerSchema,
    shapeLayerSchema,
    adjustmentLayerSchema,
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
  })
  .partial()
  .strict();

export type LayerChanges = z.infer<typeof layerChangesSchema>;

export const patchOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('addLayer'), layer: layerSchema, index: z.number().int().min(0) }),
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
      next[i] = { ...current, ...op.changes } as Layer;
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
  image: ['maskFileId'],
  text: ['strokeColor', 'strokeWidth', 'shadow'],
  shape: [],
  adjustment: ['region'],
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
