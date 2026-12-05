import { CANVAS_HEIGHT, CANVAS_WIDTH, uuidv7, type ImageLayer, type LayerKind, type SourceImage, type TextLayer } from '@thumbdesk/shared';

/** Same look as the text the idea agent makes, so hand-made text matches the rest of the design. */
export const NEW_TEXT = 'New text';
const NEW_TEXT_SIZE = 128;
const NEW_TEXT_FILL = '#FFD23F';

const PHOTO_PREFIX: Record<LayerKind, string> = { character: 'Character', background: 'Background', prop: 'Props' };

/** Space kept free around a photo placed by hand, so its handles stay on the canvas. */
const PHOTO_MARGIN = 40;

const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places;

/** Text layers are named after their words, like the ones the agents make. */
export function textLayerName(text: string): string {
  return `Text · ${text.replace(/\n/g, ' ')}`.slice(0, 120);
}

/**
 * A text layer in the middle of the canvas. The provenance sent here is a placeholder: the
 * server stamps every hand-made layer as the user's (CLAUDE.md trust rule 3).
 */
export function buildTextLayer(): TextLayer {
  return {
    id: uuidv7(),
    kind: 'text',
    name: textLayerName(NEW_TEXT),
    isVisible: true,
    isLocked: false,
    opacity: 1,
    // About centred for the default words; the user moves it from there.
    transform: { x: 400, y: Math.round((CANVAS_HEIGHT - NEW_TEXT_SIZE * 1.12) / 2), scaleX: 1, scaleY: 1, rotation: 0 },
    provenance: { origin: 'user' },
    text: NEW_TEXT,
    fontFamily: 'Anton',
    fontSize: NEW_TEXT_SIZE,
    fill: NEW_TEXT_FILL,
    strokeColor: '#000000',
    strokeWidth: 8,
    shadow: { color: 'rgba(0,0,0,0.55)', blur: 0, x: 0, y: 8 },
  };
}

/**
 * An image layer that shows one of the project's original photos, whole, fitted inside the
 * canvas and centred. It points at the stored original by file id; nothing is copied or
 * changed. The server checks the file is an original of this project and sets the
 * provenance to "user photo".
 */
export function buildPhotoLayer(source: SourceImage): ImageLayer {
  const scale = round(Math.min((CANVAS_WIDTH - 2 * PHOTO_MARGIN) / source.width, (CANVAS_HEIGHT - 2 * PHOTO_MARGIN) / source.height), 4);
  const stem = source.originalFileName.replace(/\.[^.]+$/, '');
  return {
    id: uuidv7(),
    kind: 'image',
    name: `${PHOTO_PREFIX[source.layerKind]} · ${stem}`.slice(0, 120),
    isVisible: true,
    isLocked: false,
    opacity: 1,
    transform: {
      x: round((CANVAS_WIDTH - source.width * scale) / 2, 1),
      y: round((CANVAS_HEIGHT - source.height * scale) / 2, 1),
      scaleX: scale,
      scaleY: scale,
      rotation: 0,
    },
    provenance: { origin: 'user_photo', sourceImageId: source.id },
    fileId: source.fileId,
  };
}
