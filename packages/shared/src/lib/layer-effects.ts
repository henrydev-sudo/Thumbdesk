import type { Layer, LayerEffect } from '../schemas/design-document.js';
import { adjustPixels, type RgbaPixels } from './adjust.js';

/**
 * Layer effects (docs/10) as pixel maths, shared by the browser renderer and the server
 * renderer so both draw the same picture. Input is one layer drawn alone on a transparent,
 * non-premultiplied RGBA raster; the output is that layer with its effects, same size.
 *
 * Order, as in Photoshop: "light" changes the layer's own colours first; shadow, glow,
 * outline and 3D depth are painted under the layer (in list order, later ones on top); rim light lights
 * the inside of the layer's edge (screen blend). The layer's opacity is applied by the caller
 * to the whole result, effects included.
 */

type EffectHost = Extract<Layer, { effects?: unknown }>;

export function visibleEffects(layer: Layer): LayerEffect[] {
  return 'effects' in layer && layer.effects ? layer.effects.filter((e) => e.isVisible) : [];
}

export function hasVisibleEffects(layer: Layer): layer is EffectHost {
  return visibleEffects(layer).length > 0;
}

/** How far the effects reach outside the layer's own pixels, in output pixels at `scale` pixels per design unit. */
export function effectsReach(effects: readonly LayerEffect[], scale: number): number {
  let reach = 0;
  for (const e of effects) {
    if (e.kind === 'stroke') reach = Math.max(reach, e.size);
    else if (e.kind === 'shadow') reach = Math.max(reach, e.distance + e.blur * 1.5);
    else if (e.kind === 'glow') reach = Math.max(reach, e.size * 1.5);
    else if (e.kind === 'extrude') reach = Math.max(reach, e.depth + extrudedOutline(effects));
  }
  return Math.ceil(reach * scale) + 2;
}

/** The widest visible outline effect: the 3D depth is pushed out of the letters with their outline. */
function extrudedOutline(effects: readonly LayerEffect[]): number {
  return Math.max(0, ...effects.map((e) => (e.kind === 'stroke' && e.isVisible ? e.size : 0)));
}

/** Shadow direction: 90 is straight down, 0 to the right. */
export function shadowOffset(e: { angle: number; distance: number }): { x: number; y: number } {
  const rad = (e.angle * Math.PI) / 180;
  return { x: Math.cos(rad) * e.distance, y: Math.sin(rad) * e.distance };
}

const INF = 1e20;

/** Squared distance transform of one line (Felzenszwalb and Huttenlocher). */
function dt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q += 1) {
    let s = 0;
    for (;;) {
      const p = v[k] as number;
      s = ((f[q] as number) + q * q - ((f[p] as number) + p * p)) / (2 * q - 2 * p);
      if (s <= (z[k] as number) && k > 0) k -= 1;
      else break;
    }
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q += 1) {
    while ((z[k + 1] as number) < q) k += 1;
    const p = v[k] as number;
    d[q] = (q - p) * (q - p) + (f[p] as number);
  }
}

/** Distance in pixels from every pixel to the nearest pixel that is at least half covered. */
function distanceToShape(alpha: Float32Array, w: number, h: number): Float32Array {
  const grid = new Float64Array(w * h);
  for (let i = 0; i < grid.length; i += 1) grid[i] = (alpha[i] as number) >= 0.5 ? 0 : INF;
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  for (let x = 0; x < w; x += 1) {
    for (let y = 0; y < h; y += 1) f[y] = grid[y * w + x] as number;
    dt1d(f, h, d, v, z);
    for (let y = 0; y < h; y += 1) grid[y * w + x] = d[y] as number;
  }
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) f[x] = grid[y * w + x] as number;
    dt1d(f, w, d, v, z);
    for (let x = 0; x < w; x += 1) grid[y * w + x] = d[x] as number;
  }
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i += 1) out[i] = Math.sqrt(grid[i] as number);
  return out;
}

/** Box widths whose three passes approximate a Gaussian blur of `sigma` pixels. */
function gaussBoxes(sigma: number): number[] {
  const n = 3;
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(ideal);
  if (wl % 2 === 0) wl -= 1;
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return Array.from({ length: n }, (_, i) => (i < m ? wl : wu));
}

function boxPass(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, isHorizontal: boolean): void {
  const lines = isHorizontal ? h : w;
  const len = isHorizontal ? w : h;
  const step = isHorizontal ? 1 : w;
  const size = 2 * r + 1;
  for (let line = 0; line < lines; line += 1) {
    const start = isHorizontal ? line * w : line;
    // Outside the raster counts as empty: the layer is surrounded by transparency.
    let sum = 0;
    for (let i = 0; i <= Math.min(r, len - 1); i += 1) sum += src[start + i * step] as number;
    for (let i = 0; i < len; i += 1) {
      dst[start + i * step] = sum / size;
      const add = i + r + 1;
      const drop = i - r;
      if (add < len) sum += src[start + add * step] as number;
      if (drop >= 0) sum -= src[start + drop * step] as number;
    }
  }
}

