import { CANVAS_HEIGHT, LAYER_KIND_LABELS, newPhotoTransform, uuidv7, type ImageLayer, type SourceImage, type TextLayer } from '@thumbdesk/shared';

/** Same look as the text the idea agent makes, so hand-made text matches the rest of the design. */
export const NEW_TEXT = 'New text';
const NEW_TEXT_SIZE = 128;
const NEW_TEXT_FILL = '#FFD23F';

const PHOTO_PREFIX = LAYER_KIND_LABELS;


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
 * An image layer that shows one of the project's original photos, centred: a background
 * covers the canvas, anything else fits about half the frame (`newPhotoTransform`). It points at the stored original by file id; nothing is copied or
 * changed. The server checks the file is an original of this project and sets the
 * provenance to "user photo".
 */
export function buildPhotoLayer(source: SourceImage): ImageLayer {
  const stem = source.originalFileName.replace(/\.[^.]+$/, '');
  return {
    id: uuidv7(),
    kind: 'image',
    name: `${PHOTO_PREFIX[source.layerKind]} · ${stem}`.slice(0, 120),
    isVisible: true,
    isLocked: false,
    opacity: 1,
    transform: newPhotoTransform(source, source.layerKind === 'background'),
    provenance: { origin: 'user_photo', sourceImageId: source.id },
    fileId: source.fileId,
  };
}

/** The same photo layer, centred on a point of the canvas, e.g. where a file was dropped. */
export function buildPhotoLayerAt(source: SourceImage, point: { x: number; y: number }): ImageLayer {
  const layer = buildPhotoLayer(source);
  const t = layer.transform;
  return { ...layer, transform: { ...t, x: Math.round(point.x - (source.width * t.scaleX) / 2), y: Math.round(point.y - (source.height * t.scaleY) / 2) } };
}
