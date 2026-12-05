import {
  adjustPixels,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  regionPixels,
  shapeGeometry,
  type AdjustmentLayer,
  type DesignDocument,
  type ImageLayer,
  type Layer,
  type ShapeLayer,
  type TextLayer,
} from '@thumbdesk/shared';
import type { Assets } from './assets';

/**
 * One renderer for every place a design is drawn: the editor canvas, the option and
 * proposal previews, the phone preview, the exported PNG and the per-layer PSD pixels.
 * Keeping one implementation is what makes "the phone preview always matches the canvas"
 * and "thumbnail.png matches the PSD composite" true.
 *
 * Coordinates are design units (1280 × 720). A layer's transform maps its local box
 * (image: natural pixels; text: measured lines; shape: its width × height) with scale and then rotation around the
 * layer's top-left corner, then translation.
 */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const TEXT_LINE_HEIGHT = 1.12;

export type LayerBox = { width: number; height: number };

let measureCtx: OffscreenCanvasRenderingContext2D | null = null;
function measurer(): OffscreenCanvasRenderingContext2D {
  if (!measureCtx) {
    const ctx = new OffscreenCanvas(8, 8).getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    measureCtx = ctx;
  }
  return measureCtx;
}

function textFont(layer: TextLayer): string {
  return `${layer.fontSize}px "${layer.fontFamily}", Impact, sans-serif`;
}

export function textLines(layer: TextLayer): string[] {
  return layer.text.split('\n');
}

/** Distance from the top of a line box to the alphabetic baseline. */
export function textAscent(layer: TextLayer): number {
  const ctx = measurer();
  ctx.font = textFont(layer);
  const m = ctx.measureText('Hg');
  const ascent = m.fontBoundingBoxAscent || layer.fontSize * 0.9;
  const descent = m.fontBoundingBoxDescent || layer.fontSize * 0.22;
  const lineHeight = layer.fontSize * TEXT_LINE_HEIGHT;
  return ascent + (lineHeight - ascent - descent) / 2;
}

export function layerBox(layer: Layer, assets: Assets): LayerBox {
  if (layer.kind === 'image') {
    const img = assets.get(layer.fileId);
    return { width: img?.width ?? 1, height: img?.height ?? 1 };
  }
  if (layer.kind === 'text') {
    const ctx = measurer();
    ctx.font = textFont(layer);
    const lines = textLines(layer);
    const width = Math.max(1, ...lines.map((line) => ctx.measureText(line).width)) + (layer.strokeWidth ?? 0) * 2;
    return { width, height: lines.length * layer.fontSize * TEXT_LINE_HEIGHT };
  }
  if (layer.kind === 'shape') return { width: layer.width, height: layer.height };
  return { width: CANVAS_WIDTH, height: CANVAS_HEIGHT };
}

/** Axis-aligned bounds of the transformed layer box in design units. */
export function layerBounds(layer: Layer, assets: Assets): { left: number; top: number; right: number; bottom: number } {
  const { width, height } = layerBox(layer, assets);
  const t = layer.transform;
  const rad = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const corners = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ].map(([x = 0, y = 0]) => {
    const sx = x * t.scaleX;
    const sy = y * t.scaleY;
    return [t.x + sx * cos - sy * sin, t.y + sx * sin + sy * cos] as const;
  });
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

function applyTransform(ctx: Ctx, layer: Layer, scale: number): void {
  const t = layer.transform;
  ctx.translate(t.x * scale, t.y * scale);
  ctx.rotate((t.rotation * Math.PI) / 180);
  ctx.scale(t.scaleX * scale, t.scaleY * scale);
}

const maskedCache = new WeakMap<ImageBitmap, WeakMap<ImageBitmap, OffscreenCanvas>>();

/** The photo with its cut-out mask applied (mask alpha → photo alpha). The original is not changed. */
function maskedImage(img: ImageBitmap, mask: ImageBitmap): OffscreenCanvas {
  let byMask = maskedCache.get(img);
  if (!byMask) {
    byMask = new WeakMap();
    maskedCache.set(img, byMask);
  }
  const hit = byMask.get(mask);
  if (hit) return hit;
  const canvas = new OffscreenCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.drawImage(img, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0, img.width, img.height);
  byMask.set(mask, canvas);
  return canvas;
}

export type ImageDrawOptions = { applyMask: boolean };

function drawImageLayer(ctx: Ctx, layer: ImageLayer, assets: Assets, scale: number, opts: ImageDrawOptions): void {
  const img = assets.get(layer.fileId);
  if (!img) return;
  const mask = layer.maskFileId ? assets.get(layer.maskFileId) : undefined;
  const source = mask && opts.applyMask ? maskedImage(img, mask) : img;
  ctx.save();
  ctx.globalAlpha *= layer.opacity;
  applyTransform(ctx, layer, scale);
  ctx.drawImage(source, 0, 0);
  ctx.restore();
}

