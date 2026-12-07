import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { openSecret, sealSecret } from './secret-box.js';
import { base32Decode, base32Encode, matchTotp, otpauthUri, totpCode, totpStep } from './totp.js';

// RFC 6238 appendix B, SHA1 secret "12345678901234567890"; the RFC lists 8 digits, these are the last 6.
const RFC_SECRET = Buffer.from('12345678901234567890');
const RFC_VECTORS: Array<[number, string]> = [
  [59, '287082'],
  [1111111109, '081804'],
  [1111111111, '050471'],
  [1234567890, '005924'],
  [2000000000, '279037'],
  [20000000000, '353130'],
];

test('codes match the RFC 6238 test vectors', () => {
  for (const [seconds, code] of RFC_VECTORS) assert.equal(totpCode(RFC_SECRET, totpStep(seconds * 1000)), code, `at ${seconds}s`);
});

test('base32 round-trips and matches the RFC 4648 example', () => {
  assert.equal(base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI');
  const bytes = randomBytes(20);
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
});

test('a code is accepted one step either side, and never for a step already used', () => {
  const now = 1111111111 * 1000;
  const step = totpStep(now);
  assert.equal(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), now, null), step - 1);
  assert.equal(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 1), now, null), step + 1);
  assert.equal(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), now, null), null);
  assert.equal(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step), now, step), null);
  assert.equal(matchTotp(RFC_SECRET, 'abcdef', now, null), null);
});

test('the setup URI names the issuer and the account', () => {
  const uri = otpauthUri(RFC_SECRET, 'an@example.com', 'ThumbDesk');
  assert.match(uri, /^otpauth:\/\/totp\/ThumbDesk:an%40example\.com\?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=ThumbDesk&algorithm=SHA1&digits=6&period=30$/);
});

test('sealed secrets open with the key and refuse a changed value or another key', () => {
  const key = randomBytes(32);
  const plain = randomBytes(20);
  const sealed = sealSecret(plain, key);
  assert.deepEqual(openSecret(sealed, key), plain);
  assert.notEqual(sealSecret(plain, key), sealed, 'a fresh IV each time');
  const parts = sealed.split('.');
  const body = Buffer.from(parts[3] ?? '', 'base64url');
  body[0] = (body[0] ?? 0) ^ 1;
  assert.throws(() => openSecret([parts[0], parts[1], parts[2], body.toString('base64url')].join('.'), key));
  assert.throws(() => openSecret(sealed, randomBytes(32)));
});
