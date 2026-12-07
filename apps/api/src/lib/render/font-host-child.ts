/**
 * The font host (font-host.ts): a child process that turns SVG into pixels with the
 * organisations' uploaded fonts. It adds every font it was started with before it draws
 * anything, so each of its drawing threads sees them all.
 */
import sharp from 'sharp';
import type { FontHostReply, FontHostRequest } from './font-host.js';

const send = (reply: FontHostReply) => process.send?.(reply);

async function register(paths: readonly { family: string; path: string }[]): Promise<void> {
  // libvips hands a font file to fontconfig (FcConfigAppFontAddFile) when it draws text with it.
  for (const { family, path } of paths) await sharp({ text: { text: 'x', font: family, fontfile: path } }).png().toBuffer();
}

let ready: Promise<void> = Promise.resolve();

process.on('message', (message: FontHostRequest) => {
  if (message.type === 'fonts') {
    ready = register(message.fonts);
    ready.then(
      () => send({ type: 'ready' }),
      (error: unknown) => send({ type: 'failed', message: error instanceof Error ? error.message : String(error) }),
    );
    return;
  }
  void ready
    .then(async () => {
      const { data, info } = await sharp(Buffer.from(message.svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      send({ type: 'pixels', id: message.id, data: new Uint8Array(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height, channels: info.channels });
    })
    .catch((error: unknown) => send({ type: 'error', id: message.id, message: error instanceof Error ? error.message : String(error) }));
});

// The parent going away ends the host.
process.on('disconnect', () => process.exit(0));
