import type { AdjustmentLayer, Region } from '../schemas/design-document.js';
import { curvesTables, hasCurves, lookupLevel } from './curves.js';

function clamp(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/** Any RGBA byte array: the browser's ImageData.data or a Node Buffer. */
export type RgbaPixels = { length: number; [index: number]: number };

/** A rectangle of whole pixels inside an image. */
export type PixelRect = { left: number; top: number; width: number; height: number };

/**
 * The pixels an adjustment's region covers in an image drawn at `scale` pixels per design
 * unit, or null when the region is off the image. Both renderers round the same way.
 */
export function regionPixels(region: Region, scale: number, imageWidth: number, imageHeight: number): PixelRect | null {
  const left = Math.max(0, Math.round(region.x * scale));
  const top = Math.max(0, Math.round(region.y * scale));
  const right = Math.min(imageWidth, Math.round((region.x + region.width) * scale));
  const bottom = Math.min(imageHeight, Math.round((region.y + region.height) * scale));
  return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
}

/**
 * Pixel maths for the adjustment layer, shared by the browser renderer and the server
 * renderer so both draw the same colours. Works in place on RGBA pixels; alpha is kept.
 * With `area`, only that rectangle of an image `area.imageWidth` pixels wide is changed.
 */
export function adjustPixels(
  data: RgbaPixels,
  adj: Pick<AdjustmentLayer, 'brightness' | 'contrast' | 'saturation' | 'hue' | 'opacity'> & Partial<Pick<AdjustmentLayer, 'exposure' | 'vibrance' | 'temperature' | 'shadows' | 'highlights' | 'curves'>>,
  area?: PixelRect & { imageWidth: number },
): void {
  // Exposure in stops (50 is one stop), warmth as a shift of red against blue.
  const gain = adj.exposure ? 2 ** (adj.exposure / 50) : 1;
  const warm = (adj.temperature ?? 0) * 0.3;
  const lift = (adj.shadows ?? 0) * 0.8;
  const peak = (adj.highlights ?? 0) * 0.8;
  const vib = (adj.vibrance ?? 0) / 100;
  const b = adj.brightness * 1.28;
  const c = adj.contrast * 1.28;
  const cf = (259 * (c + 255)) / (255 * (259 - c));
  const s = 1 + adj.saturation / 100;
  const rad = (adj.hue * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Luminance-preserving hue rotation, the same matrix as CSS hue-rotate().
  const h = [
    0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928,
    0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.14, 0.072 - cos * 0.072 - sin * 0.283,
    0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072,
  ] as const;
  // Curves act last, on the levels the sliders made (docs/11).
  const tables = curvesTables(adj.curves);
  const mix = adj.opacity;
  const rows = area ? area.height : 1;
  for (let row = 0; row < rows; row += 1) {
    const start = area ? ((area.top + row) * area.imageWidth + area.left) * 4 : 0;
    const end = area ? start + area.width * 4 : data.length;
    for (let i = start; i < end; i += 4) {
      const r0 = data[i] ?? 0;
      const g0 = data[i + 1] ?? 0;
      const b0 = data[i + 2] ?? 0;
      let r = cf * (r0 * gain + b - 128) + 128;
      let g = cf * (g0 * gain + b - 128) + 128;
      let bl = cf * (b0 * gain + b - 128) + 128;
      if (lift !== 0 || peak !== 0) {
        // Shadows move the dark parts, highlights the light parts, each fading out across the middle.
        const t = Math.min(1, Math.max(0, (0.2126 * r + 0.7152 * g + 0.0722 * bl) / 255));
        const shift = lift * (1 - t) * (1 - t) + peak * t * t;
        r += shift;
        g += shift;
        bl += shift;
      }
      if (warm !== 0) {
        r += warm;
        g += warm * 0.2;
        bl -= warm;
      }
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      r = l + (r - l) * s;
      g = l + (g - l) * s;
      bl = l + (bl - l) * s;
      if (vib !== 0) {
        // Vibrance: more for dull colours, little for strong ones.
        const max = Math.max(r, g, bl);
        const min = Math.min(r, g, bl);
        const chroma = Math.min(1, Math.max(0, (max - min) / 255));
        const k = 1 + vib * (1 - chroma) * (vib > 0 ? 1.5 : 1);
        const lv = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
        r = lv + (r - lv) * k;
        g = lv + (g - lv) * k;
        bl = lv + (bl - lv) * k;
      }
      if (adj.hue !== 0) {
        const nr = h[0] * r + h[1] * g + h[2] * bl;
        const ng = h[3] * r + h[4] * g + h[5] * bl;
        const nb = h[6] * r + h[7] * g + h[8] * bl;
        r = nr;
        g = ng;
        bl = nb;
      }
      if (tables) {
        r = lookupLevel(tables[0], r);
        g = lookupLevel(tables[1], g);
        bl = lookupLevel(tables[2], bl);
      }
      // Rounded so the browser (clamped array) and Node (Buffer truncates) store the same bytes.
      data[i] = Math.round(clamp(r0 + (r - r0) * mix));
      data[i + 1] = Math.round(clamp(g0 + (g - g0) * mix));
      data[i + 2] = Math.round(clamp(b0 + (bl - b0) * mix));
    }
  }
}

/** Whether an adjustment changes colours pixel by pixel (the classic four, the tone and colour extras, the curves). */
function hasColorWork(adj: AdjustmentLayer): boolean {
  return [adj.brightness, adj.contrast, adj.saturation, adj.hue, adj.exposure, adj.vibrance, adj.temperature, adj.shadows, adj.highlights].some((v) => (v ?? 0) !== 0) || hasCurves(adj.curves);
}

/** Whether an adjustment looks at neighbouring pixels (blur, sharpen) or at the whole area (vignette). */
export function hasAreaFilters(adj: Pick<AdjustmentLayer, 'blur' | 'sharpen' | 'vignette'>): boolean {
  return (adj.blur ?? 0) > 0 || (adj.sharpen ?? 0) > 0 || (adj.vignette ?? 0) > 0;
}

/** Sizes of three box blurs that together are close to a Gaussian with this standard deviation. */
function boxSizes(sigma: number): [number, number, number] {
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let wl = Math.floor(ideal);
  if (wl % 2 === 0) wl -= 1;
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - 3 * wl * wl - 12 * wl - 9) / (-4 * wl - 4));
  const sizes = [0, 1, 2].map((i) => ((i < m ? wl : wu) - 1) / 2);
  return sizes as [number, number, number];
}

