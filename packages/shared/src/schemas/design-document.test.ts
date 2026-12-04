import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyPatch,
  designDocumentSchema,
  invertPatch,
  stampProvenance,
  type DesignDocument,
  type DocumentPatch,
  type Layer,
} from './design-document.js';

const T = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 };

function doc(): DesignDocument {
  const text: Layer = {
    id: 't1', kind: 'text', name: 'Text · It runs', isVisible: true, isLocked: false, opacity: 1, transform: T,
    provenance: { origin: 'agent', agentId: 'idea' }, text: 'It runs', fontFamily: 'Anton', fontSize: 120, fill: '#fff',
  };
  const bg: Layer = {
    id: 'b1', kind: 'image', name: 'Background · barn', isVisible: true, isLocked: true, opacity: 1, transform: T,
    provenance: { origin: 'user_photo', sourceImageId: 's1' }, fileId: 'f1',
  };
  return { width: 1280, height: 720, layers: [text, bg] };
}

test('applyPatch then invertPatch restores the document', () => {
  const before = doc();
  const patch: DocumentPatch = [
    { op: 'updateLayer', layerId: 't1', changes: { fontSize: 160, strokeWidth: 8 } },
    { op: 'reorderLayer', layerId: 'b1', toIndex: 0 },
    { op: 'removeLayer', layerId: 't1' },
  ];
  const after = applyPatch(before, patch);
  assert.equal(after.layers.length, 1);
  const restored = applyPatch(after, invertPatch(before, patch));
  assert.deepEqual(restored, before);
  assert.ok(designDocumentSchema.safeParse(restored).success);
});

test('agent layers keep agent origin when the user edits them', () => {
  const before = doc();
  const patch: DocumentPatch = [{ op: 'updateLayer', layerId: 't1', changes: { text: 'Alive' } }];
  const stamped = stampProvenance(before, applyPatch(before, patch), patch, { type: 'user', userId: 'u1' }, new Map());
  const layer = stamped.layers[0];
  assert.equal(layer?.provenance.origin, 'agent');
  assert.deepEqual(layer?.provenance.editedBy, ['user']);
});

test('client-sent provenance on a new user layer is ignored', () => {
  const before = doc();
  const forged: Layer = {
    id: 'x', kind: 'text', name: 'Text · x', isVisible: true, isLocked: false, opacity: 1, transform: T,
    provenance: { origin: 'agent', agentId: 'text', approvedByUserId: 'someone' }, text: 'x', fontFamily: 'Anton', fontSize: 50, fill: '#fff',
  };
  const patch: DocumentPatch = [{ op: 'addLayer', layer: forged, index: 0 }];
  const stamped = stampProvenance(before, applyPatch(before, patch), patch, { type: 'user', userId: 'u1' }, new Map());
  assert.deepEqual(stamped.layers[0]?.provenance, { origin: 'user' });
});

test('a kept agent layer is labelled agent, approved by the user', () => {
  const before = doc();
  const layer: Layer = {
    id: 'adj', kind: 'adjustment', name: 'Adjustment · light and color', isVisible: true, isLocked: false, opacity: 1, transform: T,
    provenance: { origin: 'user' }, brightness: 10, contrast: 10, saturation: 0, hue: 0,
  };
  const patch: DocumentPatch = [{ op: 'addLayer', layer, index: 1 }];
  const stamped = stampProvenance(before, applyPatch(before, patch), patch, { type: 'agent', agentId: 'color', approvedByUserId: 'u1' }, new Map());
  assert.deepEqual(stamped.layers[1]?.provenance, { origin: 'agent', agentId: 'color', approvedByUserId: 'u1' });
});

test('updateLayer rejects fields that do not belong to the layer kind', () => {
  assert.throws(() => applyPatch(doc(), [{ op: 'updateLayer', layerId: 'b1', changes: { fontSize: 10 } }]));
});
