import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blendsInto, colorBlindRisks, colorDistance, greySpread, meanColor, parseHexColor, SAME_COLOR_DISTANCE, simulateColorBlindness, type Pixels, type Rgb } from './pixel-checks';

function solid(width: number, height: number, color: Rgb, inner?: Rgb): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const isInner = inner && x > width / 4 && x < (3 * width) / 4 && y > height / 4 && y < (3 * height) / 4;
      const c = isInner ? inner : color;
      data.set([c[0], c[1], c[2], 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

test('a dark edge melts into the dark theme but not into the light one', () => {
  const dark = solid(32, 18, [20, 20, 20], [250, 220, 0]);
  assert.equal(blendsInto(dark, [15, 15, 15]).isBlending, true);
  assert.equal(blendsInto(dark, [255, 255, 255]).isBlending, false);
  const white = solid(32, 18, [250, 250, 250]);
  assert.equal(blendsInto(white, [255, 255, 255]).isBlending, true);
});

test('a picture made of two greys of the same lightness is flat in grey', () => {
  const flat = solid(32, 18, [200, 60, 60], [60, 120, 60]);
  const strong = solid(32, 18, [10, 10, 10], [250, 250, 250]);
  assert.ok(greySpread(flat) < 0.12, `flat ${greySpread(flat)}`);
  assert.ok(greySpread(strong) > 0.3);
});

test('mean colour and colour distance tell similar thumbnails apart', () => {
  const red = meanColor(solid(8, 8, [200, 30, 30]));
  assert.deepEqual(red, [200, 30, 30]);
  assert.ok(colorDistance([200, 30, 30], [190, 40, 35]) < SAME_COLOR_DISTANCE);
  assert.ok(colorDistance([200, 30, 30], [30, 90, 200]) > SAME_COLOR_DISTANCE);
});

test('red text on green is lost for green-blind viewers; white on red is not', () => {
  const red: Rgb = [210, 40, 40];
  const green: Rgb = [70, 140, 40];
  const sim = simulateColorBlindness(red, 'deuteranopia');
  assert.ok(colorDistance(sim, simulateColorBlindness(green, 'deuteranopia')) < SAME_COLOR_DISTANCE);
  assert.deepEqual(simulateColorBlindness([255, 255, 255], 'protanopia'), [255, 255, 255]);
  const pictureOf = (bg: Rgb, text: Rgb) => solid(32, 18, bg, text);
  const box = { left: 0, top: 0, right: 32, bottom: 18 };
  const risky = colorBlindRisks(pictureOf(green, red), [{ name: 'Title', fill: red, stroke: null, box }]);
  assert.equal(risky[0]?.layer, 'Title');
  // Red-blind viewers see this red as dark, so it still parts from the green; blue-blind viewers see both.
  assert.deepEqual(risky[0]?.kinds, ['deuteranopia']);
  assert.deepEqual(colorBlindRisks(pictureOf(red, [255, 255, 255]), [{ name: 'Title', fill: [255, 255, 255], stroke: null, box }]), []);
  // A dark outline keeps red text readable on green for everyone.
  assert.deepEqual(colorBlindRisks(pictureOf(green, red), [{ name: 'Title', fill: red, stroke: [0, 0, 0], box }]), []);
  assert.deepEqual(parseHexColor('#f80'), [255, 136, 0]);
  assert.equal(parseHexColor('linear-gradient(red, blue)'), null);
});
