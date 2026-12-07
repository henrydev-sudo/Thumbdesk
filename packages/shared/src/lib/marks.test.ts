import assert from 'node:assert/strict';
import { test } from 'node:test';
import { designDocumentSchema, isLayerCopy, stampProvenance, applyPatch, type DesignDocument, type DocumentPatch, type Layer } from '../schemas/design-document.js';
import { alignGroupShift } from './layer-geometry.js';
import { cutScale, penLine, type PenAnchor, localPerCanvasUnit, normalizePaint, outlineToPolygon, pointsPath, pointsToCut, pointsToLocal, simplifyPoints, toLocal, widthToCut } from './marks.js';
import { shapeGeometry } from './shapes.js';

const T = (x: number, y: number, scaleX = 1, scaleY = 1, rotation = 0) => ({ x, y, scaleX, scaleY, rotation });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.11, `${a} is not ${b}`);
const base = { isVisible: true, isLocked: false, opacity: 1 };

test('a canvas point lands in the layer\'s own units for scaled, turned and mirrored layers', () => {
  assert.deepEqual(toLocal(T(100, 50, 2, 2), { x: 300, y: 150 }), { x: 100, y: 50 });
  // Mirrored: the layer is anchored at its right edge and its own x grows to the left.
  assert.deepEqual(toLocal(T(500, 0, -0.5, 0.5), { x: 400, y: 100 }), { x: 200, y: 200 });
  // Turned 90°: the layer's x runs down the canvas.
  const turned = toLocal(T(100, 100, 1, 1, 90), { x: 100, y: 180 });
  near(turned.x, 80);
  near(turned.y, 0);
  assert.deepEqual(pointsToLocal(T(10, 10, 2, 2), [10, 10, 30, 50]), [0, 0, 10, 20]);
  near(localPerCanvasUnit(T(0, 0, -0.5, 0.5)), 2);
});

test('simplifying keeps the shape, fits the limit and turns a click into a dot', () => {
  const straight: number[] = [];
  for (let x = 0; x <= 100; x += 1) straight.push(x, 0);
  assert.deepEqual(simplifyPoints(straight, 0.8), [0, 0, 100, 0]);
  const corner = simplifyPoints([0, 0, 50, 0, 100, 0, 100, 50, 100, 100], 0.8);
  assert.deepEqual(corner, [0, 0, 100, 0, 100, 100]);
  const wave: number[] = [];
  for (let x = 0; x < 2000; x += 1) wave.push(x, Math.sin(x / 3) * 40);
  const fitted = simplifyPoints(wave, 0.8, 50);
  assert.ok(fitted.length / 2 <= 50 && fitted.length >= 4);
  assert.deepEqual(simplifyPoints([5, 5], 0.8), [5, 5, 5.1, 5]);
});

test('a brush drawing is boxed around its painted lines without moving on the canvas', () => {
  const strokes = [
    { points: [120, 80, 220, 80], width: 20, color: '#f00', isEraser: false },
    { points: [0, 0, 500, 500], width: 40, color: '#000', isEraser: true },
  ];
  const n = normalizePaint(T(0, 0), strokes);
  assert.deepEqual(n.transform, T(110, 70));
  assert.equal(n.width, 120);
  assert.equal(n.height, 20);
  assert.deepEqual(n.strokes[0]?.points, [10, 10, 110, 10]);
  assert.deepEqual(n.strokes[1]?.points, [-110, -70, 390, 430], 'eraser lines move along but do not grow the box');
  // In a scaled layer the same shift is scaled on the canvas.
  const scaled = normalizePaint(T(100, 100, 2, 2), [{ points: [10, 10, 20, 10], width: 4, color: '#f00', isEraser: false }]);
  assert.deepEqual(scaled.transform, T(116, 116, 2, 2));
  // Normalising again changes nothing.
  assert.deepEqual(normalizePaint(n.transform, n.strokes).transform, n.transform);
});

