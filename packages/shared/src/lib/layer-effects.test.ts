import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyLayerEffects, defaultEffect, effectsReach } from './layer-effects.js';
import { layerSchema, type LayerEffect } from '../schemas/design-document.js';

const W = 80;
const H = 60;

/** A raster with an opaque red square from (30,20) to (49,39), transparent elsewhere. */
function square(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 20; y < 40; y += 1) for (let x = 30; x < 50; x += 1) data.set([200, 40, 40, 255], (y * W + x) * 4);
  return data;
}
const px = (data: Uint8ClampedArray, x: number, y: number) => Array.from(data.slice((y * W + x) * 4, (y * W + x) * 4 + 4));

test('an outline paints its colour outside the edge, as wide as its size, and leaves the layer as it was', () => {
  const data = square();
  applyLayerEffects(data, W, H, [{ ...defaultEffect('stroke', 's'), size: 4 } as LayerEffect], 1);
  assert.deepEqual(px(data, 40, 30), [200, 40, 40, 255], 'inside unchanged');
  assert.deepEqual(px(data, 27, 30), [255, 255, 255, 255], '3 px outside: white outline');
  assert.deepEqual(px(data, 53, 30), [255, 255, 255, 255], '4 px outside on the right');
  assert.equal(px(data, 56, 30)[3], 0, 'beyond the outline stays empty');
});

test('a shadow falls in its direction and is softened, under the layer', () => {
  const data = square();
  applyLayerEffects(data, W, H, [{ ...defaultEffect('shadow', 'd'), opacity: 1, angle: 90, distance: 8, blur: 0 } as LayerEffect], 1);
  assert.deepEqual(px(data, 40, 45), [0, 0, 0, 255], 'below the square: shadow');
  assert.equal(px(data, 40, 15)[3], 0, 'above it: nothing');
  assert.deepEqual(px(data, 40, 30), [200, 40, 40, 255], 'the layer covers its shadow');
});

test('a glow fades with distance and a hidden effect draws nothing', () => {
  const data = square();
  applyLayerEffects(data, W, H, [{ ...defaultEffect('glow', 'g'), size: 12, opacity: 1 } as LayerEffect], 1);
  const near = px(data, 51, 30)[3] ?? 0;
  const far = px(data, 60, 30)[3] ?? 0;
  assert.ok(near > far && far > 0, `the glow fades: ${near} then ${far}`);

  const hidden = square();
  applyLayerEffects(hidden, W, H, [{ ...defaultEffect('glow', 'g'), isVisible: false } as LayerEffect], 1);
  assert.deepEqual(hidden, square());
});

test('rim light brightens the inside of the edge, not the middle and not outside', () => {
  const data = square();
  applyLayerEffects(data, W, H, [{ ...defaultEffect('rimLight', 'r'), color: '#FFFFFF', size: 6, opacity: 1 } as LayerEffect], 1);
  const edge = px(data, 30, 30);
  const middle = px(data, 40, 30);
  assert.ok((edge[1] ?? 0) > 100, `edge lit: ${edge.join(',')}`);
  assert.deepEqual(middle, [200, 40, 40, 255], 'the middle keeps its colour');
  assert.equal(px(data, 28, 30)[3], 0, 'no light outside the layer');
});

test('light and colour changes only this layer, keeping its shape', () => {
  const data = square();
  applyLayerEffects(data, W, H, [{ ...defaultEffect('light', 'l'), brightness: 30, contrast: 0 } as LayerEffect], 1);
  const p = px(data, 40, 30);
  assert.ok((p[0] ?? 0) > 200 && p[3] === 255, `brighter: ${p.join(',')}`);
  assert.equal(px(data, 10, 10)[3], 0, 'outside stays empty');
});

test('reach covers every effect, scaled to the output size', () => {
  const effects = [defaultEffect('stroke', 'a'), defaultEffect('shadow', 'b')];
  assert.ok(effectsReach(effects, 1.5) >= Math.ceil((10 + 16 * 1.5) * 1.5));
});

test('effects are part of a layer: validated, at most 8, with known kinds only', () => {
  const base = { id: 'l', name: 'Character', isVisible: true, isLocked: false, opacity: 1, transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, provenance: { origin: 'user' as const }, kind: 'image' as const, fileId: 'f' };
  assert.ok(layerSchema.safeParse({ ...base, effects: [defaultEffect('stroke', 'a')] }).success);
  assert.ok(!layerSchema.safeParse({ ...base, effects: [{ ...defaultEffect('stroke', 'a'), color: 'white' }] }).success, 'colours are #RRGGBB');
  assert.ok(!layerSchema.safeParse({ ...base, effects: Array.from({ length: 9 }, (_, i) => defaultEffect('glow', `g${i}`)) }).success);
  assert.ok(!layerSchema.safeParse({ ...base, effects: [{ id: 'x', kind: 'bevel', isVisible: true }] }).success);
});

test('the PSD plan keeps effects: Layer Style named in the note, light as adjustments clipped above the layer', async () => {
  const { buildPsdPlan } = await import('./psd-plan.js');
  const layer = {
    id: 'c', name: 'Character', isVisible: true, isLocked: false, opacity: 1, kind: 'image' as const, fileId: 'f',
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, provenance: { origin: 'user' as const },
    effects: [
      defaultEffect('stroke', 's'),
      { ...defaultEffect('light', 'l1'), brightness: 20, contrast: 0, saturation: 0, hue: 0 },
      { ...defaultEffect('light', 'l2'), isVisible: false, brightness: 0, contrast: 0, saturation: 30, hue: 0 },
    ] as LayerEffect[],
  };
  const plan = buildPsdPlan({
    document: { width: 1280, height: 720, layers: [layer] } as never,
    psdOptions: { keepTextEditable: true, keepMasks: true, embedOriginals: false } as never,
    rejectedOptions: [],
    sourceImages: [],
    names: { userNames: {} } as never,
    viewerUserId: 'u',
    decidedByName: 'Henry',
  });
  assert.deepEqual(plan.map((e) => e.render.type), ['clippedAdjustment', 'clippedAdjustment', 'layer'], 'lights on top of their layer, the later one higher');
  assert.equal(plan[0]?.render.type === 'clippedAdjustment' && plan[0].render.effectId, 'l2');
  assert.equal(plan[0]?.isHidden, true, 'a hidden light stays hidden in the PSD');
  assert.equal(plan[1]?.render.type === 'clippedAdjustment' && plan[1].render.adjustment, 'brightness/contrast');
  assert.match(plan[2]?.note ?? '', /Layer Style: viền/);
});
