import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diacriticClashes } from './diacritics.js';

test('stacked capital marks need more room than the default line height', () => {
  const clashes = diacriticClashes({ text: 'TRẢ GIÙM\nRỒI BỊ ĐUỔI', fontSize: 100 });
  assert.deepEqual(clashes, [{ line: 2, neededLineHeight: 1.25 }]);
  assert.deepEqual(diacriticClashes({ text: 'TRẢ GIÙM\nRỒI BỊ ĐUỔI', fontSize: 100, lineHeight: 1.3 }), []);
});

test('plain lines, one line, and lower-case single tones do not warn at the default', () => {
  assert.deepEqual(diacriticClashes({ text: 'NO MARKS\nAT ALL', fontSize: 100 }), []);
  assert.deepEqual(diacriticClashes({ text: 'ẤN TƯỢNG', fontSize: 100, lineHeight: 0.8 }), []);
  assert.deepEqual(diacriticClashes({ text: 'tôi đi\nhọc về', fontSize: 100 }), []);
});

test('a dot below on the upper line and an outline add to what is needed', () => {
  assert.deepEqual(diacriticClashes({ text: 'BỊ\nẢ', fontSize: 100 }), [{ line: 2, neededLineHeight: 1.25 }]);
  assert.deepEqual(diacriticClashes({ text: 'BỊ\nẢ', fontSize: 100, lineHeight: 1.25 }), []);
  assert.deepEqual(diacriticClashes({ text: 'BỊ\nẢ', fontSize: 100, lineHeight: 1.25, strokeColor: '#000', strokeWidth: 8 }), [{ line: 2, neededLineHeight: 1.4 }]);
  assert.deepEqual(diacriticClashes({ text: 'A\nẢ', fontSize: 100, lineHeight: 1.02 }), [{ line: 2, neededLineHeight: 1.15 }]);
});

test('words in their own size: a big line above leaves less room under it, big marks reach higher', () => {
  assert.deepEqual(diacriticClashes({ text: 'TO\nẢNH', fontSize: 100 }), []);
  assert.deepEqual(diacriticClashes({ text: 'TO\nẢNH', fontSize: 100, styles: [{ start: 0, end: 2, size: 2 }] }), [{ line: 2, neededLineHeight: 1.35 }]);
  assert.deepEqual(diacriticClashes({ text: 'TO\nẢNH', fontSize: 100, lineHeight: 1.35, styles: [{ start: 0, end: 2, size: 2 }] }), []);
  assert.deepEqual(diacriticClashes({ text: 'TRẢ GIÙM\nRỒI', fontSize: 100, styles: [{ start: 9, end: 12, size: 1.5 }] }), [{ line: 2, neededLineHeight: 1.15 }]);
});
