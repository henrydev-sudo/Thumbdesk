import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignToCanvas, fitToCanvas, flipHorizontally, layerBounds, snapToCanvas } from './layer-geometry.js';

const T = (x: number, y: number, scaleX = 1, scaleY = 1, rotation = 0) => ({ x, y, scaleX, scaleY, rotation });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.11, `${a} is not ${b}`);

test('bounds follow scale, rotation and mirroring', () => {
  assert.deepEqual(layerBounds(T(100, 50, 2, 2), { width: 100, height: 40 }), { left: 100, top: 50, right: 300, bottom: 130 });
  const turned = layerBounds(T(100, 100, 1, 1, 90), { width: 200, height: 50 });
  near(turned.left, 50);
  near(turned.right, 100);
  near(turned.top, 100);
  near(turned.bottom, 300);
  assert.deepEqual(layerBounds(T(300, 0, -1, 1), { width: 200, height: 100 }), { left: 100, top: 0, right: 300, bottom: 100 });
});

test('align puts the box on a canvas edge or centre line and moves nothing else', () => {
  const size = { width: 200, height: 100 };
  assert.deepEqual(alignToCanvas(T(37, 91, 2, 2), size, 'left'), T(0, 91, 2, 2));
  assert.deepEqual(alignToCanvas(T(37, 91, 2, 2), size, 'right'), T(880, 91, 2, 2));
  assert.deepEqual(alignToCanvas(T(37, 91, 2, 2), size, 'center'), T(440, 91, 2, 2));
  assert.deepEqual(alignToCanvas(T(37, 91, 2, 2), size, 'bottom'), T(37, 520, 2, 2));
  assert.deepEqual(alignToCanvas(T(37, 91, 2, 2), size, 'middle'), T(37, 260, 2, 2));
  // A mirrored layer: x is its right edge.
  assert.deepEqual(alignToCanvas(T(500, 0, -1, 1), size, 'left'), T(200, 0, -1, 1));
});

test('fill covers the canvas, fit stays inside it, both centred; a mirrored layer stays mirrored', () => {
  const tall = { width: 1000, height: 1000 };
  const fill = fitToCanvas(T(5, 5, 0.3, 0.3, 12), tall, 'fill');
  assert.deepEqual(fill, T(0, -280, 1.28, 1.28, 0));
  const fit = fitToCanvas(T(5, 5, 0.3, 0.3), tall, 'fit');
  assert.deepEqual(fit, T(280, 0, 0.72, 0.72, 0));
  const mirrored = fitToCanvas(T(5, 5, -0.3, 0.3), tall, 'fit');
  assert.deepEqual(mirrored, T(1000, 0, -0.72, 0.72, 0));
  assert.deepEqual(layerBounds(mirrored, tall), { left: 280, top: 0, right: 1000, bottom: 720 });
});

test('flip mirrors in place, and twice gives the layer back', () => {
  const size = { width: 200, height: 100 };
  const start = T(100, 50, 1.5, 1.5);
  const flipped = flipHorizontally(start, size);
  assert.deepEqual(flipped, T(400, 50, -1.5, 1.5));
  assert.deepEqual(layerBounds(flipped, size), layerBounds(start, size));
  assert.deepEqual(flipHorizontally(flipped, size), start);
});

test('a dragged layer snaps to the centre lines and edges within the threshold only', () => {
  const size = { width: 200, height: 100 };
  const centre = snapToCanvas(T(536, 300), size, 6);
  assert.deepEqual(centre, { x: 540, y: 300, guideX: 640, guideY: null });
  const edge = snapToCanvas(T(3, 617), size, 6);
  assert.deepEqual(edge, { x: 0, y: 620, guideX: 0, guideY: 720 });
  const free = snapToCanvas(T(300, 200), size, 6);
  assert.deepEqual(free, { x: 300, y: 200, guideX: null, guideY: null });
});
