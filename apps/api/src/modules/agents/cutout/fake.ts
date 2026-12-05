import { isCutKind } from '@thumbdesk/shared';
import { z } from 'zod';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { setCutout } from '../agents.queries.js';
import { applyMask, subjectMask } from '../../../lib/placeholder-images.js';
import { readFileBytes, saveFile } from '../../files/files.service.js';
import { ownTransparency } from './own-transparency.js';

/**
 * Fake: no background-removal model. A photo uploaded with a transparent background is
 * already cut out and is used as it is (method "user"). Any other photo gets a rough
 * placeholder mask, recorded and labelled as simulated. The original stays untouched; the
 * mask and the cut-out are new files that point back to it (docs/02 §7).
 */
export const cutoutAgent = defineAgent({
  id: 'cutout',
  needsOption: false,
  inputSchema: z.object({}).passthrough(),
  outputSchema: z.object({ cutCount: z.number().int(), total: z.number().int(), providedCount: z.number().int().optional() }),
  async run(_input, ctx) {
    if (ctx.sourceImages.length === 0) throw new AgentFailure('Chưa có ảnh gốc nào. Thêm ảnh ở thẻ 2 rồi chạy lại.');
    let cutCount = 0;
    let providedCount = 0;
    for (const image of ctx.sourceImages) {
      // Backgrounds and graphics are never cut; a real cut-out (by a model, or the user's own) is kept.
      if (!isCutKind(image.layerKind) || image.cutoutMethod === 'model' || image.cutoutMethod === 'user') continue;
      const { data } = await readFileBytes(ctx.tx, ctx.storage, image.fileId);
      const own = await ownTransparency(data);
      if (own) {
        // The uploaded file itself is the cut-out; only its silhouette is stored as a new file.
        const maskFile = await saveFile(ctx.tx, ctx.storage, own.mask, 'image/png', 'system', { width: own.width, height: own.height });
        await setCutout(ctx.tx, image.id, image.fileId, maskFile.id, 'user');
        providedCount += 1;
        continue;
      }
      if (image.maskFileId) continue;
      const mask = await subjectMask(image.width, image.height, image.layerKind === 'character' ? 'person' : 'object');
      const cutout = await applyMask(data, mask);
      const maskFile = await saveFile(ctx.tx, ctx.storage, mask, 'image/png', 'system', { width: image.width, height: image.height });
      const cutoutFile = await saveFile(ctx.tx, ctx.storage, cutout, 'image/png', 'system', { width: image.width, height: image.height });
      await setCutout(ctx.tx, image.id, cutoutFile.id, maskFile.id, 'simulated');
      cutCount += 1;
    }
    const total = ctx.sourceImages.length;
    // Photos whose mask is a placeholder after this run, whenever it was drawn.
    const simulatedCount = ctx.sourceImages.filter((s) => isCutKind(s.layerKind) && s.cutoutMethod !== 'model' && s.cutoutMethod !== 'user').length - providedCount;
    const notes = [
      providedCount > 0 ? `Dùng nguyên ${providedCount} ảnh nền trong suốt bạn tải lên.` : '',
      simulatedCount > 0
        ? `${simulatedCount} ảnh đang cắt nền giả lập bằng mặt nạ thô, chưa phải cắt nền thật. Bạn có thể tải ảnh PNG nền trong suốt để dùng ngay làm ảnh đã cắt nền.`
        : '',
      simulatedCount === 0 && providedCount === 0 ? 'Không có ảnh nào cần cắt nền.' : '',
    ].filter(Boolean);
    const steps = [
      providedCount > 0 ? `Used ${providedCount} photos uploaded with a transparent background as they are` : '',
      cutCount > 0 ? `Simulated cut-out of ${cutCount} photos (rough placeholder masks, no background-removal model)` : '',
    ].filter(Boolean);
    return {
      resultNote: notes.join(' '),
      output: { cutCount, total, providedCount },
      event: { summary: `${steps.length > 0 ? steps.join('; ') : 'No new photo to cut out'}; sorted ${total} photos into layer groups` },
    };
  },
});
