/**
 * The server renderer draws text in an organisation's uploaded font (docs/12 #3): the same
 * pixels as the same font bundled, after other text was already drawn in this process, and
 * the fallback font when the font cannot be loaded for this organisation.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import sharp from 'sharp';
import { orgFontRef, type DesignDocument, type Layer } from '@thumbdesk/shared';
import { configureFonts } from '../lib/render/fonts.js';
import { layerPicture, renderDocumentPng } from '../lib/render/render-document.js';

configureFonts();

const FONT_DIR = new URL('../../assets/fonts/render/', import.meta.url);
const bangers = readFileSync(new URL('bangers.ttf', FONT_DIR));
const fileId = '01900000-0000-7000-8000-00000000f0a1';
const ref = orgFontRef(fileId);

const base = { isVisible: true, isLocked: false, opacity: 1, transform: { x: 80, y: 200, scaleX: 1, scaleY: 1, rotation: 0 }, provenance: { origin: 'user' as const } };

function textDoc(fontFamily: string): DesignDocument {
  const layer = { ...base, id: 't', name: 'Text', kind: 'text', text: 'ĐỈNH CAO Ở ĐÂY', fontFamily, fontSize: 120, fill: '#FFFFFF', strokeColor: '#000000', strokeWidth: 6 };
  return { width: 1280, height: 720, layers: [layer as Layer] } as DesignDocument;
}

const ownFiles = async (id: string) => {
  if (id !== fileId) throw new Error('not found');
  return bangers;
};
const noFiles = async (): Promise<Buffer> => {
  throw new Error('not found');
};

async function meanDiff(a: Buffer, b: Buffer): Promise<number> {
  const [x, y] = await Promise.all([sharp(a).raw().toBuffer(), sharp(b).raw().toBuffer()]);
  let sum = 0;
  for (let i = 0; i < x.length; i += 1) sum += Math.abs((x[i] ?? 0) - (y[i] ?? 0));
  return sum / x.length;
}

test('an uploaded font draws like the same font bundled, even after other text was drawn', async () => {
  // Text drawn first, so the renderer's threads have read their font list already.
  await renderDocumentPng(textDoc('Inter'), noFiles);
  const bundled = await renderDocumentPng(textDoc('Bangers'), noFiles);
  const uploaded = await renderDocumentPng(textDoc(ref), ownFiles);
  const fallback = await renderDocumentPng(textDoc('Anton'), noFiles);
  assert.ok((await meanDiff(bundled, uploaded)) < 0.05, 'the uploaded copy draws the same letters in the same place');
  assert.ok((await meanDiff(fallback, uploaded)) > 1, 'and not the fallback font');
});

test('a font this organisation cannot load is drawn in the fallback font', async () => {
  const other = await renderDocumentPng(textDoc(orgFontRef('01900000-0000-7000-8000-00000000f0a2')), noFiles);
  const fallback = await renderDocumentPng(textDoc('Anton'), noFiles);
  assert.ok((await meanDiff(other, fallback)) < 0.05);
  // Even when the process already has the font from another organisation's render.
  const foreign = await renderDocumentPng(textDoc(ref), noFiles);
  assert.ok((await meanDiff(foreign, fallback)) < 0.05);
});

test('a merged text picture uses the uploaded font', async () => {
  const layer = textDoc(ref).layers[0];
  assert.ok(layer && layer.kind === 'text');
  const uploaded = await layerPicture(layer, ownFiles);
  const bundled = await layerPicture({ ...layer, fontFamily: 'Bangers' }, noFiles);
  assert.ok(uploaded && bundled);
  assert.equal(uploaded.x, bundled.x);
  assert.equal(uploaded.y, bundled.y);
  assert.ok((await meanDiff(uploaded.png, bundled.png)) < 0.05);
});
