import { CANVAS_HEIGHT, CANVAS_WIDTH } from '../constants.js';
import type { Transform } from '../schemas/design-document.js';

/** A layer's own size before its transform: the picture's pixels, the text's measured box, a shape's width × height. */
export type LocalSize = { width: number; height: number };
export type Bounds = { left: number; top: number; right: number; bottom: number };
export type AlignEdge = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

const round1 = (v: number) => Math.round(v * 10) / 10;
const round4 = (v: number) => Math.round(v * 10000) / 10000;

/**
 * The upright box around a layer on the canvas, for any rotation and for mirrored layers
 * (negative scale). The transform rotates around the layer's top-left corner.
 */
export function layerBounds(t: Transform, size: LocalSize): Bounds {
  const rad = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const w = size.width * t.scaleX;
  const h = size.height * t.scaleY;
  const xs = [0, w * cos, -h * sin, w * cos - h * sin].map((v) => v + t.x);
  const ys = [0, w * sin, h * cos, w * sin + h * cos].map((v) => v + t.y);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

/** The transform that puts the layer's box against one edge of the canvas, or on its centre line. */
export function alignToCanvas(t: Transform, size: LocalSize, edge: AlignEdge): Transform {
  const b = layerBounds(t, size);
  const dx = edge === 'left' ? -b.left : edge === 'right' ? CANVAS_WIDTH - b.right : edge === 'center' ? CANVAS_WIDTH / 2 - (b.left + b.right) / 2 : 0;
  const dy = edge === 'top' ? -b.top : edge === 'bottom' ? CANVAS_HEIGHT - b.bottom : edge === 'middle' ? CANVAS_HEIGHT / 2 - (b.top + b.bottom) / 2 : 0;
  return { ...t, x: round1(t.x + dx), y: round1(t.y + dy) };
}

/**
 * How far to move a set of layers, all by the same amount, so the box around the whole set
 * sits against one edge of the canvas or on its centre line. The layers keep their places
 * relative to each other.
 */
export function alignGroupShift(items: ReadonlyArray<{ transform: Transform; size: LocalSize }>, edge: AlignEdge): { dx: number; dy: number } {
  if (items.length === 0) return { dx: 0, dy: 0 };
  const boxes = items.map((i) => layerBounds(i.transform, i.size));
  const b = { left: Math.min(...boxes.map((x) => x.left)), top: Math.min(...boxes.map((x) => x.top)), right: Math.max(...boxes.map((x) => x.right)), bottom: Math.max(...boxes.map((x) => x.bottom)) };
  const dx = edge === 'left' ? -b.left : edge === 'right' ? CANVAS_WIDTH - b.right : edge === 'center' ? CANVAS_WIDTH / 2 - (b.left + b.right) / 2 : 0;
  const dy = edge === 'top' ? -b.top : edge === 'bottom' ? CANVAS_HEIGHT - b.bottom : edge === 'middle' ? CANVAS_HEIGHT / 2 - (b.top + b.bottom) / 2 : 0;
  return { dx: round1(dx), dy: round1(dy) };
}

type Placed = { transform: Transform; size: LocalSize };

/**
 * How far to move each layer so its box lines up with the same edge (or centre line) of the
 * box around all of them: align between the selected layers, not to the canvas.
 */
export function alignEachShift(items: readonly Placed[], edge: AlignEdge): Array<{ dx: number; dy: number }> {
  const boxes = items.map((i) => layerBounds(i.transform, i.size));
  if (boxes.length === 0) return [];
  const all = { left: Math.min(...boxes.map((x) => x.left)), top: Math.min(...boxes.map((x) => x.top)), right: Math.max(...boxes.map((x) => x.right)), bottom: Math.max(...boxes.map((x) => x.bottom)) };
  return boxes.map((b) => {
    const dx = edge === 'left' ? all.left - b.left : edge === 'right' ? all.right - b.right : edge === 'center' ? (all.left + all.right) / 2 - (b.left + b.right) / 2 : 0;
    const dy = edge === 'top' ? all.top - b.top : edge === 'bottom' ? all.bottom - b.bottom : edge === 'middle' ? (all.top + all.bottom) / 2 - (b.top + b.bottom) / 2 : 0;
    return { dx: round1(dx), dy: round1(dy) };
  });
}

/**
 * How far to move each layer so the gaps between them are equal along one axis. The first and
 * last layers (by position) stay; at least three layers are needed, otherwise nothing moves.
 */
export function distributeShift(items: readonly Placed[], axis: 'horizontal' | 'vertical'): Array<{ dx: number; dy: number }> {
  const boxes = items.map((i) => layerBounds(i.transform, i.size));
  const none = boxes.map(() => ({ dx: 0, dy: 0 }));
  if (boxes.length < 3) return none;
  const start = (b: Bounds) => (axis === 'horizontal' ? b.left : b.top);
  const length = (b: Bounds) => (axis === 'horizontal' ? b.right - b.left : b.bottom - b.top);
  const order = boxes.map((b, i) => ({ b, i })).sort((p, q) => start(p.b) - start(q.b) || p.i - q.i);
  const first = order[0] as { b: Bounds; i: number };
  const last = order[order.length - 1] as { b: Bounds; i: number };
  const span = start(last.b) + length(last.b) - start(first.b);
  const gap = (span - order.reduce((sum, o) => sum + length(o.b), 0)) / (order.length - 1);
  let at = start(first.b);
  const out = [...none];
  for (const o of order) {
    const d = round1(at - start(o.b));
    out[o.i] = axis === 'horizontal' ? { dx: d, dy: 0 } : { dx: 0, dy: d };
    at += length(o.b) + gap;
  }
  return out;
}

/**
 * The transform that makes the layer cover the whole canvas ('fill', parts may fall outside)
 * or sit whole inside it ('fit'), centred and upright. A mirrored layer stays mirrored.
 */
export function fitToCanvas(t: Transform, size: LocalSize, mode: 'fill' | 'fit'): Transform {
  const ratioX = CANVAS_WIDTH / size.width;
  const ratioY = CANVAS_HEIGHT / size.height;
  const scale = round4(mode === 'fill' ? Math.max(ratioX, ratioY) : Math.min(ratioX, ratioY));
  const isMirrored = t.scaleX < 0;
  const width = size.width * scale;
  const height = size.height * scale;
  const left = (CANVAS_WIDTH - width) / 2;
  return { x: round1(isMirrored ? left + width : left), y: round1((CANVAS_HEIGHT - height) / 2), scaleX: isMirrored ? -scale : scale, scaleY: scale, rotation: 0 };
}

/** The box a photo added by hand fits inside, as parts of the canvas width and height (docs/08 #14). */
export const NEW_PHOTO_BOX = { width: 0.45, height: 0.6 } as const;

/**
 * Where a photo added by hand goes: a background covers the canvas; anything else fits
 * inside NEW_PHOTO_BOX at the centre, never enlarged past its own pixels, so it is easy
 * to grab and place instead of filling the frame.
 */
export function newPhotoTransform(size: LocalSize, isBackground: boolean): Transform {
  if (isBackground) return fitToCanvas({ x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, size, 'fill');
  const scale = round4(Math.min(1, (CANVAS_WIDTH * NEW_PHOTO_BOX.width) / size.width, (CANVAS_HEIGHT * NEW_PHOTO_BOX.height) / size.height));
  return { x: round1((CANVAS_WIDTH - size.width * scale) / 2), y: round1((CANVAS_HEIGHT - size.height * scale) / 2), scaleX: scale, scaleY: scale, rotation: 0 };
}

/**
 * The transform that sizes the layer to `scale` times its own pixels (1 = 100%), keeping its
 * centre where it is on the canvas, its angle and any mirroring (docs/08 #14).
 */
export function scaleAboutCentre(t: Transform, size: LocalSize, scale: number): Transform {
  const rad = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const offset = (sx: number, sy: number) => ({ x: (cos * size.width * sx - sin * size.height * sy) / 2, y: (sin * size.width * sx + cos * size.height * sy) / 2 });
  const before = offset(t.scaleX, t.scaleY);
  const centre = { x: t.x + before.x, y: t.y + before.y };
  const scaleX = round4(Math.sign(t.scaleX || 1) * scale);
  const scaleY = round4(Math.sign(t.scaleY || 1) * scale);
  const after = offset(scaleX, scaleY);
  return { ...t, x: round1(centre.x - after.x), y: round1(centre.y - after.y), scaleX, scaleY };
}

/** The transform that mirrors the layer left to right and leaves it in the same place. */
export function flipHorizontally(t: Transform, size: LocalSize): Transform {
  const rad = (t.rotation * Math.PI) / 180;
  const w = size.width * t.scaleX;
  return { ...t, x: round1(t.x + w * Math.cos(rad)), y: round1(t.y + w * Math.sin(rad)), scaleX: -t.scaleX };
}

/** Lines a dragged layer snaps to: the canvas edges and its two centre lines. */
const SNAP_X = [0, CANVAS_WIDTH / 2, CANVAS_WIDTH];
const SNAP_Y = [0, CANVAS_HEIGHT / 2, CANVAS_HEIGHT];

function snapAxis(low: number, high: number, lines: number[], threshold: number): { shift: number; line: number } | null {
  let best: { shift: number; line: number } | null = null;
  for (const line of lines) {
    for (const at of [low, (low + high) / 2, high]) {
      const shift = line - at;
      if (Math.abs(shift) <= threshold && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, line };
    }
  }
  return best;
}

/**
 * While a layer is dragged: the position that snaps its box (edges or centre) to the canvas
 * edges and centre lines when it is within `threshold` units, and the guide lines to show.
 */
export function snapToCanvas(t: Transform, size: LocalSize, threshold: number): { x: number; y: number; guideX: number | null; guideY: number | null } {
  const b = layerBounds(t, size);
  const sx = snapAxis(b.left, b.right, SNAP_X, threshold);
  const sy = snapAxis(b.top, b.bottom, SNAP_Y, threshold);
  return { x: t.x + (sx?.shift ?? 0), y: t.y + (sy?.shift ?? 0), guideX: sx?.line ?? null, guideY: sy?.line ?? null };
}