function drawTextLayer(ctx: Ctx, layer: TextLayer, scale: number, effects = true): void {
  const lines = textLines(layer);
  const lineHeight = layer.fontSize * TEXT_LINE_HEIGHT;
  const ascent = textAscent(layer);
  const stroke = layer.strokeColor && layer.strokeWidth ? layer.strokeWidth : 0;
  const deviceScale = scale * Math.abs(layer.transform.scaleY);
  ctx.save();
  ctx.globalAlpha *= layer.opacity;
  applyTransform(ctx, layer, scale);
  ctx.font = textFont(layer);
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  lines.forEach((line, i) => {
    const x = stroke;
    const y = i * lineHeight + ascent;
    if (effects && layer.shadow) {
      ctx.save();
      ctx.shadowColor = layer.shadow.color;
      ctx.shadowBlur = layer.shadow.blur * deviceScale;
      ctx.shadowOffsetX = layer.shadow.x * deviceScale;
      ctx.shadowOffsetY = layer.shadow.y * deviceScale;
      if (stroke && layer.strokeColor) {
        ctx.strokeStyle = layer.strokeColor;
        ctx.lineWidth = stroke * 2;
        ctx.strokeText(line, x, y);
      } else {
        ctx.fillStyle = layer.fill;
        ctx.fillText(line, x, y);
      }
      ctx.restore();
    }
    if (effects && stroke && layer.strokeColor) {
      ctx.strokeStyle = layer.strokeColor;
      ctx.lineWidth = stroke * 2;
      ctx.strokeText(line, x, y);
    }
    ctx.fillStyle = layer.fill;
    ctx.fillText(line, x, y);
  });
  ctx.restore();
}

function drawShapeLayer(ctx: Ctx, layer: ShapeLayer, scale: number): void {
  const { outline, stroke, join } = shapeGeometry(layer);
  ctx.save();
  ctx.globalAlpha *= layer.opacity;
  applyTransform(ctx, layer, scale);
  ctx.beginPath();
  if (outline.type === 'rect') ctx.rect(outline.x, outline.y, outline.width, outline.height);
  else if (outline.type === 'ellipse') ctx.ellipse(outline.cx, outline.cy, outline.rx, outline.ry, 0, 0, Math.PI * 2);
  else {
    outline.points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
  }
  if (layer.isFilled) {
    ctx.fillStyle = layer.fill;
    ctx.fill();
  }
  if (stroke > 0) {
    ctx.strokeStyle = layer.strokeColor;
    ctx.lineWidth = stroke;
    ctx.lineJoin = join;
    ctx.stroke();
  }
  ctx.restore();
}

/** Pixel maths for the adjustment layer (shared with the server renderer). */
export { adjustPixels };

/** Changes the pixels already drawn: all of them, or only the layer's region. */
function drawAdjustment(ctx: Ctx, layer: AdjustmentLayer, scale: number): void {
  const { width, height } = ctx.canvas;
  if (width === 0 || height === 0) return;
  const area = layer.region ? regionPixels(layer.region, scale, width, height) : { left: 0, top: 0, width, height };
  if (!area) return;
  const pixels = ctx.getImageData(area.left, area.top, area.width, area.height);
  adjustPixels(pixels.data, layer);
  ctx.putImageData(pixels, area.left, area.top);
}

export type RenderOptions = {
  /** Output pixels per design unit. */
  scale: number;
  /** Fill under the layers. Omit for transparency. */
  background?: string;
  applyMasks?: boolean;
};

function drawLayers(ctx: Ctx, layers: Layer[], assets: Assets, opts: Required<Omit<RenderOptions, 'background'>>): void {
  // layers[0] is the top layer, so paint from the end.
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const layer = layers[i];
    if (!layer || !layer.isVisible) continue;
    if (layer.kind === 'image') drawImageLayer(ctx, layer, assets, opts.scale, { applyMask: opts.applyMasks });
    else if (layer.kind === 'text') drawTextLayer(ctx, layer, opts.scale);
    else if (layer.kind === 'shape') drawShapeLayer(ctx, layer, opts.scale);
    else if (layer.kind === 'adjustment') drawAdjustment(ctx, layer, opts.scale);
    else {
      ctx.save();
      ctx.globalAlpha *= layer.opacity;
      drawLayers(ctx, layer.children, assets, opts);
      ctx.restore();
    }
  }
}

