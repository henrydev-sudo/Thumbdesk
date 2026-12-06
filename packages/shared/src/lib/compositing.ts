import type { BlendMode, Fade, Gradient, Layer, Transform } from '../schemas/design-document.js';
import type { RgbaPixels } from './adjust.js';
import { toLocal } from './marks.js';

/**
 * How one layer is laid on what is under it (docs/11): blend mode, clipping and fades, as
 * pixel maths shared by the browser renderer and the server renderer, so both draw the same
 * picture. Pixels are RGBA, not premultiplied, 0 to 255.
 */

/** A rectangle of pixels at (left, top) in a bigger picture. */
export type PixelSheet = { left: number; top: number; width: number; height: number; data: RgbaPixels };

/** Labels for the blend mode menu, in the order Photoshop lists them. */
export const BLEND_LABELS: Record<BlendMode, string> = {
  normal: 'Normal',
  darken: 'Darken',
  multiply: 'Multiply',
  colorBurn: 'Color burn',
  lighten: 'Lighten',
  screen: 'Screen',
  colorDodge: 'Color dodge',
  linearDodge: 'Linear dodge (add)',
  overlay: 'Overlay',
  softLight: 'Soft light',
  hardLight: 'Hard light',
  difference: 'Difference',
  hue: 'Hue',
  saturation: 'Saturation',
  color: 'Color',
  luminosity: 'Luminosity',
};

/** Photoshop's name for each mode, as ag-psd writes it. */
export const PSD_BLEND_NAMES: Record<BlendMode, string> = {
  normal: 'normal',
  darken: 'darken',
  multiply: 'multiply',
  colorBurn: 'color burn',
  lighten: 'lighten',
  screen: 'screen',
  colorDodge: 'color dodge',
  linearDodge: 'linear dodge',
  overlay: 'overlay',
  softLight: 'soft light',
  hardLight: 'hard light',
  difference: 'difference',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};

export function blendModeOf(layer: Layer): BlendMode {
  return 'blendMode' in layer && layer.blendMode ? layer.blendMode : 'normal';
}

export function fadesOf(layer: Layer): Fade[] {
  return 'fades' in layer && layer.fades ? layer.fades : [];
}

export function isClippedLayer(layer: Layer): boolean {
  return 'isClipped' in layer && layer.isClipped === true;
}

/** Whether the layer has to be drawn alone and laid on with the shared maths below. */
export function needsSheet(layer: Layer): boolean {
  return blendModeOf(layer) !== 'normal' || fadesOf(layer).length > 0 || isClippedLayer(layer);
}

/** A layer that can hold pixels (photo, text, shape, brush drawing). */
export function isPixelLayer(layer: Layer): boolean {
  return layer.kind === 'image' || layer.kind === 'text' || layer.kind === 'shape' || layer.kind === 'paint';
}

/**
 * For each layer index (layers[0] on top), the index of the layer a clipped layer clips to:
 * the nearest layer below it that is not clipped. Null when the layer is not clipped, or when
 * that layer cannot hold pixels (an adjustment or a group), in which case the layer is drawn
 * as if it were not clipped.
 */
export function clipBases(layers: readonly Layer[]): Array<number | null> {
  return layers.map((layer, i) => {
    if (!isClippedLayer(layer)) return null;
    for (let j = i + 1; j < layers.length; j += 1) {
      const below = layers[j] as Layer;
      if (isClippedLayer(below)) continue;
      return isPixelLayer(below) ? j : null;
    }
    return null;
  });
}

function separable(mode: BlendMode, cb: number, cs: number): number {
  switch (mode) {
    case 'multiply':
      return cb * cs;
    case 'screen':
      return cb + cs - cb * cs;
    case 'overlay':
      return separable('hardLight', cs, cb);
    case 'darken':
      return Math.min(cb, cs);
    case 'lighten':
      return Math.max(cb, cs);
    case 'colorDodge':
      return cb <= 0 ? 0 : cs >= 1 ? 1 : Math.min(1, cb / (1 - cs));
    case 'colorBurn':
      return cb >= 1 ? 1 : cs <= 0 ? 0 : 1 - Math.min(1, (1 - cb) / cs);
    case 'hardLight':
      return cs <= 0.5 ? cb * 2 * cs : separable('screen', cb, 2 * cs - 1);
    case 'softLight': {
      if (cs <= 0.5) return cb - (1 - 2 * cs) * cb * (1 - cb);
      const d = cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(cb);
      return cb + (2 * cs - 1) * (d - cb);
    }
    case 'difference':
      return Math.abs(cb - cs);
    case 'linearDodge':
      return Math.min(1, cb + cs);
    default:
      return cs;
  }
}

