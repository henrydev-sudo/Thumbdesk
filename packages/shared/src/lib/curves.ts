import { CURVE_CHANNELS, MAX_CURVE_POINTS, type CurveChannel, type CurvePoint, type Curves } from '../schemas/design-document.js';

/**
 * Tone curves of the adjustment layer (docs/11), shared by the browser renderer, the server
 * renderer and the editor's curve drawing, so all three bend the levels the same way.
 */

/** The straight line from black to white: nothing changes. */
export const IDENTITY_CURVE: readonly CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 255, y: 255 },
];

/** Whether a curve leaves every level as it is (absent counts as unchanged). */
export function isIdentityCurve(points: readonly CurvePoint[] | undefined): boolean {
  if (!points || points.length < 2) return true;
  return points[0]?.x === 0 && points[points.length - 1]?.x === 255 && points.every((p) => p.x === p.y);
}

/** Whether any channel of the curves changes a level. */
export function hasCurves(curves: Curves | undefined): boolean {
  return Boolean(curves) && CURVE_CHANNELS.some((c) => !isIdentityCurve(curves?.[c]));
}

/**
 * Tangents of a monotone cubic through the points (Fritsch and Carlson): the curve passes
 * through every point and never overshoots between two of them, so a gentle S stays gentle.
 */
function tangents(points: readonly CurvePoint[]): number[] {
  const n = points.length;
  const slopes: number[] = [];
  for (let k = 0; k < n - 1; k += 1) {
    const a = points[k] as CurvePoint;
    const b = points[k + 1] as CurvePoint;
    slopes.push((b.y - a.y) / (b.x - a.x));
  }
  const m = points.map((_, k) => {
    if (k === 0) return slopes[0] as number;
    if (k === n - 1) return slopes[n - 2] as number;
    const before = slopes[k - 1] as number;
    const after = slopes[k] as number;
    // A peak or a dip stays flat there, so the curve does not swing past the point.
    return before * after <= 0 ? 0 : (before + after) / 2;
  });
  for (let k = 0; k < n - 1; k += 1) {
    const d = slopes[k] as number;
    if (d === 0) {
      m[k] = 0;
      m[k + 1] = 0;
      continue;
    }
    const a = (m[k] as number) / d;
    const b = (m[k + 1] as number) / d;
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[k] = t * a * d;
      m[k + 1] = t * b * d;
    }
  }
  return m;
}

/** The output level for an input level on the curve through `points` (sorted by x). */
function curveValue(points: readonly CurvePoint[], m: readonly number[], x: number): number {
  const first = points[0] as CurvePoint;
  const last = points[points.length - 1] as CurvePoint;
  if (x <= first.x) return first.y;
  if (x >= last.x) return last.y;
  let k = 0;
  while (k < points.length - 2 && x > (points[k + 1] as CurvePoint).x) k += 1;
  const a = points[k] as CurvePoint;
  const b = points[k + 1] as CurvePoint;
  const h = b.x - a.x;
  const t = (x - a.x) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const y = (2 * t3 - 3 * t2 + 1) * a.y + (t3 - 2 * t2 + t) * h * (m[k] as number) + (-2 * t3 + 3 * t2) * b.y + (t3 - t2) * h * (m[k + 1] as number);
  return y < 0 ? 0 : y > 255 ? 255 : y;
}

/**
 * The curve as a table of 256 output levels, one per input level. Points are sorted and a
 * repeated input level keeps its last point, so any list of two or more points works.
 */
export function curveTable(points: readonly CurvePoint[] | undefined): Float32Array {
  const table = new Float32Array(256);
  const sorted = [...(points ?? IDENTITY_CURVE)].sort((a, b) => a.x - b.x).filter((p, i, all) => i === all.length - 1 || (all[i + 1] as CurvePoint).x !== p.x);
  if (sorted.length < 2) {
    for (let i = 0; i < 256; i += 1) table[i] = sorted.length === 1 ? (sorted[0] as CurvePoint).y : i;
    return table;
  }
  const m = tangents(sorted);
  for (let i = 0; i < 256; i += 1) table[i] = curveValue(sorted, m, i);
  return table;
}

