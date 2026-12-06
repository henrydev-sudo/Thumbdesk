import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignEachShift, alignToCanvas, distributeShift, fitToCanvas, flipHorizontally, layerBounds, newPhotoTransform, scaleAboutCentre, snapToCanvas } from './layer-geometry.js';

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

test('scale about the centre keeps the centre, the angle and the mirroring', () => {
  const size = { width: 400, height: 200 };
  const centre = (t: ReturnType<typeof T>) => {
    const b = layerBounds(t, size);
    return { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
  };
  for (const t of [T(100, 50, 0.5, 0.5), T(600, 80, -0.8, 0.8), T(300, 200, 1, 1, 30)]) {
    const scaled = scaleAboutCentre(t, size, 1.5);
    assert.equal(Math.abs(scaled.scaleX), 1.5);
    assert.equal(Math.abs(scaled.scaleY), 1.5);
    assert.equal(Math.sign(scaled.scaleX), Math.sign(t.scaleX));
    assert.equal(scaled.rotation, t.rotation);
    near(centre(scaled).x, centre(t).x);
    near(centre(scaled).y, centre(t).y);
  }
});

test('a photo added by hand fits a part of the frame; a background covers it', () => {
  const portrait = newPhotoTransform({ width: 1200, height: 1800 }, false);
  near(1800 * portrait.scaleY, 720 * 0.6);
  near(portrait.x + (1200 * portrait.scaleX) / 2, 640);
  const wide = newPhotoTransform({ width: 2000, height: 1000 }, false);
  near(2000 * wide.scaleX, 1280 * 0.45);
  // A small picture keeps its own size.
  assert.equal(newPhotoTransform({ width: 200, height: 100 }, false).scaleX, 1);
  const bg = newPhotoTransform({ width: 1000, height: 1000 }, true);
  near(1000 * bg.scaleX, 1280);
});

test('align between the selected layers uses the box around them', () => {
  const t = (x: number, y: number) => ({ x, y, scaleX: 1, scaleY: 1, rotation: 0 });
  const items = [
    { transform: t(10, 0), size: { width: 20, height: 10 } },
    { transform: t(100, 50), size: { width: 40, height: 10 } },
  ];
  assert.deepEqual(alignEachShift(items, 'left'), [{ dx: 0, dy: 0 }, { dx: -90, dy: 0 }]);
  assert.deepEqual(alignEachShift(items, 'right'), [{ dx: 110, dy: 0 }, { dx: 0, dy: 0 }]);
  assert.deepEqual(alignEachShift(items, 'middle'), [{ dx: 0, dy: 25 }, { dx: 0, dy: -25 }]);
});

test('distribute makes the gaps equal and keeps the ends', () => {
  const t = (x: number) => ({ x, y: 0, scaleX: 1, scaleY: 1, rotation: 0 });
  const items = [
    { transform: t(0), size: { width: 10, height: 10 } },
    { transform: t(100), size: { width: 10, height: 10 } },
    { transform: t(20), size: { width: 30, height: 10 } },
  ];
  // Span 0..110, widths 50, two gaps of 30: 0, 40, 100.
  assert.deepEqual(distributeShift(items, 'horizontal'), [{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }, { dx: 20, dy: 0 }]);
  assert.deepEqual(distributeShift(items.slice(0, 2), 'horizontal'), [{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }]);
});
