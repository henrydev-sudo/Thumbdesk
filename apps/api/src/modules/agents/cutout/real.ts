import { isCutKind, type LayerKind } from '@thumbdesk/shared';
import sharp from 'sharp';
import { z } from 'zod';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { setCutout } from '../agents.queries.js';
import { applyMask, subjectMask as placeholderMask } from '../../../lib/placeholder-images.js';
import { readFileBytes, saveFile } from '../../files/files.service.js';
import { getImageProvider } from '../providers/index.js';
import { currentSettings } from '../settings-cache.js';
import { NoSubjectError } from '../providers/image-provider.js';
import { ownTransparency } from './own-transparency.js';

/** `image` is null for a photo uploaded with a transparent background: it is used as it is. */
type CutResult = { sourceImageId: string; image: Buffer | null; mask: Buffer; width: number; height: number; method: 'model' | 'simulated' | 'user' };

/** Photos still to cut: never backgrounds or graphics; a simulated mask is replaced by a real one. */
function needsCut(source: { layerKind: LayerKind; maskFileId: string | null; cutoutMethod: string | null }): boolean {
  return isCutKind(source.layerKind) && (!source.maskFileId || source.cutoutMethod === 'simulated');
}

/**
 * Turns whatever the model returned (grey-on-black, or a picture with transparency) into
 * the app's mask format: white pixels whose alpha is the subject, at the photo's size.
 */
export async function toAlphaMask(modelMask: Buffer, width: number, height: number): Promise<Buffer> {
  const resized = sharp(modelMask).resize(width, height, { fit: 'fill' });
  const meta = await sharp(modelMask).metadata();
  let alpha: Buffer;
  if (meta.hasAlpha) {
    const stats = await sharp(modelMask).stats();
    const alphaStats = stats.channels[stats.channels.length - 1];
    const usesAlpha = alphaStats !== undefined && alphaStats.min < 255;
    alpha = usesAlpha ? await resized.extractChannel('alpha').raw().toBuffer() : await resized.removeAlpha().greyscale().raw().toBuffer();
  } else {
    alpha = await resized.greyscale().raw().toBuffer();
  }
  if (alpha.length !== width * height) throw new AgentFailure('Mặt nạ cắt nền có kích thước lạ. Chạy lại.');
  const white = Buffer.alloc(width * height * 3, 255);
  return sharp(white, { raw: { width, height, channels: 3 } })
    .joinChannel(alpha, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
}

/**
 * Real cutout: a background-removal model returns a subject mask for each character and
 * prop photo. The original stays untouched; the mask and the cut-out are new files that
 * point back to it (docs/02 §7). Background photos are never cut. A mask the fake agent made
 * ("Simulated cut-out") is replaced; designs made before keep their layers until the user
 * creates the options again.
 */
export const cutoutAgent = defineAgent<Record<string, unknown>, { cutCount: number; total: number }, CutResult[]>({
  id: 'cutout',
  needsOption: false,
  inputSchema: z.object({}).passthrough(),
  outputSchema: z.object({ cutCount: z.number().int(), total: z.number().int() }),
  async prepare(_input, ctx) {
    if (ctx.sourceImages.length === 0) throw new AgentFailure('Chưa có ảnh gốc nào. Thêm ảnh ở thẻ 2 rồi chạy lại.');
    const results: CutResult[] = [];
    for (const source of ctx.sourceImages) {
      if (!needsCut(source)) continue;
      const { data } = await readFileBytes(ctx.tx, ctx.storage, source.fileId);
      // Already cut out by the user: nothing is sent to the model.
      const own = await ownTransparency(data);
      if (own) {
        results.push({ sourceImageId: source.id, image: null, ...own, method: 'user' });
        continue;
      }
      // Oriented like the browser shows it, so the mask lines up with the photo on screen.
      const oriented = await sharp(data).rotate().png().toBuffer({ resolveWithObject: true });
      const { width, height } = oriented.info;
      let modelMask: Buffer;
      try {
        modelMask = await getImageProvider().subjectMask(oriented.data, { model: currentSettings('cutout').imageModel ?? undefined });
      } catch (error) {
        if (!(error instanceof NoSubjectError)) throw error;
        // Nothing to lift in this photo. It keeps the rough mask it has, or gets one, labelled simulated.
        if (!source.maskFileId) {
          const rough = await placeholderMask(width, height, source.layerKind === 'character' ? 'person' : 'object');
          results.push({ sourceImageId: source.id, image: oriented.data, mask: rough, width, height, method: 'simulated' });
        }
        continue;
      }
      const mask = await toAlphaMask(modelMask, width, height);
      results.push({ sourceImageId: source.id, image: oriented.data, mask, width, height, method: 'model' });
    }
    return results;
  },
  async run(_input, ctx, prepared) {
    let cutCount = 0;
    let providedCount = 0;
    let roughCount = 0;
    for (const item of prepared) {
      const source = ctx.sourceImages.find((s) => s.id === item.sourceImageId);
      // Removed, or cut by the model in another run in the meantime: leave it alone.
      if (!source || !needsCut(source)) continue;
      const size = { width: item.width, height: item.height };
      const maskFile = await saveFile(ctx.tx, ctx.storage, item.mask, 'image/png', 'system', size);
      if (!item.image) {
        await setCutout(ctx.tx, source.id, source.fileId, maskFile.id, 'user');
        providedCount += 1;
        continue;
      }
      const cutout = await applyMask(item.image, item.mask);
      const cutoutFile = await saveFile(ctx.tx, ctx.storage, cutout, 'image/png', 'system', size);
      await setCutout(ctx.tx, source.id, cutoutFile.id, maskFile.id, item.method === 'simulated' ? 'simulated' : 'model');
      if (item.method === 'simulated') roughCount += 1;
      else cutCount += 1;
    }
    const total = ctx.sourceImages.length;
    return {
      resultNote: `Đã cắt nền ${cutCount} ảnh${providedCount > 0 ? `, dùng nguyên ${providedCount} ảnh nền trong suốt bạn tải lên` : ''}, xếp ${total} ảnh vào 3 nhóm layer${roughCount > 0 ? `. ${roughCount} ảnh không thấy chủ thể rõ nên đang dùng mặt nạ thô giả lập; bạn đổi ảnh rõ chủ thể hơn hoặc tải ảnh PNG nền trong suốt` : ''}`,
      output: { cutCount, total },
      event: { summary: `Cut out ${cutCount} photos with the background-removal model${roughCount > 0 ? `, ${roughCount} photos with no clear subject got a rough simulated mask` : ''}${providedCount > 0 ? `, used ${providedCount} photos uploaded with a transparent background as they are` : ''} and sorted ${total} photos into layer groups` },
    };
  },
});
