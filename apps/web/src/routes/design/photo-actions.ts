import {
  applyPatch,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  groupPatch,
  uuidv7,
  type DesignDocument,
  type DocumentPatch,
  type ImageLayer,
  type PatchOp,
  type Region,
  type ShapeLayer,
  type TextLayer,
  type Transform,
} from '@thumbdesk/shared';

/**
 * Two ready-made photo layouts (docs/12 #9), each one edit of ordinary layers in one named
 * group, so they stay editable and the PSD keeps every layer.
 */

const BASE = { isVisible: true, isLocked: false, opacity: 1, provenance: { origin: 'user' as const } };
const round = (v: number) => Math.round(v * 10) / 10;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const shown = () => ({ id: uuidv7(), isVisible: true });

/** A straight arrow of the given thickness from one point to another (the Shape tool's arrow). */
function arrowBetween(from: { x: number; y: number }, to: { x: number; y: number }, thickness: number, color: string): ShapeLayer {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  return {
    ...BASE,
    id: uuidv7(),
    kind: 'shape',
    name: 'Shape · magnifier arrow',
    shape: 'arrow',
    width: round(Math.hypot(to.x - from.x, to.y - from.y)),
    height: thickness,
    isFilled: true,
    fill: color,
    strokeColor: '#000000',
    strokeWidth: 0,
    // The tail's middle sits on `from`; the box turns around its top-left corner.
    transform: { x: round(from.x + (Math.sin(angle) * thickness) / 2), y: round(from.y - (Math.cos(angle) * thickness) / 2), scaleX: 1, scaleY: 1, rotation: round((angle * 180) / Math.PI) },
  };
}

export type RingColor = 'white' | 'red';
const RING: Record<RingColor, string> = { white: '#FFFFFF', red: '#FF2D2D' };

/** How much bigger the photo shows in the circle. */
export const MAGNIFY_ZOOM = 2;
const MIN_CIRCLE = 140;
const MAX_CIRCLE = 520;
const MARGIN = 16;

/**
 * "Magnify this area": the photo again, twice as big, clipped into a circle with a ring and a
 * soft shadow beside the area, a thin ring around the area itself, and an arrow from the area
 * to the circle. The copy keeps the photo's provenance (it is checked as a copy); the photo
 * itself is not changed.
 */
export function magnifyPatch(doc: DesignDocument, photo: ImageLayer, area: Region, ring: RingColor): { patch: DocumentPatch; ids: string[] } {
  const color = RING[ring];
  const side = Math.max(area.width, area.height);
  const diameter = clamp(side * MAGNIFY_ZOOM, MIN_CIRCLE, MAX_CIRCLE);
  const zoom = diameter / side;
  const centre = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  // Beside the area, on the side with more room, level with it as far as the canvas allows.
  const isRight = centre.x < CANVAS_WIDTH / 2;
  const gap = Math.max(90, diameter * 0.45);
  const half = diameter / 2;
  const cx = clamp(isRight ? area.x + area.width + gap + half : area.x - gap - half, half + MARGIN, CANVAS_WIDTH - half - MARGIN);
  const cy = clamp(centre.y, half + MARGIN, CANVAS_HEIGHT - half - MARGIN);

  const circle: ShapeLayer = {
    ...BASE,
    id: uuidv7(),
    kind: 'shape',
    name: 'Shape · magnifier',
    shape: 'ellipse',
    width: round(diameter),
    height: round(diameter),
    isFilled: true,
    fill: '#FFFFFF',
    strokeColor: color,
    strokeWidth: 0,
    transform: { x: round(cx - half), y: round(cy - half), scaleX: 1, scaleY: 1, rotation: 0 },
    effects: [
      { ...shown(), kind: 'stroke', color, size: Math.round(clamp(diameter * 0.035, 6, 14)), opacity: 1 },
      { ...shown(), kind: 'shadow', color: '#000000', opacity: 0.55, angle: 90, distance: 8, blur: 18 },
    ],
  };
  const copyId = uuidv7();
  const t = photo.transform;
  // Scaled around the area's centre, then moved so that centre lands in the circle's.
  const zoomed: Transform = { ...t, x: round(cx + zoom * (t.x - centre.x)), y: round(cy + zoom * (t.y - centre.y)), scaleX: t.scaleX * zoom, scaleY: t.scaleY * zoom };
  const areaRing: ShapeLayer = {
    ...BASE,
    id: uuidv7(),
    kind: 'shape',
    name: 'Shape · magnified area',
    shape: 'ellipse',
    width: round(area.width + 16),
    height: round(area.height + 16),
    isFilled: false,
    fill: color,
    strokeColor: color,
    strokeWidth: 6,
    transform: { x: round(area.x - 8), y: round(area.y - 8), scaleX: 1, scaleY: 1, rotation: 0 },
  };
  // The arrow runs from the area's ring towards the circle and stops short of it.
  const dx = cx - centre.x;
  const dy = cy - centre.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const fromReach = Math.min(Math.abs(ux) > 1e-6 ? (area.width / 2 + 14) / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? (area.height / 2 + 14) / Math.abs(uy) : Infinity);
  const from = { x: centre.x + ux * fromReach, y: centre.y + uy * fromReach };
  const to = { x: cx - ux * (half + 18), y: cy - uy * (half + 18) };
  // No arrow when the circle sits right next to the area.
  const thinArrow = Math.hypot(to.x - from.x, to.y - from.y) > 40 ? arrowBetween(from, to, Math.round(clamp(diameter * 0.12, 24, 44)), color) : null;

  // Top to bottom: arrow, area ring, the clipped copy, the circle it is clipped to.
  const adds: DocumentPatch = [
    { op: 'addLayer', layer: circle, index: 0 },
    { op: 'addLayer', layer: { ...photo, id: copyId, name: `${photo.name} · magnified`.slice(0, 120) }, index: 0, copyOf: photo.id },
    { op: 'updateLayer', layerId: copyId, changes: { transform: zoomed, isClipped: true } },
    { op: 'addLayer', layer: areaRing, index: 0 },
    ...(thinArrow ? [{ op: 'addLayer' as const, layer: thinArrow, index: 0 }] : []),
  ];
  const ids = [...(thinArrow ? [thinArrow.id] : []), areaRing.id, copyId, circle.id];
  const stem = photo.name.split(' · ').slice(1).join(' · ') || photo.name;
  const group = groupPatch(applyPatch(doc, adds), ids, { id: uuidv7(), name: `Magnify · ${stem}`.slice(0, 60) });
  return { patch: [...adds, ...(group ?? [])], ids };
}

