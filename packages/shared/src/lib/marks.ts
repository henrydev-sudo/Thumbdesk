import { MAX_MARK_POINTS, type Clone, type Cut, type Layer, type PaintStroke, type Transform } from '../schemas/design-document.js';

/**
 * Geometry for marks drawn by hand: brush lines, eraser lines, lasso and pen outlines.
 * Marks are stored as flat x,y lists in the layer's own units (before its transform), so
 * they move, turn and resize with the layer.
 */

export type MarkPoint = { x: number; y: number };

const round1 = (v: number) => Math.round(v * 10) / 10;

/** A canvas point in the layer's own units (the inverse of the layer transform). */
export function toLocal(t: Transform, p: MarkPoint): MarkPoint {
  const rad = (-t.rotation * Math.PI) / 180;
  const dx = p.x - t.x;
  const dy = p.y - t.y;
  return { x: (dx * Math.cos(rad) - dy * Math.sin(rad)) / t.scaleX, y: (dx * Math.sin(rad) + dy * Math.cos(rad)) / t.scaleY };
}

/** Canvas points (flat x,y list) in the layer's own units, rounded to one decimal. */
export function pointsToLocal(t: Transform, points: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) {
    const p = toLocal(t, { x: points[i] ?? 0, y: points[i + 1] ?? 0 });
    out.push(round1(p.x), round1(p.y));
  }
  return out;
}

/**
 * What one unit of a cut is in the layer's own units. Photo and brush cuts are in the
 * layer's own units. Text cuts are in font sizes and shape cuts in fractions of the box, so
 * an erased part stays on the same letters or the same part of the shape when the text or
 * the shape is resized (resizing changes the font size or the box, not the scale).
 */
export function cutScale(layer: Layer): { x: number; y: number } {
  if (layer.kind === 'text') return { x: layer.fontSize, y: layer.fontSize };
  if (layer.kind === 'shape') return { x: layer.width, y: layer.height };
  return { x: 1, y: 1 };
}

/** Canvas points in the layer's cut units (see cutScale). */
export function pointsToCut(layer: Layer, points: readonly number[]): number[] {
  const k = cutScale(layer);
  if (k.x === 1 && k.y === 1) return pointsToLocal(layer.transform, points);
  const round4 = (v: number) => Math.round(v * 10000) / 10000;
  const out: number[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) {
    const p = toLocal(layer.transform, { x: points[i] ?? 0, y: points[i + 1] ?? 0 });
    out.push(round4(p.x / k.x), round4(p.y / k.y));
  }
  return out;
}

/** A line width on the canvas in the layer's cut units. */
export function widthToCut(layer: Layer, width: number): number {
  const k = cutScale(layer);
  const v = (width * localPerCanvasUnit(layer.transform)) / Math.sqrt(k.x * k.y);
  return k.x === 1 && k.y === 1 ? Math.max(0.5, round1(v)) : Math.max(0.001, Math.round(v * 10000) / 10000);
}

/** How many of the layer's own units one canvas unit is: turns a brush size on the canvas into a line width in the layer. */
export function localPerCanvasUnit(t: Transform): number {
  return 1 / Math.sqrt(Math.abs(t.scaleX * t.scaleY));
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const k = length === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / length));
  return Math.hypot(px - (ax + k * dx), py - (ay + k * dy));
}

