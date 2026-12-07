import { z } from 'zod';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from '../constants.js';
import type { Layer, Provenance, Transform } from '../schemas/design-document.js';
import { toLocal } from './marks.js';

/**
 * AI photo edits (docs/12 #1 and #11): the Image agent changes the picture of one photo layer
 * on fal.ai. Each is a proposal: the result is a new file, the original never changes, and the
 * edited picture becomes a new layer just above the photo (which is hidden) only when the
 * user keeps it.
 */
export const PHOTO_EDIT_KINDS = ['expand', 'remove', 'sharpen', 'expression', 'relight'] as const;
export type PhotoEditKind = (typeof PHOTO_EDIT_KINDS)[number];

/** Edits that change a person's face: only on photos the user uploaded, and named in the ownership statement. */
export const FACE_EDIT_KINDS = ['expression', 'relight'] as const satisfies readonly PhotoEditKind[];
export type FaceEditKind = (typeof FACE_EDIT_KINDS)[number];

export function isFaceEdit(kind: PhotoEditKind): kind is FaceEditKind {
  return (FACE_EDIT_KINDS as readonly string[]).includes(kind);
}

export const PHOTO_EDIT_LABELS: Record<PhotoEditKind, string> = {
  expand: 'Expand to fill the frame with AI',
  remove: 'Remove with AI',
  sharpen: 'Sharpen with AI',
  expression: 'Change expression',
  relight: 'Relight to match the background',
};

/** The short expressions the user picks from; a free text can be added or used alone. */
export const EXPRESSION_PRESETS = ['surprised', 'happy', 'angry', 'scared', 'sad', 'confident'] as const;
export type ExpressionPreset = (typeof EXPRESSION_PRESETS)[number];
export const EXPRESSION_LABELS: Record<ExpressionPreset, string> = {
  surprised: 'More surprised',
  happy: 'Happier',
  angry: 'Angrier',
  scared: 'Scared',
  sad: 'Sad',
  confident: 'Confident',
};

/** The fixed note on a layer an AI edit made; shown in Layers, PSD layer names and the records. */
export const PHOTO_EDIT_NOTES: Record<PhotoEditKind, string> = {
  expand: 'AI edit: expand',
  remove: 'AI edit: remove',
  sharpen: 'AI edit: sharpen',
  expression: 'AI edited face: expression',
  relight: 'AI edited face: relight',
};
const SIMULATED_PREFIX = 'Simulated ';
const NOTE_SEPARATOR = ' · ';
/** A chain of edits on one picture keeps at most this many notes (the oldest go first). */
const MAX_EDIT_NOTES = 6;

/** One part of a layer note that an AI edit wrote, simulated or not. */
function isEditPart(part: string): boolean {
  const plain = part.startsWith(SIMULATED_PREFIX) ? part.slice(SIMULATED_PREFIX.length) : part;
  return (Object.values(PHOTO_EDIT_NOTES) as string[]).includes(plain);
}

/** The AI edit notes of a layer, in the order the edits were made. */
export function photoEditNotes(provenance: Pick<Provenance, 'note'>): string[] {
  return (provenance.note ?? '').split(NOTE_SEPARATOR).filter(isEditPart);
}

/**
 * The note of an edited picture: the earlier edits of the picture it was made from, then this
 * one. A face edited and then expanded still says that its face was edited.
 */
export function photoEditNote(from: Pick<Provenance, 'note'>, kind: PhotoEditKind, isSimulated: boolean): string {
  const note = `${isSimulated ? SIMULATED_PREFIX : ''}${PHOTO_EDIT_NOTES[kind]}`;
  const parts = [...photoEditNotes(from).filter((p) => p !== note), note];
  return parts.slice(-MAX_EDIT_NOTES).join(NOTE_SEPARATOR);
}

/** True when an AI edit made this layer's picture. */
export function isPhotoEditLayer(layer: Layer): boolean {
  return layer.kind === 'image' && layer.provenance.origin === 'agent' && photoEditNotes(layer.provenance).length > 0;
}

/** True when an AI edit changed the face in this layer's picture (expression or light), at any step. */
export function hasEditedFace(layer: Layer): boolean {
  return layer.kind === 'image' && photoEditNotes(layer.provenance).some((p) => p.includes('AI edited face'));
}

