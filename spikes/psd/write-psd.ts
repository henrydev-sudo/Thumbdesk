// Phase 0 spike: can ag-psd write every layer type ThumbDesk needs?
// Throwaway code. Generates solid-colour placeholder pixels, no canvas library.
import { mkdirSync, writeFileSync } from 'node:fs';
import { writePsdBuffer, type Layer, type Psd, type PixelData } from 'ag-psd';

const W = 1280;
const H = 720;

type Rgba = [number, number, number, number];

function solid(width: number, height: number, color: Rgba): PixelData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set(color, i * 4);
  return { width, height, data };
}

/** Ellipse alpha: inside = opaque colour, outside = transparent. */
function ellipse(width: number, height: number, color: Rgba): PixelData {
  const img = solid(width, height, [0, 0, 0, 0]);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = (x - cx) / cx;
      const dy = (y - cy) / cy;
      if (dx * dx + dy * dy <= 1) img.data.set(color, (y * width + x) * 4);
    }
  }
  return img;
}

/** Grayscale mask stored as RGBA (ag-psd reads the red channel for masks). */
function ellipseMask(width: number, height: number): PixelData {
  const img = solid(width, height, [0, 0, 0, 255]);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = (x - cx) / cx;
      const dy = (y - cy) / cy;
      if (dx * dx + dy * dy <= 1) img.data.set([255, 255, 255, 255], (y * width + x) * 4);
    }
  }
  return img;
}

/** Composite = paint layers bottom-up with simple alpha blending. */
function composite(parts: Array<{ img: PixelData; left: number; top: number }>): PixelData {
  const out = solid(W, H, [0, 0, 0, 255]);
  for (const { img, left, top } of parts) {
    for (let y = 0; y < img.height; y += 1) {
      for (let x = 0; x < img.width; x += 1) {
        const ox = left + x;
        const oy = top + y;
        if (ox < 0 || oy < 0 || ox >= W || oy >= H) continue;
        const si = (y * img.width + x) * 4;
        const di = (oy * W + ox) * 4;
        const a = (img.data[si + 3] ?? 0) / 255;
        for (let c = 0; c < 3; c += 1) {
          out.data[di + c] = (img.data[si + c] ?? 0) * a + (out.data[di + c] ?? 0) * (1 - a);
        }
      }
    }
  }
  return out;
}

const background = solid(W, H, [180, 35, 42, 255]);
const props = solid(520, 260, [110, 123, 138, 255]);
const characterPhoto = solid(420, 560, [201, 162, 122, 255]);
const characterMask = ellipseMask(420, 560);
const textBitmap = solid(560, 150, [255, 255, 255, 255]);
const maskedCharacter = ellipse(420, 560, [201, 162, 122, 255]);

const flat = composite([
  { img: background, left: 0, top: 0 },
  { img: props, left: 700, top: 420 },
  { img: maskedCharacter, left: 80, top: 160 },
  { img: textBitmap, left: 64, top: 48 },
]);

const layers: Layer[] = [
  // ag-psd lists children bottom-to-top, so build the visual top-down list and reverse it.
  {
    name: 'Text · It runs [You · AI resized]',
    left: 64,
    top: 48,
    imageData: textBitmap,
    text: {
      text: 'It runs',
      transform: [1, 0, 0, 1, 64, 168],
      style: {
        font: { name: 'Anton-Regular' },
        fontSize: 140,
        fillColor: { r: 255, g: 255, b: 255 },
      },
      paragraphStyle: { justification: 'left' },
    },
    effects: {
      stroke: [{ enabled: true, position: 'outside', fillType: 'color', size: { units: 'Pixels', value: 8 }, color: { r: 0, g: 0, b: 0 }, opacity: 1 }],
      dropShadow: [{ enabled: true, color: { r: 0, g: 0, b: 0 }, opacity: 0.55, angle: 90, distance: { units: 'Pixels', value: 8 }, size: { units: 'Pixels', value: 0 } }],
    },
  },
  {
    name: 'Adjustment · light and color [AI · approved by Henry]',
    adjustment: { type: 'brightness/contrast', brightness: 12, contrast: 18, useLegacy: false },
  },
  {
    name: 'Character · mechanic [Your photo IMG_2041 · AI cut-out]',
    left: 80,
    top: 160,
    imageData: characterPhoto,
    mask: { left: 80, top: 160, right: 500, bottom: 720, defaultColor: 0, imageData: characterMask },
  },
  { name: 'Props · pickup truck [Your photo IMG_2038]', left: 700, top: 420, imageData: props },
  { name: 'Background · barn [Your photo IMG_2033]', left: 0, top: 0, imageData: background },
  {
    name: 'Rejected options [AI · rejected by Henry]',
    hidden: true,
    opened: false,
    children: [
      { name: 'Option A [AI · rejected by Henry]', left: 0, top: 0, imageData: solid(W, H, [31, 95, 191, 255]) },
      { name: 'Option C [AI · rejected by Henry]', left: 0, top: 0, imageData: solid(W, H, [14, 124, 102, 255]) },
    ].reverse(),
  },
  {
    name: 'Originals [Your photos]',
    hidden: true,
    opened: false,
    children: [
      { name: 'IMG_2041 [Your photo]', left: 0, top: 0, imageData: solid(1024, 683, [201, 162, 122, 255]) },
      { name: 'IMG_2033 [Your photo]', left: 0, top: 0, imageData: solid(1024, 683, [60, 69, 82, 255]) },
    ].reverse(),
  },
];

const psd: Psd = {
  width: W,
  height: H,
  imageData: flat,
  children: layers.reverse(),
};

mkdirSync(new URL('./out/', import.meta.url), { recursive: true });
const buffer = writePsdBuffer(psd, { noBackground: true });
const target = new URL('./out/design.psd', import.meta.url);
writeFileSync(target, buffer);
console.log(`wrote ${target.pathname} (${buffer.byteLength} bytes)`);