function reduce(points: readonly number[], tolerance: number): number[] {
  const count = points.length / 2;
  if (count <= 2) return [...points];
  const keep = new Array<boolean>(count).fill(false);
  keep[0] = true;
  keep[count - 1] = true;
  const stack: Array<[number, number]> = [[0, count - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop() as [number, number];
    let worst = 0;
    let at = -1;
    for (let i = first + 1; i < last; i += 1) {
      const d = distanceToSegment(points[i * 2] ?? 0, points[i * 2 + 1] ?? 0, points[first * 2] ?? 0, points[first * 2 + 1] ?? 0, points[last * 2] ?? 0, points[last * 2 + 1] ?? 0);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at >= 0 && worst > tolerance) {
      keep[at] = true;
      stack.push([first, at], [at, last]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) if (keep[i]) out.push(points[i * 2] ?? 0, points[i * 2 + 1] ?? 0);
  return out;
}

/**
 * A hand-drawn line with the points that do not change its shape removed, so it is small
 * enough to store. The tolerance grows until the line fits in `maxPoints`.
 */
export function simplifyPoints(points: readonly number[], tolerance: number, maxPoints = MAX_MARK_POINTS): number[] {
  let out = reduce(points, tolerance);
  let step = Math.max(tolerance, 0.25);
  while (out.length / 2 > maxPoints) {
    step *= 1.6;
    out = reduce(points, step);
  }
  // A click without a drag is a dot: two points a hair apart, which every renderer draws.
  if (out.length === 2) out.push((out[0] ?? 0) + 0.1, out[1] ?? 0);
  return out.map(round1);
}

export type PointBounds = { left: number; top: number; right: number; bottom: number };

export function pointsBounds(points: readonly number[], pad = 0): PointBounds {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i] ?? 0;
    const y = points[i + 1] ?? 0;
    left = Math.min(left, x - pad);
    top = Math.min(top, y - pad);
    right = Math.max(right, x + pad);
    bottom = Math.max(bottom, y + pad);
  }
  return { left, top, right, bottom };
}

/**
 * A paint layer's lines moved so the box around the painted lines starts at (0,0), with the
 * transform changed to match: nothing moves on the canvas, and the selection frame fits the
 * drawing. Eraser lines do not count towards the box.
 */
export function normalizePaint(t: Transform, strokes: readonly PaintStroke[], cuts?: readonly Cut[]): { transform: Transform; strokes: PaintStroke[]; width: number; height: number; cuts?: Cut[] } {
  let box: PointBounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const s of strokes) {
    if (s.isEraser) continue;
    const b = pointsBounds(s.points, s.width / 2);
    box = { left: Math.min(box.left, b.left), top: Math.min(box.top, b.top), right: Math.max(box.right, b.right), bottom: Math.max(box.bottom, b.bottom) };
  }
  if (!Number.isFinite(box.left)) box = { left: 0, top: 0, right: 1, bottom: 1 };
  const ox = round1(box.left);
  const oy = round1(box.top);
  const rad = (t.rotation * Math.PI) / 180;
  const sx = ox * t.scaleX;
  const sy = oy * t.scaleY;
  const shift = (points: readonly number[]) => points.map((v, i) => round1(v - (i % 2 === 0 ? ox : oy)));
  return {
    transform: { ...t, x: round1(t.x + sx * Math.cos(rad) - sy * Math.sin(rad)), y: round1(t.y + sx * Math.sin(rad) + sy * Math.cos(rad)) },
    strokes: strokes.map((s) => ({ ...s, points: shift(s.points) })),
    ...(cuts ? { cuts: cuts.map((c) => ({ ...c, points: shift(c.points) })) } : {}),
    width: Math.min(4000, Math.max(1, round1(box.right - ox))),
    height: Math.min(4000, Math.max(1, round1(box.bottom - oy))),
  };
}

/** An outline on the canvas as a box and its corners as fractions of that box (a polygon shape layer). */
export function outlineToPolygon(points: readonly number[]): { x: number; y: number; width: number; height: number; points: number[] } {
  const b = pointsBounds(points);
  const width = Math.max(1, round1(b.right - b.left));
  const height = Math.max(1, round1(b.bottom - b.top));
  const round4 = (v: number) => Math.round(v * 10000) / 10000;
  return {
    x: round1(b.left),
    y: round1(b.top),
    width,
    height,
    points: points.map((v, i) => round4(i % 2 === 0 ? (v - b.left) / width : (v - b.top) / height)).map((v) => Math.min(1, Math.max(0, v))),
  };
}

const num = (v: number) => Number(v.toFixed(4)).toString();

/** The points as SVG path data, for the server renderer. */
export function pointsPath(points: readonly number[], isClosed: boolean): string {
  let d = '';
  for (let i = 0; i + 1 < points.length; i += 2) d += `${i === 0 ? 'M' : 'L'}${num(points[i] ?? 0)} ${num(points[i + 1] ?? 0)}`;
  return isClosed ? `${d}Z` : d;
}

