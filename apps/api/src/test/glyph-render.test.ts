/**
 * The server renderer draws icons, emoji and curved arrows (docs/12 #7, #14) where the shared
 * geometry puts them, in their colours. The browser renderer and the PSD were compared with
 * this renderer pixel by pixel in the browser checks; this test keeps the server side honest.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { bendCurvedArrow, curvedArrowBetween, designDocumentSchema, type DesignDocument, type ShapeLayer } from '@thumbdesk/shared';
import { configureFonts } from '../lib/render/fonts.js';
import { renderDocumentPng } from '../lib/render/render-document.js';

configureFonts();

const base = { isVisible: true, isLocked: false, opacity: 1, provenance: { origin: 'user' as const } };

/** Pixels in the box whose colour is within 40 of the given one on every channel. */
async function countNear(png: Buffer, box: { x: number; y: number; width: number; height: number }, rgb: [number, number, number]): Promise<number> {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      const i = (y * info.width + x) * info.channels;
      if (rgb.every((c, k) => Math.abs((data[i + k] ?? 0) - c) <= 40)) n++;
    }
  }
  return n;
}

test('icons, emoji and a bent hand-drawn arrow render in place and in colour', async () => {
  const icon: ShapeLayer = { ...base, id: 'icon', kind: 'shape', name: 'Icon · Fire', shape: 'icon', glyphId: 'fire', isFilled: false, width: 160, height: 160, fill: '#00000000', strokeColor: '#FF3B30', strokeWidth: 13, transform: { x: 100, y: 100, scaleX: 1, scaleY: 1, rotation: 0 } } as ShapeLayer;
  const emoji: ShapeLayer = { ...base, id: 'emoji', kind: 'shape', name: 'Emoji · Screaming face', shape: 'emoji', glyphId: '1f631', isFilled: true, width: 160, height: 160, fill: '#FFFFFF', strokeColor: '#000000', strokeWidth: 0, transform: { x: 500, y: 100, scaleX: 1, scaleY: 1, rotation: 0 } } as ShapeLayer;
  const straight = { ...base, id: 'arrow', kind: 'shape' as const, name: 'Shape · curved arrow', shape: 'curvedArrow' as const, isFilled: true, thickness: 24, isHandDrawn: true, fill: '#FFD400', strokeColor: '#000000', strokeWidth: 0, ...curvedArrowBetween({ x: 820, y: 600 }, { x: 1180, y: 380 }, 24, true) } as ShapeLayer;
  const arrow = { ...straight, ...bendCurvedArrow(straight, { x: 1100, y: 640 }) } as ShapeLayer;
  const doc = designDocumentSchema.parse({ width: 1280, height: 720, layers: [icon, emoji, arrow] }) as DesignDocument;
  const png = await renderDocumentPng(doc, async () => Buffer.alloc(0));

  assert.ok((await countNear(png, { x: 100, y: 100, width: 160, height: 160 }, [255, 59, 48])) > 1500, 'the fire icon is drawn in its line colour');
  assert.ok((await countNear(png, { x: 500, y: 100, width: 160, height: 160 }, [255, 204, 77])) > 3000, 'the emoji keeps its own yellow');
  assert.ok((await countNear(png, { x: 760, y: 340, width: 480, height: 360 }, [255, 212, 0])) > 4000, 'the arrow is filled yellow');
  // The bend pulls the arrow towards the handle: there is yellow near it, below the straight line.
  assert.ok((await countNear(png, { x: 1020, y: 560, width: 120, height: 100 }, [255, 212, 0])) > 200, 'the arrow bends through the handle side');
  assert.equal(await countNear(png, { x: 300, y: 400, width: 300, height: 200 }, [255, 212, 0]), 0, 'nothing is drawn elsewhere');
});