type Rgb = [number, number, number];

const lum = (c: Rgb) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

function clipColor(c: Rgb): Rgb {
  const l = lum(c);
  const n = Math.min(c[0], c[1], c[2]);
  const x = Math.max(c[0], c[1], c[2]);
  let out: Rgb = [c[0], c[1], c[2]];
  if (n < 0) out = out.map((v) => l + ((v - l) * l) / (l - n)) as Rgb;
  if (x > 1) out = out.map((v) => l + ((v - l) * (1 - l)) / (x - l)) as Rgb;
  return out;
}

function setLum(c: Rgb, l: number): Rgb {
  const d = l - lum(c);
  return clipColor([c[0] + d, c[1] + d, c[2] + d]);
}

const sat = (c: Rgb) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);

function setSat(c: Rgb, s: number): Rgb {
  const max = Math.max(c[0], c[1], c[2]);
  const min = Math.min(c[0], c[1], c[2]);
  if (max <= min) return [0, 0, 0];
  return c.map((v) => ((v - min) * s) / (max - min)) as Rgb;
}

/** The blend function of the W3C Compositing spec, on 0 to 1 colours. */
export function blendColor(mode: BlendMode, cb: Rgb, cs: Rgb): Rgb {
  switch (mode) {
    case 'hue':
      return setLum(setSat(cs, sat(cb)), lum(cb));
    case 'saturation':
      return setLum(setSat(cb, sat(cs)), lum(cb));
    case 'color':
      return setLum(cs, lum(cb));
    case 'luminosity':
      return setLum(cb, lum(cs));
    default:
      return [separable(mode, cb[0], cs[0]), separable(mode, cb[1], cs[1]), separable(mode, cb[2], cs[2])];
  }
}

/**
 * Lays `sheet` on `dst` (dstWidth × dstHeight) with the blend mode, at `opacity`, and only
 * where `clip` has pixels when given (a clipping mask): source-over with blending, as in the
 * W3C Compositing spec and Photoshop.
 */
export function compositeSheet(
  dst: RgbaPixels,
  dstWidth: number,
  dstHeight: number,
  sheet: PixelSheet,
  opts: { blendMode: BlendMode; opacity: number; clip?: PixelSheet | null },
): void {
  const { blendMode, opacity, clip } = opts;
  const x0 = Math.max(0, sheet.left);
  const y0 = Math.max(0, sheet.top);
  const x1 = Math.min(dstWidth, sheet.left + sheet.width);
  const y1 = Math.min(dstHeight, sheet.top + sheet.height);
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const s = ((y - sheet.top) * sheet.width + (x - sheet.left)) * 4;
      let as = ((sheet.data[s + 3] ?? 0) / 255) * opacity;
      if (as <= 0) continue;
      if (clip) {
        const cx = x - clip.left;
        const cy = y - clip.top;
        if (cx < 0 || cy < 0 || cx >= clip.width || cy >= clip.height) continue;
        as *= (clip.data[(cy * clip.width + cx) * 4 + 3] ?? 0) / 255;
        if (as <= 0) continue;
      }
      const d = (y * dstWidth + x) * 4;
      const ab = (dst[d + 3] ?? 0) / 255;
      const cs: Rgb = [(sheet.data[s] ?? 0) / 255, (sheet.data[s + 1] ?? 0) / 255, (sheet.data[s + 2] ?? 0) / 255];
      const cb: Rgb = [(dst[d] ?? 0) / 255, (dst[d + 1] ?? 0) / 255, (dst[d + 2] ?? 0) / 255];
      const mixed = blendMode === 'normal' || ab <= 0 ? cs : blendColor(blendMode, cb, cs);
      const ao = as + ab * (1 - as);
      for (let c = 0; c < 3; c += 1) {
        const top = (1 - ab) * (cs[c] as number) + ab * (mixed[c] as number);
        const v = (as * top + ab * (cb[c] as number) * (1 - as)) / ao;
        dst[d + c] = Math.round(Math.min(1, Math.max(0, v)) * 255);
      }
      dst[d + 3] = Math.round(ao * 255);
    }
  }
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** How much of the layer shows at (u, v), shares of its box, after its fades: 1 all, 0 none. */
export function fadeShare(fades: readonly Fade[], u: number, v: number): number {
  let share = 1;
  for (const f of fades) {
    if (f.kind === 'linear') {
      const dx = f.x2 - f.x1;
      const dy = f.y2 - f.y1;
      const len2 = dx * dx + dy * dy;
      if (len2 < 1e-9) continue;
      share *= 1 - smooth(((u - f.x1) * dx + (v - f.y1) * dy) / len2);
    } else {
      const d = Math.hypot((u - f.cx) / f.rx, (v - f.cy) / f.ry);
      share *= 1 - smooth((d - f.inner) / (1 - f.inner));
    }
    if (share <= 0) return 0;
  }
  return share;
}

