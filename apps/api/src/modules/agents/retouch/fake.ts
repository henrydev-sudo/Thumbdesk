import { z } from 'zod';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { characterLayer, imageSize } from '../shared/design-helpers.js';

/** Fake: makes the character 15% bigger, keeping it standing on the same spot. */
export const retouchAgent = defineAgent({
  id: 'retouch',
  needsOption: true,
  inputSchema: z.object({}).passthrough(),
  outputSchema: z.object({}),
  async run(_input, ctx) {
    const layer = ctx.document ? characterLayer(ctx.document) : undefined;
    if (!layer) throw new AgentFailure('Thiết kế chưa có layer nhân vật.');
    const { width, height } = imageSize(layer, ctx.sourceImages);
    const t = layer.transform;
    const factor = 1.15;
    const centerX = t.x + (width * t.scaleX) / 2;
    const bottom = t.y + height * t.scaleY;
    const scaleX = t.scaleX * factor;
    const scaleY = t.scaleY * factor;
    const transform = { ...t, scaleX, scaleY, x: Math.round(centerX - (width * scaleX) / 2), y: Math.round(bottom - height * scaleY) };
    return {
      resultNote: 'Đề xuất phóng to mặt nhân vật',
      output: {},
      proposal: {
        label: 'Retouch agent · bigger face',
        note: 'Mặt to hơn, biểu cảm rõ hơn ở cỡ điện thoại.',
        patch: [{ op: 'updateLayer', layerId: layer.id, changes: { transform } }],
      },
    };
  },
});
