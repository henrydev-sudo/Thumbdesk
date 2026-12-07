import { CANVAS_HEIGHT, CANVAS_WIDTH, PHOTO_EDIT_KINDS, photoEditSchema, uuidv7, type DesignDocument, type DocumentPatch, type ImageLayer } from '@thumbdesk/shared';
import { z } from 'zod';

/** A picture for behind everything, or one thing (cut out) to put in the scene. */
export const PICTURE_KINDS = ['background', 'object'] as const;
export type PictureKind = (typeof PICTURE_KINDS)[number];

export const imageInputSchema = z
  .object({
    /** What to draw, in the user's words (usually Vietnamese). From the Image card or the chat box. */
    request: z.string().max(600).optional(),
    /** Unset: the agent decides from the request. */
    pictureKind: z.enum(PICTURE_KINDS).optional(),
    /** Set: the agent edits the picture of one photo layer instead of drawing a new one (photo-edit.ts). */
    edit: photoEditSchema.optional(),
  })
  .passthrough();
export type ImageInput = z.infer<typeof imageInputSchema>;

/** What a run of the Image agent returns: a drawn picture, or an edited one. */
export const imageOutputSchema = z.union([
  z.object({ pictureKind: z.enum(PICTURE_KINDS), prompt: z.string() }),
  z.object({ edit: z.enum(PHOTO_EDIT_KINDS), layerId: z.string(), fileId: z.string(), isSimulated: z.boolean(), prompt: z.string().nullable() }),
]);
export type ImageOutput = z.infer<typeof imageOutputSchema>;

/** The size the model draws at: the full canvas for a background, a square for one object. */
export function drawSize(kind: PictureKind): { width: number; height: number } {
  return kind === 'background' ? { width: CANVAS_WIDTH, height: CANVAS_HEIGHT } : { width: 1024, height: 1024 };
}

/** Words that point at a whole scene rather than one thing. */
const BACKGROUND_WORDS = /nền|background|bối cảnh|khung cảnh|cảnh|phong cảnh|scene|backdrop|bầu trời|sky/i;

export function guessKind(request: string): PictureKind {
  return BACKGROUND_WORDS.test(request) ? 'background' : 'object';
}

/**
 * The proposal patch: one new image layer. A background covers the canvas and goes just
 * above the bottom layer, so it hides the old background without touching it. An object
 * goes above the photos and below the text, centred, about 60% of the canvas high.
 */
export function pictureLayerPatch(doc: DesignDocument, picture: { fileId: string; width: number; height: number; kind: PictureKind; name: string; note: string }): { patch: DocumentPatch; layerId: string } {
  const { width, height } = picture;
  const scale =
    picture.kind === 'background'
      ? Math.max(CANVAS_WIDTH / width, CANVAS_HEIGHT / height)
      : Math.min((CANVAS_HEIGHT * 0.6) / height, (CANVAS_WIDTH * 0.45) / width);
  const layer: ImageLayer = {
    id: uuidv7(),
    kind: 'image',
    name: picture.name.slice(0, 120),
    isVisible: true,
    isLocked: false,
    opacity: 1,
    transform: { x: Math.round((CANVAS_WIDTH - width * scale) / 2), y: Math.round((CANVAS_HEIGHT - height * scale) / 2), scaleX: scale, scaleY: scale, rotation: 0 },
    // The server stamps origin, agent and approver when the user keeps it; the note says how it was made.
    provenance: { origin: 'agent', agentId: 'image', note: picture.note },
    fileId: picture.fileId,
  };
  const count = doc.layers.length;
  const firstPhoto = doc.layers.findIndex((l) => l.kind === 'image');
  const index = picture.kind === 'background' ? Math.max(0, count - 1) : firstPhoto >= 0 ? firstPhoto : count;
  return { patch: [{ op: 'addLayer', layer, index }], layerId: layer.id };
}
