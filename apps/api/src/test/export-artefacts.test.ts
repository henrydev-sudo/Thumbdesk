/**
 * The checks on the files the browser makes for an export: the composite PNG must decode
 * and have the exact size, the PSD must carry a Photoshop header of the same size.
 * No database: these are pure functions over bytes.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { pngProblem, psdProblem } from '../modules/exports/artefact-checks.js';

/** The 26-byte PSD header: signature, version, reserved, channels, height, width, depth, colour mode. */
function psdHeader(width: number, height: number, version = 1): Buffer {
  const header = Buffer.alloc(26);
  header.write('8BPS', 0, 'latin1');
  header.writeUInt16BE(version, 4);
  header.writeUInt16BE(4, 12);
  header.writeUInt32BE(height, 14);
  header.writeUInt32BE(width, 18);
  header.writeUInt16BE(8, 22);
  header.writeUInt16BE(3, 24);
  return header;
}

const solid = (width: number, height: number) => sharp({ create: { width, height, channels: 4, background: { r: 200, g: 40, b: 40, alpha: 1 } } });

test('the composite PNG must decode and be exactly the expected size', async () => {
  const good = await solid(1280, 720).png().toBuffer();
  assert.equal(await pngProblem(good, 1280, 720), null);
  assert.match((await pngProblem(good, 1920, 1080)) ?? '', /phải là 1920 × 1080, ảnh nhận được là 1280 × 720/);
  assert.match((await pngProblem(await solid(1281, 720).png().toBuffer(), 1280, 720)) ?? '', /1281 × 720/, 'one pixel off is refused');
  assert.match((await pngProblem(await solid(1280, 720).jpeg().toBuffer(), 1280, 720)) ?? '', /không phải PNG/, 'a JPG under a PNG label is refused');
  // A file cut short still has a valid header; only decoding the pixels shows the damage.
  const noisy = await sharp(Buffer.from(Array.from({ length: 1280 * 720 * 3 }, (_, i) => (i * 31 + (i >> 7)) % 251)), { raw: { width: 1280, height: 720, channels: 3 } }).png().toBuffer();
  assert.equal(await pngProblem(noisy, 1280, 720), null);
  assert.match((await pngProblem(noisy.subarray(0, Math.floor(noisy.byteLength / 2)), 1280, 720)) ?? '', /bị hỏng/);
  assert.match((await pngProblem(Buffer.from('not an image'), 1280, 720)) ?? '', /bị hỏng/);
});

test('the PSD must have the Photoshop signature, version 1 and the canvas size in its header', () => {
  assert.equal(psdProblem(Buffer.concat([psdHeader(1280, 720), Buffer.alloc(100)]), 1280, 720), null);
  assert.match(psdProblem(Buffer.concat([Buffer.from('8BPS'), Buffer.alloc(64)]), 1280, 720) ?? '', /phiên bản/, 'a signature alone is not a PSD');
  assert.match(psdProblem(psdHeader(1280, 720, 2), 1280, 720) ?? '', /phiên bản/, 'the large-document format (version 2) is refused');
  assert.match(psdProblem(psdHeader(1920, 1080), 1280, 720) ?? '', /phải là 1280 × 720, file nhận được là 1920 × 1080/);
  assert.match(psdProblem(psdHeader(720, 1280), 1280, 720) ?? '', /720 × 1280/, 'width and height are not swapped');
  assert.match(psdProblem(Buffer.from('8BPS'), 1280, 720) ?? '', /không đúng định dạng/, 'a file shorter than the header is refused');
  assert.match(psdProblem(Buffer.concat([Buffer.from('8BPB'), psdHeader(1280, 720).subarray(4)]), 1280, 720) ?? '', /không đúng định dạng/);
});
