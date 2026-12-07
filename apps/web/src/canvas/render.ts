import {
  adjustPixels,
  applyAdjustment,
  applyFades,
  applyLayerEffects,
  blendModeOf,
  clipBases,
  compositeSheet,
  cutStrokePasses,
  fadesOf,
  gradientLine,
  hasAreaFilters,
  needsSheet,
  styledLines,
  textLineBoxes,
  type Gradient,
  type TextRun,
  type PixelSheet,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  cloneRuns,
  cutScale,
  hasPhotoEdits,
  DEFAULT_TEXT_LINE_HEIGHT,
  effectsReach,
  extrudePixels,
  ITALIC_SLANT,
  regionPixels,
  renderFontFamily,
  shapeGeometry,
  shapeReach,
  SMOOTH_PASSES,
  visibleEffects,
  type AdjustmentLayer,
  type Cut,
  type DesignDocument,
  type ImageLayer,
  type Layer,
  type LayerEffect,
  type PaintLayer,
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
 * (image: natural pixels; text: measured lines; shape and brush drawing: its width × height) with scale and then rotation around the
 * layer's top-left corner, then translation.
 */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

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

/** The layer's font, or the font of words at `size` times the layer's font size (docs/11). */
function textFont(layer: TextLayer, size = 1): string {
  return `${layer.fontSize * size}px "${renderFontFamily(layer.fontFamily)}", Impact, sans-serif`;
}

export function textLines(layer: TextLayer): string[] {
  return layer.text.split('\n');
}

function lineHeightOf(layer: TextLayer): number {
  return layer.fontSize * (layer.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT);
}

/**
 * Width of one line with the layer's letter spacing (none after the last letter). Spaced
 * text is measured and drawn letter by letter, so it looks the same in every browser.
 */
function lineWidth(ctx: Ctx, line: string, spacing: number): number {
  if (!spacing) return ctx.measureText(line).width;
  const letters = [...line];
  return letters.reduce((sum, letter) => sum + ctx.measureText(letter).width, 0) + spacing * Math.max(0, letters.length - 1);
}

function paintLine(ctx: Ctx, how: 'fill' | 'stroke', line: string, x: number, y: number, spacing: number): void {
  if (!spacing) {
    if (how === 'fill') ctx.fillText(line, x, y);
    else ctx.strokeText(line, x, y);
    return;
  }
  let at = x;
  for (const letter of line) {
    if (how === 'fill') ctx.fillText(letter, at, y);
    else ctx.strokeText(letter, at, y);
    at += ctx.measureText(letter).width + spacing;
  }
}

const ALIGN_SHARE = { left: 0, center: 0.5, right: 1 } as const;

/**
 * Where each run of a line starts and how wide the line is. Neighbouring runs of one size
 * are measured together, so a line without word sizes measures exactly as one string;
 * words in their own size (docs/11) are measured in their own font, the next ones after them.
 */
function placeRuns(ctx: Ctx, layer: TextLayer, line: string, runs: readonly TextRun[], spacing: number): { xs: number[]; width: number } {
  const xs: number[] = [];
  let segmentX = 0;
  let segmentFrom = 0;
  let segmentSize = runs[0]?.size ?? 1;
  runs.forEach((run, i) => {
    if (i > 0 && run.size !== segmentSize) {
      ctx.font = textFont(layer, segmentSize);
      segmentX += lineWidth(ctx, line.slice(segmentFrom, run.from), spacing) + spacing;
      segmentFrom = run.from;
      segmentSize = run.size;
    }
    ctx.font = textFont(layer, segmentSize);
    xs.push(segmentX + runOffset(ctx, line.slice(segmentFrom), run.from - segmentFrom, spacing));
  });
  ctx.font = textFont(layer, segmentSize);
  return { xs, width: runs.length > 0 ? segmentX + lineWidth(ctx, line.slice(segmentFrom), spacing) : 0 };
}

/** Where each line starts inside the layer's box, and the box width without the outline. */
export function textLayout(layer: TextLayer): { widths: number[]; inner: number; starts: number[] } {
  const ctx = measurer();
  const spacing = layer.letterSpacing ?? 0;
  const widths = styledLines(layer).map(({ line, runs }) => placeRuns(ctx, layer, line, runs, spacing).width);
  const inner = Math.max(1, ...widths);
  const share = ALIGN_SHARE[layer.align ?? 'left'];
  const stroke = layer.strokeColor && layer.strokeWidth ? layer.strokeWidth : 0;
  return { widths, inner, starts: widths.map((w) => stroke + (inner - w) * share) };
}

/** Distance from the top of a line box to the alphabetic baseline. */
export function textAscent(layer: TextLayer): number {
  const ctx = measurer();
  ctx.font = textFont(layer);
  const m = ctx.measureText('Hg');
  const ascent = m.fontBoundingBoxAscent || layer.fontSize * 0.9;
  const descent = m.fontBoundingBoxDescent || layer.fontSize * 0.22;
  return ascent + (lineHeightOf(layer) - ascent - descent) / 2;
}

/**
 * Each line's baseline from the top of the layer's box (docs/11): a line is as tall as the
 * line height of its largest words, and its baseline sits that much lower in its box.
 */
export function textBaselines(layer: TextLayer): number[] {
  const ascent = textAscent(layer);
  const lineHeight = lineHeightOf(layer);
  return textLineBoxes(layer).lines.map((l) => l.top * lineHeight + l.scale * ascent);
}

export function layerBox(layer: Layer, assets: Assets): LayerBox {
  if (layer.kind === 'image') {
    const img = assets.get(layer.fileId);
    return { width: img?.width ?? 1, height: img?.height ?? 1 };
  }
  if (layer.kind === 'text') {
    const { inner } = textLayout(layer);
    const boxes = textLineBoxes(layer);
    // Slanted letters lean right by up to the slant times the ascent of the largest letters.
    const lean = layer.italic ? ITALIC_SLANT * layer.fontSize * boxes.maxScale * 0.9 : 0;
    return { width: inner + (layer.strokeWidth ?? 0) * 2 + lean, height: boxes.height * lineHeightOf(layer) };
  }
  if (layer.kind === 'shape' || layer.kind === 'paint') return { width: layer.width, height: layer.height };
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

function tracePoints(ctx: Ctx, points: readonly number[], isClosed: boolean): void {
  ctx.beginPath();
  for (let i = 0; i + 1 < points.length; i += 2) {
    if (i === 0) ctx.moveTo(points[i] ?? 0, points[i + 1] ?? 0);
    else ctx.lineTo(points[i] ?? 0, points[i + 1] ?? 0);
  }
  if (isClosed) ctx.closePath();
}

function workCanvas(width: number, height: number): { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } {
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

/**
 * Removes the cut parts from what is already drawn on `ctx`, which holds this layer alone,
 * under the layer's own transform. Every cut only hides more, so the order does not matter.
 */
function cutAway(ctx: Ctx, cuts: readonly Cut[]): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  for (const cut of cuts) {
    if (cut.type === 'stroke') {
      ctx.globalCompositeOperation = 'destination-out';
      // A soft eraser line is several narrowing passes (cutStrokePasses), each hiding part of the layer.
      for (const pass of cutStrokePasses(cut.width, cut.softness)) {
        ctx.globalAlpha = pass.alpha;
        ctx.lineWidth = pass.width;
        tracePoints(ctx, cut.points, false);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.globalCompositeOperation = cut.isKept ? 'destination-in' : 'destination-out';
      tracePoints(ctx, cut.points, true);
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Draws a text or shape layer with its cut parts removed: on its own sheet first, so the
 * cuts only remove this layer and not what lies below it.
 */
function drawWithCuts(ctx: Ctx, layer: TextLayer | ShapeLayer, scale: number, draw: (target: Ctx) => void): void {
  if (!layer.cuts?.length) {
    draw(ctx);
    return;
  }
  const sheet = workCanvas(ctx.canvas.width, ctx.canvas.height);
  sheet.ctx.setTransform(ctx.getTransform());
  draw(sheet.ctx);
  applyTransform(sheet.ctx, layer, scale);
  const k = cutScale(layer);
  sheet.ctx.scale(k.x, k.y);
  cutAway(sheet.ctx, layer.cuts);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(sheet.canvas, 0, 0);
  ctx.restore();
}

let canBlur: boolean | null = null;

/** Whether this browser's canvas blurs with ctx.filter (Safari before 18 does not). */
function canvasCanBlur(): boolean {
  if (canBlur === null) {
    const ctx = new OffscreenCanvas(1, 1).getContext('2d');
    if (ctx && 'filter' in ctx) ctx.filter = 'blur(1px)';
    canBlur = ctx?.filter === 'blur(1px)';
  }
  return canBlur;
}

/**
 * A blurred copy: a Gaussian blur with this standard deviation in canvas pixels, the blur
 * sharp makes on the server, so the AI sees the same softening as the screen. A canvas that
 * cannot filter shrinks and enlarges the picture instead, which is close.
 */
function blurredCopy(canvas: OffscreenCanvas, sigma: number): OffscreenCanvas {
  if (canvasCanBlur()) {
    // A canvas blur takes what lies outside the picture as transparent, so the edge would
    // fade; sharp repeats the edge pixels outward. Do the same on a padded copy, then crop.
    const pad = Math.ceil(sigma * 3) + 1;
    const { width, height } = canvas;
    const padded = workCanvas(width + pad * 2, height + pad * 2);
    padded.ctx.imageSmoothingEnabled = false;
    padded.ctx.drawImage(canvas, pad, pad);
    const strips: Array<[number, number, number, number, number, number, number, number]> = [
      [0, 0, width, 1, pad, 0, width, pad],
      [0, height - 1, width, 1, pad, pad + height, width, pad],
      [0, 0, 1, height, 0, pad, pad, height],
      [width - 1, 0, 1, height, pad + width, pad, pad, height],
      [0, 0, 1, 1, 0, 0, pad, pad],
      [width - 1, 0, 1, 1, pad + width, 0, pad, pad],
      [0, height - 1, 1, 1, 0, pad + height, pad, pad],
      [width - 1, height - 1, 1, 1, pad + width, pad + height, pad, pad],
    ];
    for (const [sx, sy, sw, sh, dx, dy, dw, dh] of strips) padded.ctx.drawImage(canvas, sx, sy, sw, sh, dx, dy, dw, dh);
    const soft = workCanvas(padded.canvas.width, padded.canvas.height);
    soft.ctx.filter = `blur(${sigma}px)`;
    soft.ctx.drawImage(padded.canvas, 0, 0);
    const out = workCanvas(width, height);
    out.ctx.drawImage(soft.canvas, -pad, -pad);
    return out.canvas;
  }
  const shrink = Math.max(1, sigma * 2);
  const small = workCanvas(canvas.width / shrink, canvas.height / shrink);
  small.ctx.drawImage(canvas, 0, 0, small.canvas.width, small.canvas.height);
  return small.canvas;
}

/** Hand edits are worked out on a copy no larger than this on its long side; exports are at most 1920 wide. */
const MAX_HAND_EDIT_SIDE = 2560;
const handEditCache = new WeakMap<object, { key: string; canvas: OffscreenCanvas }>();

/**
 * The photo with the user's hand edits: softened along the Retouch lines, painted over
 * along the Clone lines, then with the erased and cut-away parts removed. The stored photo is not changed; this copy is made
 * again whenever the edits change.
 */
function handEdited(source: ImageBitmap | OffscreenCanvas, width: number, height: number, layer: ImageLayer): OffscreenCanvas {
  const key = JSON.stringify([layer.smooths ?? [], layer.clones ?? [], layer.cuts ?? []]);
  const hit = handEditCache.get(source);
  if (hit && hit.key === key) return hit.canvas;
  const f = Math.min(1, MAX_HAND_EDIT_SIDE / Math.max(width, height));
  const { canvas, ctx } = workCanvas(width * f, height * f);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  // Softening: a blurred copy of the photo, shown only along the lines.
  const blurs = [...new Set((layer.smooths ?? []).map((s) => s.blur))];
  for (const blur of blurs) {
    const small = blurredCopy(canvas, Math.max(0.3, blur / 2) * f);
    const soft = workCanvas(canvas.width, canvas.height);
    soft.ctx.lineCap = 'round';
    soft.ctx.lineJoin = 'round';
    soft.ctx.scale(f, f);
    for (const pass of SMOOTH_PASSES) {
      soft.ctx.strokeStyle = `rgba(255,255,255,${pass.alpha})`;
      for (const s of layer.smooths ?? []) {
        if (s.blur !== blur) continue;
        soft.ctx.lineWidth = s.width * pass.widthShare;
        tracePoints(soft.ctx, s.points, false);
        soft.ctx.stroke();
      }
    }
    soft.ctx.setTransform(1, 0, 0, 1, 0, 0);
    soft.ctx.globalCompositeOperation = 'source-in';
    soft.ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
    ctx.drawImage(soft.canvas, 0, 0);
  }
  // Cloning: the photo as it is now, moved by the run's offset, shown only along its lines
  // with the same soft edge as the smoothing.
  for (const run of cloneRuns(layer.clones ?? [])) {
    const copy = workCanvas(canvas.width, canvas.height);
    copy.ctx.drawImage(canvas, 0, 0);
    const stamp = workCanvas(canvas.width, canvas.height);
    stamp.ctx.lineCap = 'round';
    stamp.ctx.lineJoin = 'round';
    stamp.ctx.scale(f, f);
    for (const pass of SMOOTH_PASSES) {
      stamp.ctx.strokeStyle = `rgba(255,255,255,${pass.alpha})`;
      for (const line of run.lines) {
        stamp.ctx.lineWidth = line.width * pass.widthShare;
        tracePoints(stamp.ctx, line.points, false);
        stamp.ctx.stroke();
      }
    }
    stamp.ctx.setTransform(1, 0, 0, 1, 0, 0);
    stamp.ctx.globalCompositeOperation = 'source-in';
    stamp.ctx.drawImage(copy.canvas, -run.dx * f, -run.dy * f);
    ctx.drawImage(stamp.canvas, 0, 0);
  }
  ctx.scale(f, f);
  cutAway(ctx, layer.cuts ?? []);
  handEditCache.set(source, { key, canvas });
  return canvas;
}

function drawImageLayer(ctx: Ctx, layer: ImageLayer, assets: Assets, scale: number, opts: ImageDrawOptions): void {
  // A merged picture stands in for the photo; it already holds the mask and earlier edits.
  const img = layer.editedFileId ? assets.get(layer.editedFileId) : assets.get(layer.fileId);
  if (!img) return;
  const mask = layer.maskFileId && !layer.editedFileId ? assets.get(layer.maskFileId) : undefined;
  const masked = mask && opts.applyMask ? maskedImage(img, mask) : img;
  const hasHandEdits = hasPhotoEdits(layer);
  const source = hasHandEdits ? handEdited(masked, img.width, img.height, layer) : masked;
  ctx.save();
  ctx.globalAlpha *= layer.opacity;
  applyTransform(ctx, layer, scale);
  ctx.drawImage(source, 0, 0, img.width, img.height);
  ctx.restore();
}

/**
 * Brush lines are drawn on their own sheet first, so an eraser line only removes paint of
 * this layer and the layer's opacity applies to the drawing as a whole.
 */
function drawPaintLayer(ctx: Ctx, layer: PaintLayer, scale: number): void {
  const sheet = workCanvas(ctx.canvas.width, ctx.canvas.height);
  sheet.ctx.setTransform(ctx.getTransform());
  applyTransform(sheet.ctx, layer, scale);
  sheet.ctx.lineCap = 'round';
  sheet.ctx.lineJoin = 'round';
  for (const stroke of layer.strokes) {
    sheet.ctx.globalCompositeOperation = stroke.isEraser ? 'destination-out' : 'source-over';
    sheet.ctx.strokeStyle = stroke.isEraser ? '#000' : stroke.color;
    sheet.ctx.lineWidth = stroke.width;
    tracePoints(sheet.ctx, stroke.points, false);
    sheet.ctx.stroke();
  }
  if (layer.cuts?.length) cutAway(sheet.ctx, layer.cuts);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha *= layer.opacity;
  ctx.drawImage(sheet.canvas, 0, 0);
  ctx.restore();
}

function drawTextLayer(ctx: Ctx, layer: TextLayer, scale: number, effects = true): void {
  drawWithCuts(ctx, layer, scale, (target) => drawText(target, layer, scale, effects));
}

/** A canvas gradient across a layer's own box (gradientLine), in the layer's own units. */
function gradientPaint(ctx: Ctx, g: Gradient, width: number, height: number): CanvasGradient {
  const line = gradientLine(g, width, height);
  const paint = ctx.createLinearGradient(line.x1, line.y1, line.x2, line.y2);
  paint.addColorStop(0, g.from);
  paint.addColorStop(1, g.to);
  return paint;
}

/** Where each letter run of a line starts, from the line's start: the width of the letters before it. */
function runOffset(ctx: Ctx, line: string, from: number, spacing: number): number {
  if (from === 0) return 0;
  const before = line.slice(0, from);
  return spacing ? lineWidth(ctx, before, spacing) + spacing : ctx.measureText(before).width;
}

function drawText(ctx: Ctx, layer: TextLayer, scale: number, effects: boolean): void {
  const lines = styledLines(layer);
  const baselines = textBaselines(layer);
  const stroke = layer.strokeColor && layer.strokeWidth ? layer.strokeWidth : 0;
  const spacing = layer.letterSpacing ?? 0;
  const { starts } = textLayout(layer);
  const deviceScale = scale * Math.abs(layer.transform.scaleY);
  ctx.save();
  ctx.globalAlpha *= layer.opacity;
  applyTransform(ctx, layer, scale);
  ctx.font = textFont(layer);
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  const box = layer.fillGradient ? layerBox(layer, new Map()) : null;
  const fillPaint = layer.fillGradient && box ? gradientPaint(ctx, layer.fillGradient, box.width, box.height) : layer.fill;
  lines.forEach(({ line, runs }, i) => {
    const x = starts[i] ?? stroke;
    const y = baselines[i] ?? 0;
    // Runs of letters in their own colours and sizes (docs/11): every outline first, then every
    // fill, so an outline never covers the letters next to it.
    const { xs } = placeRuns(ctx, layer, line, runs, spacing);
    const placed = runs.map((run, k) => ({ ...run, x: x + (xs[k] ?? 0), font: textFont(layer, run.size) }));
    ctx.save();
    // Italic: slant around this line's baseline (ITALIC_SLANT, the same in every renderer).
    if (layer.italic) ctx.transform(1, 0, -ITALIC_SLANT, 1, ITALIC_SLANT * y, 0);
    if (effects && layer.shadow) {
      ctx.save();
      ctx.shadowColor = layer.shadow.color;
      ctx.shadowBlur = layer.shadow.blur * deviceScale;
      ctx.shadowOffsetX = layer.shadow.x * deviceScale;
      ctx.shadowOffsetY = layer.shadow.y * deviceScale;
      for (const run of placed) {
        ctx.font = run.font;
        if (stroke && layer.strokeColor) {
          ctx.strokeStyle = run.strokeColor ?? layer.strokeColor;
          ctx.lineWidth = stroke * 2;
          paintLine(ctx, 'stroke', run.text, run.x, y, spacing);
        } else {
          ctx.fillStyle = run.fill ?? fillPaint;
          paintLine(ctx, 'fill', run.text, run.x, y, spacing);
        }
      }
      ctx.restore();
    }
    if (effects && stroke && layer.strokeColor) {
      ctx.lineWidth = stroke * 2;
      for (const run of placed) {
        ctx.font = run.font;
        ctx.strokeStyle = run.strokeColor ?? layer.strokeColor;
        paintLine(ctx, 'stroke', run.text, run.x, y, spacing);
      }
    }
    for (const run of placed) {
      ctx.font = run.font;
      ctx.fillStyle = run.fill ?? fillPaint;
      paintLine(ctx, 'fill', run.text, run.x, y, spacing);
    }
    ctx.restore();
  });
  ctx.restore();
}

function drawShapeLayer(ctx: Ctx, layer: ShapeLayer, scale: number): void {
  drawWithCuts(ctx, layer, scale, (target) => drawShape(target, layer, scale));
}

function drawShape(ctx: Ctx, layer: ShapeLayer, scale: number): void {
  const { outline, stroke, join } = shapeGeometry(layer);
  ctx.save();
  ctx.globalAlpha *= layer.opacity;
  applyTransform(ctx, layer, scale);
  if (outline.type === 'parts') {
    for (const part of outline.parts) {
      ctx.fillStyle = part.fill;
      ctx.fill(new Path2D(part.d), part.rule === 'evenodd' ? 'evenodd' : 'nonzero');
    }
    ctx.restore();
    return;
  }
  if (outline.type === 'path') {
    const path = new Path2D(outline.d);
    if (layer.isFilled) {
      ctx.fillStyle = layer.fillGradient ? gradientPaint(ctx, layer.fillGradient, layer.width, layer.height) : layer.fill;
      ctx.fill(path);
    }
    if (stroke > 0) {
      ctx.strokeStyle = layer.strokeColor;
      ctx.lineWidth = stroke;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke(path);
    }
    ctx.restore();
    return;
  }
  ctx.beginPath();
  if (outline.type === 'rect') ctx.rect(outline.x, outline.y, outline.width, outline.height);
  else if (outline.type === 'ellipse') ctx.ellipse(outline.cx, outline.cy, outline.rx, outline.ry, 0, 0, Math.PI * 2);
  else {
    outline.points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
  }
  if (layer.isFilled) {
    ctx.fillStyle = layer.fillGradient ? gradientPaint(ctx, layer.fillGradient, layer.width, layer.height) : layer.fill;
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

/**
 * Changes the pixels already drawn: all of them, or only the layer's region, with the shared
 * maths (applyAdjustment) the server uses too.
 */
function drawAdjustment(ctx: Ctx, layer: AdjustmentLayer, scale: number): void {
  const { width, height } = ctx.canvas;
  if (width === 0 || height === 0) return;
  const area = layer.region ? regionPixels(layer.region, scale, width, height) : { left: 0, top: 0, width, height };
  if (!area) return;
  const pixels = ctx.getImageData(area.left, area.top, area.width, area.height);
  if (hasAreaFilters(layer)) applyAdjustment(pixels.data, area.width, area.height, { ...layer, region: undefined }, scale);
  else adjustPixels(pixels.data, layer);
  ctx.putImageData(pixels, area.left, area.top);
}

export type RenderOptions = {
  /** Output pixels per design unit. */
  scale: number;
  /** Fill under the layers. Omit for transparency. */
  background?: string;
  applyMasks?: boolean;
};

type DrawOptions = Required<Omit<RenderOptions, 'background'>>;

/** The layer alone, without effects, at full opacity. */
function drawPlainLayer(ctx: Ctx, layer: Layer, assets: Assets, opts: DrawOptions): void {
  if (layer.kind === 'image') drawImageLayer(ctx, layer, assets, opts.scale, { applyMask: opts.applyMasks });
  else if (layer.kind === 'text') drawTextLayer(ctx, layer, opts.scale);
  else if (layer.kind === 'shape') drawShapeLayer(ctx, layer, opts.scale);
  else if (layer.kind === 'paint') drawPaintLayer(ctx, layer, opts.scale);
}

type CachedSheet = { assets: Assets; scale: number; applyMasks: boolean; width: number; height: number; withEffects: boolean; sheet: PixelSheet | null; canvas: OffscreenCanvas | null };
/** Effects and fades are slow to compute; a layer object is immutable, so its finished sheet is kept with it. */
const sheetCache = new WeakMap<Layer, CachedSheet>();
const clipCache = new WeakMap<Layer, CachedSheet>();

/**
 * The layer drawn alone at full opacity on a sheet big enough for its outline, shadow and
 * glow, then faded (docs/11) and run through the shared effect maths (docs/10). The server
 * renderer makes the same sheet with the same maths. Without effects (a clipping base) the
 * sheet only holds the layer's own pixels, faded.
 */
function layerSheet(layer: Layer, assets: Assets, opts: DrawOptions, width: number, height: number, withEffects: boolean): CachedSheet {
  const cache = withEffects ? sheetCache : clipCache;
  const hit = cache.get(layer);
  if (hit && hit.assets === assets && hit.scale === opts.scale && hit.applyMasks === opts.applyMasks && hit.width === width && hit.height === height) return hit;
  const effects = withEffects ? visibleEffects(layer) : [];
  const b = layerBounds(layer, assets);
  const reach = (effects.length > 0 ? effectsReach(effects, opts.scale) : 2) + Math.ceil(layerPad(layer) * opts.scale);
  const left = Math.max(0, Math.floor(b.left * opts.scale) - reach);
  const top = Math.max(0, Math.floor(b.top * opts.scale) - reach);
  const right = Math.min(width, Math.ceil(b.right * opts.scale) + reach);
  const bottom = Math.min(height, Math.ceil(b.bottom * opts.scale) + reach);
  let sheet: PixelSheet | null = null;
  let canvas: OffscreenCanvas | null = null;
  if (right > left && bottom > top) {
    canvas = new OffscreenCanvas(right - left, bottom - top);
    const sctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!sctx) throw new Error('Canvas 2D is not available');
    sctx.imageSmoothingQuality = 'high';
    sctx.translate(-left, -top);
    drawPlainLayer(sctx, { ...layer, opacity: 1 } as Layer, assets, opts);
    const px = sctx.getImageData(0, 0, canvas.width, canvas.height);
    sheet = { left, top, width: canvas.width, height: canvas.height, data: px.data };
    applyFades(sheet, fadesOf(layer), layer.transform, layerBox(layer, assets), opts.scale);
    applyLayerEffects(px.data, canvas.width, canvas.height, effects, opts.scale);
    sctx.putImageData(px, 0, 0);
  }
  const out = { assets, scale: opts.scale, applyMasks: opts.applyMasks, width, height, withEffects, sheet, canvas };
  cache.set(layer, out);
  return out;
}

/**
 * Lays a layer's sheet on the canvas. A normal, unclipped layer is drawn as a picture; a
 * blend mode or a clipping base goes through the shared compositing maths (docs/11) on the
 * pixels under it, as the server does.
 */
function drawSheet(ctx: Ctx, layer: Layer, sheet: CachedSheet, clip: PixelSheet | null): void {
  if (!sheet.sheet || !sheet.canvas) return;
  const blendMode = blendModeOf(layer);
  const opacity = ctx.globalAlpha * layer.opacity;
  if (blendMode === 'normal' && !clip) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = opacity;
    ctx.drawImage(sheet.canvas, sheet.sheet.left, sheet.sheet.top);
    ctx.restore();
    return;
  }
  const s = sheet.sheet;
  const left = Math.max(0, s.left);
  const top = Math.max(0, s.top);
  const width = Math.min(ctx.canvas.width, s.left + s.width) - left;
  const height = Math.min(ctx.canvas.height, s.top + s.height) - top;
  if (width <= 0 || height <= 0) return;
  const under = ctx.getImageData(left, top, width, height);
  const shift = (p: PixelSheet): PixelSheet => ({ ...p, left: p.left - left, top: p.top - top });
  compositeSheet(under.data, width, height, shift(s), { blendMode, opacity, clip: clip ? shift(clip) : null });
  ctx.putImageData(under, left, top);
}

/** Room a layer draws outside its box on its own: text stroke and shadow, shape stroke, brush ends. */
function layerPad(layer: Layer): number {
  if (layer.kind === 'text') return (layer.strokeWidth ?? 0) + (layer.shadow ? Math.max(Math.abs(layer.shadow.x), Math.abs(layer.shadow.y)) + layer.shadow.blur : 0);
  if (layer.kind === 'shape') return shapeReach(layer) * Math.max(Math.abs(layer.transform.scaleX), Math.abs(layer.transform.scaleY));
  if (layer.kind === 'paint') return 2;
  return 0;
}

function drawLayers(ctx: Ctx, layers: Layer[], assets: Assets, opts: DrawOptions, from = layers.length - 1, to = 0): void {
  const bases = clipBases(layers);
  // layers[0] is the top layer, so paint from the end.
  for (let i = from; i >= to; i -= 1) {
    const layer = layers[i];
    if (!layer || !layer.isVisible) continue;
    drawLayer(ctx, layers, i, bases[i] ?? null, assets, opts);
  }
}

/**
 * The picture up to and including a blur, sharpen or vignette adjustment, kept per canvas.
 * Those filters look at the whole area and are slow; while only layers above them change
 * (moving a text over a blurred background), the canvas starts from this picture. Layer
 * objects never change in place, so the same objects mean the same pixels. One entry per
 * canvas, so old designs in the undo history hold no pictures.
 */
type BelowFilter = { layers: Layer[]; assets: Assets; scale: number; applyMasks: boolean; background: string | undefined; width: number; height: number; image: ImageData };
const belowFilterCache = new WeakMap<object, BelowFilter>();

/** Draws the top-level layers, starting from the kept picture under the topmost slow filter when it still holds. */
function drawTopLevel(ctx: Ctx, layers: Layer[], assets: Assets, opts: DrawOptions, background: string | undefined): void {
  const k = layers.findIndex((l) => l.kind === 'adjustment' && l.isVisible && hasAreaFilters(l));
  if (k < 0) return drawLayers(ctx, layers, assets, opts);
  const { width, height } = ctx.canvas;
  const below = layers.slice(k);
  const kept = belowFilterCache.get(ctx.canvas);
  const isSame =
    kept !== undefined &&
    kept.assets === assets &&
    kept.scale === opts.scale &&
    kept.applyMasks === opts.applyMasks &&
    kept.background === background &&
    kept.width === width &&
    kept.height === height &&
    kept.layers.length === below.length &&
    kept.layers.every((l, i) => l === below[i]);
  if (kept && isSame) ctx.putImageData(kept.image, 0, 0);
  else {
    drawLayers(ctx, layers, assets, opts, layers.length - 1, k);
    belowFilterCache.set(ctx.canvas, { layers: below, assets, scale: opts.scale, applyMasks: opts.applyMasks, background, width, height, image: ctx.getImageData(0, 0, width, height) });
  }
  drawLayers(ctx, layers, assets, opts, k - 1, 0);
}

function drawLayer(ctx: Ctx, layers: Layer[], i: number, baseIndex: number | null, assets: Assets, opts: DrawOptions): void {
  const layer = layers[i] as Layer;
  const base = baseIndex === null ? null : (layers[baseIndex] as Layer);
  // A clipped layer over a hidden layer is hidden too, as in Photoshop.
  if (base && !base.isVisible) return;
  const { width, height } = ctx.canvas;
  if (base || needsSheet(layer) || visibleEffects(layer).length > 0) {
    const clip = base ? layerSheet(base, assets, opts, width, height, false).sheet : null;
    if (base && !clip) return;
    drawSheet(ctx, layer, layerSheet(layer, assets, opts, width, height, true), clip);
  } else if (layer.kind === 'image') drawImageLayer(ctx, layer, assets, opts.scale, { applyMask: opts.applyMasks });
  else if (layer.kind === 'text') drawTextLayer(ctx, layer, opts.scale);
  else if (layer.kind === 'shape') drawShapeLayer(ctx, layer, opts.scale);
  else if (layer.kind === 'paint') drawPaintLayer(ctx, layer, opts.scale);
  else if (layer.kind === 'adjustment') drawAdjustment(ctx, layer, opts.scale);
  else {
    ctx.save();
    ctx.globalAlpha *= layer.opacity;
    drawLayers(ctx, layer.children, assets, opts);
    ctx.restore();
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
  drawTopLevel(ctx, doc.layers, assets, { scale: opts.scale, applyMasks: opts.applyMasks ?? true }, opts.background);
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
 * bounds. Used for PSD layers (photos, text, shapes and brush drawings). Text is drawn without stroke and shadow when the PSD keeps
 * them as layer effects, so Photoshop does not draw them twice.
 */
export function renderLayerPixels(layer: Layer, assets: Assets, opts: { applyMask: boolean; textEffects: boolean }): LayerPixels | null {
  const bounds = layerBounds(layer, assets);
  const pad =
    layer.kind === 'text'
      ? Math.ceil((layer.strokeWidth ?? 0) + (layer.shadow ? Math.abs(layer.shadow.y) + layer.shadow.blur : 0))
      : layer.kind === 'shape'
        ? Math.ceil(shapeReach(layer) * Math.max(Math.abs(layer.transform.scaleX), Math.abs(layer.transform.scaleY)))
        : layer.kind === 'paint'
          ? 2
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
  else if (visible.kind === 'paint') drawPaintLayer(ctx, visible, 1);
  else return null;
  return { left, top, width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/**
 * Only the 3D depth effect of a layer (docs/12 #8), at the effect's opacity, in document
 * coordinates: the PSD bakes it into a layer of its own just under the layer. The layer is
 * drawn and faded as layerSheet draws it, so the depth matches the canvas.
 */
export function renderExtrudePixels(layer: Layer, effectId: string, assets: Assets): LayerPixels | null {
  const effects = visibleEffects(layer);
  if (!effects.some((e) => e.id === effectId && e.kind === 'extrude')) return null;
  const b = layerBounds(layer, assets);
  const reach = effectsReach(effects, 1) + Math.ceil(layerPad(layer));
  const left = Math.max(0, Math.floor(b.left) - reach);
  const top = Math.max(0, Math.floor(b.top) - reach);
  const right = Math.min(CANVAS_WIDTH, Math.ceil(b.right) + reach);
  const bottom = Math.min(CANVAS_HEIGHT, Math.ceil(b.bottom) + reach);
  if (right <= left || bottom <= top) return null;
  const { ctx } = workCanvas(right - left, bottom - top);
  ctx.translate(-left, -top);
  drawPlainLayer(ctx, { ...layer, isVisible: true, opacity: 1 } as Layer, assets, { scale: 1, applyMasks: true });
  const width = right - left;
  const height = bottom - top;
  const px = ctx.getImageData(0, 0, width, height);
  applyFades({ left, top, width, height, data: px.data }, fadesOf(layer), layer.transform, layerBox(layer, assets), 1);
  return { left, top, width, height, data: extrudePixels(px.data, width, height, effectId, effects, 1) };
}

/** A whole image (an original photo) as pixels. */
export function bitmapPixels(img: ImageBitmap): LayerPixels {
  const canvas = new OffscreenCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.drawImage(img, 0, 0);
  return { left: 0, top: 0, width: img.width, height: img.height, data: ctx.getImageData(0, 0, img.width, img.height).data };
}

/**
 * A layer's hand-cut parts as PSD mask pixels over the whole canvas: white where the layer
 * shows, black where it was cut. Used for editable text, which Photoshop draws itself, so
 * the cuts have to be a mask instead of being part of the pixels. Null without cuts.
 */
export function cutsMaskPixels(layer: TextLayer | ShapeLayer | PaintLayer): LayerPixels | null {
  if (!layer.cuts?.length) return null;
  const canvas = new OffscreenCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is not available');
  // White where the layer shows, cut away like the layer itself, then laid on black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.save();
  applyTransform(ctx, layer, 1);
  const k = cutScale(layer);
  ctx.scale(k.x, k.y);
  cutAway(ctx, layer.cuts);
  ctx.restore();
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  return { left: 0, top: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, data: ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data };
}

/** A mask file as PSD mask pixels, positioned like the layer it belongs to. */
export function maskPixels(layer: ImageLayer, assets: Assets): LayerPixels | null {
  if (!layer.maskFileId || layer.editedFileId) return null;
  const mask = assets.get(layer.maskFileId);
  if (!mask) return null;
  // The hand-erased parts are hidden by the mask too; softening only concerns the picture.
  const asLayer: ImageLayer = { ...layer, fileId: layer.maskFileId, maskFileId: undefined, smooths: undefined, clones: undefined };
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
