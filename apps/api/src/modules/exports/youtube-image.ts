import sharp from 'sharp';
import { YOUTUBE_IMAGE_SIZES, youtubeImagePath, type YoutubeImageFormat, type YoutubeImageSize } from '@thumbdesk/shared';
import { AgentFailure } from '../agents/agent-types.js';

export type Encoded = { data: Buffer; detail: string };

/**
 * Encodes one image for YouTube as close to the size limit as it can without passing it:
 * the highest JPG quality that fits (binary search), or lossless PNG when it fits and else
 * the PNG with the most palette colours that fits. Colours are converted to sRGB and
 * metadata is dropped, as YouTube re-encodes and ignores it.
 */
export async function encodeForYoutube(png: Buffer, size: YoutubeImageSize, format: YoutubeImageFormat, maxBytes: number): Promise<Encoded> {
  const { width, height } = YOUTUBE_IMAGE_SIZES[size];
  const base = await sharp(png).resize(width, height, { fit: 'fill', kernel: 'lanczos3' }).flatten({ background: '#000000' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const from = () => sharp(base.data, { raw: base.info });
  if (format === 'jpg') {
    const encode = (quality: number) => from().jpeg({ quality, mozjpeg: true, chromaSubsampling: quality >= 90 ? '4:4:4' : '4:2:0' }).toBuffer();
    let best: Encoded | null = null;
    let low = 40;
    let high = 95;
    while (low <= high) {
      const quality = Math.floor((low + high) / 2);
      const data = await encode(quality);
      if (data.byteLength <= maxBytes) {
        best = { data, detail: `JPG quality ${quality}` };
        low = quality + 1;
      } else high = quality - 1;
    }
    if (best) return best;
  } else {
    const lossless = await from().png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
    if (lossless.byteLength <= maxBytes) return { data: lossless, detail: 'PNG lossless' };
    // Fewer colours shrink the file; effort 4 keeps quantising a large photo to a few seconds.
    for (const colours of [256, 128, 64]) {
      const data = await from().png({ compressionLevel: 9, palette: true, colours, quality: 90, dither: 1, effort: 4 }).toBuffer();
      if (data.byteLength <= maxBytes) return { data, detail: `PNG ${colours} colours` };
    }
  }
  throw new AgentFailure(`Không nén được ${youtubeImagePath(size, format)} xuống dưới ${Math.round(maxBytes / 1000)} KB. Bạn chọn mức dung lượng lớn hơn hoặc định dạng JPG.`);
}
