import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustPixels, regionPixels } from '../lib/adjust.js';
import { shapeGeometry } from '../lib/shapes.js';
import {
  applyPatch,
  clampRegion,
  designDocumentSchema,
  invertPatch,
  PatchError,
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

test('a shape and an area adjustment are added, changed and undone like any layer', () => {
  const before = doc();
  const arrow: Layer = {
    id: 's1', kind: 'shape', name: 'Shape · arrow', isVisible: true, isLocked: false, opacity: 1, transform: T, provenance: { origin: 'user' },
    shape: 'arrow', width: 300, height: 90, isFilled: true, fill: '#ff2d2d', strokeColor: '#000000', strokeWidth: 0,
  };
  const area: Layer = {
    id: 'a1', kind: 'adjustment', name: 'Adjustment · area', isVisible: true, isLocked: false, opacity: 1, transform: T, provenance: { origin: 'user' },
    brightness: 0, contrast: 0, saturation: 0, hue: 0, region: { x: 10, y: 20, width: 300, height: 200 },
  };
  const whole: Layer = { ...area, id: 'a2', name: 'Adjustment · light and color', region: undefined };
  const patch: DocumentPatch = [
    { op: 'addLayer', layer: arrow, index: 0 },
    { op: 'addLayer', layer: area, index: 0 },
    { op: 'addLayer', layer: whole, index: 0 },
    { op: 'updateLayer', layerId: 's1', changes: { width: 400, isFilled: false, strokeWidth: 8 } },
    { op: 'updateLayer', layerId: 'a1', changes: { brightness: 30, region: { x: 0, y: 0, width: 100, height: 100 } } },
    // A whole-canvas adjustment has no region yet; giving it one is undone by restoring the layer.
    { op: 'updateLayer', layerId: 'a2', changes: { region: { x: 0, y: 0, width: 50, height: 50 } } },
  ];
  const after = applyPatch(before, patch);
  assert.ok(designDocumentSchema.safeParse(after).success);
  assert.deepEqual(applyPatch(after, invertPatch(before, patch)), before);
  assert.throws(() => applyPatch(after, [{ op: 'updateLayer', layerId: 's1', changes: { region: { x: 0, y: 0, width: 5, height: 5 } } }]), 'a shape has no region');
  assert.throws(() => applyPatch(after, [{ op: 'updateLayer', layerId: 't1', changes: { width: 5 } }]), 'text has no width');
  assert.equal(designDocumentSchema.safeParse({ ...after, layers: [{ ...area, region: { x: 0, y: 0, width: 5000, height: 10 } }] }).success, false);
});

test('shape outlines stay inside the box, except an arrow that points at its right edge', () => {
  const frame = shapeGeometry({ shape: 'rectangle', width: 100, height: 40, strokeWidth: 10 });
  assert.deepEqual(frame.outline, { type: 'rect', x: 5, y: 5, width: 90, height: 30 });
  // An outline wider than the box allows is cut down so the drawing never turns inside out.
  assert.equal(shapeGeometry({ shape: 'ellipse', width: 20, height: 100, strokeWidth: 80 }).stroke, 10);
  const arrow = shapeGeometry({ shape: 'arrow', width: 300, height: 100, strokeWidth: 0 }).outline;
  assert.ok(arrow.type === 'polygon' && arrow.points.some(([x, y]) => x === 300 && y === 50), 'the tip is the middle of the right edge');
});

test('an area adjustment changes only the pixels of its area', () => {
  assert.deepEqual(regionPixels({ x: 10, y: 10, width: 20, height: 5 }, 0.5, 100, 100), { left: 5, top: 5, width: 10, height: 3 });
  assert.equal(regionPixels({ x: 90, y: 0, width: 20, height: 20 }, 1, 50, 50), null, 'off the image');
  assert.deepEqual(clampRegion({ x: -50, y: 700, width: 2000, height: 100 }), { x: 0, y: 700, width: 1280, height: 20 });
  // A 4 × 2 grey image; brighten the 2 × 1 rectangle at (1, 1).
  const data = new Uint8ClampedArray(4 * 2 * 4).fill(100);
  adjustPixels(data, { brightness: 50, contrast: 0, saturation: 0, hue: 0, opacity: 1 }, { left: 1, top: 1, width: 2, height: 1, imageWidth: 4 });
  const reds = Array.from({ length: 8 }, (_, i) => data[i * 4]);
  assert.deepEqual(reds, [100, 100, 100, 100, 100, 164, 164, 100]);
});

test('layers join a group, the group is renamed, and undo puts everything back', () => {
  const before = doc();
  const [first, second] = before.layers;
  assert.ok(first && second);
  const patch: DocumentPatch = [
    { op: 'addGroup', group: { id: 'g1', name: 'Title' } },
    { op: 'updateLayer', layerId: first.id, changes: { groupId: 'g1' } },
    { op: 'updateLayer', layerId: second.id, changes: { groupId: 'g1' } },
    { op: 'updateGroup', groupId: 'g1', name: 'Headline' },
  ];
  const after = applyPatch(before, patch);
  assert.deepEqual(after.groups, [{ id: 'g1', name: 'Headline' }]);
  assert.equal(after.layers[0]?.groupId, 'g1');
  assert.deepEqual(applyPatch(after, invertPatch(before, patch)), before);
  // Ungroup: leave the group, then remove it.
  const ungroup: DocumentPatch = [
    { op: 'updateLayer', layerId: first.id, changes: { groupId: null } },
    { op: 'updateLayer', layerId: second.id, changes: { groupId: null } },
    { op: 'removeGroup', groupId: 'g1' },
  ];
  const ungrouped = applyPatch(after, ungroup);
  assert.equal(ungrouped.groups, undefined);
  assert.equal('groupId' in (ungrouped.layers[0] ?? {}), false);
  assert.deepEqual(applyPatch(ungrouped, invertPatch(after, ungroup)), after);
});

test('a layer cannot be in a group that does not exist', () => {
  const d = doc();
  const id = d.layers[0]?.id ?? '';
  assert.throws(() => applyPatch(d, [{ op: 'updateLayer', layerId: id, changes: { groupId: 'nope' } }]), PatchError);
  const grouped = applyPatch(d, [{ op: 'addGroup', group: { id: 'g', name: 'G' } }, { op: 'updateLayer', layerId: id, changes: { groupId: 'g' } }]);
  assert.throws(() => applyPatch(grouped, [{ op: 'removeGroup', groupId: 'g' }]), PatchError);
});

test('a gradient fill is set and removed again, and undo brings it back', () => {
  const d = doc();
  const text = d.layers.find((l) => l.kind === 'text');
  assert.ok(text);
  const set = applyPatch(d, [{ op: 'updateLayer', layerId: text.id, changes: { fillGradient: { from: '#FFD23F', to: '#FF7A00', angle: 90 }, blendMode: 'screen', fades: [{ kind: 'linear', x1: 0.5, y1: 0.6, x2: 0.5, y2: 1 }] } }]);
  const removal: DocumentPatch = [{ op: 'updateLayer', layerId: text.id, changes: { fillGradient: null } }];
  const removed = applyPatch(set, removal);
  assert.equal('fillGradient' in (removed.layers.find((l) => l.id === text.id) ?? {}), false);
  assert.deepEqual(applyPatch(removed, invertPatch(set, removal)), set);
  const adjustment: Layer = { id: 'a1', kind: 'adjustment', name: 'Adjustment', isVisible: true, isLocked: false, opacity: 1, transform: T, provenance: { origin: 'user' }, brightness: 0, contrast: 0, saturation: 0, hue: 0 };
  const withAdjustment = applyPatch(d, [{ op: 'addLayer', layer: adjustment, index: 0 }]);
  assert.throws(() => applyPatch(withAdjustment, [{ op: 'updateLayer', layerId: 'a1', changes: { blendMode: 'screen' } }]), PatchError);
  assert.equal(applyPatch(withAdjustment, [{ op: 'updateLayer', layerId: 'a1', changes: { blur: 6, vignette: 40 } }]).layers[0]?.kind, 'adjustment');
});