const VIETNAMESE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/** The two labels in the video's language (Vietnamese marks in the title or description), in the channel's letter case. */
export function splitLabels(videoText: string, textCase: 'upper' | 'as_typed'): [string, string] {
  const words: [string, string] = VIETNAMESE.test(videoText) ? ['Trước', 'Sau'] : ['Before', 'After'];
  return textCase === 'upper' ? [words[0].toLocaleUpperCase('vi'), words[1].toLocaleUpperCase('vi')] : words;
}

/**
 * "Before / after split": the two photos side by side, each filling its half of the canvas
 * and clipped to it, a white divider down the middle and a label on each half. The photos
 * themselves are moved (one edit, undone in one step); the split sits where the higher of
 * the two was, so text above it stays on top.
 */
export function splitPatch(
  doc: DesignDocument,
  before: ImageLayer,
  after: ImageLayer,
  labels: [string, string],
  sizeOf: (layer: ImageLayer) => { width: number; height: number },
): { patch: DocumentPatch; ids: string[] } {
  const halfWidth = CANVAS_WIDTH / 2;
  const top = Math.max(0, Math.min(doc.layers.findIndex((l) => l.id === before.id), doc.layers.findIndex((l) => l.id === after.id)));
  const slot = (x: number): ShapeLayer => ({
    ...BASE,
    id: uuidv7(),
    kind: 'shape',
    name: `Shape · ${x === 0 ? 'before' : 'after'} slot`,
    shape: 'rectangle',
    width: halfWidth,
    height: CANVAS_HEIGHT,
    isFilled: true,
    fill: '#000000',
    strokeColor: '#000000',
    strokeWidth: 0,
    transform: { x, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
  });
  // Each photo covers its half, centred, upright; a mirrored photo stays mirrored.
  const cover = (photo: ImageLayer, x: number): Transform => {
    const size = sizeOf(photo);
    const scale = Math.max(halfWidth / size.width, CANVAS_HEIGHT / size.height);
    const flip = photo.transform.scaleX < 0 ? -1 : 1;
    const left = x + (halfWidth - size.width * scale) / 2;
    return { x: round(flip < 0 ? left + size.width * scale : left), y: round((CANVAS_HEIGHT - size.height * scale) / 2), scaleX: flip * Number(scale.toFixed(4)), scaleY: Number(scale.toFixed(4)), rotation: 0 };
  };
  const label = (text: string, x: number): TextLayer => ({
    ...BASE,
    id: uuidv7(),
    kind: 'text',
    name: `Text · ${text}`,
    text,
    fontFamily: 'Anton',
    fontSize: 84,
    fill: '#FFFFFF',
    strokeColor: '#000000',
    strokeWidth: 8,
    shadow: { color: 'rgba(0,0,0,0.55)', blur: 0, x: 0, y: 6 },
    // Low on each half: titles usually sit at the top, and the video length label sits bottom right.
    transform: { x: x + 32, y: CANVAS_HEIGHT - 32 - 84 * 1.2, scaleX: 1, scaleY: 1, rotation: 0 },
  });
  const divider: ShapeLayer = { ...slot(halfWidth - 4), name: 'Shape · divider', width: 8, fill: '#FFFFFF', effects: [{ ...shown(), kind: 'shadow', color: '#000000', opacity: 0.5, angle: 0, distance: 0, blur: 12 }] };
  const [beforeSlot, afterSlot] = [slot(0), slot(halfWidth)];
  const [beforeLabel, afterLabel] = [label(labels[0], 0), label(labels[1], halfWidth)];
  // Built from the bottom up at the same index: each step lands above the one before.
  const ops: PatchOp[] = [
    { op: 'addLayer', layer: beforeSlot, index: top },
    { op: 'reorderLayer', layerId: before.id, toIndex: top },
    { op: 'addLayer', layer: afterSlot, index: top },
    { op: 'reorderLayer', layerId: after.id, toIndex: top },
    { op: 'addLayer', layer: divider, index: top },
    { op: 'addLayer', layer: beforeLabel, index: top },
    { op: 'addLayer', layer: afterLabel, index: top },
    { op: 'updateLayer', layerId: before.id, changes: { transform: cover(before, 0), isClipped: true } },
    { op: 'updateLayer', layerId: after.id, changes: { transform: cover(after, halfWidth), isClipped: true } },
  ];
  const ids = [afterLabel.id, beforeLabel.id, divider.id, after.id, afterSlot.id, before.id, beforeSlot.id];
  const group = groupPatch(applyPatch(doc, ops), ids, { id: uuidv7(), name: 'Before / after' });
  return { patch: [...ops, ...(group ?? [])], ids };
}