/**
 * Fades the layer pixels in `sheet` (drawn at `scale` pixels per design unit, the sheet's
 * (left, top) in those pixels) by the layer's fades. `box` is the layer's own box before its
 * transform (a photo's pixel size, a text's measured lines, a shape's width × height).
 */
export function applyFades(sheet: PixelSheet, fades: readonly Fade[], transform: Transform, box: { width: number; height: number }, scale: number): void {
  if (fades.length === 0 || box.width <= 0 || box.height <= 0) return;
  for (let y = 0; y < sheet.height; y += 1) {
    for (let x = 0; x < sheet.width; x += 1) {
      const i = (y * sheet.width + x) * 4 + 3;
      const a = sheet.data[i] ?? 0;
      if (a === 0) continue;
      const local = toLocal(transform, { x: (sheet.left + x + 0.5) / scale, y: (sheet.top + y + 0.5) / scale });
      sheet.data[i] = Math.round(a * fadeShare(fades, local.x / box.width, local.y / box.height));
    }
  }
}

/** Ready-made fades for the editor and the agents: the layer melts away towards one side, or around an oval. */
export const FADE_PRESETS = ['bottom', 'top', 'left', 'right', 'oval'] as const;
export type FadePreset = (typeof FADE_PRESETS)[number];

/** `size` is the share of the layer, 0.05 to 1, that fades. */
export function fadePreset(preset: FadePreset, size = 0.35): Fade {
  const s = Math.min(1, Math.max(0.05, size));
  switch (preset) {
    case 'bottom':
      return { kind: 'linear', x1: 0.5, y1: 1 - s, x2: 0.5, y2: 1 };
    case 'top':
      return { kind: 'linear', x1: 0.5, y1: s, x2: 0.5, y2: 0 };
    case 'left':
      return { kind: 'linear', x1: s, y1: 0.5, x2: 0, y2: 0.5 };
    case 'right':
      return { kind: 'linear', x1: 1 - s, y1: 0.5, x2: 1, y2: 0.5 };
    case 'oval':
      return { kind: 'radial', cx: 0.5, cy: 0.5, rx: 0.5, ry: 0.5, inner: Math.max(0, Math.min(0.99, 1 - s)) };
  }
}

/** The preset and size a fade was made from, or null for a fade drawn some other way (from a PSD or an agent). */
export function fadePresetOf(fade: Fade): { preset: FadePreset; size: number } | null {
  const r = (v: number) => Math.round(v * 100) / 100;
  if (fade.kind === 'radial') return fade.cx === 0.5 && fade.cy === 0.5 && fade.rx === 0.5 && fade.ry === 0.5 ? { preset: 'oval', size: r(1 - fade.inner) } : null;
  const { x1, y1, x2, y2 } = fade;
  if (x1 === 0.5 && x2 === 0.5 && y2 === 1 && y1 < 1) return { preset: 'bottom', size: r(1 - y1) };
  if (x1 === 0.5 && x2 === 0.5 && y2 === 0 && y1 > 0) return { preset: 'top', size: r(y1) };
  if (y1 === 0.5 && y2 === 0.5 && x2 === 0 && x1 > 0) return { preset: 'left', size: r(x1) };
  if (y1 === 0.5 && y2 === 0.5 && x2 === 1 && x1 < 1) return { preset: 'right', size: r(1 - x1) };
  return null;
}

/** The start and end of a gradient across a w × h box, through its centre, long enough to cover it (as CSS does). */
export function gradientLine(g: Gradient, width: number, height: number): { x1: number; y1: number; x2: number; y2: number } {
  const rad = (g.angle * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  const cx = width / 2;
  const cy = height / 2;
  return { x1: cx - dx * half, y1: cy - dy * half, x2: cx + dx * half, y2: cy + dy * half };
}