function blur(values: Float32Array, w: number, h: number, sigma: number): Float32Array {
  if (sigma < 0.3) return values.slice();
  // Each pass blurs a into b across, then b back into a down, so the result ends in a.
  const a = values.slice();
  const b = new Float32Array(values.length);
  for (const box of gaussBoxes(sigma)) {
    const r = (box - 1) / 2;
    if (r < 1) continue;
    boxPass(a, b, w, h, r, true);
    boxPass(b, a, w, h, r, false);
  }
  return a;
}

function hexRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Paints `color` with coverage `cover` (0..1) over the float RGBA under-layer. */
function paintUnder(under: Float32Array, cover: Float32Array, color: string, opacity: number): void {
  const [r, g, b] = hexRgb(color);
  for (let i = 0; i < cover.length; i += 1) {
    const at = Math.min(1, (cover[i] as number) * opacity);
    if (at <= 0) continue;
    const j = i * 4;
    const ab = under[j + 3] as number;
    const a = at + ab * (1 - at);
    under[j] = (r * at + (under[j] as number) * ab * (1 - at)) / a;
    under[j + 1] = (g * at + (under[j + 1] as number) * ab * (1 - at)) / a;
    under[j + 2] = (b * at + (under[j + 2] as number) * ab * (1 - at)) / a;
    under[j + 3] = a;
  }
}

/** Lays a float RGBA buffer (alpha 0..1) over `under` at `opacity`. */
function paintBufferUnder(under: Float32Array, buffer: Float32Array, opacity: number): void {
  for (let j = 0; j < buffer.length; j += 4) {
    const at = (buffer[j + 3] as number) * opacity;
    if (at <= 0) continue;
    const ab = under[j + 3] as number;
    const a = at + ab * (1 - at);
    for (let c = 0; c < 3; c += 1) under[j + c] = ((buffer[j + c] as number) * at + (under[j + c] as number) * ab * (1 - at)) / a;
    under[j + 3] = a;
  }
}

function mix(from: string, to: string, t: number): string {
  const a = hexRgb(from);
  const b = hexRgb(to);
  const channel = (i: 0 | 1 | 2) => Math.round(a[i] + (b[i] - a[i]) * t);
  return `#${((1 << 24) | (channel(0) << 16) | (channel(1) << 8) | channel(2)).toString(16).slice(1)}`;
}

/** The fill a few steps darker, the usual colour of a 3D depth. */
export function darkerShade(hex: string, amount = 0.45): string {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? mix(hex, '#000000', amount).toUpperCase() : '#000000';
}

/**
 * The 3D depth of a layer (docs/12 #8): the layer's face, outline effects included, stacked
 * one pixel at a time towards `angle` for `depth` design units, the far end in `farColor`
 * when set. Painted at full strength into its own buffer, far slices first, so the slices
 * never show through each other; the caller lays it on at the effect's opacity.
 */
function extrudeBuffer(face: Float32Array, w: number, h: number, e: Extract<LayerEffect, { kind: 'extrude' }>, scale: number): Float32Array {
  const buffer = new Float32Array(w * h * 4);
  const steps = Math.max(1, Math.round(e.depth * scale));
  const rad = (e.angle * Math.PI) / 180;
  const dx = Math.cos(rad) * e.depth * scale;
  const dy = Math.sin(rad) * e.depth * scale;
  for (let k = steps; k >= 1; k -= 1) {
    const t = k / steps;
    const color = e.farColor ? mix(e.color, e.farColor, t) : e.color;
    paintUnder(buffer, shifted(face, w, h, dx * t, dy * t), color, 1);
  }
  return buffer;
}

/** The face a 3D depth is pushed out of: the layer's own shape and its visible outline effects. */
function extrudeFace(alpha: Float32Array, effects: readonly LayerEffect[], distanceOut: () => Float32Array, scale: number): Float32Array {
  const outline = extrudedOutline(effects) * scale;
  if (outline <= 0) return alpha;
  const d = distanceOut();
  const face = new Float32Array(alpha.length);
  for (let i = 0; i < face.length; i += 1) face[i] = Math.max(alpha[i] as number, Math.min(1, Math.max(0, outline + 1 - (d[i] as number))));
  return face;
}

