import type { ShapeLayer, Transform } from '../schemas/design-document.js';
import { toLocal } from './marks.js';

/**
 * The curved arrow shape (docs/12 #14): a thick line along a curve from a start point,
 * through a middle point, to an end point with an arrow head. The three points are stored
 * as shares of the shape's box (`points`: start x, y, middle x, y, end x, y), so resizing the
 * box bends the arrow along; `thickness` stays in design units. The outline is one polygon,
 * worked out here for every renderer, so the browser, the server and the PSD draw the same.
 */

type Point = { x: number; y: number };

/** Default thickness of a new curved arrow, in design units. */
export const CURVED_ARROW_THICKNESS = 16;

/** Points along each side of the line; enough for a smooth curve at full size. */
const SAMPLES = 48;

/** The curve's control point: a quadratic curve through `middle` halfway along. */
function controlPoint(start: Point, middle: Point, end: Point): Point {
  return { x: 2 * middle.x - (start.x + end.x) / 2, y: 2 * middle.y - (start.y + end.y) / 2 };
}

function at(start: Point, control: Point, end: Point, t: number): Point {
  const a = (1 - t) * (1 - t);
  const b = 2 * t * (1 - t);
  const c = t * t;
  return { x: a * start.x + b * control.x + c * end.x, y: a * start.y + b * control.y + c * end.y };
}

function direction(start: Point, control: Point, end: Point, t: number): Point {
  const x = 2 * (1 - t) * (control.x - start.x) + 2 * t * (end.x - control.x);
  const y = 2 * (1 - t) * (control.y - start.y) + 2 * t * (end.y - control.y);
  const length = Math.hypot(x, y) || 1;
  return { x: x / length, y: y / length };
}

/**
 * How wide the line is along the curve, as a share of its thickness. A hand-drawn arrow
 * starts thinner and swells and narrows a little, like a marker stroke; a fixed wave, so
 * every renderer draws the same arrow.
 */
function widthShare(t: number, isHandDrawn: boolean): number {
  if (!isHandDrawn) return 1;
  const taper = 0.55 + 0.45 * Math.min(1, t / 0.3);
  return taper * (1 + 0.14 * Math.sin(t * Math.PI * 4.6 + 0.8));
}

/** A small sideways wobble of a hand-drawn line, in multiples of the thickness. */
function wobble(t: number, isHandDrawn: boolean): number {
  return isHandDrawn ? 0.22 * Math.sin(t * Math.PI * 3.2 + 0.4) * Math.sin(t * Math.PI) : 0;
}

/**
 * The arrow's outline in the same units as the three points: down one side of the line, round
 * the head, back up the other side.
 */
export function curvedArrowPolygon(start: Point, middle: Point, end: Point, thickness: number, isHandDrawn: boolean): Array<[number, number]> {
  const control = controlPoint(start, middle, end);
  // Length along the curve, to find where the head starts.
  const steps: Point[] = [];
  for (let i = 0; i <= 96; i += 1) steps.push(at(start, control, end, i / 96));
  let total = 0;
  const lengths = [0];
  for (let i = 1; i < steps.length; i += 1) {
    const a = steps[i - 1] as Point;
    const b = steps[i] as Point;
    total += Math.hypot(b.x - a.x, b.y - a.y);
    lengths.push(total);
  }
  const headLength = Math.min(thickness * 2.8, total * 0.45);
  const headHalf = Math.max(thickness * 1.75, headLength * 0.62) / 2 + thickness * 0.5;
  let headIndex = lengths.findIndex((l) => l >= total - headLength);
  if (headIndex < 1) headIndex = 1;
  const headT = headIndex / 96;
  const left: Array<[number, number]> = [];
  const right: Array<[number, number]> = [];
  for (let i = 0; i <= SAMPLES; i += 1) {
    const t = (i / SAMPLES) * headT;
    const p = at(start, control, end, t);
    const d = direction(start, control, end, t);
    const n = { x: -d.y, y: d.x };
    const half = (thickness / 2) * widthShare(t, isHandDrawn);
    const shift = wobble(t, isHandDrawn) * thickness;
    const c = { x: p.x + n.x * shift, y: p.y + n.y * shift };
    left.push([c.x + n.x * half, c.y + n.y * half]);
    right.push([c.x - n.x * half, c.y - n.y * half]);
  }
  const base = at(start, control, end, headT);
  const baseShift = wobble(headT, isHandDrawn) * thickness;
  const toTip = { x: end.x - base.x, y: end.y - base.y };
  const tipLength = Math.hypot(toTip.x, toTip.y) || 1;
  const u = { x: toTip.x / tipLength, y: toTip.y / tipLength };
  const n = { x: -u.y, y: u.x };
  const b = { x: base.x + n.x * baseShift, y: base.y + n.y * baseShift };
  // A hand-drawn head is a little lopsided, its wings swept back.
  const leftWing = isHandDrawn ? 1.08 : 1;
  const rightWing = isHandDrawn ? 0.92 : 1;
  const sweep = isHandDrawn ? thickness * 0.35 : 0;
  const wingLeft: [number, number] = [b.x + n.x * headHalf * leftWing - u.x * sweep, b.y + n.y * headHalf * leftWing - u.y * sweep];
  const wingRight: [number, number] = [b.x - n.x * headHalf * rightWing - u.x * sweep, b.y - n.y * headHalf * rightWing - u.y * sweep];
  return [...left, wingLeft, [end.x, end.y], wingRight, ...right.reverse()];
}

