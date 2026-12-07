import type { ShapeLayer } from '../schemas/design-document.js';
import { CURVED_ARROW_THICKNESS, curvedArrowLocalPoints, curvedArrowPolygon } from './curved-arrow.js';
import { EMOJI_VIEW_BOX, ICON_VIEW_BOX } from './elements.js';
import { EMOJI_PARTS, ICON_PATHS } from './glyph-data.js';

export type GlyphPart = { d: string; fill: string; rule?: 'evenodd' };

export type ShapeOutline =
  | { type: 'rect'; x: number; y: number; width: number; height: number }
  | { type: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { type: 'polygon'; points: Array<[number, number]> }
  /** An icon: lines with round ends and corners, drawn in the outline colour; filled only when the layer is. */
  | { type: 'path'; d: string }
  /** An emoji: parts with their own colours. The layer's fill and outline do not apply. */
  | { type: 'parts'; parts: GlyphPart[] };

export type ShapeGeometry = { outline: ShapeOutline; stroke: number; join: 'miter' | 'round' };

const scaledPaths = new Map<string, string>();

/**
 * Path data (absolute M, L, C, Z only, numbers in x, y pairs) scaled by `scale` and moved by
 * (dx, dy), rounded to 1/1000 so both renderers get the same text.
 */
function scalePath(d: string, scale: number, dx: number, dy: number): string {
  const key = `${scale}|${dx}|${dy}|${d}`;
  const known = scaledPaths.get(key);
  if (known !== undefined) return known;
  let i = 0;
  const out = d.replace(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi, (n) => {
    const v = Number(n) * scale + (i++ % 2 === 0 ? dx : dy);
    return String(Math.round(v * 1000) / 1000);
  });
  if (scaledPaths.size > 400) scaledPaths.clear();
  scaledPaths.set(key, out);
  return out;
}

/** The square a glyph of `viewBox` units fills, centred in the w × h box. */
function glyphFit(w: number, h: number, viewBox: number): { scale: number; dx: number; dy: number } {
  const side = Math.min(w, h);
  return { scale: side / viewBox, dx: (w - side) / 2, dy: (h - side) / 2 };
}

/**
 * What to paint for a shape layer, in its local box (0,0)–(width,height). The browser
 * renderer and the server renderer both draw from this, so they agree.
 *
 * Rectangles and ellipses keep their outline inside the box; the outline of an arrow or a
 * polygon is centred on its edge and sticks out by half the outline width. A polygon
 * without corners (it should not exist) is drawn as a rectangle.
 */
export function shapeGeometry(layer: Pick<ShapeLayer, 'shape' | 'width' | 'height' | 'strokeWidth' | 'points' | 'glyphId' | 'thickness' | 'isHandDrawn'>): ShapeGeometry {
  const { width: w, height: h } = layer;
  if (layer.shape === 'icon') {
    // Icons keep their proportions, centred in the box; the outline width is the line width.
    const fit = glyphFit(w, h, ICON_VIEW_BOX);
    return { outline: { type: 'path', d: scalePath(ICON_PATHS[layer.glyphId ?? ''] ?? '', fit.scale, fit.dx, fit.dy) }, stroke: layer.strokeWidth, join: 'round' };
  }
  if (layer.shape === 'emoji') {
    const fit = glyphFit(w, h, EMOJI_VIEW_BOX);
    const parts = (EMOJI_PARTS[layer.glyphId ?? ''] ?? []).map((p) => ({ ...p, d: scalePath(p.d, fit.scale, fit.dx, fit.dy) }));
    return { outline: { type: 'parts', parts }, stroke: 0, join: 'round' };
  }
  if (layer.shape === 'curvedArrow') {
    const { start, middle, end } = curvedArrowLocalPoints(layer);
    const points = curvedArrowPolygon(start, middle, end, layer.thickness ?? CURVED_ARROW_THICKNESS, layer.isHandDrawn ?? false);
    return { outline: { type: 'polygon', points }, stroke: layer.strokeWidth, join: 'round' };
  }
  if (layer.shape === 'polygon' && layer.points && layer.points.length >= 6) {
    const points: Array<[number, number]> = [];
    for (let i = 0; i + 1 < layer.points.length; i += 2) points.push([(layer.points[i] ?? 0) * w, (layer.points[i + 1] ?? 0) * h]);
    return { outline: { type: 'polygon', points }, stroke: layer.strokeWidth, join: 'round' };
  }
  if (layer.shape === 'arrow') {
    const head = Math.min(w * 0.6, h * 0.9);
    const neck = w - head;
    return {
      outline: {
        type: 'polygon',
        points: [
          [0, h * 0.3],
          [neck, h * 0.3],
          [neck, 0],
          [w, h / 2],
          [neck, h],
          [neck, h * 0.7],
          [0, h * 0.7],
        ],
      },
      stroke: layer.strokeWidth,
      join: 'round',
    };
  }
  const stroke = Math.min(layer.strokeWidth, w / 2, h / 2);
  const inset = stroke / 2;
  if (layer.shape === 'ellipse') {
    return { outline: { type: 'ellipse', cx: w / 2, cy: h / 2, rx: w / 2 - inset, ry: h / 2 - inset }, stroke, join: 'round' };
  }
  return { outline: { type: 'rect', x: inset, y: inset, width: w - stroke, height: h - stroke }, stroke, join: 'miter' };
}

/**
 * How far a shape's paint may reach outside its box, in local units: its outline, and for a
 * curved arrow the line and head, which can stick out once the box is resized.
 */
export function shapeReach(layer: Pick<ShapeLayer, 'shape' | 'strokeWidth' | 'thickness'>): number {
  return layer.strokeWidth + (layer.shape === 'curvedArrow' ? (layer.thickness ?? CURVED_ARROW_THICKNESS) * 2 : 0);
}
