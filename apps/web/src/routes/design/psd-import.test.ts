import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initializeCanvas, readPsd, writePsd, type Psd } from 'ag-psd';
import { designDocumentSchema, orgFontRef, type ImageLayer, type SourceImage, type TextLayer } from '@thumbdesk/shared';
import { nearestFont, piecesFromPsd, psdColor, psdPatch, zonesForPictures } from './psd-import';

// Node has no canvas; reading with useImageData only needs pixel buffers.
initializeCanvas(
  () => {
    throw new Error('no canvas in tests');
  },
  (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: 'srgb' }) as ImageData,
);

function solid(width: number, height: number, rgba: [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width, height, data };
}

/** A 1920×1080 PSD: a full background, a hidden group with a masked sticker, a title, and an adjustment. */
function samplePsd(): ArrayBuffer {
  const mask = solid(100, 100, [0, 0, 0, 255]);
  // Left half of the mask white: only the left half of the sticker stays.
  for (let y = 0; y < 100; y += 1) for (let x = 0; x < 50; x += 1) mask.data.set([255, 255, 255, 255], (y * 100 + x) * 4);
  const psd: Psd = {
    width: 1920,
    height: 1080,
    imageData: solid(1920, 1080, [10, 20, 30, 255]),
    children: [
      { name: 'Background', left: 0, top: 0, right: 1920, bottom: 1080, imageData: solid(1920, 1080, [10, 20, 30, 255]) },
      {
        name: 'Props',
        hidden: true,
        children: [{ name: 'Sticker', left: 200, top: 300, right: 300, bottom: 400, opacity: 0.5, imageData: solid(100, 100, [255, 0, 0, 255]), mask: { left: 200, top: 300, right: 300, bottom: 400, imageData: mask, defaultColor: 0 } }],
      },
      {
        name: 'Title',
        left: 100,
        top: 60,
        right: 900,
        bottom: 260,
        imageData: solid(800, 200, [0, 0, 0, 0]),
        text: {
          text: 'TRẢ GIÙM\rRỒI BỊ ĐUỔI',
          transform: [2, 0, 0, 2, 100, 200],
          style: { font: { name: 'Anton-Regular' }, fontSize: 60, fillColor: { r: 255, g: 210, b: 63 }, fauxItalic: true },
          paragraphStyle: { justification: 'center' },
        },
        effects: { stroke: [{ enabled: true, size: { units: 'Pixels', value: 6 }, color: { r: 0, g: 0, b: 0 } }] },
      },
    ],
  };
  return writePsd(psd, { noBackground: true });
}

test('a PSD becomes pictures and text, bottom first, with groups opened and masks applied', () => {
  const contents = piecesFromPsd(readPsd(samplePsd(), { useImageData: true, skipThumbnail: true }));
  assert.equal(contents.width, 1920);
  assert.deepEqual(contents.pieces.map((p) => `${p.kind}:${p.name}:${p.isVisible}`), ['image:Background:true', 'image:Sticker:false', 'text:Title:true']);
  const sticker = contents.pieces[1];
  assert.ok(sticker?.kind === 'image');
  assert.equal(sticker.opacity.toFixed(2), '0.50');
  assert.equal(sticker.pixels[3], 255, 'the left half stays');
  assert.equal(sticker.pixels[(10 * 100 + 80) * 4 + 3], 0, 'the mask hides the right half');
  const title = contents.pieces[2];
  assert.ok(title?.kind === 'text');
  assert.equal(title.text, 'TRẢ GIÙM\nRỒI BỊ ĐUỔI');
  assert.equal(title.fontSize, 120, 'the size includes the transform scale');
  assert.equal(title.fill, '#FFD23F');
  assert.equal(title.strokeColor, '#000000');
  assert.equal(title.align, 'center');
  assert.equal(title.isItalic, true);
});

test('a flattened PSD gives its one picture', () => {
  const flat = writePsd({ width: 64, height: 36, imageData: solid(64, 36, [1, 2, 3, 255]) });
  const contents = piecesFromPsd(readPsd(flat, { useImageData: true }));
  assert.deepEqual(contents.pieces.map((p) => p.name), ['Background']);
});

test('zones: the full bottom picture is the background, the rest go to Graphic, then other zones; no room is refused', () => {
  const layout = { width: 1920, height: 1080, pieces: [
    { kind: 'image' as const, name: 'bg', left: 0, top: 0, width: 1920, height: 1080, opacity: 1, isVisible: true },
    { kind: 'image' as const, name: 'a', left: 0, top: 0, width: 10, height: 10, opacity: 1, isVisible: true },
    { kind: 'image' as const, name: 'b', left: 0, top: 0, width: 10, height: 10, opacity: 1, isVisible: true },
  ] };
  assert.deepEqual(zonesForPictures(layout, { background: 1, graphic: 1, prop: 1, character: 0 }), ['background', 'graphic', 'prop']);
  assert.deepEqual(zonesForPictures(layout, { background: 0, graphic: 3, prop: 0, character: 0 }), ['graphic', 'graphic', 'graphic']);
  assert.equal(zonesForPictures(layout, { background: 1, graphic: 1, prop: 0, character: 0 }), null);
});

