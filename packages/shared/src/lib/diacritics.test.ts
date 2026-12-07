import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diacriticClashes } from './diacritics.js';
import { BUILT_IN_FONTS } from './fonts.js';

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

test('with the font known, marks reach as high as that font draws them', () => {
  const anton = BUILT_IN_FONTS.Anton;
  // Two stacked marks in Anton reach 1.21 font sizes: at the default line height they touch the line above.
  assert.deepEqual(diacriticClashes({ text: 'TRẢ GIÙM\nRỒI BỊ ĐUỔI', fontSize: 100 }, anton), [{ line: 2, neededLineHeight: 1.25 }]);
  assert.deepEqual(diacriticClashes({ text: 'TRẢ GIÙM\nRỒI BỊ ĐUỔI', fontSize: 100, lineHeight: 1.25 }, anton), []);
  // Inter's marks sit lower: the same lines fit closer.
  assert.deepEqual(diacriticClashes({ text: 'TRẢ GIÙM\nRỒI BỊ ĐUỔI', fontSize: 100, lineHeight: 1.15 }, BUILT_IN_FONTS.Inter), []);
  // Bangers stacks its marks much higher than Anton.
  const bangers = diacriticClashes({ text: 'TRẢ GIÙM\nRỒI BỊ ĐUỔI', fontSize: 100, lineHeight: 1.25 }, BUILT_IN_FONTS.Bangers);
  assert.equal(bangers.length, 1);
  assert.ok((bangers[0]?.neededLineHeight ?? 0) >= 1.4);
  // Lines without marks never warn, whatever the font.
  assert.deepEqual(diacriticClashes({ text: 'NO MARKS\nAT ALL', fontSize: 100, lineHeight: 0.9 }, BUILT_IN_FONTS.Bungee), []);
  // A dot below on the upper line adds its depth; an outline adds its width.
  const dotted = diacriticClashes({ text: 'BỊ\nẢ', fontSize: 100 }, anton)[0]?.neededLineHeight ?? 0;
  const plain = diacriticClashes({ text: 'BI\nẢ', fontSize: 100 }, anton)[0]?.neededLineHeight ?? 0;
  assert.ok(dotted > plain);
  const outlined = diacriticClashes({ text: 'BỊ\nẢ', fontSize: 100, strokeColor: '#000', strokeWidth: 8 }, anton)[0]?.neededLineHeight ?? 0;
  assert.ok(outlined > dotted);
});