/**
 * One box blur of radius r along rows (or columns), repeating the edge pixels. In place on
 * `src`, using `tmp`. Columns are swept a row at a time, all columns together, so memory is
 * read in order; each column still adds and drops the same values in the same order.
 */
function boxPass(src: Float32Array, tmp: Float32Array, w: number, h: number, r: number, isRows: boolean): void {
  if (r <= 0) return;
  const scale = 1 / (2 * r + 1);
  if (isRows) {
    const last = w - 1;
    for (let line = 0; line < h; line += 1) {
      const base = line * w * 4;
      for (let c = 0; c < 4; c += 1) {
        const off = base + c;
        let sum = 0;
        for (let i = -r; i <= r; i += 1) sum += src[off + (i < 0 ? 0 : i > last ? last : i) * 4] as number;
        for (let i = 0; i < w; i += 1) {
          tmp[off + i * 4] = sum * scale;
          const add = i + r + 1;
          const drop = i - r;
          sum += (src[off + (add > last ? last : add) * 4] as number) - (src[off + (drop < 0 ? 0 : drop) * 4] as number);
        }
      }
    }
  } else {
    const last = h - 1;
    const row = w * 4;
    const sums = new Float64Array(row);
    for (let i = -r; i <= r; i += 1) {
      const from = (i < 0 ? 0 : i > last ? last : i) * row;
      for (let k = 0; k < row; k += 1) sums[k] = (sums[k] as number) + (src[from + k] as number);
    }
    for (let i = 0; i < h; i += 1) {
      const at = i * row;
      const add = i + r + 1;
      const drop = i - r;
      const addAt = (add > last ? last : add) * row;
      const dropAt = (drop < 0 ? 0 : drop) * row;
      for (let k = 0; k < row; k += 1) {
        const sum = sums[k] as number;
        tmp[at + k] = sum * scale;
        sums[k] = sum + ((src[addAt + k] as number) - (src[dropAt + k] as number));
      }
    }
  }
  src.set(tmp);
}

/** A Gaussian-like blur of premultiplied RGBA floats (w × h), in place. */
function blurFloats(px: Float32Array, w: number, h: number, sigma: number): void {
  if (sigma < 0.3) return;
  const tmp = new Float32Array(px.length);
  for (const r of boxSizes(sigma)) {
    boxPass(px, tmp, w, h, Math.round(r), true);
    boxPass(px, tmp, w, h, Math.round(r), false);
  }
}

