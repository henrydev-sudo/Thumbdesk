import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPlacement, letterLevel, overlayZones, PLACEMENTS, smallestReadableWidth, titleRepeat, type TextBox } from './placements';

const text = (over: Partial<TextBox> = {}): TextBox => ({ id: 't', name: 'Title', text: 'NỔ MÁY', bounds: { left: 80, top: 80, right: 600, bottom: 260 }, capHeight: 120, ...over });

test('the duration badge covers more of a small thumbnail than of a big one', () => {
  const area = (width: number) => {
    const zone = overlayZones({ width, overlays: ['duration'] }, { isWatched: false, isHovered: false })[0];
    assert.ok(zone);
    return (zone.box.right - zone.box.left) * (zone.box.bottom - zone.box.top);
  };
  assert.ok(area(168) > area(360) * 2);
});

test('text in the bottom-right corner is covered by the badge; text top-left is not', () => {
  const placement = { width: 168, overlays: ['duration', 'progress', 'hover'] as const };
  const corner = text({ name: 'Corner', bounds: { left: 900, top: 560, right: 1270, bottom: 715 } });
  const check = checkPlacement({ ...placement, overlays: [...placement.overlays] }, [text(), corner], { isWatched: true, isHovered: true });
  assert.deepEqual(
    check.covered.map((c) => `${c.layer}: ${c.by}`),
    ['Corner: Duration badge', 'Corner: Watched bar'],
  );
});

test('hover buttons and the embed overlays only count where they appear', () => {
  const topRight = text({ name: 'Top right', bounds: { left: 1000, top: 20, right: 1270, bottom: 200 } });
  assert.equal(checkPlacement({ width: 340, overlays: ['hover'] }, [topRight], { isWatched: false, isHovered: false }).covered.length, 0);
  assert.equal(checkPlacement({ width: 340, overlays: ['hover'] }, [topRight], { isWatched: false, isHovered: true }).covered[0]?.by, 'Watch later and queue buttons');
  const middle = text({ name: 'Middle', bounds: { left: 500, top: 300, right: 780, bottom: 420 } });
  assert.equal(checkPlacement({ width: 480, overlays: ['embed'] }, [middle], { isWatched: false, isHovered: false }).covered[0]?.by, 'Play button');
});

test('letter height on screen decides readability', () => {
  assert.equal(letterLevel(12), 'good');
  assert.equal(letterLevel(8), 'warn');
  assert.equal(letterLevel(5), 'bad');
  // 120-unit capitals: 15.8 px at 168 wide, 9.4 px at 100 wide.
  assert.equal(checkPlacement({ width: 168, overlays: [] }, [text()], { isWatched: false, isHovered: false }).mainLetterPx, 15.8);
  assert.equal(checkPlacement({ width: 100, overlays: [] }, [text()], { isWatched: false, isHovered: false }).letter, 'warn');
  assert.equal(checkPlacement({ width: 100, overlays: [] }, [], { isWatched: false, isHovered: false }).letter, null);
});

test('the smallest readable placement follows the biggest text', () => {
  assert.equal(smallestReadableWidth([text({ capHeight: 160 })]), 86);
  assert.equal(smallestReadableWidth([text({ capHeight: 40 })]), 340);
  assert.equal(smallestReadableWidth([text({ capHeight: 20 })]), null);
  assert.equal(smallestReadableWidth([]), null);
  assert.ok(PLACEMENTS.every((p) => p.width > 0));
});

test('words that repeat the title are found, Vietnamese included', () => {
  const r = titleRepeat('NỔ MÁY RỒI', 'Xe nằm kho 20 năm nổ máy lại');
  assert.deepEqual(r.repeated, ['nổ', 'máy']);
  assert.ok(Math.abs(r.share - 2 / 3) < 1e-9);
  assert.equal(titleRepeat('', 'anything').share, 0);
  assert.equal(titleRepeat('AI NGỜ', 'Xe nằm kho 20 năm').share, 0);
});
