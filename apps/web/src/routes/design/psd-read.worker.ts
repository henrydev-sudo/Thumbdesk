/// <reference lib="webworker" />
import { initializeCanvas, readPsd } from 'ag-psd';
import { piecesFromPsd, type PsdContents } from './psd-import';

// No DOM in a worker: give ag-psd OffscreenCanvas for the few places it needs a canvas.
initializeCanvas(
  (width, height) => new OffscreenCanvas(width, height) as unknown as HTMLCanvasElement,
  (width, height) => new ImageData(width, height),
);

/** One piece as sent back: pictures as PNG bytes instead of raw pixels. */
export type PsdReadPiece = Exclude<PsdContents['pieces'][number], { kind: 'image' }> | (Omit<Extract<PsdContents['pieces'][number], { kind: 'image' }>, 'pixels'> & { png: ArrayBuffer });
export type PsdReadResponse = { ok: true; width: number; height: number; pieces: PsdReadPiece[]; skipped: string[] } | { ok: false; message: string };

async function toPng(pixels: Uint8ClampedArray, width: number, height: number): Promise<ArrayBuffer> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No 2D canvas in this browser');
  const image = new ImageData(width, height);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  try {
    const psd = readPsd(event.data, { useImageData: true, skipThumbnail: true, skipLinkedFilesData: true });
    const contents = piecesFromPsd(psd);
    const pieces: PsdReadPiece[] = [];
    for (const piece of contents.pieces) {
      if (piece.kind !== 'image') {
        pieces.push(piece);
        continue;
      }
      const { pixels, ...rest } = piece;
      pieces.push({ ...rest, png: await toPng(pixels, piece.width, piece.height) });
    }
    const message: PsdReadResponse = { ok: true, width: contents.width, height: contents.height, pieces, skipped: contents.skipped };
    (self as unknown as Worker).postMessage(message, pieces.flatMap((p) => ('png' in p ? [p.png] : [])));
  } catch (e) {
    const message: PsdReadResponse = { ok: false, message: e instanceof Error ? e.message : 'PSD reader failed' };
    (self as unknown as Worker).postMessage(message);
  }
};