/** The start, middle and end points of a curved arrow in its own box units. */
export function curvedArrowLocalPoints(layer: Pick<ShapeLayer, 'width' | 'height' | 'points'>): { start: Point; middle: Point; end: Point } {
  const p = layer.points ?? [0, 0.5, 0.5, 0.25, 1, 0.5];
  const pt = (i: number): Point => ({ x: (p[i] ?? 0) * layer.width, y: (p[i + 1] ?? 0) * layer.height });
  return { start: pt(0), middle: pt(2), end: pt(4) };
}

const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places;

/**
 * The box (width, height, points as shares) around a curved arrow through three points in
 * some frame, and where the box's top-left corner is in that frame.
 */
function boxAround(start: Point, middle: Point, end: Point, thickness: number, isHandDrawn: boolean): { origin: Point; width: number; height: number; points: number[] } {
  const outline = curvedArrowPolygon(start, middle, end, thickness, isHandDrawn);
  const xs = outline.map(([x]) => x);
  const ys = outline.map(([, y]) => y);
  const pad = 1;
  const left = Math.min(...xs) - pad;
  const top = Math.min(...ys) - pad;
  const width = Math.max(1, Math.min(4000, Math.max(...xs) + pad - left));
  const height = Math.max(1, Math.min(4000, Math.max(...ys) + pad - top));
  const share = (p: Point) => [round((p.x - left) / width, 5), round((p.y - top) / height, 5)];
  return { origin: { x: left, y: top }, width: round(width, 2), height: round(height, 2), points: [...share(start), ...share(middle), ...share(end)] };
}

/** A point of the layer's own box on the canvas (scale, then rotation around the top-left corner, then the move). */
function toCanvas(t: Transform, p: Point): Point {
  const rad = (t.rotation * Math.PI) / 180;
  const x = p.x * t.scaleX;
  const y = p.y * t.scaleY;
  return { x: t.x + x * Math.cos(rad) - y * Math.sin(rad), y: t.y + x * Math.sin(rad) + y * Math.cos(rad) };
}

/** Where the bend handle of a curved arrow sits on the canvas: the curve's middle point. */
export function curvedArrowHandle(layer: ShapeLayer): Point {
  return toCanvas(layer.transform, curvedArrowLocalPoints(layer).middle);
}

/**
 * The changes that bend a curved arrow so its middle passes through `canvasPoint`. Start and
 * end stay where they are on the canvas; the box grows or shrinks around the new curve.
 */
export function bendCurvedArrow(layer: ShapeLayer, canvasPoint: Point): { width: number; height: number; points: number[]; transform: Transform } {
  const local = curvedArrowLocalPoints(layer);
  const middle = toLocal(layer.transform, canvasPoint);
  const box = boxAround(local.start, middle, local.end, layer.thickness ?? CURVED_ARROW_THICKNESS, layer.isHandDrawn ?? false);
  const corner = toCanvas(layer.transform, box.origin);
  return { width: box.width, height: box.height, points: box.points, transform: { ...layer.transform, x: round(corner.x, 2), y: round(corner.y, 2) } };
}

/** A new curved arrow from `from` to `to` on the canvas, bowed to the left of its direction. */
export function curvedArrowBetween(from: Point, to: Point, thickness: number, isHandDrawn: boolean): { width: number; height: number; points: number[]; transform: Transform } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  // Bowed to the left of the way it points: a left-to-right arrow arcs upwards.
  const middle = { x: (from.x + to.x) / 2 + (dy / length) * length * 0.22, y: (from.y + to.y) / 2 - (dx / length) * length * 0.22 };
  const box = boxAround(from, middle, to, thickness, isHandDrawn);
  return { width: box.width, height: box.height, points: box.points, transform: { x: round(box.origin.x, 2), y: round(box.origin.y, 2), scaleX: 1, scaleY: 1, rotation: 0 } };
}
