import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPatch, designDocumentSchema, type Layer, type ShapeLayer } from '../schemas/design-document.js';
import { bendCurvedArrow, curvedArrowBetween, curvedArrowHandle } from './curved-arrow.js';
import { EMOJI_ELEMENTS, ICON_ELEMENTS, LABEL_PRESETS, searchElements } from './elements.js';
import { shapeGeometry } from './shapes.js';

const base = { name: 'x', isVisible: true, isLocked: false, opacity: 1, provenance: { origin: 'user' as const }, transform: { x: 10, y: 20, scaleX: 1, scaleY: 1, rotation: 0 } };
const shape = (extra: Partial<ShapeLayer>): ShapeLayer => ({ ...base, id: 's1', kind: 'shape', shape: 'icon', width: 120, height: 120, isFilled: false, fill: '#FFFFFF', strokeColor: '#FFFFFF', strokeWidth: 10, ...extra });
const isValid = (layers: Layer[]) => designDocumentSchema.safeParse({ width: 1280, height: 720, layers }).success;

test('there are about 30 icons and 40 emoji, each with English and Vietnamese names', () => {
  assert.ok(ICON_ELEMENTS.length >= 30, `${ICON_ELEMENTS.length} icons`);
  assert.ok(EMOJI_ELEMENTS.length >= 40, `${EMOJI_ELEMENTS.length} emoji`);
  for (const g of [...ICON_ELEMENTS, ...EMOJI_ELEMENTS]) assert.ok(g.label && g.vi, g.id);
  assert.equal(LABEL_PRESETS.length, 6);
});

test('an icon or emoji layer is valid only with a known glyph, and draws from it', () => {
  assert.ok(isValid([shape({ glyphId: 'fire' })]));
  assert.ok(!isValid([shape({ glyphId: 'no-such-icon' })]));
  assert.ok(!isValid([shape({})]), 'an icon needs its glyph');
  assert.ok(isValid([shape({ shape: 'emoji', glyphId: '1f525' })]));
  assert.ok(!isValid([shape({ shape: 'emoji', glyphId: 'fire' })]), 'an icon id is not an emoji');
  const icon = shapeGeometry(shape({ glyphId: 'check', width: 240, height: 120 }));
  // The 24-unit icon fills the 120 square in the middle of the 240 × 120 box.
  assert.deepEqual(icon.outline, { type: 'path', d: 'M160 30L105 85L80 60' });
  const emoji = shapeGeometry(shape({ shape: 'emoji', glyphId: '1f525' }));
  assert.ok(emoji.outline.type === 'parts' && emoji.outline.parts.length > 1 && emoji.stroke === 0);
});

test('elements are found by English or Vietnamese words, with or without accents', () => {
  assert.equal(searchElements(ICON_ELEMENTS, 'fire')[0]?.id, 'fire');
  assert.equal(searchElements(ICON_ELEMENTS, 'lửa')[0]?.id, 'fire');
  assert.equal(searchElements(ICON_ELEMENTS, 'lua')[0]?.id, 'fire');
  assert.ok(searchElements(EMOJI_ELEMENTS, 'tiền').some((g) => g.id === '1f4b0'));
  assert.equal(searchElements(ICON_ELEMENTS, '').length, ICON_ELEMENTS.length);
});

test('a curved arrow needs three points and a thickness, and bends without moving its ends', () => {
  const made = curvedArrowBetween({ x: 100, y: 500 }, { x: 600, y: 300 }, 16, false);
  const arrow = shape({ shape: 'curvedArrow', glyphId: undefined, isFilled: true, strokeWidth: 0, thickness: 16, ...made });
  assert.ok(isValid([arrow]));
  assert.ok(!isValid([{ ...arrow, points: [0, 0, 1, 1] }]));
  assert.ok(!isValid([{ ...arrow, thickness: undefined }]));
  const ends = (l: ShapeLayer) => {
    const p = l.points ?? [];
    return [
      [l.transform.x + (p[0] ?? 0) * l.width, l.transform.y + (p[1] ?? 0) * l.height],
      [l.transform.x + (p[4] ?? 0) * l.width, l.transform.y + (p[5] ?? 0) * l.height],
    ];
  };
  const close = (a: number[][], b: number[][]) => a.every((p, i) => p.every((v, j) => Math.abs(v - (b[i]?.[j] ?? 0)) < 0.2));
  assert.ok(close(ends(arrow), [[100, 500], [600, 300]]));
  const bent = { ...arrow, ...bendCurvedArrow(arrow, { x: 420, y: 520 }) };
  assert.ok(isValid([bent]));
  assert.ok(close(ends(bent), [[100, 500], [600, 300]]), 'the ends stay put');
  const handle = curvedArrowHandle(bent);
  assert.ok(Math.abs(handle.x - 420) < 0.2 && Math.abs(handle.y - 520) < 0.2, 'the middle follows the handle');
  // A patch may change the thickness and the hand-drawn look.
  const doc = applyPatch({ width: 1280, height: 720, layers: [bent] }, [{ op: 'updateLayer', layerId: 's1', changes: { thickness: 30, isHandDrawn: true } }]);
  const changed = doc.layers[0];
  assert.ok(changed?.kind === 'shape' && changed.thickness === 30 && changed.isHandDrawn === true);
});
