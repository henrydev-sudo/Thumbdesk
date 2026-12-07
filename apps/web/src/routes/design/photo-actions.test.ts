import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPatch, designDocumentSchema, stampProvenance, type DesignDocument, type ImageLayer, type TextLayer } from '@thumbdesk/shared';
import { magnifyPatch, splitLabels, splitPatch } from './photo-actions';

const base = { isVisible: true, isLocked: false, opacity: 1 };
const photo = (id: string, x: number): ImageLayer => ({
  ...base,
  id,
  kind: 'image',
  name: `Character · ${id}`,
  fileId: `file-${id}`,
  transform: { x, y: 60, scaleX: 0.5, scaleY: 0.5, rotation: 0 },
  provenance: { origin: 'user_photo', sourceImageId: `src-${id}` },
});
const title: TextLayer = { ...base, id: 'title', kind: 'text', name: 'Text · It runs', text: 'It runs', fontFamily: 'Anton', fontSize: 120, fill: '#FFD23F', transform: { x: 40, y: 40, scaleX: 1, scaleY: 1, rotation: 0 }, provenance: { origin: 'agent', agentId: 'idea' } };
const doc: DesignDocument = { width: 1280, height: 720, layers: [title, photo('b', 600), photo('a', 100)] };
const isValid = (d: DesignDocument) => designDocumentSchema.safeParse(d).success;

test('Magnify this area makes one named group: arrow, area ring, the photo twice as big clipped into a ringed circle', () => {
  const source = doc.layers[2] as ImageLayer;
  const area = { x: 200, y: 200, width: 100, height: 80 };
  const { patch, ids } = magnifyPatch(doc, source, area, 'red');
  const after = applyPatch(doc, patch);
  assert.ok(isValid(after));
  assert.equal(after.groups?.length, 1);
  assert.equal(after.groups?.[0]?.name, 'Magnify · a');
  const members = after.layers.filter((l) => l.groupId === after.groups?.[0]?.id);
  assert.deepEqual(members.map((l) => l.id), ids);
  assert.deepEqual(members.map((l) => l.name), ['Shape · magnifier arrow', 'Shape · magnified area', 'Character · a · magnified', 'Shape · magnifier']);
  const [arrow, ring, copy, circle] = members;
  assert.ok(arrow?.kind === 'shape' && arrow.shape === 'arrow' && arrow.fill === '#FF2D2D');
  assert.ok(ring?.kind === 'shape' && ring.shape === 'ellipse' && !ring.isFilled);
  assert.ok(circle?.kind === 'shape' && circle.shape === 'ellipse' && circle.width === 200, 'the circle is twice the area');
  assert.ok(circle.effects?.some((e) => e.kind === 'stroke' && e.color === '#FF2D2D'), 'a red ring');
  assert.ok(copy?.kind === 'image' && copy.isClipped === true && copy.fileId === source.fileId);
  assert.equal(copy.transform.scaleX, source.transform.scaleX * 2);
  // The area's centre shows at the circle's centre.
  const centre = { x: 250, y: 240 };
  const local = { x: (centre.x - source.transform.x) / source.transform.scaleX, y: (centre.y - source.transform.y) / source.transform.scaleY };
  const shownAt = { x: copy.transform.x + local.x * copy.transform.scaleX, y: copy.transform.y + local.y * copy.transform.scaleY };
  assert.ok(Math.abs(shownAt.x - (circle.transform.x + 100)) < 0.2 && Math.abs(shownAt.y - (circle.transform.y + 100)) < 0.2);
  assert.ok(circle.transform.x > area.x + area.width, 'beside the area, on the side with more room');
  // The photo itself is untouched, and the copy keeps the photo's provenance.
  assert.deepEqual(after.layers.find((l) => l.id === source.id), { ...source });
  const stamped = stampProvenance(doc, after, patch, { type: 'user', userId: 'u1' }, new Map([[source.fileId, 'src-a']]));
  assert.deepEqual(stamped.layers.find((l) => l.id === copy.id)?.provenance, { origin: 'user_photo', sourceImageId: 'src-a', editedBy: ['user'], copyOf: source.id });
  assert.deepEqual(stamped.layers.find((l) => l.id === circle.id)?.provenance, { origin: 'user' });
});

test('Before / after split puts the two photos side by side, clipped, with a divider and two labels, in one group', () => {
  const [left, right] = [doc.layers[2] as ImageLayer, doc.layers[1] as ImageLayer];
  const { patch, ids } = splitPatch(doc, left, right, ['TRƯỚC', 'SAU'], () => ({ width: 1000, height: 1000 }));
  const after = applyPatch(doc, patch);
  assert.ok(isValid(after));
  assert.equal(after.groups?.[0]?.name, 'Before / after');
  assert.deepEqual(after.layers.map((l) => l.id), ['title', ...ids], 'the title stays on top');
  const byId = new Map(after.layers.map((l) => [l.id, l]));
  const l = byId.get(left.id);
  const r = byId.get(right.id);
  assert.ok(l?.kind === 'image' && r?.kind === 'image' && l.isClipped && r.isClipped);
  // A square photo covers its 640 × 720 half: 720 tall, centred.
  assert.deepEqual(l.transform, { x: -40, y: 0, scaleX: 0.72, scaleY: 0.72, rotation: 0 });
  assert.deepEqual(r.transform, { x: 600, y: 0, scaleX: 0.72, scaleY: 0.72, rotation: 0 });
  const texts = after.layers.filter((x): x is TextLayer => x.kind === 'text' && x.groupId !== undefined);
  assert.deepEqual(texts.map((t) => t.text).sort(), ['SAU', 'TRƯỚC']);
  // Each photo is clipped to the slot right under it.
  for (const p of [l, r]) {
    const below = after.layers[after.layers.findIndex((x) => x.id === p.id) + 1];
    assert.ok(below?.kind === 'shape' && below.name.endsWith('slot'));
  }
});

test('split labels follow the video language and the channel letter case', () => {
  assert.deepEqual(splitLabels('Xe cũ bỏ hoang 20 năm', 'upper'), ['TRƯỚC', 'SAU']);
  assert.deepEqual(splitLabels('Barn find after 20 years', 'upper'), ['BEFORE', 'AFTER']);
  assert.deepEqual(splitLabels('Barn find after 20 years', 'as_typed'), ['Before', 'After']);
  assert.deepEqual(splitLabels('Xe cũ', 'as_typed'), ['Trước', 'Sau']);
});
