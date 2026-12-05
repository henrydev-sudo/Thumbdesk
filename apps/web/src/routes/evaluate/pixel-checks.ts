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