function readArea(data: RgbaPixels, imageWidth: number, area: PixelRect): Float32Array {
  const out = new Float32Array(area.width * area.height * 4);
  for (let y = 0; y < area.height; y += 1) {
    for (let x = 0; x < area.width; x += 1) {
      const s = ((area.top + y) * imageWidth + area.left + x) * 4;
      const t = (y * area.width + x) * 4;
      const a = (data[s + 3] ?? 0) / 255;
      out[t] = (data[s] ?? 0) * a;
      out[t + 1] = (data[s + 1] ?? 0) * a;
      out[t + 2] = (data[s + 2] ?? 0) * a;
      out[t + 3] = a;
    }
  }
  return out;
}

const clampByte = (v: number) => Math.round(v < 0 ? 0 : v > 255 ? 255 : v);

function writeArea(data: RgbaPixels, imageWidth: number, area: PixelRect, px: Float32Array): void {
  for (let y = 0; y < area.height; y += 1) {
    for (let x = 0; x < area.width; x += 1) {
      const s = ((area.top + y) * imageWidth + area.left + x) * 4;
      const t = (y * area.width + x) * 4;
      const a = px[t + 3] as number;
      data[s] = a > 0 ? clampByte((px[t] as number) / a) : 0;
      data[s + 1] = a > 0 ? clampByte((px[t + 1] as number) / a) : 0;
      data[s + 2] = a > 0 ? clampByte((px[t + 2] as number) / a) : 0;
      data[s + 3] = clampByte(a * 255);
    }
  }
}

/**
 * An adjustment layer on the pixels under it (w × h, drawn at `scale` pixels per design unit),
 * all of them or its region only, shared by both renderers (docs/11). Order: blur, sharpen,
 * tone and colour, curves, vignette; then the layer's opacity mixes the result with what was there.
 */
export function applyAdjustment(data: RgbaPixels, w: number, h: number, adj: AdjustmentLayer, scale: number): void {
  const area = adj.region ? regionPixels(adj.region, scale, w, h) : { left: 0, top: 0, width: w, height: h };
  if (!area) return;
  const where = { ...area, imageWidth: w };
  if (!hasAreaFilters(adj)) {
    // The classic path, unchanged, so designs made before the filters draw the same bytes.
    if (hasColorWork(adj)) adjustPixels(data, adj, adj.region ? where : undefined);
    return;
  }
  const before = adj.opacity < 1 ? readArea(data, w, area) : null;
  if ((adj.blur ?? 0) > 0 || (adj.sharpen ?? 0) > 0) {
    const px = readArea(data, w, area);
    if ((adj.blur ?? 0) > 0) blurFloats(px, area.width, area.height, ((adj.blur ?? 0) * scale) / 2);
    if ((adj.sharpen ?? 0) > 0) {
      // Unsharp mask: push each pixel away from a softened copy of itself.
      const soft = new Float32Array(px);
      blurFloats(soft, area.width, area.height, Math.max(0.6, 1.2 * scale));
      const amount = ((adj.sharpen ?? 0) / 100) * 1.5;
      for (let i = 0; i < px.length; i += 4) {
        for (let c = 0; c < 3; c += 1) px[i + c] = (px[i + c] as number) + amount * ((px[i + c] as number) - (soft[i + c] as number));
      }
    }
    writeArea(data, w, area, px);
  }
  if (hasColorWork(adj)) adjustPixels(data, { ...adj, opacity: 1 }, where);
  if ((adj.vignette ?? 0) > 0) {
    const k = (adj.vignette ?? 0) / 100;
    const cx = area.width / 2;
    const cy = area.height / 2;
    for (let y = 0; y < area.height; y += 1) {
      for (let x = 0; x < area.width; x += 1) {
        const d = Math.hypot((x + 0.5 - cx) / cx, (y + 0.5 - cy) / cy) / Math.SQRT2;
        const t = Math.min(1, Math.max(0, (d - 0.35) / 0.65));
        const dark = 1 - 0.85 * k * t * t * (3 - 2 * t);
        const i = ((area.top + y) * w + area.left + x) * 4;
        data[i] = Math.round((data[i] ?? 0) * dark);
        data[i + 1] = Math.round((data[i + 1] ?? 0) * dark);
        data[i + 2] = Math.round((data[i + 2] ?? 0) * dark);
      }
    }
  }
  if (before) {
    const after = readArea(data, w, area);
    for (let i = 0; i < after.length; i += 1) after[i] = (before[i] as number) + ((after[i] as number) - (before[i] as number)) * adj.opacity;
    writeArea(data, w, area, after);
  }
}