test('the patch fits the PSD in the canvas, keeps the order and makes valid layers', () => {
  const contents = piecesFromPsd(readPsd(samplePsd(), { useImageData: true, skipThumbnail: true }));
  const sources = ['bg', 'sticker'].map((n, i) => ({ id: `src-${i}`, fileId: `file-${n}` }) as SourceImage);
  const { ops: all, layerIds } = psdPatch(contents, sources);
  // The top-level folder "Props" becomes a group, made before its layers.
  const group = all[0];
  assert.ok(group?.op === 'addGroup' && group.group.name === 'Props');
  const ops = all.slice(1);
  assert.equal(ops.length, 3);
  // Each piece goes on top: the last op (the title) ends up first.
  const layers = ops.map((o) => (o.op === 'addLayer' ? o.layer : null)).reverse();
  assert.deepEqual(layers.map((l) => l?.name), ['Title', 'Sticker', 'Background']);
  assert.equal(layers[1]?.groupId, group.group.id);
  assert.deepEqual(layerIds, ops.map((o) => (o.op === 'addLayer' ? o.layer.id : '')));
  const background = layers[2] as ImageLayer;
  assert.equal(background.fileId, 'file-bg');
  assert.equal(background.transform.scaleX, 0.6667);
  assert.equal(background.provenance.origin, 'user_photo');
  const sticker = layers[1] as ImageLayer;
  assert.deepEqual([sticker.transform.x, sticker.transform.y, sticker.isVisible], [133.3, 200, false]);
  const title = layers[0] as TextLayer;
  assert.equal(title.fontFamily, 'Anton');
  assert.equal(title.fontSize, 80);
  assert.equal(title.italic, true);
  assert.equal(title.strokeWidth, 4);
  assert.equal(title.provenance.origin, 'user');
  assert.ok(designDocumentSchema.safeParse({ width: 1280, height: 720, layers, groups: [group.group] }).success);
});

test('colours and fonts', () => {
  assert.equal(psdColor({ fr: 1, fg: 0.5, fb: 0 }), '#FF8000');
  assert.equal(psdColor(undefined, '#000000'), '#000000');
  assert.equal(nearestFont('BebasNeue-Bold'), 'Anton');
  assert.equal(nearestFont('Courier New'), 'JetBrains Mono');
  assert.equal(nearestFont('SVN-Gilroy'), 'Inter');
  // The same font when ThumbDesk has it: bundled by PostScript or family name, or uploaded.
  assert.equal(nearestFont('Montserrat-Black'), 'Montserrat Black');
  assert.equal(nearestFont('Kanit Black'), 'Kanit Black');
  const uploaded = { ref: orgFontRef('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b'), family: 'SVN Gilroy', postscriptName: 'SVN-Gilroy' };
  assert.equal(nearestFont('SVN-Gilroy', [uploaded]), uploaded.ref);
});

test('style runs come in as word colours and sizes around the look most letters have', () => {
  const white = { r: 255, g: 255, b: 255 };
  const psd: Psd = {
    width: 1280,
    height: 720,
    children: [
      {
        name: 'Title',
        left: 0,
        top: 0,
        right: 600,
        bottom: 300,
        imageData: solid(600, 300, [0, 0, 0, 0]),
        text: {
          text: 'AB CD\rEFGH',
          transform: [1, 0, 0, 1, 10, 120],
          style: { font: { name: 'Anton-Regular' }, fontSize: 60, fillColor: white },
          styleRuns: [
            { length: 3, style: { fontSize: 60, fillColor: white } },
            { length: 3, style: { fontSize: 120, fillColor: { r: 255, g: 0, b: 0 } } },
            { length: 4, style: { fontSize: 60, fillColor: white } },
          ],
        },
      },
    ],
  };
  const contents = piecesFromPsd(readPsd(writePsd(psd, { noBackground: true }), { useImageData: true, skipThumbnail: true }));
  const title = contents.pieces[0];
  assert.ok(title?.kind === 'text');
  assert.equal(title.fontSize, 60, 'the size most letters have');
  assert.equal(title.fill, '#FFFFFF');
  assert.deepEqual(title.styles, [{ start: 3, end: 5, fill: '#FF0000', size: 2 }]);
  const layer = psdPatch(contents, []).ops.map((o) => (o.op === 'addLayer' ? o.layer : null))[0] as TextLayer;
  assert.deepEqual(layer.styles, [{ start: 3, end: 5, fill: '#FF0000', size: 2 }]);
});
