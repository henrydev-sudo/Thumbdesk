import sharp from 'sharp';
import type { PhotoEditor } from '../providers/image-provider.js';

/** A band of text across the bottom of a picture, so a stand-in is never taken for a real edit. */
function labelSvg(width: number, height: number, text: string): Buffer {
  const size = Math.max(12, Math.round(Math.min(width, height) * 0.05));
  const band = Math.round(size * 1.8);
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="0" y="${height - band}" width="${width}" height="${band}" fill="#000" fill-opacity="0.55"/><text x="50%" y="${height - Math.round(band * 0.32)}" text-anchor="middle" font-family="sans-serif" font-size="${size}" fill="#FFFFFF">${text}</text></svg>`,
  );
}

/** The same words over and over, so any part of the picture that changed shows them. */
function patternSvg(width: number, height: number, text: string): Buffer {
  const size = Math.max(12, Math.round(Math.min(width, height) * 0.04));
  const rows: string[] = [];
  for (let y = size * 2; y < height + size; y += size * 3) {
    for (let x = (y / (size * 3)) % 2 === 0 ? 0 : -size * 4; x < width; x += size * 9) rows.push(`<text x="${x}" y="${y}">${text}</text>`);
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g font-family="sans-serif" font-size="${size}" fill="#FFFFFF" fill-opacity="0.8">${rows.join('')}</g></svg>`);
}

/**
 * Stand-ins for the AI photo edits while the Image agent is simulated (no model is called,
 * nothing leaves this machine). Each keeps the geometry a real edit has, so placing, Keep and
 * Discard work the same, and each says "Simulated" on the picture.
 */
export const simulatedPhotoEditor: PhotoEditor = {
  kind: 'simulated',
  async expand({ image, width, height, canvas, place }) {
    // The new sides: the photo stretched and blurred, darker, like a placeholder.
    const fill = await sharp(image).resize(canvas.width, canvas.height, { fit: 'fill' }).blur(30).modulate({ brightness: 0.6 }).png().toBuffer();
    const placed = await sharp(fill).composite([{ input: await sharp(image).resize(width, height, { fit: 'fill' }).png().toBuffer(), left: Math.max(0, place.x), top: Math.max(0, place.y) }]).png().toBuffer();
    return sharp(placed).composite([{ input: labelSvg(canvas.width, canvas.height, 'Simulated AI expand') }]).png().toBuffer();
  },
  async erase({ image, width, height }) {
    // Blurred and written over; the caller pastes it only inside the outlined area.
    const blurred = await sharp(image).blur(Math.max(4, Math.round(Math.min(width, height) * 0.03))).png().toBuffer();
    return sharp(blurred).composite([{ input: patternSvg(width, height, 'Simulated AI remove') }]).png().toBuffer();
  },
  async upscale({ image, width, height }) {
    const larger = await sharp(image).resize(width * 2, height * 2, { kernel: 'lanczos3' }).sharpen().png().toBuffer();
    return sharp(larger).composite([{ input: labelSvg(width * 2, height * 2, 'Simulated AI sharpen') }]).png().toBuffer();
  },
  async instruct({ image, width, height, kind }) {
    const toned = kind === 'relight' ? await sharp(image).tint('#FFC48A').png().toBuffer() : await sharp(image).modulate({ saturation: 1.4, brightness: 1.05 }).png().toBuffer();
    return sharp(toned).composite([{ input: labelSvg(width, height, kind === 'relight' ? 'Simulated AI relight' : 'Simulated AI expression') }]).png().toBuffer();
  },
};
