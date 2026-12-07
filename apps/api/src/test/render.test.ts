/**
 * The server-side renderer the vision agents look through: size, text drawn with the
 * bundled fonts (Vietnamese marks included), masks and adjustment layers applied.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { CURVE_PRESETS, curveTable, type DesignDocument, type Layer } from '@thumbdesk/shared';
import { configureFonts } from '../lib/render/fonts.js';
import { renderDocumentPng, resizePng } from '../lib/render/render-document.js';

configureFonts();

const base = { isVisible: true, isLocked: false, opacity: 1, transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, provenance: { origin: 'agent' as const } };

async function solid(width: number, height: number, color: string): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();
}

async function pixel(png: Buffer, x: number, y: number): Promise<[number, number, number]> {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
}

function doc(layers: Layer[]): DesignDocument {
  return { width: 1280, height: 720, layers } as DesignDocument;
}

test('renders 1280 × 720 with images, masks, text and adjustments', async () => {
  const files = new Map<string, Buffer>([
    ['grey', await solid(1280, 720, '#808080')],
    ['red', await solid(400, 400, '#FF0000')],
    // Left half opaque: only the left half of the red square shows.
    ['mask', await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="200" height="400" fill="#fff"/></svg>')).png().toBuffer()],
  ]);
  const load = async (id: string) => {
    const file = files.get(id);
    if (!file) throw new Error(`missing ${id}`);
    return file;
  };
  const layers: Layer[] = [
    { ...base, id: 't', name: 'Text', kind: 'text', text: 'NỔ MÁY', fontFamily: 'Anton', fontSize: 160, fill: '#FFFFFF', strokeColor: '#000000', strokeWidth: 8, transform: { ...base.transform, x: 700, y: 400 } },
    { ...base, id: 'adj', name: 'Light', kind: 'adjustment', brightness: 40, contrast: 0, saturation: 0, hue: 0 },
    { ...base, id: 'red', name: 'Prop', kind: 'image', fileId: 'red', maskFileId: 'mask', transform: { ...base.transform, x: 100, y: 100 } },
    { ...base, id: 'bg', name: 'Background', kind: 'image', fileId: 'grey' },
  ] as Layer[];

  const png = await renderDocumentPng(doc(layers), load);
  const meta = await sharp(png).metadata();
  assert.equal(meta.width, 1280);
  assert.equal(meta.height, 720);

  const brightGrey = await pixel(png, 20, 20);
  assert.ok(brightGrey[0] > 0x80 + 10, 'the adjustment layer brightens what is below it');
  const maskedIn = await pixel(png, 150, 300);
  assert.ok(maskedIn[0] > 200 && maskedIn[1] < 120, 'the masked-in half of the prop shows');
  const maskedOut = await pixel(png, 450, 300);
  assert.ok(Math.abs(maskedOut[0] - maskedOut[1]) < 5, 'the masked-out half shows the background');

  // The text is above the adjustment layer: some pixels in its box are pure white or black.
  const { data, info } = await sharp(png).extract({ left: 700, top: 400, width: 500, height: 200 }).raw().toBuffer({ resolveWithObject: true });
  let white = 0;
  let black = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) white += 1;
    if ((data[i] ?? 255) < 10 && (data[i + 1] ?? 255) < 10 && (data[i + 2] ?? 255) < 10) black += 1;
  }
  assert.ok(white > 2000 && black > 500, `text drawn with fill and outline (white ${white}, black ${black})`);

  const phone = await sharp(await resizePng(png, 320)).metadata();
  assert.deepEqual([phone.width, phone.height], [320, 180]);
});

test('shapes are drawn and an area adjustment only changes its area', async () => {
  const files = new Map<string, Buffer>([['grey', await solid(1280, 720, '#808080')]]);
  const load = async (id: string) => files.get(id) ?? Buffer.alloc(0);
  const at = (x: number, y: number) => ({ ...base.transform, x, y });
  const shape = { ...base, kind: 'shape' as const, isFilled: true, fill: '#00FF00', strokeColor: '#0000FF', strokeWidth: 0 };
  const layers: Layer[] = [
    // A frame: outline only, so its middle shows what is below.
    { ...shape, id: 'frame', name: 'Shape · frame', shape: 'rectangle', width: 200, height: 100, isFilled: false, strokeWidth: 10, transform: at(900, 500) },
    { ...shape, id: 'ring', name: 'Shape · circle', shape: 'ellipse', width: 100, height: 100, isFilled: false, strokeWidth: 10, transform: at(600, 500) },
    // An arrow pointing down: the box is rotated 90° around its top-left corner.
    { ...shape, id: 'arrow', name: 'Shape · arrow', shape: 'arrow', width: 200, height: 80, transform: { ...at(700, 100), rotation: 90 } },
    { ...shape, id: 'box', name: 'Shape · box', shape: 'rectangle', width: 100, height: 100, transform: at(1000, 100) },
    { ...base, id: 'area', name: 'Adjustment · area', kind: 'adjustment', brightness: 40, contrast: 0, saturation: 0, hue: 0, region: { x: 100, y: 100, width: 200, height: 200 } },
    { ...base, id: 'bg', name: 'Background', kind: 'image', fileId: 'grey' },
  ] as Layer[];
  const png = await renderDocumentPng(doc(layers), load);
  const grey = (p: [number, number, number]) => Math.abs(p[0] - 0x80) < 3 && Math.abs(p[1] - 0x80) < 3 && Math.abs(p[2] - 0x80) < 3;

  assert.ok((await pixel(png, 200, 200))[0] > 0x80 + 10, 'inside the area the picture is brighter');
  assert.ok(grey(await pixel(png, 50, 50)) && grey(await pixel(png, 320, 320)), 'outside the area nothing changes');
  assert.deepEqual(await pixel(png, 1050, 150), [0, 255, 0], 'the filled box');
  assert.deepEqual(await pixel(png, 904, 550), [0, 0, 255], 'the outline of the frame is inside its box');
  assert.ok(grey(await pixel(png, 1000, 550)), 'the frame is empty in the middle');
  assert.ok(grey(await pixel(png, 895, 550)), 'and nothing is drawn outside its box');
  assert.deepEqual(await pixel(png, 604, 550), [0, 0, 255], 'the ring');
  assert.ok(grey(await pixel(png, 650, 550)), 'the ring is empty in the middle');
  // Rotated 90°, local (x, y) lands at (700 - y, 100 + x): the shaft runs down from (660, 100).
  assert.deepEqual(await pixel(png, 660, 150), [0, 255, 0], 'the shaft of the arrow');
  assert.deepEqual(await pixel(png, 660, 290), [0, 255, 0], 'the head of the arrow near its tip');
  assert.ok(grey(await pixel(png, 690, 150)), 'beside the shaft is empty');
});

test('hidden layers and empty documents render black', async () => {
  const hidden = { ...base, id: 't', name: 'Text', kind: 'text', text: 'X', fontFamily: 'Inter', fontSize: 200, fill: '#FFFFFF', isVisible: false } as Layer;
  const png = await renderDocumentPng(doc([hidden]), async () => Buffer.alloc(0));
  const stats = await sharp(png).stats();
  assert.ok(stats.channels.slice(0, 3).every((c) => c.max === 0));
});

const mapLoader = (files: Map<string, Buffer>) => async (id: string) => {
  const file = files.get(id);
  if (!file) throw new Error(`missing ${id}`);
  return file;
};

/** First and last column with ink brighter than the grey ground in a band of rows. */
async function inkSpan(png: Buffer, top: number, height: number): Promise<{ first: number; last: number }> {
  const { data, info } = await sharp(png).extract({ left: 0, top, width: 1280, height }).raw().toBuffer({ resolveWithObject: true });
  let first = Infinity;
  let last = -Infinity;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if ((data[(y * info.width + x) * info.channels] ?? 0) > 240) {
        first = Math.min(first, x);
        last = Math.max(last, x);
      }
    }
  }
  return { first, last };
}

