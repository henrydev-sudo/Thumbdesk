import sharp from 'sharp';
import { z } from 'zod';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  YOUTUBE_IMAGE_SIZES,
  YOUTUBE_SIZE_TARGETS,
  youtubeImagePath,
  type YoutubeImageFormat,
  type YoutubeImageSize,
} from '@thumbdesk/shared';
import { AgentFailure, defineAgent, type AgentContext } from '../agents/agent-types.js';
import { readFileBytes, saveFile } from '../files/files.service.js';
import { findExport, updateExport, type ExportRow } from './exports.queries.js';

type Encoded = { data: Buffer; detail: string };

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

/** Gives every original a unique name inside originals/, keeping the uploaded name. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    if (n === 0) return name;
    const dot = name.lastIndexOf('.');
    return dot > 0 ? `${name.slice(0, dot)}-${n + 1}${name.slice(dot)}` : `${name}-${n + 1}`;
  });
}

type StagedImage = { path: string; data: Buffer; format: YoutubeImageFormat; width: number; height: number; detail: string };

/** Reads the browser composites of an export and makes the chosen images for YouTube. */
async function makeYoutubeImages(ctx: AgentContext, exportRow: ExportRow, composite: Buffer): Promise<StagedImage[]> {
  if (!exportRow.selectedFiles.includes('youtube')) return [];
  const { sizes, formats, target } = exportRow.youtubeOptions;
  let hd: Buffer | null = null;
  if (sizes.includes('1920x1080')) {
    if (!exportRow.hdCompositeFileId) throw new AgentFailure('Thiếu ảnh 1920 × 1080 từ trình duyệt.');
    hd = (await readFileBytes(ctx.tx, ctx.storage, exportRow.hdCompositeFileId)).data;
    const meta = await sharp(hd).metadata();
    if (meta.width !== 1920 || meta.height !== 1080) throw new AgentFailure('Ảnh 1920 × 1080 từ trình duyệt sai kích thước.');
  }
  const staged: StagedImage[] = [];
  for (const size of sizes) {
    const source = size === '1920x1080' && hd ? hd : composite;
    for (const format of formats) {
      const image = await encodeForYoutube(source, size, format, YOUTUBE_SIZE_TARGETS[target].maxBytes);
      const { width, height } = YOUTUBE_IMAGE_SIZES[size];
      staged.push({ path: youtubeImagePath(size, format), data: image.data, format, width, height, detail: image.detail });
    }
  }
  return staged;
}

/**
 * Export agent: checks the approved design and stages the image files for the zip.
 * The PSD and the composites come from the browser worker; the images for YouTube are made
 * here, before the transaction opens, because fitting them under the size target is slow.
 */
export const exportAgent = defineAgent<{ exportId: string }, { fileCount: number }, StagedImage[]>({
  id: 'export',
  needsOption: false,
  inputSchema: z.object({ exportId: z.string().uuid() }),
  outputSchema: z.object({ fileCount: z.number().int() }),
  async prepare(input, ctx) {
    const exportRow = await findExport(ctx.tx, input.exportId);
    if (!exportRow) throw new AgentFailure('Không tìm thấy lần xuất.');
    const composite = await readFileBytes(ctx.tx, ctx.storage, exportRow.compositeFileId);
    const meta = await sharp(composite.data).metadata();
    if (meta.width !== CANVAS_WIDTH || meta.height !== CANVAS_HEIGHT) {
      throw new AgentFailure(`Ảnh xuất phải là ${CANVAS_WIDTH} × ${CANVAS_HEIGHT}.`);
    }
    return makeYoutubeImages(ctx, exportRow, composite.data);
  },
  async run(input, ctx, staged) {
    const exportRow = await findExport(ctx.tx, input.exportId);
    if (!exportRow) throw new AgentFailure('Không tìm thấy lần xuất.');
    const project = ctx.project;
    if (!project.approvedAt || project.approvedOptionId !== exportRow.optionId) {
      throw new AgentFailure('Thiết kế chưa được duyệt.');
    }
    const selected = new Set(exportRow.selectedFiles);
    const contents: Array<{ path: string; fileId: string }> = [];
    for (const image of staged) {
      const file = await saveFile(ctx.tx, ctx.storage, image.data, image.format === 'jpg' ? 'image/jpeg' : 'image/png', 'system', { width: image.width, height: image.height });
      contents.push({ path: image.path, fileId: file.id });
    }
    if (selected.has('png')) contents.push({ path: 'thumbnail.png', fileId: exportRow.compositeFileId });
    if (selected.has('psd')) {
      if (!exportRow.psdFileId) throw new AgentFailure('Thiếu file PSD từ trình duyệt.');
      contents.push({ path: 'design.psd', fileId: exportRow.psdFileId });
    }
    if (selected.has('originals')) {
      const names = uniqueNames(ctx.sourceImages.map((s) => s.originalFileName));
      ctx.sourceImages.forEach((s, i) => contents.push({ path: `originals/${names[i] ?? s.originalFileName}`, fileId: s.fileId }));
    }
    await updateExport(ctx.tx, exportRow.id, { contents, updatedBy: 'system' });
    const made = staged.map((i) => `${i.path} (${i.detail}, ${Math.round(i.data.byteLength / 1000)} KB)`);
    return {
      resultNote: `Đã dựng ${contents.length} file, kiểm tra ${CANVAS_WIDTH} × ${CANVAS_HEIGHT}`,
      output: { fileCount: contents.length },
      ...(made.length > 0 ? { event: { summary: `Made images for YouTube: ${made.join(', ')}` } } : {}),
    };
  },
});