export function renderDocument(ctx: Ctx, doc: DesignDocument, assets: Assets, opts: RenderOptions): void {
  const { width, height } = ctx.canvas;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingQuality = 'high';
  drawLayers(ctx, doc.layers, assets, { scale: opts.scale, applyMasks: opts.applyMasks ?? true });
  ctx.restore();
}

/** Full-size composite as a PNG, exactly 1280 × 720. */
/** The flattened design as PNG; scale 1.5 gives 1920 × 1080 from the same layers. */
export async function renderPng(doc: DesignDocument, assets: Assets, scale = 1): Promise<Blob> {
  const canvas = new OffscreenCanvas(Math.round(CANVAS_WIDTH * scale), Math.round(CANVAS_HEIGHT * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  renderDocument(ctx, doc, assets, { scale, background: '#000000' });
  return canvas.convertToBlob({ type: 'image/png' });
}

export type LayerPixels = { left: number; top: number; width: number; height: number; data: Uint8ClampedArray };

/**
 * One layer alone, in document coordinates, clipped to the canvas and trimmed to its
 * bounds. Used for PSD layers (photos, text and shapes). Text is drawn without stroke and shadow when the PSD keeps
 * them as layer effects, so Photoshop does not draw them twice.
 */
export function renderLayerPixels(layer: Layer, assets: Assets, opts: { applyMask: boolean; textEffects: boolean }): LayerPixels | null {
  const bounds = layerBounds(layer, assets);
  const pad =
    layer.kind === 'text'
      ? Math.ceil((layer.strokeWidth ?? 0) + (layer.shadow ? Math.abs(layer.shadow.y) + layer.shadow.blur : 0))
      : layer.kind === 'shape'
        ? Math.ceil(layer.strokeWidth * Math.max(Math.abs(layer.transform.scaleX), Math.abs(layer.transform.scaleY)))
        : 0;
  const left = Math.max(0, Math.floor(bounds.left) - pad);
  const top = Math.max(0, Math.floor(bounds.top) - pad);
  const right = Math.min(CANVAS_WIDTH, Math.ceil(bounds.right) + pad);
  const bottom = Math.min(CANVAS_HEIGHT, Math.ceil(bounds.bottom) + pad);
  const width = right - left;
  const height = bottom - top;
  if (width <= 0 || height <= 0) return null;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.translate(-left, -top);
  const visible = { ...layer, isVisible: true, opacity: 1 } as Layer;
  if (visible.kind === 'image') drawImageLayer(ctx, visible, assets, 1, { applyMask: opts.applyMask });
  else if (visible.kind === 'text') drawTextLayer(ctx, visible, 1, opts.textEffects);
  else if (visible.kind === 'shape') drawShapeLayer(ctx, visible, 1);
  else return null;
  return { left, top, width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/** A whole image (an original photo) as pixels. */
export function bitmapPixels(img: ImageBitmap): LayerPixels {
  const canvas = new OffscreenCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.drawImage(img, 0, 0);
  return { left: 0, top: 0, width: img.width, height: img.height, data: ctx.getImageData(0, 0, img.width, img.height).data };
}

/** A mask file as PSD mask pixels, positioned like the layer it belongs to. */
export function maskPixels(layer: ImageLayer, assets: Assets): LayerPixels | null {
  if (!layer.maskFileId) return null;
  const mask = assets.get(layer.maskFileId);
  if (!mask) return null;
  const asLayer: ImageLayer = { ...layer, fileId: layer.maskFileId, maskFileId: undefined };
  const assetsWithMask = new Map(assets);
  // Mask alpha → grey on black, the way PSD masks are stored (red channel is read).
  const canvas = new OffscreenCanvas(mask.width, mask.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.drawImage(mask, 0, 0);
  const px = ctx.getImageData(0, 0, mask.width, mask.height);
  for (let i = 0; i < px.data.length; i += 4) {
    const a = px.data[i + 3] ?? 0;
    px.data[i] = a;
    px.data[i + 1] = a;
    px.data[i + 2] = a;
    px.data[i + 3] = 255;
  }
  ctx.putImageData(px, 0, 0);
  assetsWithMask.set(layer.maskFileId, canvas.transferToImageBitmap());
  const out = renderLayerPixels(asLayer, assetsWithMask, { applyMask: false, textEffects: false });
  if (!out) return null;
  // Outside the transformed box the mask hides the layer: paint transparent areas black.
  for (let i = 0; i < out.data.length; i += 4) {
    const a = (out.data[i + 3] ?? 0) / 255;
    out.data[i] = (out.data[i] ?? 0) * a;
    out.data[i + 1] = out.data[i] ?? 0;
    out.data[i + 2] = out.data[i] ?? 0;
    out.data[i + 3] = 255;
  }
  return out;
}