test('hand edits on a photo: erased lines, cut areas and softened lines; the photo file is not touched', async () => {
  const half = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#000"/><rect width="200" height="400" fill="#fff"/></svg>')).png().toBuffer();
  const files = new Map<string, Buffer>([
    ['grey', await solid(1280, 720, '#808080')],
    ['red', await solid(400, 400, '#FF0000')],
    ['half', half],
  ]);
  const layers: Layer[] = [
    // Softened across the black and white border.
    { ...base, id: 'soft', name: 'Soft', kind: 'image', fileId: 'half', transform: { ...base.transform, x: 800, y: 200 }, smooths: [{ points: [150, 200, 250, 200], width: 80, blur: 20 }] },
    // Only the top-left quarter is kept.
    { ...base, id: 'kept', name: 'Kept', kind: 'image', fileId: 'red', transform: { ...base.transform, x: 100, y: 500, scaleX: 0.5, scaleY: 0.5 }, cuts: [{ type: 'area', points: [0, 0, 200, 0, 200, 200, 0, 200], isKept: true }] },
    {
      ...base,
      id: 'red',
      name: 'Prop',
      kind: 'image',
      fileId: 'red',
      transform: { ...base.transform, x: 100, y: 50 },
      cuts: [
        { type: 'stroke', points: [50, 200, 350, 200], width: 40 },
        { type: 'area', points: [300, 0, 400, 0, 400, 100, 300, 100], isKept: false },
      ],
    },
    { ...base, id: 'bg', name: 'Background', kind: 'image', fileId: 'grey' },
  ] as Layer[];
  const png = await renderDocumentPng(doc(layers), mapLoader(files));
  const isGrey = (p: [number, number, number]) => Math.abs(p[0] - 0x80) < 6 && Math.abs(p[1] - 0x80) < 6;
  const isRed = (p: [number, number, number]) => p[0] > 240 && p[1] < 20;
  assert.ok(isRed(await pixel(png, 300, 100)), 'untouched part of the photo');
  assert.ok(isGrey(await pixel(png, 300, 250)), 'the erased line shows what is below');
  assert.ok(isRed(await pixel(png, 300, 290)), 'just outside the erased line');
  assert.ok(isGrey(await pixel(png, 450, 100)), 'the cut-away corner shows what is below');
  assert.ok(isRed(await pixel(png, 150, 550)), 'inside the kept area (layer at half size)');
  assert.ok(isGrey(await pixel(png, 250, 650)), 'outside the kept area');
  // On the border, inside the softened line: neither black nor white any more.
  const mid = await pixel(png, 1000 - 6, 400);
  assert.ok(mid[0] > 130 && mid[0] < 252, `softened border is a grey step (${mid[0]})`);
  // The same border away from the line is still hard.
  assert.equal((await pixel(png, 1000 - 6, 250))[0], 255);
  assert.equal((await pixel(png, 1000 + 6, 250))[0], 0);
  assert.equal(files.get('red')?.length, (await solid(400, 400, '#FF0000')).length, 'the photo bytes are as uploaded');
});

