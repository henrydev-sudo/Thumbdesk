import { z } from 'zod';
import { uuidv7, type DocumentPatch } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { adjustment, textLayers } from '../shared/design-helpers.js';

const inputSchema = z.object({ mode: z.enum(['design', 'fix']).default('design') }).passthrough();

/** Fake: adds or tunes one "light and color" adjustment layer under the text. */
export const colorAgent = defineAgent({
  id: 'color',
  needsOption: true,
  inputSchema,
  outputSchema: z.object({}),
  async run(input, ctx) {
    const doc = ctx.document;
    if (!doc) throw new AgentFailure('Chưa có thiết kế để chỉnh màu.');
    const values = input.mode === 'fix'
      ? { brightness: 8, contrast: 22, saturation: 18, hue: 24 }
      : { brightness: 14, contrast: 18, saturation: 10, hue: 0 };
    const existing = adjustment(doc);
    let patch: DocumentPatch;
    if (existing) {
      const same = existing.brightness === values.brightness && existing.hue === values.hue;
      patch = [{ op: 'updateLayer', layerId: existing.id, changes: same ? { brightness: 0, contrast: 0, saturation: 0, hue: 0 } : values }];
    } else {
      patch = [
        {
          op: 'addLayer',
          index: textLayers(doc).length,
          layer: {
            id: uuidv7(),
            kind: 'adjustment',
            name: 'Adjustment · light and color',
            isVisible: true,
            isLocked: false,
            opacity: 1,
            transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
            provenance: { origin: 'agent', agentId: 'color' },
            ...values,
          },
        },
      ];
    }
    const isFix = input.mode === 'fix';
    return {
      resultNote: isFix ? 'Đề xuất đổi tông nền cho khác đối thủ' : 'Đề xuất chỉnh sáng và màu',
      output: {},
      proposal: {
        label: isFix ? 'Color agent · different from competitors' : 'Color agent · light and color',
        note: isFix ? 'Đổi tông màu để không trùng với thumbnail đối thủ cùng chủ đề.' : 'Chỉnh sáng và màu cho chủ thể khớp với nền.',
        patch,
      },
    };
  },
});
