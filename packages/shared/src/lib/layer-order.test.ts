import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPatch, type DesignDocument, type Layer } from '../schemas/design-document.js';
import { moveToSlotPatch, stepPatch } from './layer-order.js';

function layer(id: string): Layer {
  return {
    id,
    kind: 'shape',
    name: id,
    isVisible: true,
    isLocked: false,
    opacity: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0 },
    provenance: { origin: 'user' },
    shape: 'rect',
    width: 10,
    height: 10,
    fill: '#ffffff',
  } as unknown as Layer;
}

const doc = { width: 1280, height: 720, layers: ['a', 'b', 'c', 'd', 'e'].map(layer) } as DesignDocument;
const order = (d: DesignDocument) => d.layers.map((l) => l.id).join('');
const run = (patch: ReturnType<typeof moveToSlotPatch>) => (patch ? order(applyPatch(doc, patch)) : null);

test('dragging one layer to a gap', () => {
  assert.equal(run(moveToSlotPatch(doc, ['d'], 1)), 'adbce');
  assert.equal(run(moveToSlotPatch(doc, ['a'], 5)), 'bcdea');
  assert.equal(run(moveToSlotPatch(doc, ['b'], 1)), null);
  assert.equal(run(moveToSlotPatch(doc, ['b'], 2)), null);
});

test('dragging a selection keeps its order and lands together', () => {
  assert.equal(run(moveToSlotPatch(doc, ['e', 'b'], 0)), 'beacd');
  assert.equal(run(moveToSlotPatch(doc, ['a', 'c'], 4)), 'bdace');
});

test('front, forward, backward, back', () => {
  assert.equal(run(stepPatch(doc, ['c'], 'front')), 'cabde');
  assert.equal(run(stepPatch(doc, ['c'], 'forward')), 'acbde');
  assert.equal(run(stepPatch(doc, ['c'], 'backward')), 'abdce');
  assert.equal(run(stepPatch(doc, ['c'], 'back')), 'abdec');
  assert.equal(run(stepPatch(doc, ['b', 'd'], 'forward')), 'bdace');
  assert.equal(run(stepPatch(doc, ['a'], 'forward')), null);
  assert.equal(run(stepPatch(doc, ['e'], 'backward')), null);
});