test('brush drawings, polygons and text layout are drawn', async () => {
  const files = new Map<string, Buffer>([['grey', await solid(1280, 720, '#808080')]]);
  const text = { ...base, kind: 'text', fontFamily: 'Anton', fontSize: 80, fill: '#FFFFFF' } as const;
  const layers: Layer[] = [
    {
      ...base,
      id: 'paint',
      name: 'Drawing',
      kind: 'paint',
      width: 300,
      height: 100,
      transform: { ...base.transform, x: 100, y: 100 },
      strokes: [
        { points: [0, 50, 300, 50], width: 30, color: '#FF0000', isEraser: false },
        { points: [100, 0, 100, 100], width: 40, color: '#000000', isEraser: true },
        // Painted after the eraser line, across the gap it made: stays.
        { points: [90, 50, 110, 50], width: 10, color: '#0000FF', isEraser: false },
      ],
    },
    { ...base, id: 'tri', name: 'Shape · outline', kind: 'shape', shape: 'polygon', points: [0, 0, 1, 0, 0, 1], width: 200, height: 200, isFilled: true, fill: '#00FF00', strokeColor: '#000000', strokeWidth: 0, transform: { ...base.transform, x: 600, y: 50 } },
    { ...text, id: 'left', name: 'Left', text: 'WIDE LINE HERE\nNO', transform: { ...base.transform, x: 100, y: 330 } },
    { ...text, id: 'centre', name: 'Centre', text: 'WIDE LINE HERE\nNO', align: 'center', transform: { ...base.transform, x: 100, y: 530 } },
    { ...text, id: 'spaced', name: 'Spaced', text: 'WIDE LINE HERE', letterSpacing: 20, lineHeight: 1.5, transform: { ...base.transform, x: 100, y: 205 } },
    { ...base, id: 'bg', name: 'Background', kind: 'image', fileId: 'grey' },
  ] as Layer[];
  const png = await renderDocumentPng(doc(layers), mapLoader(files));
  const red = await pixel(png, 300, 150);
  assert.ok(red[0] > 240 && red[1] < 20, 'the brush line');
  const gap = await pixel(png, 200, 162);
  assert.ok(Math.abs(gap[0] - 0x80) < 6 && Math.abs(gap[2] - 0x80) < 6, 'the eraser line removed the paint under it');
  const blue = await pixel(png, 200, 150);
  assert.ok(blue[2] > 240 && blue[0] < 20, 'paint added after the eraser line stays');
  const green = await pixel(png, 640, 90);
  assert.ok(green[1] > 240 && green[0] < 20, 'inside the polygon');
  const outside = await pixel(png, 780, 230);
  assert.ok(Math.abs(outside[1] - 0x80) < 6, 'outside the polygon, inside its box');

  const lineHeight = Math.round(80 * 1.12);
  const leftWide = await inkSpan(png, 330, lineHeight);
  const leftShort = await inkSpan(png, 330 + lineHeight, lineHeight);
  assert.ok(Math.abs(leftWide.first - leftShort.first) < 6, 'left-aligned lines start together');
  const centreWide = await inkSpan(png, 530, lineHeight);
  const centreShort = await inkSpan(png, 530 + lineHeight, lineHeight);
  const middle = (s: { first: number; last: number }) => (s.first + s.last) / 2;
  assert.ok(Math.abs(middle(centreWide) - middle(centreShort)) < 4, `centred lines share a middle (${middle(centreWide)} and ${middle(centreShort)})`);
  assert.ok(centreShort.first - centreWide.first > 40, 'the short line is moved in');

  // 14 letters: 13 gaps of 20 more than the same words without spacing.
  const spaced = await inkSpan(png, 205, 120);
  const plainWidth = leftWide.last - leftWide.first;
  const spacedWidth = spaced.last - spaced.first;
  assert.ok(Math.abs(spacedWidth - (plainWidth + 13 * 20)) < 12, `letter spacing widens the line (${spacedWidth} against ${plainWidth})`);
});