/** Moves a coverage map by whole and fractional pixels (bilinear), empty where it moved from. */
function shifted(values: Float32Array, w: number, h: number, dx: number, dy: number): Float32Array {
  const out = new Float32Array(values.length);
  const ix = Math.floor(dx);
  const iy = Math.floor(dy);
  const fx = dx - ix;
  const fy = dy - iy;
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? (values[y * w + x] as number) : 0);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const sx = x - ix;
      const sy = y - iy;
      out[y * w + x] = at(sx, sy) * (1 - fx) * (1 - fy) + at(sx - 1, sy) * fx * (1 - fy) + at(sx, sy - 1) * (1 - fx) * fy + at(sx - 1, sy - 1) * fx * fy;
    }
  }
  return out;
}

/** The smallest rectangle holding every visible pixel, grown by `margin` and kept inside the raster. */
function contentBox(data: RgbaPixels, w: number, h: number, margin: number): { left: number; top: number; width: number; height: number } | null {
  let left = w;
  let top = h;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if ((data[(y * w + x) * 4 + 3] ?? 0) === 0) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return null;
  left = Math.max(0, left - margin);
  top = Math.max(0, top - margin);
  right = Math.min(w - 1, right + margin);
  bottom = Math.min(h - 1, bottom + margin);
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * Draws `effects` around and on the layer pixels in `data` (w × h, RGBA, not premultiplied),
 * in place. `scale` is output pixels per design unit. Pixels farther than effectsReach from
 * the layer stay untouched, so the work is limited to the layer's box.
 */
export function applyLayerEffects(data: RgbaPixels, w: number, h: number, effects: readonly LayerEffect[], scale: number): void {
  const shown = effects.filter((e) => e.isVisible);
  if (shown.length === 0) return;
  const box = contentBox(data, w, h, effectsReach(shown, scale));
  if (!box) return;
  const bw = box.width;
  const bh = box.height;
  const n = bw * bh;
  const layer = new Float32Array(n * 4);
  for (let y = 0; y < bh; y += 1) {
    for (let x = 0; x < bw; x += 1) {
      const s = ((box.top + y) * w + box.left + x) * 4;
      const t = (y * bw + x) * 4;
      layer[t] = data[s] ?? 0;
      layer[t + 1] = data[s + 1] ?? 0;
      layer[t + 2] = data[s + 2] ?? 0;
      layer[t + 3] = (data[s + 3] ?? 0) / 255;
    }
  }

  // 1. Light and colour of the layer itself.
  for (const e of shown) {
    if (e.kind !== 'light') continue;
    const bytes = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n * 4; i += 1) bytes[i] = i % 4 === 3 ? Math.round((layer[i] as number) * 255) : (layer[i] as number);
    adjustPixels(bytes, { ...e, opacity: 1 });
    for (let i = 0; i < n * 4; i += 1) if (i % 4 !== 3) layer[i] = bytes[i] as number;
  }

  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i += 1) alpha[i] = layer[i * 4 + 3] as number;
  let distance: Float32Array | null = null;
  const distanceOut = () => (distance ??= distanceToShape(alpha, bw, bh));

  // 2. Under the layer: shadow, glow, outline and 3D depth, in list order.
  const under = new Float32Array(n * 4);
  for (const e of shown) {
    if (e.kind === 'extrude') {
      paintBufferUnder(under, extrudeBuffer(extrudeFace(alpha, shown, distanceOut, scale), bw, bh, e, scale), e.opacity);
    } else if (e.kind === 'shadow') {
      const off = shadowOffset(e);
      const cover = blur(shifted(alpha, bw, bh, off.x * scale, off.y * scale), bw, bh, (e.blur * scale) / 2);
      paintUnder(under, cover, e.color, e.opacity);
    } else if (e.kind === 'glow') {
      const d = distanceOut();
      const spread = (e.size * scale) / 4;
      const grown = new Float32Array(n);
      for (let i = 0; i < n; i += 1) grown[i] = Math.max(alpha[i] as number, Math.min(1, Math.max(0, spread + 1 - (d[i] as number))));
      const cover = blur(grown, bw, bh, (e.size * scale) / 3);
      paintUnder(under, cover, e.color, e.opacity);
    } else if (e.kind === 'stroke') {
      const d = distanceOut();
      const r = e.size * scale;
      const cover = new Float32Array(n);
      // Distances run between pixel centres, and the shape ends half a pixel past its last centre.
      for (let i = 0; i < n; i += 1) cover[i] = Math.max(alpha[i] as number, Math.min(1, Math.max(0, r + 1 - (d[i] as number))));
      paintUnder(under, cover, e.color, e.opacity);
    }
  }

  // 3. Rim light on the inside of the edge, screen blend, only where the layer is.
  for (const e of shown) {
    if (e.kind !== 'rimLight') continue;
    const outside = new Float32Array(n);
    for (let i = 0; i < n; i += 1) outside[i] = 1 - (alpha[i] as number);
    const edge = blur(outside, bw, bh, (e.size * scale) / 3);
    const [cr, cg, cb] = hexRgb(e.color);
    for (let i = 0; i < n; i += 1) {
      const k = Math.min(1, (edge[i] as number) * 2) * e.opacity;
      if (k <= 0 || (alpha[i] as number) <= 0) continue;
      const j = i * 4;
      layer[j] = 255 - ((255 - (layer[j] as number)) * (255 - cr * k)) / 255;
      layer[j + 1] = 255 - ((255 - (layer[j + 1] as number)) * (255 - cg * k)) / 255;
      layer[j + 2] = 255 - ((255 - (layer[j + 2] as number)) * (255 - cb * k)) / 255;
    }
  }

  // 4. The layer over what is under it, written back.
  for (let y = 0; y < bh; y += 1) {
    for (let x = 0; x < bw; x += 1) {
      const t = (y * bw + x) * 4;
      const s = ((box.top + y) * w + box.left + x) * 4;
      const at = layer[t + 3] as number;
      const ab = under[t + 3] as number;
      const a = at + ab * (1 - at);
      if (a <= 0) {
        data[s] = 0;
        data[s + 1] = 0;
        data[s + 2] = 0;
        data[s + 3] = 0;
        continue;
      }
      for (let c = 0; c < 3; c += 1) data[s + c] = Math.round(((layer[t + c] as number) * at + (under[t + c] as number) * ab * (1 - at)) / a);
      data[s + 3] = Math.round(a * 255);
    }
  }
}

