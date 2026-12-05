import type { AdjustmentLayer, Region } from '../schemas/design-document.js';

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
  adj: Pick<AdjustmentLayer, 'brightness' | 'contrast' | 'saturation' | 'hue' | 'opacity'>,
  area?: PixelRect & { imageWidth: number },
): void {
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
  const mix = adj.opacity;
  const rows = area ? area.height : 1;
  for (let row = 0; row < rows; row += 1) {
    const start = area ? ((area.top + row) * area.imageWidth + area.left) * 4 : 0;
    const end = area ? start + area.width * 4 : data.length;
    for (let i = start; i < end; i += 4) {
      const r0 = data[i] ?? 0;
      const g0 = data[i + 1] ?? 0;
      const b0 = data[i + 2] ?? 0;
      let r = cf * (r0 + b - 128) + 128;
      let g = cf * (g0 + b - 128) + 128;
      let bl = cf * (b0 + b - 128) + 128;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      r = l + (r - l) * s;
      g = l + (g - l) * s;
      bl = l + (bl - l) * s;
      if (adj.hue !== 0) {
        const nr = h[0] * r + h[1] * g + h[2] * bl;
        const ng = h[3] * r + h[4] * g + h[5] * bl;
        const nb = h[6] * r + h[7] * g + h[8] * bl;
        r = nr;
        g = ng;
        bl = nb;
      }
      // Rounded so the browser (clamped array) and Node (Buffer truncates) store the same bytes.
      data[i] = Math.round(clamp(r0 + (r - r0) * mix));
      data[i + 1] = Math.round(clamp(g0 + (g - g0) * mix));
      data[i + 2] = Math.round(clamp(b0 + (bl - b0) * mix));
    }
  }
}
