import { z } from 'zod';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { setCutout } from '../agents.queries.js';
import { applyMask, subjectMask } from '../../../lib/placeholder-images.js';
import { readFileBytes, saveFile } from '../../files/files.service.js';

/**
 * Fake: draws a rough subject mask instead of real background removal. The original stays
 * untouched; the mask and the cut-out are new files that point back to it (docs/02 §7).
 */
export const cutoutAgent = defineAgent({
  id: 'cutout',
  needsOption: false,
  inputSchema: z.object({}).passthrough(),
  outputSchema: z.object({ cutCount: z.number().int(), total: z.number().int() }),
  async run(_input, ctx) {
    if (ctx.sourceImages.length === 0) throw new AgentFailure('Chưa có ảnh gốc nào. Thêm ảnh ở thẻ 2 rồi chạy lại.');
    let cutCount = 0;
    for (const image of ctx.sourceImages) {
      if (image.layerKind === 'background' || image.maskFileId) continue;
      const { data } = await readFileBytes(ctx.tx, ctx.storage, image.fileId);
      const mask = await subjectMask(image.width, image.height, image.layerKind === 'character' ? 'person' : 'object');
      const cutout = await applyMask(data, mask);
      const maskFile = await saveFile(ctx.tx, ctx.storage, mask, 'image/png', 'system', { width: image.width, height: image.height });
      const cutoutFile = await saveFile(ctx.tx, ctx.storage, cutout, 'image/png', 'system', { width: image.width, height: image.height });
      await setCutout(ctx.tx, image.id, cutoutFile.id, maskFile.id, 'simulated');
      cutCount += 1;
    }
    const total = ctx.sourceImages.length;
    return {
      resultNote: `Đã cắt nền giả lập ${cutCount} ảnh (mặt nạ thô), xếp ${total} ảnh vào 3 nhóm layer`,
      output: { cutCount, total },
      event: { summary: `Simulated cut-out of ${cutCount} photos (rough placeholder masks, no background-removal model) and sorted ${total} photos into layer groups` },
    };
  },
});
