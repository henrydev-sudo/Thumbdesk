import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPatch, type DesignDocument, type Layer } from '../schemas/design-document.js';
import { dropPatch, groupPatch, leaveGroupPatch, nextGroupName, selectionFor, ungroupPatch, withEmptyGroupsRemoved } from './layer-groups.js';

function layer(id: string, groupId?: string): Layer {
  return {
    id,
    kind: 'shape',
    name: id,
    isVisible: true,
    isLocked: false,
    opacity: 1,
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
    provenance: { origin: 'user' },
    shape: 'rect',
    width: 10,
    height: 10,
    fill: '#ffffff',
    strokeColor: '#000000',
    strokeWidth: 0,
    isFilled: true,
    ...(groupId ? { groupId } : {}),
  } as unknown as Layer;
}

const plain = { width: 1280, height: 720, layers: ['a', 'b', 'c', 'd', 'e'].map((id) => layer(id)) } as DesignDocument;
/** b, c in group g; e alone. */
const grouped = { ...plain, layers: [layer('a'), layer('b', 'g'), layer('c', 'g'), layer('d'), layer('e')], groups: [{ id: 'g', name: 'Group 1' }] } as DesignDocument;
const show = (d: DesignDocument) => d.layers.map((l) => (l.groupId ? `${l.id}${l.groupId}` : l.id)).join(' ');

test('grouping gathers the layers where the top one is', () => {
  const patch = groupPatch(plain, ['b', 'e'], { id: 'g', name: 'Group 1' });
  assert.ok(patch);
  const after = applyPatch(plain, patch);
  assert.equal(show(after), 'a bg eg c d');
  assert.deepEqual(after.groups, [{ id: 'g', name: 'Group 1' }]);
  assert.equal(groupPatch(plain, ['b']), null);
});

test('grouping layers from another group removes the emptied group', () => {
  const patch = groupPatch(grouped, ['b', 'c', 'e'], { id: 'h', name: 'Group 2' });
  assert.ok(patch);
  const after = applyPatch(grouped, patch);
  assert.equal(show(after), 'a bh ch eh d');
  assert.deepEqual(after.groups, [{ id: 'h', name: 'Group 2' }]);
});

test('ungroup keeps the order and removes the group', () => {
  const after = applyPatch(grouped, ungroupPatch(grouped, 'g'));
  assert.equal(show(after), 'a b c d e');
  assert.equal(after.groups, undefined);
});

test('leaving from the middle moves the layer below its group', () => {
  const three = { ...grouped, layers: [layer('a'), layer('b', 'g'), layer('c', 'g'), layer('d', 'g'), layer('e')] } as DesignDocument;
  const patch = leaveGroupPatch(three, ['b']);
  assert.ok(patch);
  assert.equal(show(applyPatch(three, patch)), 'a cg dg b e');
  assert.equal(leaveGroupPatch(three, ['a']), null);
});

test('dragging joins, keeps or leaves a group', () => {
  const into = dropPatch(grouped, ['e'], 2);
  assert.ok(into);
  assert.equal(show(applyPatch(grouped, into)), 'a bg eg cg d');
  // Just under its own group: stays in it.
  const edge = dropPatch(grouped, ['b'], 3);
  assert.ok(edge);
  assert.equal(show(applyPatch(grouped, edge)), 'a cg bg d e');
  // Far away from it: leaves it.
  const out = dropPatch(grouped, ['b'], 5);
  assert.ok(out);
  assert.equal(show(applyPatch(grouped, out)), 'a cg d e b');
});

test('a whole group moves as one and never lands inside another', () => {
  const two = { ...grouped, layers: [layer('a', 'h'), layer('b', 'h'), layer('c', 'g'), layer('d', 'g'), layer('e')], groups: [{ id: 'g', name: 'G' }, { id: 'h', name: 'H' }] } as DesignDocument;
  const patch = dropPatch(two, ['c', 'd'], 1);
  assert.ok(patch);
  assert.equal(show(applyPatch(two, patch)), 'cg dg ah bh e');
});

test('removing the last layer of a group removes the group', () => {
  const one = { ...grouped, layers: [layer('a'), layer('b', 'g')] } as DesignDocument;
  const patch = withEmptyGroupsRemoved(one, [{ op: 'removeLayer', layerId: 'b' }]);
  assert.equal(applyPatch(one, patch).groups, undefined);
});

test('a click on the canvas picks the whole group; names count up', () => {
  assert.deepEqual(selectionFor(grouped, grouped.layers[2] as Layer), ['b', 'c']);
  assert.deepEqual(selectionFor(grouped, grouped.layers[0] as Layer), ['a']);
  assert.equal(nextGroupName(grouped), 'Group 2');
});
