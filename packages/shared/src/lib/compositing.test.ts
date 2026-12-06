import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Layer } from '../schemas/design-document.js';
import { applyAdjustment } from './adjust.js';
import { applyFades, blendColor, clipBases, compositeSheet, FADE_PRESETS, fadePreset, fadePresetOf, fadeShare, gradientLine } from './compositing.js';
import { cutStrokePasses } from './marks.js';

const px = (...rgba: number[]) => new Uint8ClampedArray(rgba);

test('multiply darkens, screen lightens, normal covers', () => {
  const sheet = { left: 0, top: 0, width: 1, height: 1, data: px(128, 128, 128, 255) };
  const multiply = px(200, 100, 50, 255);
  compositeSheet(multiply, 1, 1, sheet, { blendMode: 'multiply', opacity: 1 });
  assert.deepEqual([...multiply], [100, 50, 25, 255]);
  const screen = px(200, 100, 50, 255);
  compositeSheet(screen, 1, 1, sheet, { blendMode: 'screen', opacity: 1 });
  assert.deepEqual([...screen], [228, 178, 153, 255]);
  const normal = px(200, 100, 50, 255);
  compositeSheet(normal, 1, 1, sheet, { blendMode: 'normal', opacity: 0.5 });
  assert.deepEqual([...normal], [164, 114, 89, 255]);
});

test('a clipped layer shows only where its base has pixels', () => {
  const dst = px(0, 0, 0, 255, 0, 0, 0, 255);
  const sheet = { left: 0, top: 0, width: 2, height: 1, data: px(255, 0, 0, 255, 255, 0, 0, 255) };
  const clip = { left: 0, top: 0, width: 2, height: 1, data: px(0, 0, 0, 255, 0, 0, 0, 0) };
  compositeSheet(dst, 2, 1, sheet, { blendMode: 'normal', opacity: 1, clip });
  assert.deepEqual([...dst], [255, 0, 0, 255, 0, 0, 0, 255]);
});

test('luminosity keeps the colour under it and takes the light of the layer', () => {
  const [r, g, b] = blendColor('luminosity', [1, 0, 0], [0.5, 0.5, 0.5]);
  assert.ok(r > g && r > b);
  assert.ok(Math.abs(0.3 * r + 0.59 * g + 0.11 * b - 0.5) < 1e-6);
});

test('clipping finds the nearest unclipped layer below and skips adjustments', () => {
  const base = { kind: 'image' } as Layer;
  const clipped = { kind: 'text', isClipped: true } as Layer;
  const adjustment = { kind: 'adjustment' } as Layer;
  assert.deepEqual(clipBases([clipped, clipped, base]), [2, 2, null]);
  assert.deepEqual(clipBases([clipped, adjustment, base]), [null, null, null]);
});

test('a bottom fade keeps the top and clears the bottom edge', () => {
  const fade = fadePreset('bottom', 0.4);
  assert.equal(fadeShare([fade], 0.5, 0.2), 1);
  assert.equal(fadeShare([fade], 0.5, 1), 0);
  const middle = fadeShare([fade], 0.5, 0.8);
  assert.ok(middle > 0 && middle < 1);
  const oval = fadePreset('oval', 0.5);
  assert.equal(fadeShare([oval], 0.5, 0.5), 1);
  assert.equal(fadeShare([oval], 0, 0), 0);
});

test('fades follow the layer transform', () => {
  const sheet = { left: 0, top: 0, width: 1, height: 4, data: new Uint8ClampedArray(16).fill(255) };
  applyFades(sheet, [fadePreset('bottom', 0.5)], { x: 0, y: 0, scaleX: 2, scaleY: 2, rotation: 0 }, { width: 1, height: 2 }, 1);
  const alphas = [3, 7, 11, 15].map((i) => sheet.data[i]);
  assert.equal(alphas[0], 255);
  assert.ok((alphas[3] ?? 255) < (alphas[2] ?? 0));
});

test('a gradient line covers the box through its centre', () => {
  const line = gradientLine({ from: '#000000', to: '#FFFFFF', angle: 90 }, 100, 40);
  assert.deepEqual(Object.values(line).map((v) => Math.round(v * 1000) / 1000 + 0), [50, 0, 50, 40]);
});

test('a soft eraser line clears the middle and fades towards its edge', () => {
  assert.deepEqual(cutStrokePasses(10), [{ width: 10, alpha: 1 }]);
  const passes = cutStrokePasses(12, 1);
  let left = 1;
  for (const p of passes) left *= 1 - p.alpha;
  assert.equal(left, 0);
  assert.ok(passes.every((p, i) => i === 0 || p.width < (passes[i - 1]?.width ?? 0)));
  // The outer ring hides one sixth.
  assert.ok(Math.abs((passes[0]?.alpha ?? 0) - 1 / 6) < 1e-9);
});

const adjustmentLayer = (fields: Record<string, number>) =>
  ({ id: 'a', kind: 'adjustment', name: 'A', isVisible: true, isLocked: false, opacity: 1, transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, provenance: { origin: 'user' }, brightness: 0, contrast: 0, saturation: 0, hue: 0, ...fields }) as Extract<Layer, { kind: 'adjustment' }>;

test('blur softens a hard edge and vignette darkens the corners', () => {
  const w = 20;
  const h = 4;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    const v = i % w < w / 2 ? 0 : 255;
    data.set([v, v, v, 255], i * 4);
  }
  applyAdjustment(data, w, h, adjustmentLayer({ blur: 4 }), 1);
  const edge = data[(w / 2) * 4] ?? 0;
  assert.ok(edge > 20 && edge < 235, `edge ${edge}`);
  const flat = new Uint8ClampedArray(8 * 8 * 4).fill(200);
  applyAdjustment(flat, 8, 8, adjustmentLayer({ vignette: 100 }), 1);
  assert.ok((flat[0] ?? 0) < (flat[(4 * 8 + 4) * 4] ?? 0));
});

test('exposure and warmth change colours, zero changes nothing', () => {
  const data = px(100, 100, 100, 255);
  applyAdjustment(data, 1, 1, adjustmentLayer({ exposure: 50 }), 1);
  assert.deepEqual([...data], [200, 200, 200, 255]);
  const warm = px(100, 100, 100, 255);
  applyAdjustment(warm, 1, 1, adjustmentLayer({ temperature: 50 }), 1);
  assert.ok((warm[0] ?? 0) > (warm[2] ?? 0));
  const same = px(100, 100, 100, 255);
  applyAdjustment(same, 1, 1, adjustmentLayer({}), 1);
  assert.deepEqual([...same], [100, 100, 100, 255]);
});

test('fadePresetOf reads back every preset', () => {
  for (const preset of FADE_PRESETS) {
    assert.deepEqual(fadePresetOf(fadePreset(preset, 0.4)), { preset, size: 0.4 });
  }
  assert.equal(fadePresetOf({ kind: 'linear', x1: 0.2, y1: 0.1, x2: 0.9, y2: 0.8 }), null);
});
