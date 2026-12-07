import { CANVAS_HEIGHT, CANVAS_WIDTH, clampRegion, curvedArrowBetween, uuidv7, type AdjustmentLayer, type Region, type ShapeLayer } from '@thumbdesk/shared';

export type Point = { x: number; y: number };

/** A drag on the canvas in design units, from where the button went down to where it is now. */
export type DragLine = { from: Point; to: Point; isConstrained: boolean };

export type ShapeVariant = 'arrow' | 'curved' | 'frame' | 'circle' | 'box';

export const SHAPE_VARIANTS: ReadonlyArray<{ id: ShapeVariant; label: string }> = [
  { id: 'arrow', label: 'Arrow' },
  { id: 'curved', label: 'Curved arrow' },
  { id: 'frame', label: 'Frame' },
  { id: 'circle', label: 'Circle' },
  { id: 'box', label: 'Box' },
];

export const DEFAULT_SHAPE_COLOR = '#ff2d2d';

/** Smallest drag that makes a shape or an area; anything shorter is a stray click. */
const MIN_DRAG = 12;
const OUTLINE_WIDTH = 10;

const round = (v: number) => Math.round(v * 10) / 10;

/** The box a drag spans. With Shift it is a square. */
export function dragBox(drag: DragLine): Region {
  let dx = drag.to.x - drag.from.x;
  let dy = drag.to.y - drag.from.y;
  if (drag.isConstrained) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx < 0 ? -1 : 1) * side;
    dy = (dy < 0 ? -1 : 1) * side;
  }
  return { x: Math.min(drag.from.x, drag.from.x + dx), y: Math.min(drag.from.y, drag.from.y + dy), width: Math.abs(dx), height: Math.abs(dy) };
}

/** The area a drag selects, kept on the canvas, or null for a stray click. */
export function dragArea(drag: DragLine): Region | null {
  const box = dragBox(drag);
  if (box.width < MIN_DRAG || box.height < MIN_DRAG) return null;
  const left = Math.max(0, box.x);
  const top = Math.max(0, box.y);
  const right = Math.min(CANVAS_WIDTH, box.x + box.width);
  const bottom = Math.min(CANVAS_HEIGHT, box.y + box.height);
  if (right - left < 1 || bottom - top < 1) return null;
  const area = clampRegion({ x: left, y: top, width: right - left, height: bottom - top });
  return { x: Math.round(area.x), y: Math.round(area.y), width: Math.round(area.width), height: Math.round(area.height) };
}

const BASE = { isVisible: true, isLocked: false, opacity: 1, provenance: { origin: 'user' as const } };

/**
 * The shape a drag draws, or null for a stray click. An arrow runs from the start of the
 * drag to its end; a curved arrow too, bowed to one side (its middle handle bends it after);
 * the other shapes fill the dragged box. The server sets the provenance.
 */
export function buildShape(variant: ShapeVariant, color: string, drag: DragLine, id: string, isHandDrawn = false): ShapeLayer | null {
  if (variant === 'curved') {
    const length = Math.hypot(drag.to.x - drag.from.x, drag.to.y - drag.from.y);
    if (length < MIN_DRAG * 3) return null;
    // A longer arrow gets a thicker line, as a thumbnail needs it to read at a small size.
    const thickness = Math.round(Math.min(40, Math.max(10, length * 0.05)));
    const made = curvedArrowBetween(drag.from, drag.to, thickness, isHandDrawn);
    return {
      ...BASE,
      id,
      kind: 'shape',
      name: 'Shape · curved arrow',
      shape: 'curvedArrow',
      ...made,
      thickness,
      isHandDrawn,
      isFilled: true,
      fill: color,
      strokeColor: '#000000',
      strokeWidth: 0,
    };
  }
  if (variant === 'arrow') {
    const dx = drag.to.x - drag.from.x;
    const dy = drag.to.y - drag.from.y;
    const length = Math.hypot(dx, dy);
    if (length < MIN_DRAG) return null;
    let angle = Math.atan2(dy, dx);
    if (drag.isConstrained) angle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    const height = Math.round(Math.min(140, Math.max(24, length * 0.3)));
    // The tail's middle sits on the start of the drag; the box rotates around its top-left corner.
    const x = drag.from.x + (Math.sin(angle) * height) / 2;
    const y = drag.from.y - (Math.cos(angle) * height) / 2;
    return {
      ...BASE,
      id,
      kind: 'shape',
      name: 'Shape · arrow',
      shape: 'arrow',
      width: round(length),
      height,
      isFilled: true,
      fill: color,
      strokeColor: '#000000',
      strokeWidth: 0,
      transform: { x: round(x), y: round(y), scaleX: 1, scaleY: 1, rotation: round((angle * 180) / Math.PI) },
    };
  }
  const box = dragBox(drag);
  if (box.width < MIN_DRAG || box.height < MIN_DRAG) return null;
  const isOutline = variant !== 'box';
  return {
    ...BASE,
    id,
    kind: 'shape',
    name: `Shape · ${variant}`,
    shape: variant === 'circle' ? 'ellipse' : 'rectangle',
    width: round(box.width),
    height: round(box.height),
    isFilled: !isOutline,
    fill: color,
    strokeColor: isOutline ? color : '#000000',
    strokeWidth: isOutline ? OUTLINE_WIDTH : 0,
    transform: { x: round(box.x), y: round(box.y), scaleX: 1, scaleY: 1, rotation: 0 },
  };
}

/** A light and colour layer that only changes one area. It starts neutral; the user sets the sliders. */
export function buildAreaAdjustment(region: Region): AdjustmentLayer {
  return {
    ...BASE,
    id: uuidv7(),
    kind: 'adjustment',
    name: 'Adjustment · area',
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
    brightness: 0,
    contrast: 0,
    saturation: 0,
    hue: 0,
    region,
  };
}