test('cuts on text, shapes and drawings: erased parts are gone and follow a resize', async () => {
  const load = mapLoader(new Map([['grey', await solid(1280, 720, '#808080')]]));
  const at = (x: number, y: number) => ({ ...base.transform, x, y });
  const shape = { ...base, kind: 'shape' as const, shape: 'rectangle' as const, isFilled: true, fill: '#00FF00', strokeColor: '#000000', strokeWidth: 0 };
  // Shape cuts are fractions of the box: the same cut on a box twice as wide removes twice as much.
  const leftHalf = { type: 'area' as const, points: [0, 0, 0.5, 0, 0.5, 1, 0, 1], isKept: false };
  const topLeft = { type: 'area' as const, points: [0, 0, 0.5, 0, 0.5, 0.5, 0, 0.5], isKept: true };
  const layers = [
    { ...shape, id: 'a', name: 'A', width: 100, height: 100, transform: at(100, 100), cuts: [leftHalf] },
    { ...shape, id: 'b', name: 'B', width: 200, height: 100, transform: at(300, 100), cuts: [leftHalf] },
    { ...shape, id: 'c', name: 'C', width: 100, height: 100, transform: at(600, 100), cuts: [topLeft] },
    // An eraser line through the middle of a box, 0.2 of the box wide.
    { ...shape, id: 'd', name: 'D', width: 100, height: 100, transform: at(800, 100), cuts: [{ type: 'stroke' as const, points: [0, 0.5, 1, 0.5], width: 0.2 }] },
    // Text cuts are in font sizes: this one removes the top half of the line box.
    { ...base, id: 't', name: 'T', kind: 'text' as const, text: 'HHHH', fontFamily: 'Anton', fontSize: 120, fill: '#FFFFFF', transform: at(100, 400), cuts: [{ type: 'area' as const, points: [-1, -1, 10, -1, 10, 0.62, -1, 0.62], isKept: false }] },
    { ...base, id: 'p', name: 'Drawing', kind: 'paint' as const, width: 200, height: 40, transform: at(800, 600), strokes: [{ points: [20, 20, 180, 20], width: 40, color: '#FF0000', isEraser: false }], cuts: [{ type: 'area' as const, points: [0, 0, 100, 0, 100, 40, 0, 40], isKept: false }] },
    { ...base, id: 'bg', name: 'Background', kind: 'image' as const, fileId: 'grey' },
  ] as Layer[];
  const png = await renderDocumentPng(doc(layers), load);
  const grey = (p: [number, number, number]) => Math.abs(p[0] - 0x80) < 3 && Math.abs(p[1] - 0x80) < 3 && Math.abs(p[2] - 0x80) < 3;
  assert.ok(grey(await pixel(png, 125, 150)) && !grey(await pixel(png, 175, 150)), 'left half of A erased');
  assert.ok(grey(await pixel(png, 390, 150)) && !grey(await pixel(png, 410, 150)), 'left half of the wider B erased');
  assert.ok(!grey(await pixel(png, 620, 120)) && grey(await pixel(png, 680, 120)) && grey(await pixel(png, 620, 180)), 'only the top-left quarter of C kept');
  assert.ok(grey(await pixel(png, 850, 150)) && !grey(await pixel(png, 850, 115)), 'the eraser line through D');
  const top = await inkSpan(png, 405, 60);
  const bottom = await inkSpan(png, 490, 30);
  assert.ok(top.last < top.first, 'the top of the text is erased');
  assert.ok(bottom.last > bottom.first, 'the bottom of the text is still there');
  assert.ok(grey(await pixel(png, 850, 620)) && (await pixel(png, 950, 620))[0] > 200, 'left half of the drawing cut away');
});

