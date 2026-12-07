import {
  applyPatch,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  elementGlyph,
  groupPatch,
  TAG_POINTS,
  uuidv7,
  type DesignDocument,
  type DocumentPatch,
  type ElementKind,
  type LabelPreset,
  type ShapeLayer,
  type TextLayer,
} from '@thumbdesk/shared';

const BASE = { isVisible: true, isLocked: false, opacity: 1, provenance: { origin: 'user' as const } };

/** New icons and emoji are this many design units wide and high. */
export const ELEMENT_SIZE = 160;
/** Label words are this tall. */
const LABEL_FONT_SIZE = 72;

const round = (v: number) => Math.round(v * 10) / 10;

/**
 * An icon or emoji as a shape layer in the middle of the canvas, or where `at` says (its
 * centre). An icon is drawn in the outline colour, so `color` is its line colour; an emoji
 * keeps its own colours. The server sets the provenance.
 */
export function buildElementLayer(kind: ElementKind, glyphId: string, color: string, at?: { x: number; y: number }): ShapeLayer | null {
  const glyph = elementGlyph(kind, glyphId);
  if (!glyph) return null;
  const size = ELEMENT_SIZE;
  const centre = at ?? { x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2 };
  return {
    ...BASE,
    id: uuidv7(),
    kind: 'shape',
    name: `${kind === 'icon' ? 'Icon' : 'Emoji'} · ${glyph.label}`.slice(0, 120),
    shape: kind,
    glyphId,
    width: size,
    height: size,
    // The icon's lines are 2 of its 24 units wide, as drawn by Lucide.
    isFilled: false,
    fill: color,
    strokeColor: kind === 'icon' ? color : '#000000',
    strokeWidth: kind === 'icon' ? round(size / 12) : 0,
    transform: { x: round(centre.x - size / 2), y: round(centre.y - size / 2), scaleX: 1, scaleY: 1, rotation: 0 },
  };
}

/** A point of a box turned by `rotation` degrees around its top-left corner `origin`. */
function turned(origin: { x: number; y: number }, rotation: number, dx: number, dy: number) {
  const rad = (rotation * Math.PI) / 180;
  return { x: origin.x + dx * Math.cos(rad) - dy * Math.sin(rad), y: origin.y + dx * Math.sin(rad) + dy * Math.cos(rad) };
}

/**
 * A ready-made label: a box and its words as two ordinary layers in one named group, both
 * editable afterwards. The box is sized to the words (`measure` gives their box); both turn
 * together around the box's corner.
 */
export function labelPatch(doc: DesignDocument, preset: LabelPreset, measure: (text: TextLayer) => { width: number; height: number }): { patch: DocumentPatch; ids: string[] } {
  const text: TextLayer = {
    ...BASE,
    id: uuidv7(),
    kind: 'text',
    name: `Text · ${preset.text}`,
    text: preset.text,
    fontFamily: 'Anton',
    fontSize: LABEL_FONT_SIZE,
    fill: preset.textColor,
    strokeColor: '#000000',
    strokeWidth: 0,
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
  };
  const words = measure(text);
  const padX = LABEL_FONT_SIZE * 0.32;
  const padY = LABEL_FONT_SIZE * 0.1;
  // A tag's pointed end takes the left 18% of its box; the words sit right of it.
  const point = preset.box === 'tag' ? (words.width + padX * 2) * 0.28 : 0;
  const width = round(words.width + padX * 2 + point);
  const height = round(words.height + padY * 2);
  const origin = { x: round(CANVAS_WIDTH / 2 - width / 2), y: round(CANVAS_HEIGHT / 2 - height / 2) };
  const box: ShapeLayer = {
    ...BASE,
    id: uuidv7(),
    kind: 'shape',
    name: `Shape · ${preset.text} label`,
    shape: preset.box === 'tag' ? 'polygon' : 'rectangle',
    ...(preset.box === 'tag' ? { points: TAG_POINTS } : {}),
    width,
    height,
    isFilled: true,
    fill: preset.fill,
    strokeColor: '#000000',
    strokeWidth: 0,
    transform: { ...origin, scaleX: 1, scaleY: 1, rotation: preset.rotation },
  };
  const at = turned(origin, preset.rotation, point + padX, padY);
  const placed: TextLayer = { ...text, transform: { x: round(at.x), y: round(at.y), scaleX: 1, scaleY: 1, rotation: preset.rotation } };
  const adds: DocumentPatch = [
    { op: 'addLayer', layer: box, index: 0 },
    { op: 'addLayer', layer: placed, index: 0 },
  ];
  const ids = [placed.id, box.id];
  const group = groupPatch(applyPatch(doc, adds), ids, { id: uuidv7(), name: `Label · ${preset.text}` });
  return { patch: [...adds, ...(group ?? [])], ids };
}
