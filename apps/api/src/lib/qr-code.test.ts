/** QR code encoder: sizes, fixed patterns, a reference matrix, version boundaries and the SVG wrapper. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { qrMatrix, qrSvg } from './qr-code.js';

const versionOf = (matrix: boolean[][]): number => (matrix.length - 17) / 4;

function assertFinderAt(matrix: boolean[][], top: number, left: number): void {
  for (let dy = 0; dy < 7; dy++) {
    for (let dx = 0; dx < 7; dx++) {
      const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      assert.equal(matrix[top + dy]?.[left + dx], ring !== 2, `finder module at row ${top + dy}, col ${left + dx}`);
    }
  }
}

test('the matrix is square with side 17 + 4 x version', () => {
  for (const text of ['a', 'x'.repeat(40), 'x'.repeat(130), 'x'.repeat(213)]) {
    const matrix = qrMatrix(text);
    const version = versionOf(matrix);
    assert.ok(Number.isInteger(version) && version >= 1 && version <= 10);
    assert.equal(matrix.length, 17 + 4 * version);
    for (const row of matrix) assert.equal(row.length, matrix.length);
  }
});

test('finder patterns sit in three corners with light separators and the dark module is set', () => {
  const matrix = qrMatrix('otpauth://totp/ThumbDesk:someone%40example.com?secret=JBSWY3DPEHPK3PXP');
  const size = matrix.length;
  assertFinderAt(matrix, 0, 0);
  assertFinderAt(matrix, 0, size - 7);
  assertFinderAt(matrix, size - 7, 0);
  for (let i = 0; i < 8; i++) {
    assert.equal(matrix[7]?.[i], false);
    assert.equal(matrix[i]?.[7], false);
    assert.equal(matrix[7]?.[size - 1 - i], false);
    assert.equal(matrix[size - 8]?.[i], false);
  }
  for (let i = 8; i < size - 8; i++) {
    assert.equal(matrix[6]?.[i], i % 2 === 0, 'horizontal timing');
    assert.equal(matrix[i]?.[6], i % 2 === 0, 'vertical timing');
  }
  assert.equal(matrix[size - 8]?.[8], true, 'dark module');
});

test('"HELLO WORLD" in byte mode matches a reference encoder bit for bit', () => {
  // Version 1-M, mask 4. Identical to python-qrcode 8.2 output; decoded by zxing-cpp.
  const expected = [
    '111111101100101111111',
    '100000100001001000001',
    '101110100101001011101',
    '101110101001001011101',
    '101110101110101011101',
    '100000101001001000001',
    '111111101010101111111',
    '000000001001100000000',
    '100010111111011111001',
    '000100001011100001111',
    '001111110011011010010',
    '111110001100010000000',
    '111110101010101100110',
    '000000001010111101011',
    '111111101110101011010',
    '100000100101110110011',
    '101110101101011000110',
    '101110100100100011011',
    '101110100111000111000',
    '100000100001010000000',
    '111111101111111110101',
  ];
  const actual = qrMatrix('HELLO WORLD').map((row) => row.map((isDark) => (isDark ? '1' : '0')).join(''));
  assert.deepEqual(actual, expected);
});

test('format information says level M in both copies', () => {
  const matrix = qrMatrix('two-step sign-in');
  const size = matrix.length;
  const bit = (row: number, col: number): number => (matrix[row]?.[col] ? 1 : 0);
  // Both copies read from bit 14 down to bit 0.
  const first = [
    ...[0, 1, 2, 3, 4, 5, 7].map((col) => bit(8, col)),
    bit(8, 8),
    bit(7, 8),
    ...[5, 4, 3, 2, 1, 0].map((row) => bit(row, 8)),
  ];
  const second = [
    ...[14, 13, 12, 11, 10, 9, 8].map((i) => bit(size - 15 + i, 8)),
    ...[7, 6, 5, 4, 3, 2, 1, 0].map((i) => bit(8, size - 1 - i)),
  ];
  assert.deepEqual(first, second);
  const value = parseInt(first.join(''), 2) ^ 0x5412;
  assert.equal(value >>> 13, 0b00, 'error correction level M');
});

test('version 7 and up carry version information (7 encodes as 0x07C94)', () => {
  const matrix = qrMatrix('x'.repeat(110));
  assert.equal(versionOf(matrix), 7);
  const size = matrix.length;
  let bottomLeft = 0;
  let topRight = 0;
  for (let i = 0; i < 18; i++) {
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    if (matrix[a]?.[b]) bottomLeft |= 1 << i;
    if (matrix[b]?.[a]) topRight |= 1 << i;
  }
  assert.equal(bottomLeft, 0x07c94);
  assert.equal(topRight, 0x07c94);
});

test('the smallest version that fits is chosen at each level M byte-mode boundary', () => {
  const largestBytes = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
  largestBytes.forEach((bytes, index) => {
    const version = index + 1;
    assert.equal(versionOf(qrMatrix('x'.repeat(bytes))), version, `${bytes} bytes fit version ${version}`);
    if (version < 10) {
      assert.equal(versionOf(qrMatrix('x'.repeat(bytes + 1))), version + 1, `${bytes + 1} bytes need version ${version + 1}`);
    }
  });
});

test('length counts UTF-8 bytes, not characters', () => {
  // 7 characters of 2 bytes each = 14 bytes fits version 1; one more character does not.
  assert.equal(versionOf(qrMatrix('đ'.repeat(7))), 1);
  assert.equal(versionOf(qrMatrix('đ'.repeat(8))), 2);
});

test('text longer than version 10-M holds throws', () => {
  assert.throws(() => qrMatrix('x'.repeat(214)), /too long/);
  assert.throws(() => qrMatrix('ệ'.repeat(72)), /too long/); // 216 bytes
});

test('the SVG is one crisp path of black modules on white with a quiet zone', () => {
  const svg = qrSvg('HELLO WORLD');
  // 21 modules + 2 x 4 quiet zone = 29 units of 6 px.
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="174" height="174" viewBox="0 0 29 29"/);
  assert.match(svg, /role="img"/);
  assert.match(svg, /aria-label="QR code"/);
  assert.equal(svg.match(/<path /g)?.length, 1);
  assert.match(svg, /<path [^>]*shape-rendering="crispEdges"/);
  assert.match(svg, /fill="#ffffff"/);
  assert.match(svg, /fill="#000000"/);
  assert.match(svg, /d="M4 4h7v1h-7z/, 'top-left finder row starts after the quiet zone');

  const custom = qrSvg('HELLO WORLD', { moduleSize: 10, quietZone: 2 });
  assert.match(custom, /width="250" height="250" viewBox="0 0 25 25"/);
  assert.match(custom, /d="M2 2h7v1h-7z/);
});
