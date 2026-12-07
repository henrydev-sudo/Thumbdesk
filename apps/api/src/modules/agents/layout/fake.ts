import { z } from 'zod';
import { CANVAS_WIDTH, type DocumentPatch } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { estimateTextWidth, imageSize } from '../shared/design-helpers.js';
import { focusLayerIdOf, requireFocusLayer, simulatedPlacement } from './focus.js';

/**
 * Fake: mirrors the layout left-to-right. The background stays where it is. With
 * `{ focusLayerId }` ("Place with AI") it places only that photo.
 */
export const layoutAgent = defineAgent({
  id: 'layout',
  needsOption: true,
  inputSchema: z.object({}).passthrough(),
  outputSchema: z.object({}),
  async run(input, ctx) {
    const doc = ctx.document;
    if (!doc) throw new AgentFailure('Chưa có thiết kế để sắp bố cục.');
    const focusLayerId = focusLayerIdOf(input);
    if (focusLayerId) {
      const layer = requireFocusLayer(doc, focusLayerId);
      return {
        resultNote: `Đã đề xuất chỗ đặt ${layer.name}`,
        output: {},
        proposal: { label: `Layout agent · placed ${layer.name}`.slice(0, 80), note: 'Đặt ảnh vừa thêm đứng trên mép dưới, phía không có chữ.', patch: simulatedPlacement(doc, layer, ctx) },
      };
    }
    const patch: DocumentPatch = [];
    for (const layer of doc.layers) {
      if (layer.isLocked || (layer.kind !== 'image' && layer.kind !== 'text')) continue;
      const width = layer.kind === 'text' ? estimateTextWidth(layer) : imageSize(layer, ctx.sourceImages, ctx.pictureSizes).width * layer.transform.scaleX;
      patch.push({ op: 'updateLayer', layerId: layer.id, changes: { transform: { ...layer.transform, x: Math.round(CANVAS_WIDTH - layer.transform.x - width) } } });
    }
    if (patch.length === 0) throw new AgentFailure('Không có layer nào di chuyển được. Mở khoá layer rồi chạy lại.');
    return {
      resultNote: 'Đã đề xuất đổi bên bố cục',
      output: {},
      proposal: { label: 'Layout agent · mirrored the layout', note: 'Đổi bên: nhân vật và xe hoán vị trí, chữ căn theo.', patch },
    };
  },
});
