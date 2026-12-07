import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPatch, designDocumentSchema, EMOJI_ELEMENTS, ICON_ELEMENTS, LABEL_PRESETS, type DesignDocument } from '@thumbdesk/shared';
import { buildElementLayer, labelPatch } from './element-layers';
import { buildShape } from './shape-presets';

const empty: DesignDocument = { width: 1280, height: 720, layers: [] };
const isValid = (doc: DesignDocument) => {
  const parsed = designDocumentSchema.safeParse(doc);
  return parsed.success ? true : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
};
// Words about 0.45 em wide per letter, one line tall.
const measure = (t: { text: string; fontSize: number }) => ({ width: t.text.length * t.fontSize * 0.45, height: t.fontSize * 1.2 });

test('every icon and emoji in the picker makes a valid layer in the middle of the canvas', () => {
  for (const g of [...ICON_ELEMENTS, ...EMOJI_ELEMENTS]) {
    const layer = buildElementLayer(g.kind, g.id, '#FF2D2D');
    assert.ok(layer, g.id);
    const doc = applyPatch(empty, [{ op: 'addLayer', layer, index: 0 }]);
    assert.equal(isValid(doc), true, g.id);
    assert.equal(layer.transform.x + layer.width / 2, 640);
    assert.equal(layer.transform.y + layer.height / 2, 360);
  }
  assert.equal(buildElementLayer('icon', 'no-such-icon', '#FFFFFF'), null);
  const icon = buildElementLayer('icon', 'fire', '#00FF00');
  assert.ok(icon?.shape === 'icon' && icon.strokeColor === '#00FF00' && icon.strokeWidth > 0 && icon.name === 'Icon · Fire');
});

test('a label is a named group of a box and its words, both valid ordinary layers', () => {
  for (const preset of LABEL_PRESETS) {
    const { patch, ids } = labelPatch(empty, preset, measure);
    const doc = applyPatch(empty, patch);
    assert.equal(isValid(doc), true, preset.id);
    assert.equal(doc.groups?.length, 1);
    assert.equal(doc.groups?.[0]?.name, `Label · ${preset.text}`);
    assert.deepEqual(doc.layers.map((l) => l.id), ids, 'the words sit above the box');
    const [words, box] = doc.layers;
    assert.ok(words?.kind === 'text' && words.text === preset.text && words.groupId === doc.groups?.[0]?.id);
    assert.ok(box?.kind === 'shape' && box.fill === preset.fill && box.groupId === words.groupId);
    assert.equal(box.shape, preset.box === 'tag' ? 'polygon' : 'rectangle');
    assert.equal(words.transform.rotation, box.transform.rotation);
    // The words fit inside the box.
    const size = measure(words);
    assert.ok(box.width > size.width && box.height > size.height, preset.id);
  }
});

test('the Curved arrow shape runs from the start of the drag to its end and keeps the hand-drawn choice', () => {
  const drag = { from: { x: 100, y: 500 }, to: { x: 700, y: 300 }, isConstrained: false };
  const arrow = buildShape('curved', '#FF0000', drag, 'a1', true);
  assert.ok(arrow?.shape === 'curvedArrow' && arrow.isHandDrawn === true && (arrow.thickness ?? 0) >= 10);
  assert.equal(isValid(applyPatch(empty, [{ op: 'addLayer', layer: arrow, index: 0 }])), true);
  const p = arrow.points ?? [];
  const at = (i: number) => [arrow.transform.x + (p[i] ?? 0) * arrow.width, arrow.transform.y + (p[i + 1] ?? 0) * arrow.height];
  assert.ok(at(0).every((v, i) => Math.abs(v - [100, 500][i]!) < 0.5));
  assert.ok(at(4).every((v, i) => Math.abs(v - [700, 300][i]!) < 0.5));
  assert.equal(buildShape('curved', '#FF0000', { ...drag, to: { x: 110, y: 505 } }, 'a2'), null, 'a short drag is a stray click');
});
