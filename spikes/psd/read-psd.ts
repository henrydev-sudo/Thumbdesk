// Reads the spike PSD back with ag-psd and prints the layer tree, so the structure
// can be checked without Photoshop. Photoshop is still required for the real check.
import { readFileSync } from 'node:fs';
import { initializeCanvas, readPsd, type Layer } from 'ag-psd';

// No canvas in Node: give ag-psd plain pixel buffers instead.
initializeCanvas(
  () => {
    throw new Error('canvas not available in this spike');
  },
  (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as ImageData,
);

// Pass a path to check another file, e.g. a design.psd from an export zip.
const buffer = readFileSync(process.argv[2] ?? new URL('./out/design.psd', import.meta.url));
const psd = readPsd(buffer, { useImageData: true, skipThumbnail: true });

function describe(layer: Layer, depth: number): void {
  const parts = [
    layer.name ?? '(unnamed)',
    layer.hidden ? 'hidden' : 'visible',
    layer.text ? `text="${layer.text.text}"` : '',
    layer.adjustment ? `adjustment=${layer.adjustment.type}` : '',
    layer.mask?.imageData ? 'mask' : '',
    layer.children ? `group(${layer.children.length})` : '',
    layer.effects ? `effects=${Object.keys(layer.effects).join(',')}` : '',
  ].filter(Boolean);
  console.log(`${'  '.repeat(depth)}- ${parts.join(' · ')}`);
  // Children are stored bottom-to-top; print top-down like Photoshop.
  for (const child of [...(layer.children ?? [])].reverse()) describe(child, depth + 1);
}

console.log(`${psd.width} x ${psd.height}, composite: ${psd.imageData ? 'yes' : 'no'}`);
for (const layer of [...(psd.children ?? [])].reverse()) describe(layer, 0);