/**
 * The three passes a smoothing line is painted with, widest first: the softening fades in
 * towards the middle of the line instead of ending at a hard edge. Both renderers use it.
 */
export const SMOOTH_PASSES: ReadonlyArray<{ widthShare: number; alpha: number }> = [
  { widthShare: 1, alpha: 0.4 },
  { widthShare: 0.75, alpha: 0.6 },
  { widthShare: 0.5, alpha: 1 },
];

/**
 * One point the Pen placed. (hx, hy) is its handle: how far and in which direction the
 * curve leaves the point; it arrives from the opposite side, so the curve is smooth there.
 * A point without a handle (0, 0) is a sharp corner.
 */
export type PenAnchor = { x: number; y: number; hx: number; hy: number };

/** Points along each curved stretch between two Pen points. */
const CURVE_STEPS = 24;

/** The Pen's points as a line (flat x,y list): straight between corners, curved where a point has a handle. */
export function penLine(anchors: readonly PenAnchor[], isClosed: boolean): number[] {
  const first = anchors[0];
  if (!first) return [];
  const out = [first.x, first.y];
  const count = isClosed ? anchors.length : anchors.length - 1;
  for (let i = 0; i < count; i += 1) {
    const a = anchors[i] as PenAnchor;
    const b = anchors[(i + 1) % anchors.length] as PenAnchor;
    if (!a.hx && !a.hy && !b.hx && !b.hy) {
      out.push(b.x, b.y);
      continue;
    }
    // A cubic curve from a to b, pulled by a's handle and by b's handle reversed.
    const c1x = a.x + a.hx;
    const c1y = a.y + a.hy;
    const c2x = b.x - b.hx;
    const c2y = b.y - b.hy;
    for (let s = 1; s <= CURVE_STEPS; s += 1) {
      const t = s / CURVE_STEPS;
      const u = 1 - t;
      out.push(u * u * u * a.x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * b.x, u * u * u * a.y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * b.y);
    }
  }
  // A closed line ends where it started; the outline closes itself.
  if (isClosed && out.length > 2 && Math.hypot((out.at(-2) ?? 0) - first.x, (out.at(-1) ?? 0) - first.y) < 0.01) out.splice(-2, 2);
  return out;
}

/**
 * Clone lines in runs that copy from the same offset. Both renderers take one copy of the
 * photo per run and paint it through all the run's lines, so they agree on what a line that
 * crosses an earlier one in the same run shows.
 */
export function cloneRuns(clones: readonly Clone[]): Array<{ dx: number; dy: number; lines: Clone[] }> {
  const runs: Array<{ dx: number; dy: number; lines: Clone[] }> = [];
  for (const c of clones) {
    const last = runs.at(-1);
    if (last && last.dx === c.dx && last.dy === c.dy) last.lines.push(c);
    else runs.push({ dx: c.dx, dy: c.dy, lines: [c] });
  }
  return runs;
}

/** True when a photo layer has hand edits the renderers must apply. */
export function hasPhotoEdits(layer: { cuts?: readonly unknown[]; smooths?: readonly unknown[]; clones?: readonly unknown[] }): boolean {
  return Boolean(layer.cuts?.length || layer.smooths?.length || layer.clones?.length);
}

/** Rings a soft eraser line is drawn with (docs/11). */
export const SOFT_CUT_RINGS = 6;

/**
 * The passes an eraser line is drawn with, widest first. A hard line is one pass. A soft one
 * (softness 0 to 1) is SOFT_CUT_RINGS narrowing passes whose alphas make each ring hide
 * (k + 1) / rings of the layer, so the middle is gone and the edge fades. Every renderer erases
 * each pass by multiplying the layer's alpha by 1 − alpha, so they all agree.
 */
export function cutStrokePasses(width: number, softness?: number): Array<{ width: number; alpha: number }> {
  if (!softness) return [{ width, alpha: 1 }];
  const n = SOFT_CUT_RINGS;
  return Array.from({ length: n }, (_, k) => ({ width: width * (1 - (softness * k) / n), alpha: 1 / (n - k) }));
}