test('cloning paints a photo over with another part of it; runs with one offset share a copy', async () => {
  // Left half red, right half blue.
  const half = await sharp({ create: { width: 400, height: 200, channels: 4, background: '#0000FF' } })
    .composite([{ input: await solid(200, 200, '#FF0000'), left: 0, top: 0 }])
    .png()
    .toBuffer();
  const load = mapLoader(new Map([['half', half]]));
  const photo = { ...base, id: 'p', name: 'Photo', kind: 'image' as const, fileId: 'half', transform: { ...base.transform, x: 100, y: 100 } };
  const cloned = { ...photo, clones: [{ points: [300, 60, 360, 60], width: 30, dx: -200, dy: 0 }] };
  const before = await renderDocumentPng(doc([photo as Layer]), load);
  const after = await renderDocumentPng(doc([cloned as Layer]), load);
  assert.deepEqual(await pixel(before, 430, 160), [0, 0, 255]);
  const [r, , b] = await pixel(after, 430, 160);
  assert.ok(r > 240 && b < 15, `the middle of the line shows the red from 200 px to the left (${r}, ${b})`);
  assert.deepEqual(await pixel(after, 430, 260), [0, 0, 255], 'away from the line nothing changes');
  assert.deepEqual(await pixel(after, 150, 160), [255, 0, 0], 'the sampled part itself is unchanged');
  // Sampling from outside the photo paints nothing.
  const outside = { ...photo, clones: [{ points: [300, 60, 360, 60], width: 30, dx: 0, dy: -500 }] };
  assert.deepEqual(await pixel(await renderDocumentPng(doc([outside as Layer]), load), 430, 160), [0, 0, 255]);
});

test('italic text leans right around its baseline', async () => {
  const text = (italic: boolean): Layer => ({ ...base, id: 't', name: 'T', kind: 'text', text: 'IIII', fontFamily: 'Anton', fontSize: 300, fill: '#FFFFFF', transform: { x: 100, y: 100, scaleX: 1, scaleY: 1, rotation: 0 }, ...(italic ? { italic: true } : {}) }) as Layer;
  /** The leftmost white column in one row of the picture. */
  async function firstInk(png: Buffer, y: number): Promise<number> {
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    for (let x = 0; x < info.width; x += 1) if ((data[(y * info.width + x) * info.channels] ?? 0) > 128) return x;
    return -1;
  }
  const load = async () => Buffer.alloc(0);
  const upright = await renderDocumentPng(doc([text(false)]), load);
  const slanted = await renderDocumentPng(doc([text(true)]), load);
  // Near the top of the letters the slant moves the ink right; near the baseline it barely moves.
  const [topUp, topIt, lowUp, lowIt] = await Promise.all([firstInk(upright, 160), firstInk(slanted, 160), firstInk(upright, 360), firstInk(slanted, 360)]);
  assert.ok(topUp > 0 && lowUp > 0, 'the text is drawn');
  assert.ok(topIt - topUp > 30, `the top leans right (${topUp} → ${topIt})`);
  assert.ok(Math.abs(lowIt - lowUp) < topIt - topUp, `the bottom moves less (${lowUp} → ${lowIt})`);
});

