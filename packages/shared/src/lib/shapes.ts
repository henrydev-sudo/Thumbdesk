import type { ShapeLayer } from '../schemas/design-document.js';

export type ShapeOutline =
  | { type: 'rect'; x: number; y: number; width: number; height: number }
  | { type: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { type: 'polygon'; points: Array<[number, number]> };

export type ShapeGeometry = { outline: ShapeOutline; stroke: number; join: 'miter' | 'round' };

/**
 * What to paint for a shape layer, in its local box (0,0)–(width,height). The browser
 * renderer and the server renderer both draw from this, so they agree.
 *
 * Rectangles and ellipses keep their outline inside the box; an arrow's outline is centred
 * on its edge and sticks out by half the outline width.
 */
export function shapeGeometry(layer: Pick<ShapeLayer, 'shape' | 'width' | 'height' | 'strokeWidth'>): ShapeGeometry {
  const { width: w, height: h } = layer;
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