/**
 * Only the 3D depth of a layer, as the PSD bakes it into a layer of its own under the layer
 * (docs/04): `data` is the layer drawn alone (w × h, RGBA, not premultiplied); the result is
 * the depth at the effect's opacity on transparency, same size.
 */
export function extrudePixels(data: RgbaPixels, w: number, h: number, effectId: string, effects: readonly LayerEffect[], scale: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const shown = effects.filter((e) => e.isVisible);
  const e = shown.find((x) => x.id === effectId);
  if (!e || e.kind !== 'extrude') return out;
  const box = contentBox(data, w, h, effectsReach(shown, scale));
  if (!box) return out;
  const bw = box.width;
  const bh = box.height;
  const alpha = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y += 1) for (let x = 0; x < bw; x += 1) alpha[y * bw + x] = (data[((box.top + y) * w + box.left + x) * 4 + 3] ?? 0) / 255;
  let distance: Float32Array | null = null;
  const buffer = extrudeBuffer(extrudeFace(alpha, shown, () => (distance ??= distanceToShape(alpha, bw, bh)), scale), bw, bh, e, scale);
  for (let y = 0; y < bh; y += 1) {
    for (let x = 0; x < bw; x += 1) {
      const t = (y * bw + x) * 4;
      const s = ((box.top + y) * w + box.left + x) * 4;
      for (let c = 0; c < 3; c += 1) out[s + c] = Math.round(buffer[t + c] as number);
      out[s + 3] = Math.round((buffer[t + 3] as number) * e.opacity * 255);
    }
  }
  return out;
}

/** Short names for the Layers panel and the history. */
export const EFFECT_LABELS: Record<LayerEffect['kind'], string> = {
  stroke: 'Outline',
  shadow: 'Drop shadow',
  glow: 'Outer glow',
  rimLight: 'Rim light',
  light: 'Light and colour',
  extrude: '3D depth',
};

/** A new effect of a kind with settings that read well on a thumbnail. */
export function defaultEffect(kind: LayerEffect['kind'], id: string): LayerEffect {
  switch (kind) {
    case 'stroke':
      return { id, kind, isVisible: true, color: '#FFFFFF', size: 10, opacity: 1 };
    case 'shadow':
      return { id, kind, isVisible: true, color: '#000000', opacity: 0.6, angle: 90, distance: 10, blur: 16 };
    case 'glow':
      return { id, kind, isVisible: true, color: '#FFD23F', opacity: 0.8, size: 24 };
    case 'rimLight':
      return { id, kind, isVisible: true, color: '#9AD8FF', opacity: 0.7, size: 18 };
    case 'light':
      return { id, kind, isVisible: true, brightness: 15, contrast: 10, saturation: 0, hue: 0 };
    case 'extrude':
      return { id, kind, isVisible: true, color: '#7A1F00', angle: 45, depth: 12, opacity: 1 };
  }
}