test('layer effects: an outline and a shadow are drawn around one layer at its opacity, the layer below untouched', async () => {
  const files = new Map<string, Buffer>([
    ['grey', await solid(1280, 720, '#808080')],
    ['red', await solid(200, 200, '#FF0000')],
  ]);
  const load = async (id: string) => files.get(id) ?? Buffer.alloc(0);
  const layers: Layer[] = [
    {
      ...base,
      id: 'red',
      name: 'Character',
      kind: 'image',
      fileId: 'red',
      transform: { ...base.transform, x: 400, y: 200 },
      effects: [
        { id: 's', kind: 'stroke', isVisible: true, color: '#FFFFFF', size: 12, opacity: 1 },
        { id: 'd', kind: 'shadow', isVisible: true, color: '#000000', opacity: 1, angle: 0, distance: 40, blur: 0 },
        { id: 'h', kind: 'glow', isVisible: false, color: '#00FF00', opacity: 1, size: 60 },
      ],
    },
    { ...base, id: 'bg', name: 'Background', kind: 'image', fileId: 'grey' },
  ] as Layer[];
  const png = await renderDocumentPng(doc(layers), load);
  assert.deepEqual(await pixel(png, 500, 300), [255, 0, 0], 'the layer itself');
  assert.deepEqual(await pixel(png, 394, 300), [255, 255, 255], 'outline 6 px left of the edge');
  assert.deepEqual(await pixel(png, 630, 300), [0, 0, 0], 'shadow to the right, past the outline');
  assert.deepEqual(await pixel(png, 300, 300), [128, 128, 128], 'the background elsewhere, no hidden glow');

  const faded = await renderDocumentPng(doc([{ ...layers[0], opacity: 0.5 } as Layer, layers[1] as Layer]), load);
  const half = await pixel(faded, 394, 300);
  assert.ok(Math.abs(half[0] - 192) <= 2, `the outline fades with the layer: ${half.join(',')}`);
});

test('3D depth (docs/12 #8): drawn by the shared maths under a shape and under text, as the browser draws it', async () => {
  const { applyLayerEffects } = await import('@thumbdesk/shared');
  const load = async () => Buffer.alloc(0);
  const depth = { id: 'x', kind: 'extrude', isVisible: true, color: '#804000', farColor: '#000000', angle: 0, depth: 30, opacity: 1 } as const;
  const box = { ...base, id: 'box', name: 'Box', kind: 'shape', shape: 'rectangle', transform: { ...base.transform, x: 400, y: 200 }, width: 200, height: 100, isFilled: true, fill: '#00FF00', strokeColor: '#000000', strokeWidth: 0, effects: [depth] } as Layer;
  const png = await renderDocumentPng(doc([box]), load);
  assert.deepEqual(await pixel(png, 500, 250), [0, 255, 0], 'the shape covers its depth');
  // The same slices the shared function paints: 1 px out is the near colour, 30 px out the far one.
  const expected = new Uint8ClampedArray(64 * 3 * 4);
  for (let y = 0; y < 3; y += 1) for (let x = 0; x < 20; x += 1) expected.set([0, 255, 0, 255], (y * 64 + x) * 4);
  applyLayerEffects(expected, 64, 3, [depth], 1);
  for (const dx of [1, 15, 29]) {
    const i = (1 * 64 + 19 + dx) * 4;
    assert.deepEqual(await pixel(png, 599 + dx, 250), [expected[i], expected[i + 1], expected[i + 2]], `${dx} px right of the shape`);
  }
  assert.deepEqual(await pixel(png, 640, 250), [0, 0, 0], 'nothing beyond the depth (black canvas)');
  assert.deepEqual(await pixel(png, 500, 320), [0, 0, 0], 'only towards the angle');

  // Text: the block comes out of the letters' outline, the letters stay on top.
  const text = { ...base, id: 't', name: 'Text', kind: 'text', text: 'II', fontFamily: 'Anton', fontSize: 200, fill: '#FFFFFF', transform: { ...base.transform, x: 100, y: 100 }, effects: [{ ...depth, angle: 90, farColor: undefined }] } as Layer;
  const plain = await renderDocumentPng(doc([{ ...text, effects: [] } as Layer]), load);
  const deep = await renderDocumentPng(doc([text]), load);
  const { data: a, info } = await sharp(plain).raw().toBuffer({ resolveWithObject: true });
  const { data: b } = await sharp(deep).raw().toBuffer({ resolveWithObject: true });
  let below = 0;
  let changedLetters = 0;
  for (let i = 0; i < a.length; i += info.channels) {
    const isLetter = (a[i] ?? 0) > 250;
    if (isLetter && (b[i] ?? 0) < 250) changedLetters += 1;
    if (!isLetter && b[i] === 0x80 && b[i + 1] === 0x40 && b[i + 2] === 0) below += 1;
  }
  assert.equal(changedLetters, 0, 'the letters are drawn over their depth');
  assert.ok(below > 1000, `the depth shows under the letters (${below} px)`);
});

