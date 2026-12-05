/**
 * The server-side renderer the vision agents look through: size, text drawn with the
 * bundled fonts (Vietnamese marks included), masks and adjustment layers applied.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import type { DesignDocument, Layer } from '@thumbdesk/shared';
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
