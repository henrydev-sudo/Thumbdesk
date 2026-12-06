import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diacriticClashes } from './diacritics.js';

test('stacked capital marks need more room than the default line height', () => {
  const clashes = diacriticClashes({ text: 'TRẢ GIÙM\nRỒI BỊ ĐUỔI', fontSize: 100 });
  assert.deepEqual(clashes, [{ line: 2, neededLineHeight: 1.25 }]);
  assert.deepEqual(diacriticClashes({ text: 'TRẢ GIÙM\nRỒI BỊ ĐUỔI', fontSize: 100, lineHeight: 1.3 }), []);
});

test('plain lines, one line, and lower-case single tones do not warn at the default', () => {
  assert.deepEqual(diacriticClashes({ text: 'NO MARKS\nAT ALL', fontSize: 100 }), []);
  assert.deepEqual(diacriticClashes({ text: 'ẤN TƯỢNG', fontSize: 100, lineHeight: 0.8 }), []);
  assert.deepEqual(diacriticClashes({ text: 'tôi đi\nhọc về', fontSize: 100 }), []);
});

test('a dot below on the upper line and an outline add to what is needed', () => {
  assert.deepEqual(diacriticClashes({ text: 'BỊ\nẢ', fontSize: 100 }), [{ line: 2, neededLineHeight: 1.25 }]);
  assert.deepEqual(diacriticClashes({ text: 'BỊ\nẢ', fontSize: 100, lineHeight: 1.25 }), []);
  assert.deepEqual(diacriticClashes({ text: 'BỊ\nẢ', fontSize: 100, lineHeight: 1.25, strokeColor: '#000', strokeWidth: 8 }), [{ line: 2, neededLineHeight: 1.4 }]);
  assert.deepEqual(diacriticClashes({ text: 'A\nẢ', fontSize: 100, lineHeight: 1.02 }), [{ line: 2, neededLineHeight: 1.15 }]);
});

test('a text layer can be made italic and upright again; other layers cannot', async () => {
  const { applyPatch } = await import('../schemas/design-document.js');
  const base = { isVisible: true, isLocked: false, opacity: 1, transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, provenance: { origin: 'user' as const } };
  const doc = {
    width: 1280,
    height: 720,
    layers: [
      { ...base, id: 't', name: 'T', kind: 'text' as const, text: 'ẤN', fontFamily: 'Anton', fontSize: 100, fill: '#FFFFFF' },
      { ...base, id: 's', name: 'S', kind: 'shape' as const, shape: 'rectangle' as const, width: 10, height: 10, isFilled: true, fill: '#FFFFFF' },
    ],
  };
  const italic = applyPatch(doc, [{ op: 'updateLayer', layerId: 't', changes: { italic: true } }]);
  assert.equal((italic.layers[0] as { italic?: boolean }).italic, true);
  const upright = applyPatch(italic, [{ op: 'updateLayer', layerId: 't', changes: { italic: false } }]);
  assert.equal((upright.layers[0] as { italic?: boolean }).italic, false);
  assert.throws(() => applyPatch(doc, [{ op: 'updateLayer', layerId: 's', changes: { italic: true } }]), /does not apply/);
});
