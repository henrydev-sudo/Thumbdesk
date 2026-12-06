import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeTextStyles, phraseStyles, shiftTextStyles, styledLines, styleRange } from './text-styles.js';

test('a coloured word splits its line into runs', () => {
  const lines = styledLines({ text: 'THẺ BỊ\nTỪ CHỐI', styles: [{ start: 7, end: 14, fill: '#FF0000' }] });
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0]?.runs.map((r) => r.text), ['THẺ BỊ']);
  assert.deepEqual(lines[1]?.runs, [{ text: 'TỪ CHỐI', from: 0, fill: '#FF0000', strokeColor: null }]);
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