const rect = (id: string, x: number, y: number, width: number, height: number, fill: string, extra: Record<string, unknown> = {}): Layer =>
  ({ ...base, id, name: id, kind: 'shape', shape: 'rectangle', transform: { ...base.transform, x, y }, width, height, isFilled: true, fill, strokeColor: '#000000', strokeWidth: 0, ...extra }) as Layer;

test('docs/11: blend modes, clipping and fades are laid on with the shared maths', async () => {
  const ground = rect('ground', 0, 0, 1280, 720, '#C86432');
  const png = await renderDocumentPng(
    doc([
      // Multiply darkens, screen lightens the ground under them.
      rect('m', 0, 0, 100, 100, '#808080', { blendMode: 'multiply' }),
      rect('s', 200, 0, 100, 100, '#808080', { blendMode: 'screen' }),
      // A clipped square shows only inside the small base square under it.
      rect('clipped', 400, 0, 200, 200, '#00FF00', { isClipped: true }),
      rect('baseSquare', 450, 50, 50, 50, '#0000FF'),
      // A white bar fading out towards its bottom.
      rect('fade', 700, 0, 100, 400, '#FFFFFF', { fades: [{ kind: 'linear', x1: 0.5, y1: 0.5, x2: 0.5, y2: 1 }] }),
      ground,
    ]),
    async () => Buffer.alloc(0),
  );
  assert.deepEqual(await pixel(png, 50, 50), [100, 50, 25]);
  assert.deepEqual(await pixel(png, 250, 50), [228, 178, 153]);
  assert.deepEqual(await pixel(png, 470, 70), [0, 255, 0]);
  assert.deepEqual(await pixel(png, 420, 20), [200, 100, 50]);
  assert.deepEqual(await pixel(png, 750, 100), [255, 255, 255]);
  const lower = await pixel(png, 750, 330);
  assert.ok(lower[2] > 50 && lower[2] < 250, `fading part ${lower.join(',')}`);
  const bottom = await pixel(png, 750, 398);
  assert.ok(Math.abs(bottom[0] - 200) < 3 && Math.abs(bottom[2] - 50) < 3, `faded out ${bottom}`);
});

test('docs/11: gradient fills, coloured words, a soft eraser and the new adjustments', async () => {
  const gradient = rect('g', 0, 0, 200, 100, '#000000', { fillGradient: { from: '#000000', to: '#FFFFFF', angle: 0 } });
  const text: Layer = {
    ...base,
    id: 't',
    name: 't',
    kind: 'text',
    transform: { ...base.transform, x: 300, y: 20 },
    text: 'AAA BBB',
    fontFamily: 'Anton',
    fontSize: 120,
    fill: '#FFFFFF',
    styles: [{ start: 4, end: 7, fill: '#FF0000' }],
  };
  const erased = rect('e', 0, 300, 400, 100, '#FFFFFF', { cuts: [{ type: 'stroke', points: [0, 0.5, 1, 0.5], width: 0.8, softness: 1 }] });
  const png = await renderDocumentPng(doc([text, gradient, erased]), async () => Buffer.alloc(0));
  const left = await pixel(png, 10, 50);
  const right = await pixel(png, 190, 50);
  assert.ok(left[0] < 30 && right[0] > 225, `gradient ${left} → ${right}`);
  // Red letters on the right half of the text, white ones on the left.
  const { data, info } = await sharp(png).extract({ left: 300, top: 20, width: 600, height: 140 }).raw().toBuffer({ resolveWithObject: true });
  let red = 0;
  let white = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if ((data[i] ?? 0) > 200 && (data[i + 1] ?? 0) < 60) red += 1;
    if ((data[i] ?? 0) > 200 && (data[i + 1] ?? 0) > 200) white += 1;
  }
  assert.ok(red > 1000 && white > 1000, `red ${red}, white ${white}`);
  // The soft eraser clears the middle of the bar and leaves a soft edge.
  assert.deepEqual(await pixel(png, 200, 350), [0, 0, 0]);
  const edge = await pixel(png, 200, 315);
  assert.ok(edge[0] > 0 && edge[0] < 255, `soft edge ${edge}`);

  const half = rect('half', 640, 0, 640, 720, '#FFFFFF');
  const blurred = await renderDocumentPng(doc([{ ...base, id: 'a', name: 'a', kind: 'adjustment', brightness: 0, contrast: 0, saturation: 0, hue: 0, blur: 20, vignette: 80 } as Layer, half]), async () => Buffer.alloc(0));
  const atEdge = await pixel(blurred, 640, 360);
  assert.ok(atEdge[0] > 40 && atEdge[0] < 230, `blurred edge ${atEdge}`);
  const corner = await pixel(blurred, 1270, 10);
  const middle = await pixel(blurred, 1000, 360);
  assert.ok(corner[0] < middle[0], `vignette ${corner} vs ${middle}`);
});