test('an outline becomes a polygon shape that resizes with its box', () => {
  const p = outlineToPolygon([100, 200, 300, 200, 200, 400]);
  assert.deepEqual({ x: p.x, y: p.y, width: p.width, height: p.height }, { x: 100, y: 200, width: 200, height: 200 });
  assert.deepEqual(p.points, [0, 0, 1, 0, 0.5, 1]);
  const geometry = shapeGeometry({ shape: 'polygon', width: 400, height: 100, strokeWidth: 0, points: p.points });
  assert.deepEqual(geometry.outline, { type: 'polygon', points: [[0, 0], [400, 0], [200, 100]] });
  assert.equal(pointsPath([0, 0, 10, 5.555], true), 'M0 0L10 5.555Z');
});

test('several layers align as one block', () => {
  const items = [
    { transform: T(100, 100), size: { width: 100, height: 50 } },
    { transform: T(300, 200), size: { width: 200, height: 100 } },
  ];
  assert.deepEqual(alignGroupShift(items, 'left'), { dx: -100, dy: 0 });
  assert.deepEqual(alignGroupShift(items, 'center'), { dx: 340, dy: 0 });
  assert.deepEqual(alignGroupShift(items, 'bottom'), { dx: 0, dy: 420 });
});

test('the new layer data is valid in a document', () => {
  const layers: Layer[] = [
    { ...base, id: 'p', kind: 'paint', name: 'Drawing', transform: T(0, 0), provenance: { origin: 'user' }, width: 10, height: 10, strokes: [{ points: [0, 0, 10, 10], width: 4, color: '#f00', isEraser: false }] },
    { ...base, id: 's', kind: 'shape', name: 'Shape · outline', shape: 'polygon', points: [0, 0, 1, 0, 0, 1], transform: T(0, 0), provenance: { origin: 'user' }, width: 10, height: 10, isFilled: true, fill: '#f00', strokeColor: '#000', strokeWidth: 0 },
    { ...base, id: 't', kind: 'text', name: 'Text', transform: T(0, 0), provenance: { origin: 'user' }, text: 'A\nB', fontFamily: 'Anton', fontSize: 80, fill: '#fff', align: 'center', letterSpacing: 4, lineHeight: 1 },
    { ...base, id: 'i', kind: 'image', name: 'Photo', transform: T(0, 0), provenance: { origin: 'user_photo' }, fileId: 'f', cuts: [{ type: 'stroke', points: [0, 0, 5, 5], width: 3 }, { type: 'area', points: [0, 0, 5, 0, 5, 5], isKept: true }], smooths: [{ points: [0, 0, 5, 5], width: 8, blur: 4 }] },
  ];
  assert.ok(designDocumentSchema.safeParse({ width: 1280, height: 720, layers }).success);
  const odd = { ...layers[0], strokes: [{ points: [0, 0, 10], width: 4, color: '#f00', isEraser: false }] };
  assert.ok(!designDocumentSchema.safeParse({ width: 1280, height: 720, layers: [odd] }).success, 'points come in pairs');
});

