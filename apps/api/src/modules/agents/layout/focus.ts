import { CANVAS_HEIGHT, CANVAS_WIDTH, type DesignDocument, type DocumentPatch, type ImageLayer } from '@thumbdesk/shared';
import { AgentFailure, type AgentContext } from '../agent-types.js';
import { estimateTextWidth, imageSize, mainText } from '../shared/design-helpers.js';

/**
 * "Place with AI" (docs/12 #15): right after the user adds a photo, the layout agent places
 * only that layer. The input names it; the proposal may change nothing else.
 */

/** The layer the run is about, from `{ focusLayerId }`; undefined for an ordinary layout run. */
export function focusLayerIdOf(input: Record<string, unknown>): string | undefined {
  return typeof input.focusLayerId === 'string' && input.focusLayerId.length > 0 ? input.focusLayerId : undefined;
}

/** The photo layer to place: it must be on the design, a photo, and unlocked. */
export function requireFocusLayer(doc: DesignDocument, layerId: string): ImageLayer {
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer) throw new AgentFailure('Không thấy ảnh vừa thêm trên thiết kế. Có thể bạn đã xoá hoặc gom nó vào nhóm.');
  if (layer.kind !== 'image') throw new AgentFailure('Place with AI chỉ đặt layer ảnh.');
  if (layer.isLocked) throw new AgentFailure('Ảnh này đang khoá. Bạn mở khoá rồi bấm lại.');
  return layer;
}

/** Keeps only the ops that change the focus layer: no other layer moves, nothing is added. */
export function onlyFocus(patch: DocumentPatch, layerId: string): DocumentPatch {
  return patch.filter((op) => op.op === 'updateLayer' && op.layerId === layerId);
}

/**
 * The simulated placement: the photo about 70% of the canvas tall, standing on the bottom
 * edge, on the side away from the main text.
 */
export function simulatedPlacement(doc: DesignDocument, layer: ImageLayer, ctx: Pick<AgentContext, 'sourceImages' | 'pictureSizes'>): DocumentPatch {
  const size = imageSize(layer, ctx.sourceImages, ctx.pictureSizes);
  const scale = (CANVAS_HEIGHT * 0.7) / Math.max(1, size.height);
  const width = size.width * scale;
  const text = mainText(doc);
  const textCentre = text ? text.transform.x + estimateTextWidth(text) / 2 : CANVAS_WIDTH / 2;
  // A mirrored photo (negative scale) keeps its mirroring and is anchored at its right edge.
  const sign = layer.transform.scaleX < 0 ? -1 : 1;
  const left = textCentre < CANVAS_WIDTH / 2 ? CANVAS_WIDTH - width - 40 : 40;
  const transform = { ...layer.transform, x: Math.round(sign < 0 ? left + width : left), y: Math.round(CANVAS_HEIGHT - size.height * scale), scaleX: sign * scale, scaleY: scale };
  return [{ op: 'updateLayer', layerId: layer.id, changes: { transform } }];
}
