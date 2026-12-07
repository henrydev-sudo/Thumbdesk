import sharp from 'sharp';

/** Alpha below this (of 255) counts as see-through. */
const SEE_THROUGH_BELOW = 16;
/** At least this share of the picture must be see-through: rounded corners alone do not count. */
const MIN_SEE_THROUGH_SHARE = 0.1;
/** And at least this share must be solid, so an empty picture is not taken for a cut-out. */
const MIN_SOLID_SHARE = 0.02;

export type OwnTransparency = { mask: Buffer; width: number; height: number };

/**
 * A photo the user already cut out: a PNG or WebP whose alpha channel leaves a real part of
 * the picture see-through. Such a photo is used as it is; no mask is guessed for it.
 * Returns its silhouette in the app's mask format (white where the photo has any pixel,
 * transparent elsewhere), or null when the photo has no transparency of its own.
 * Reads the bytes only: the original file is never changed.
 */
export async function ownTransparency(data: Buffer): Promise<OwnTransparency | null> {
  const meta = await sharp(data).metadata();
  if ((meta.format !== 'png' && meta.format !== 'webp') || !meta.hasAlpha) return null;
  // A rotated photo would need a new file to be used as it is; leave those to the normal cut-out.
  if (meta.orientation !== undefined && meta.orientation !== 1) return null;
  const { data: alpha, info } = await sharp(data).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  if (alpha.length !== width * height) return null;
  const silhouette = Buffer.alloc(alpha.length);
  let seeThrough = 0;
  let solid = 0;
  for (let i = 0; i < alpha.length; i += 1) {
    const a = alpha[i] ?? 0;
    if (a < SEE_THROUGH_BELOW) seeThrough += 1;
    else if (a >= 128) solid += 1;
    // Every pixel the photo has stays, so drawing the photo through this mask changes nothing.
    silhouette[i] = a > 0 ? 255 : 0;
  }
  if (seeThrough / alpha.length < MIN_SEE_THROUGH_SHARE || solid / alpha.length < MIN_SOLID_SHARE) return null;
  const white = Buffer.alloc(width * height * 3, 255);
  const mask = await sharp(white, { raw: { width, height, channels: 3 } })
    .joinChannel(silhouette, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
  return { mask, width, height };
}