/** Pictures an AI edit made, and those whose face it changed. */
export function photoEditCounts(layers: readonly Layer[]): { edited: number; faces: number } {
  return { edited: layers.filter(isPhotoEditLayer).length, faces: layers.filter(hasEditedFace).length };
}

/**
 * Face edits work only on photos the user uploaded or pictures AI edits made from them: never
 * on a picture an agent drew. An edit of a user photo keeps the photo's source image id.
 */
export function isFromUserPhoto(layer: Layer): boolean {
  if (layer.kind !== 'image') return false;
  const p = layer.provenance;
  if (p.origin === 'user_photo') return true;
  return p.origin === 'agent' && p.agentId === 'image' && Boolean(p.sourceImageId) && photoEditNotes(p).length > 0;
}

/**
 * Face edits work only on a person: a photo the user uploaded in the Character (person) slot,
 * or an AI edit made from one. The slot is the one reliable "this is a person" mark ThumbDesk
 * has; backgrounds, props, graphics and pictures an agent drew are never face-edited.
 */
export function isPersonPhoto(layer: Layer, sourceImages: ReadonlyArray<{ id: string; layerKind: string }>): boolean {
  if (!isFromUserPhoto(layer)) return false;
  const sourceId = layer.provenance.sourceImageId;
  return Boolean(sourceId && sourceImages.find((s) => s.id === sourceId)?.layerKind === 'character');
}

/** Most points of a Lasso or Pen outline sent with "Remove with AI". */
export const MAX_EDIT_AREA_POINTS = 4000;
/** Longest free text for a face edit. */
export const MAX_EDIT_REQUEST = 200;

/** The `edit` part of an Image agent run's input. */
export const photoEditSchema = z
  .object({
    kind: z.enum(PHOTO_EDIT_KINDS),
    layerId: z.string().min(1).max(200),
    /** Remove: the outline on the canvas (flat x,y list in design units, closed). */
    area: z.array(z.number().finite().min(-10_000).max(10_000)).min(6).max(MAX_EDIT_AREA_POINTS).optional(),
    /** Change expression: one of the short list, a free text, or both. */
    expression: z.enum(EXPRESSION_PRESETS).optional(),
    request: z.string().trim().max(MAX_EDIT_REQUEST).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'remove' && !v.area) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['area'], message: 'Bạn khoanh vùng cần xoá bằng Lasso hoặc Pen.' });
    if (v.area && v.area.length % 2 !== 0) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['area'], message: 'Outline needs x,y pairs' });
    if (v.kind === 'expression' && !v.expression && !v.request) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['expression'], message: 'Bạn chọn một biểu cảm hoặc gõ biểu cảm cần có.' });
  });
export type PhotoEdit = z.infer<typeof photoEditSchema>;

/** The run input of a photo edit, when the Image agent's input holds one. */
export function photoEditOf(input: unknown): PhotoEdit | null {
  if (typeof input !== 'object' || input === null || !('edit' in input)) return null;
  const parsed = photoEditSchema.safeParse((input as { edit: unknown }).edit);
  return parsed.success ? parsed.data : null;
}

/**
 * How far the picture must grow on each side, in its own pixels, so it covers the 1280 × 720
 * frame where it stands now. Null when it already covers the frame. Works for turned and
 * mirrored layers: the frame is taken in the picture's own units.
 */
export function expandPadding(t: Transform, size: { width: number; height: number }): { left: number; top: number; right: number; bottom: number } | null {
  const corners = [
    { x: 0, y: 0 },
    { x: CANVAS_WIDTH, y: 0 },
    { x: 0, y: CANVAS_HEIGHT },
    { x: CANVAS_WIDTH, y: CANVAS_HEIGHT },
  ].map((p) => toLocal(t, p));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  // Half a pixel is rounding, not a gap.
  const grow = (v: number) => (v > 0.5 ? Math.ceil(v) : 0);
  const pad = {
    left: grow(-Math.min(...xs)),
    top: grow(-Math.min(...ys)),
    right: grow(Math.max(...xs) - size.width),
    bottom: grow(Math.max(...ys) - size.height),
  };
  return pad.left + pad.top + pad.right + pad.bottom === 0 ? null : pad;
}