/** A level read from a 256-entry table, between entries by a straight line, outside 0 to 255 at the ends. */
export function lookupLevel(table: Float32Array, v: number): number {
  if (!(v > 0)) return table[0] as number;
  if (v >= 255) return table[255] as number;
  const i = Math.floor(v);
  const f = v - i;
  const a = table[i] as number;
  return f === 0 ? a : a + ((table[i + 1] as number) - a) * f;
}

/** Red, green and blue tables with each colour's own curve and then the master curve. Null when nothing changes. */
export function curvesTables(curves: Curves | undefined): [Float32Array, Float32Array, Float32Array] | null {
  if (!curves || !hasCurves(curves)) return null;
  const master = isIdentityCurve(curves.rgb) ? null : curveTable(curves.rgb);
  const one = (channel: Exclude<CurveChannel, 'rgb'>): Float32Array => {
    const own = isIdentityCurve(curves[channel]) ? null : curveTable(curves[channel]);
    const out = new Float32Array(256);
    for (let i = 0; i < 256; i += 1) {
      const v = own ? (own[i] as number) : i;
      out[i] = master ? lookupLevel(master, v) : v;
    }
    return out;
  };
  return [one('red'), one('green'), one('blue')];
}

/**
 * Curves without what changes nothing: straight channels are dropped, points sorted, kept
 * on 0 to 255 and to one per input level, at most MAX_CURVE_POINTS (the middle ones go).
 * Undefined when no channel bends. For answers from a model and for imported files.
 */
export function cleanCurves(curves: Partial<Record<CurveChannel, ReadonlyArray<{ x: number; y: number }> | null | undefined>> | null | undefined): Curves | undefined {
  if (!curves) return undefined;
  const out: Curves = {};
  for (const channel of CURVE_CHANNELS) {
    const raw = curves[channel];
    if (!raw) continue;
    const level = (v: number) => Math.round(Math.min(255, Math.max(0, Number.isFinite(v) ? v : 0)));
    let points = raw
      .map((p) => ({ x: level(p.x), y: level(p.y) }))
      .sort((a, b) => a.x - b.x)
      .filter((p, i, all) => i === all.length - 1 || (all[i + 1] as CurvePoint).x !== p.x);
    while (points.length > MAX_CURVE_POINTS) points = points.filter((_, i) => i !== Math.floor(points.length / 2));
    if (points.length >= 2 && !isIdentityCurve(points)) out[channel] = points;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Ready-made curves for thumbnails; labels are UI text. */
export const CURVE_PRESETS: ReadonlyArray<{ id: string; label: string; curves: Curves }> = [
  { id: 'contrast-s', label: 'Contrast S', curves: { rgb: [{ x: 0, y: 0 }, { x: 64, y: 48 }, { x: 192, y: 210 }, { x: 255, y: 255 }] } },
  { id: 'brighten', label: 'Brighten', curves: { rgb: [{ x: 0, y: 0 }, { x: 110, y: 145 }, { x: 255, y: 255 }] } },
  { id: 'darken', label: 'Darken', curves: { rgb: [{ x: 0, y: 0 }, { x: 140, y: 110 }, { x: 255, y: 255 }] } },
  { id: 'fade-blacks', label: 'Fade blacks', curves: { rgb: [{ x: 0, y: 40 }, { x: 70, y: 82 }, { x: 255, y: 250 }] } },
  {
    id: 'warm',
    label: 'Warm',
    curves: { red: [{ x: 0, y: 0 }, { x: 128, y: 142 }, { x: 255, y: 255 }], blue: [{ x: 0, y: 0 }, { x: 128, y: 112 }, { x: 255, y: 255 }] },
  },
];
