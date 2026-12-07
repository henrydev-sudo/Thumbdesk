import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasWordSizes, normalizeTextStyles, phraseStyles, shiftTextStyles, sizeAt, styledLines, styleRange, textLineBoxes } from './text-styles.js';

test('a coloured word splits its line into runs', () => {
  const lines = styledLines({ text: 'THẺ BỊ\nTỪ CHỐI', styles: [{ start: 7, end: 14, fill: '#FF0000' }] });
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0]?.runs.map((r) => r.text), ['THẺ BỊ']);
  assert.deepEqual(lines[1]?.runs, [{ text: 'TỪ CHỐI', from: 0, fill: '#FF0000', strokeColor: null, size: 1 }]);
});

test('colouring a selection merges with neighbours and clearing removes it', () => {
  let styles = styleRange('ONE TWO', undefined, 4, 7, { fill: '#FF0000' });
  assert.deepEqual(styles, [{ start: 4, end: 7, fill: '#FF0000' }]);
  styles = styleRange('ONE TWO', styles, 3, 4, { fill: '#FF0000' });
  assert.deepEqual(styles, [{ start: 3, end: 7, fill: '#FF0000' }]);
  assert.deepEqual(styleRange('ONE TWO', styles, 0, 7, { fill: null }), []);
});

test('styles skip line breaks', () => {
  assert.deepEqual(normalizeTextStyles('AB\nCD', [{ start: 1, end: 4, fill: '#00FF00' }]), [
    { start: 1, end: 2, fill: '#00FF00' },
    { start: 3, end: 4, fill: '#00FF00' },
  ]);
});

test('typing keeps colours on the letters they were on', () => {
  const styles = [{ start: 4, end: 7, fill: '#FF0000' }];
  assert.deepEqual(shiftTextStyles('ONE TWO', 'NEW ONE TWO', styles), [{ start: 8, end: 11, fill: '#FF0000' }]);
  assert.deepEqual(shiftTextStyles('ONE TWO', 'ONE TWOS', styles), [{ start: 4, end: 7, fill: '#FF0000' }]);
  assert.deepEqual(shiftTextStyles('ONE TWO', 'ONE TXO', styles), [{ start: 4, end: 7, fill: '#FF0000' }]);
  assert.deepEqual(shiftTextStyles('ONE TWO', 'ONE', styles), []);
});

test('an agent names the words to colour', () => {
  assert.deepEqual(phraseStyles('Thẻ bị TỪ CHỐI', 'từ chối', { fill: '#FF3B30' }), [{ start: 7, end: 14, fill: '#FF3B30' }]);
  assert.deepEqual(phraseStyles('Thẻ bị', 'xyz', { fill: '#FF3B30' }), []);
});

test('some words in their own size: runs split by size, sizes stay on 0.5 to 2, size 1 clears', () => {
  let styles = styleRange('BIG small', undefined, 0, 3, { size: 1.8 });
  assert.deepEqual(styles, [{ start: 0, end: 3, size: 1.8 }]);
  styles = styleRange('BIG small', styles, 1, 3, { fill: '#FF0000' });
  assert.deepEqual(styles, [{ start: 0, end: 1, size: 1.8 }, { start: 1, end: 3, fill: '#FF0000', size: 1.8 }]);
  const runs = styledLines({ text: 'BIG small', styles })[0]?.runs ?? [];
  assert.deepEqual(runs.map((r) => [r.text, r.size]), [['B', 1.8], ['IG', 1.8], [' small', 1]]);
  assert.equal(sizeAt('BIG small', styles, 2), 1.8);
  assert.equal(sizeAt('BIG small', styles, 5), 1);
  assert.deepEqual(styleRange('BIG', undefined, 0, 3, { size: 9 }), [{ start: 0, end: 3, size: 2 }], 'kept on the allowed range');
  assert.deepEqual(styleRange('BIG', [{ start: 0, end: 3, size: 1.5 }], 0, 3, { size: 1 }), [], 'the layer size again');
  assert.equal(hasWordSizes({ styles }), true);
  assert.equal(hasWordSizes({ styles: [{ start: 0, end: 1, fill: '#FF0000' }] }), false);
  assert.deepEqual(shiftTextStyles('BIG small', 'BIIIG small', [{ start: 0, end: 3, size: 1.8 }]), [{ start: 0, end: 5, size: 1.8 }], 'letters typed inside take the size');
  assert.deepEqual(phraseStyles('Thẻ bị TỪ CHỐI', 'từ chối', { size: 1.5 }), [{ start: 7, end: 14, size: 1.5 }]);
});

test('each line is as tall as its largest words; lines without sizes are 1', () => {
  assert.deepEqual(textLineBoxes({ text: 'A\nB' }), { lines: [{ top: 0, scale: 1 }, { top: 1, scale: 1 }], height: 2, maxScale: 1 });
  const boxes = textLineBoxes({ text: 'SMALL BIG\n\nlittle', styles: [{ start: 6, end: 9, size: 2 }, { start: 11, end: 17, size: 0.5 }] });
  assert.deepEqual(boxes, { lines: [{ top: 0, scale: 2 }, { top: 2, scale: 1 }, { top: 3, scale: 0.5 }], height: 3.5, maxScale: 2 });
});