test('a checked copy keeps who made the layer; anything else added by the user is the user\'s', () => {
  const agentText: Layer = { ...base, id: 't1', kind: 'text', name: 'Text · It runs', transform: T(10, 10), provenance: { origin: 'agent', agentId: 'idea', approvedByUserId: 'u1' }, text: 'It runs', fontFamily: 'Anton', fontSize: 120, fill: '#fff' };
  const doc: DesignDocument = { width: 1280, height: 720, layers: [agentText] };
  const copy: Layer = { ...agentText, id: 't2', name: 'Text · It runs copy', transform: T(34, 34), provenance: { origin: 'user' } };
  assert.ok(isLayerCopy(copy, agentText));
  assert.ok(!isLayerCopy({ ...copy, text: 'Mine now' } as Layer, agentText), 'changed content is not a copy');
  assert.ok(!isLayerCopy({ ...copy, id: 't1' }, agentText), 'the same id is not a copy');

  const user = { type: 'user', userId: 'u2' } as const;
  const good: DocumentPatch = [{ op: 'addLayer', layer: copy, index: 0, copyOf: 't1' }];
  const stamped = stampProvenance(doc, applyPatch(doc, good), good, user, new Map());
  assert.deepEqual(stamped.layers[0]?.provenance, { origin: 'agent', agentId: 'idea', approvedByUserId: 'u1', editedBy: ['user'], copyOf: 't1' });
  assert.deepEqual(stamped.layers[1]?.provenance, agentText.provenance, 'the layer that was copied is untouched');

  // Claiming to copy an agent's layer while sending other content gives a plain user layer.
  const forged: DocumentPatch = [{ op: 'addLayer', layer: { ...copy, text: 'Mine now' } as Layer, index: 0, copyOf: 't1' }];
  assert.deepEqual(stampProvenance(doc, applyPatch(doc, forged), forged, user, new Map()).layers[0]?.provenance, { origin: 'user' });

  // A checked copy changed later in the same patch (Magnify clips its copy) is still the copy, edited by the user.
  const changed: DocumentPatch = [...good, { op: 'updateLayer', layerId: 't2', changes: { isClipped: true, opacity: 0.5 } }];
  assert.deepEqual(stampProvenance(doc, applyPatch(doc, changed), changed, user, new Map()).layers[0]?.provenance, { origin: 'agent', agentId: 'idea', approvedByUserId: 'u1', editedBy: ['user'], copyOf: 't1' });
});

test('cuts on text are in font sizes and on shapes in fractions of the box, so they follow a resize', () => {
  const text = { isVisible: true, isLocked: false, opacity: 1, id: 't', name: 'T', kind: 'text', text: 'Hi', fontFamily: 'Anton', fontSize: 100, fill: '#fff', transform: T(100, 100, 2, 2), provenance: { origin: 'user' } } as Layer;
  assert.deepEqual(cutScale(text), { x: 100, y: 100 });
  // Canvas (300, 200) is local (100, 50) at scale 2: one font size across, half a font size down.
  assert.deepEqual(pointsToCut(text, [300, 200]), [1, 0.5]);
  assert.equal(widthToCut(text, 40), 0.2, 'a 40 px eraser on text drawn at twice its size is 0.2 font sizes wide');
  const shape = { isVisible: true, isLocked: false, opacity: 1, id: 's', name: 'S', kind: 'shape', shape: 'rectangle', width: 200, height: 100, isFilled: true, fill: '#f00', strokeColor: '#000', strokeWidth: 0, transform: T(0, 0), provenance: { origin: 'user' } } as Layer;
  assert.deepEqual(pointsToCut(shape, [100, 25]), [0.5, 0.25]);
  const photo = { isVisible: true, isLocked: false, opacity: 1, id: 'i', name: 'P', kind: 'image', fileId: 'f', transform: T(0, 0, 0.5, 0.5), provenance: { origin: 'user_photo' } } as Layer;
  assert.deepEqual(pointsToCut(photo, [10, 10]), [20, 20], 'photo cuts stay in the photo\'s pixels');
});

test('the Pen: corners give straight lines, a handle gives a smooth curve through the point', () => {
  const corner = (x: number, y: number): PenAnchor => ({ x, y, hx: 0, hy: 0 });
  assert.deepEqual(penLine([corner(0, 0), corner(100, 0), corner(100, 100)], false), [0, 0, 100, 0, 100, 100]);
  assert.deepEqual(penLine([corner(0, 0), corner(100, 0), corner(100, 100)], true), [0, 0, 100, 0, 100, 100], 'closing adds no point on top of the first');
  // Two points with handles pointing up then down: a hump above the line between them.
  const hump = penLine([{ x: 0, y: 0, hx: 0, hy: -60 }, { x: 100, y: 0, hx: 0, hy: 60 }], false);
  assert.equal(hump.length, 2 + 24 * 2);
  assert.deepEqual(hump.slice(-2).map((v) => Math.round(v)), [100, 0]);
  const top = Math.min(...hump.filter((_, i) => i % 2 === 1));
  assert.ok(top < -40 && top > -50, `the curve peaks at three quarters of the handle (${top})`);
  // The middle point of the curve is half way across.
  assert.ok(Math.abs((hump[24] ?? 0) - 50) < 0.01);
});
