import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustmentLayerSchema, layerChangesSchema, type AdjustmentLayer } from '../schemas/design-document.js';
import { adjustPixels, applyAdjustment } from './adjust.js';
import { CURVE_PRESETS, cleanCurves, curvesTables, curveTable, hasCurves, isIdentityCurve, lookupLevel } from './curves.js';

const adjustment = (extra: Partial<AdjustmentLayer>): AdjustmentLayer => ({
  id: 'adj',
  name: 'Curves',
  kind: 'adjustment',
  isVisible: true,
  isLocked: false,
  opacity: 1,
  transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
  provenance: { origin: 'user' },
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  ...extra,
});

test('the straight curve changes nothing', () => {
  const table = curveTable(undefined);
  for (let i = 0; i < 256; i += 1) assert.equal(table[i], i);
  assert.ok(isIdentityCurve([{ x: 0, y: 0 }, { x: 128, y: 128 }, { x: 255, y: 255 }]));
  assert.ok(!isIdentityCurve([{ x: 0, y: 0 }, { x: 128, y: 128 }]), 'levels after the last point stay flat at 128');
  assert.equal(hasCurves({ rgb: [{ x: 0, y: 0 }, { x: 255, y: 255 }] }), false);
  assert.equal(curvesTables({ rgb: [{ x: 0, y: 0 }, { x: 255, y: 255 }] }), null);
});

test('the curve goes through every point, is flat outside them and never overshoots', () => {
  const points = [{ x: 30, y: 10 }, { x: 64, y: 40 }, { x: 128, y: 200 }, { x: 140, y: 205 }, { x: 220, y: 240 }];
  const table = curveTable(points);
  for (const p of points) assert.ok(Math.abs((table[p.x] as number) - p.y) < 1e-4, `through ${p.x},${p.y}`);
  assert.equal(table[0], 10, 'flat before the first point');
  assert.equal(table[255], 240, 'flat after the last point');
  for (let i = 1; i < 256; i += 1) assert.ok((table[i] as number) >= (table[i - 1] as number) - 1e-4, `rising points make a rising curve (at ${i})`);
  // A peak stays at the point: no level goes above it.
  const peak = curveTable([{ x: 0, y: 0 }, { x: 128, y: 230 }, { x: 255, y: 20 }]);
  assert.ok(Math.max(...peak) <= 230 + 1e-4);
});

test('a colour curve acts first, then the master curve', () => {
  const tables = curvesTables({ red: [{ x: 0, y: 0 }, { x: 255, y: 128 }], rgb: [{ x: 0, y: 0 }, { x: 128, y: 255 }, { x: 255, y: 255 }] });
  assert.ok(tables);
  assert.ok(Math.abs(lookupLevel(tables[0], 255) - 255) < 1e-3, 'red 255 → 128 by its own curve, then 255 by the master');
  assert.ok(Math.abs(lookupLevel(tables[1], 64) - lookupLevel(curveTable([{ x: 0, y: 0 }, { x: 128, y: 255 }, { x: 255, y: 255 }]), 64)) < 1e-3, 'green has only the master');
  assert.equal(lookupLevel(tables[2], -20), 0, 'levels below 0 read the first entry');
});

test('the adjustment applies its curves to the pixels, and its opacity mixes them in', () => {
  const pixels = () => new Uint8ClampedArray([10, 128, 240, 255, 64, 64, 64, 128]);
  const curves = CURVE_PRESETS.find((p) => p.id === 'contrast-s')?.curves;
  assert.ok(curves);
  const data = pixels();
  adjustPixels(data, adjustment({ curves }));
  const table = curveTable(curves.rgb);
  assert.deepEqual([...data], [Math.round(table[10] as number), Math.round(table[128] as number), Math.round(table[240] as number), 255, Math.round(table[64] as number), Math.round(table[64] as number), Math.round(table[64] as number), 128]);
  const half = pixels();
  applyAdjustment(half, 2, 1, adjustment({ curves, opacity: 0.5 }), 1);
  assert.equal(half[4], Math.round(64 + ((table[64] as number) - 64) * 0.5));
  const untouched = pixels();
  applyAdjustment(untouched, 2, 1, adjustment({ curves: { rgb: [{ x: 0, y: 0 }, { x: 255, y: 255 }] } }), 1);
  assert.deepEqual([...untouched], [...pixels()], 'a straight curve leaves the bytes alone');
});

test('the schema keeps points in order and at most seven; null in a change removes the curves', () => {
  assert.ok(adjustmentLayerSchema.safeParse(adjustment({ curves: { rgb: [{ x: 0, y: 0 }, { x: 255, y: 255 }] } })).success);
  assert.ok(!adjustmentLayerSchema.safeParse(adjustment({ curves: { rgb: [{ x: 200, y: 0 }, { x: 100, y: 255 }] } })).success, 'out of order');
  assert.ok(!adjustmentLayerSchema.safeParse(adjustment({ curves: { rgb: [{ x: 0, y: 0 }, { x: 0, y: 255 }] } })).success, 'one input level twice');
  assert.ok(!adjustmentLayerSchema.safeParse(adjustment({ curves: { rgb: Array.from({ length: 8 }, (_, i) => ({ x: i * 30, y: i * 30 })) } })).success, 'too many points');
  assert.ok(layerChangesSchema.safeParse({ curves: null }).success);
  for (const preset of CURVE_PRESETS) assert.ok(adjustmentLayerSchema.safeParse(adjustment({ curves: preset.curves })).success, preset.label);
});

test('curves from a model are cleaned: sorted, kept on 0 to 255, straight channels dropped', () => {
  assert.deepEqual(cleanCurves({ rgb: [{ x: 300, y: 260 }, { x: -5, y: 20.4 }, { x: 128, y: 150 }], red: [{ x: 0, y: 0 }, { x: 255, y: 255 }], blue: null }), {
    rgb: [{ x: 0, y: 20 }, { x: 128, y: 150 }, { x: 255, y: 255 }],
  });
  assert.equal(cleanCurves({ rgb: [{ x: 10, y: 10 }] }), undefined);
  const many = cleanCurves({ rgb: Array.from({ length: 12 }, (_, i) => ({ x: i * 23, y: Math.min(255, i * 25) })) });
  assert.equal(many?.rgb?.length, 7);
  assert.equal(many?.rgb?.[0]?.x, 0);
  assert.equal(many?.rgb?.[6]?.x, 253);
});
