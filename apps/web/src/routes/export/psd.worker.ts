/// <reference lib="webworker" />
import { initializeCanvas, writePsd, type Psd } from 'ag-psd';

// No DOM in a worker: give ag-psd OffscreenCanvas for the few places it needs a canvas.
initializeCanvas(
  (width, height) => new OffscreenCanvas(width, height) as unknown as HTMLCanvasElement,
  (width, height) => new ImageData(width, height),
);

export type PsdWorkerRequest = { psd: Psd };
export type PsdWorkerResponse = { ok: true; buffer: ArrayBuffer } | { ok: false; message: string };

self.onmessage = (event: MessageEvent<PsdWorkerRequest>) => {
  try {
    const buffer = writePsd(event.data.psd, { noBackground: true });
    const message: PsdWorkerResponse = { ok: true, buffer };
    (self as unknown as Worker).postMessage(message, [buffer]);
  } catch (e) {
    const message: PsdWorkerResponse = { ok: false, message: e instanceof Error ? e.message : 'PSD writer failed' };
    (self as unknown as Worker).postMessage(message);
  }
};
