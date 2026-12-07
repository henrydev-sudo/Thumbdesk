/** Checks on the rendered picture's pixels (RGBA, row by row). Small pictures are enough. */
export type Pixels = { data: Uint8ClampedArray; width: number; height: number };
export type Rgb = [number, number, number];

/** Relative luminance, 0 to 1 (sRGB). */
export function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio between two luminances, 1 to 21. */
export function contrastRatio(a: number, b: number): number {
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

function pixelAt(p: Pixels, x: number, y: number): Rgb {
  const i = (y * p.width + x) * 4;
  return [p.data[i] ?? 0, p.data[i + 1] ?? 0, p.data[i + 2] ?? 0];
}

/** Mean luminance of the outer ring (the given share of the shorter side). */
export function edgeLuminance(p: Pixels, share = 0.05): number {
  const ring = Math.max(1, Math.round(Math.min(p.width, p.height) * share));
  let sum = 0;
  let n = 0;
  for (let y = 0; y < p.height; y += 1) {
    for (let x = 0; x < p.width; x += 1) {
      if (x >= ring && x < p.width - ring && y >= ring && y < p.height - ring) continue;
      sum += luminance(pixelAt(p, x, y));
      n += 1;
    }
  }
  return n === 0 ? 0 : sum / n;
}

/**
 * Whether the picture's edge melts into a page colour. YouTube draws thumbnails with no
 * frame, so a dark edge on the dark theme (or a white one on the light theme) loses its shape.
 */
export function blendsInto(p: Pixels, page: Rgb): { ratio: number; isBlending: boolean } {
  const ratio = contrastRatio(edgeLuminance(p), luminance(page));
  return { ratio: Math.round(ratio * 100) / 100, isBlending: ratio < 1.6 };
}

/** Spread of grey values: a picture that is flat in grey relies on colour alone, which fails for colour-blind viewers. */
export function greySpread(p: Pixels): number {
  const values: number[] = [];
  for (let y = 0; y < p.height; y += 1) for (let x = 0; x < p.width; x += 1) values.push(luminance(pixelAt(p, x, y)) ** (1 / 2.2));
  const mean = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, values.length);
  return Math.round(Math.sqrt(variance) * 1000) / 1000;
}

/** Average colour. */
export function meanColor(p: Pixels): Rgb {
  let r = 0;
  let g = 0;
  let b = 0;
  const n = p.width * p.height;
  for (let i = 0; i < n * 4; i += 4) {
    r += p.data[i] ?? 0;
    g += p.data[i + 1] ?? 0;
    b += p.data[i + 2] ?? 0;
  }
  return n === 0 ? [0, 0, 0] : [r / n, g / n, b / n];
}

/** A perceptual colour distance (weighted RGB, "redmean"), 0 to about 765. */
export function colorDistance(a: Rgb, b: Rgb): number {
  const rm = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}

/** Below this distance two thumbnails read as the same colour in a feed. */
export const SAME_COLOR_DISTANCE = 90;

export type ColorBlindness = 'protanopia' | 'deuteranopia' | 'tritanopia';

/**
 * How each kind of colour blindness sees colour, as 3 × 3 matrices on linear RGB (Machado,
 * Oliveira and Fernandes 2009, full severity). The same numbers drive the SVG filters on screen.
 */
export const COLOR_BLINDNESS: Record<ColorBlindness, { label: string; matrix: number[] }> = {
  protanopia: { label: 'Red-blind', matrix: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998] },
  deuteranopia: { label: 'Green-blind', matrix: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881] },
  tritanopia: { label: 'Blue-blind', matrix: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039] },
};

const toLinear = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const toSrgb = (v: number) => {
  const c = Math.min(1, Math.max(0, v));
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
};

/** A colour as a viewer with this colour blindness sees it. */
export function simulateColorBlindness(color: Rgb, kind: ColorBlindness): Rgb {
  const m = COLOR_BLINDNESS[kind].matrix;
  const [r, g, b] = color.map(toLinear) as Rgb;
  const at = (i: number) => m[i] ?? 0;
  return [toSrgb(at(0) * r + at(1) * g + at(2) * b), toSrgb(at(3) * r + at(4) * g + at(5) * b), toSrgb(at(6) * r + at(7) * g + at(8) * b)];
}

/** #rgb or #rrggbb; null for anything else. */
export function parseHexColor(value: string): Rgb | null {
  const hex = value.trim().replace(/^#/, '');
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

/** Text as the colour check sees it: its colours and its box in the checked picture's pixels. */
export type TextColors = { name: string; fill: Rgb; stroke: Rgb | null; box: { left: number; top: number; right: number; bottom: number } };

/**
 * Text that stands out from what is behind it for most viewers but melts into it for a
 * colour-blind viewer. The background is the mean of the pixels in the text's box that are
 * neither its fill nor its outline. Text that is already weak for everyone is left to the
 * other checks.
 */
export function colorBlindRisks(p: Pixels, texts: TextColors[]): Array<{ layer: string; kinds: ColorBlindness[] }> {
  const risks: Array<{ layer: string; kinds: ColorBlindness[] }> = [];
  for (const t of texts) {
    let sum: Rgb = [0, 0, 0];
    let n = 0;
    const top = Math.max(0, Math.floor(t.box.top));
    const bottom = Math.min(p.height, Math.ceil(t.box.bottom));
    const left = Math.max(0, Math.floor(t.box.left));
    const right = Math.min(p.width, Math.ceil(t.box.right));
    for (let y = top; y < bottom; y += 1) {
      for (let x = left; x < right; x += 1) {
        const c = pixelAt(p, x, y);
        if (colorDistance(c, t.fill) < 60 || (t.stroke && colorDistance(c, t.stroke) < 60)) continue;
        sum = [sum[0] + c[0], sum[1] + c[1], sum[2] + c[2]];
        n += 1;
      }
    }
    if (n === 0) continue;
    const background: Rgb = [sum[0] / n, sum[1] / n, sum[2] / n];
    const separation = (see: (c: Rgb) => Rgb) => Math.max(colorDistance(see(t.fill), see(background)), t.stroke ? colorDistance(see(t.stroke), see(background)) : 0);
    if (separation((c) => c) < SAME_COLOR_DISTANCE) continue;
    const kinds = (Object.keys(COLOR_BLINDNESS) as ColorBlindness[]).filter((k) => separation((c) => simulateColorBlindness(c, k)) < SAME_COLOR_DISTANCE);
    if (kinds.length > 0) risks.push({ layer: t.name, kinds });
  }
  return risks;
}