test('docs/11: curves bend the levels under them as the shared table says, in their region only', async () => {
  const files = new Map<string, Buffer>([['grey', await solid(1280, 720, '#404040')]]);
  const curves = CURVE_PRESETS.find((p) => p.id === 'fade-blacks')?.curves;
  assert.ok(curves?.rgb);
  const layers = [
    { ...base, id: 'warm', name: 'Warm', kind: 'adjustment', brightness: 0, contrast: 0, saturation: 0, hue: 0, curves: { red: [{ x: 0, y: 0 }, { x: 64, y: 128 }, { x: 255, y: 255 }] }, region: { x: 640, y: 0, width: 640, height: 720 } },
    { ...base, id: 'fade', name: 'Fade', kind: 'adjustment', brightness: 0, contrast: 0, saturation: 0, hue: 0, curves },
    { ...base, id: 'bg', name: 'Background', kind: 'image', fileId: 'grey' },
  ] as Layer[];
  const png = await renderDocumentPng(doc(layers), mapLoader(files));
  const faded = Math.round(curveTable(curves.rgb)[0x40] as number);
  assert.deepEqual(await pixel(png, 100, 100), [faded, faded, faded], 'the master curve on every colour');
  const right = await pixel(png, 1000, 100);
  assert.ok(right[0] > faded + 20 && right[1] === faded && right[2] === faded, `the red curve only in its region ${right}`);
});

test('docs/11: words in their own size sit on one baseline, and the line is as tall as its largest words', async () => {
  const text = (styles: Array<{ start: number; end: number; fill?: string; size?: number }>): Layer => ({
    ...base,
    id: 't',
    name: 't',
    kind: 'text',
    transform: { ...base.transform, x: 100, y: 100 },
    text: 'SMALL BIG\nNEXT',
    fontFamily: 'Anton',
    fontSize: 80,
    fill: '#FFFFFF',
    styles,
  });
  /** Top and bottom rows, and the rightmost column, of the pixels that match in a band of rows. */
  const inkRows = async (png: Buffer, match: (r: number, g: number) => boolean, fromRow = 0, toRow = 720): Promise<{ top: number; bottom: number; right: number }> => {
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    let top = Infinity;
    let bottom = -Infinity;
    let last = -Infinity;
    const left = 0;
    const right = info.width;
    for (let y = fromRow; y < toRow; y += 1) {
      for (let x = left; x < right; x += 1) {
        const i = (y * info.width + x) * info.channels;
        if (match(data[i] ?? 0, data[i + 1] ?? 0)) {
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
          last = Math.max(last, x);
        }
      }
    }
    return { top, bottom, right: last };
  };
  const red = (r: number, g: number) => r > 200 && g < 60;
  const white = (r: number, g: number) => r > 200 && g > 200;
  const plain = await renderDocumentPng(doc([text([{ start: 6, end: 9, fill: '#FF0000' }])]), async () => Buffer.alloc(0));
  const sized = await renderDocumentPng(doc([text([{ start: 6, end: 9, fill: '#FF0000', size: 2 }])]), async () => Buffer.alloc(0));
  const smallPlain = await inkRows(plain, red);
  const big = await inkRows(sized, red);
  const small = await inkRows(sized, white, 0, big.bottom + 10);
  const smallHeight = smallPlain.bottom - smallPlain.top;
  assert.ok(Math.abs(big.bottom - big.top - 2 * smallHeight) < 6, `twice as tall: ${big.bottom - big.top} vs ${smallHeight}`);
  assert.ok(Math.abs(big.bottom - small.bottom) < 3, `one baseline: ${big.bottom} vs ${small.bottom}`);
  assert.ok(big.right > smallPlain.right + 50, 'the big word is wider');
  // The first line is twice as tall, so the next line moves down by one more line height of the layer's size.
  const nextPlain = await inkRows(plain, white, smallPlain.bottom + 10);
  const nextSized = await inkRows(sized, white, big.bottom + 10);
  const moved = nextSized.bottom - nextPlain.bottom;
  assert.ok(Math.abs(moved - 80 * 1.12) < 3, `the second line moved ${moved}`);
});
