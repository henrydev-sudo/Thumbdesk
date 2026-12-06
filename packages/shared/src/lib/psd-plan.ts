import type { OptionLabel, PsdOptions, SourceImage } from '../schemas/api.js';
import type { DesignDocument, Layer, LayerEffect, Provenance } from '../schemas/design-document.js';
import { provenanceLabel, provenanceTone, type ProvenanceContext, type ProvenanceTone } from './provenance.js';

export type PsdPlanEntry = {
  key: string;
  /** Exact layer name written into the PSD: "<Group> · <name> [<provenance>]". */
  psdName: string;
  title: string;
  /** Vietnamese one-liner for the "Inside the PSD" list. */
  note: string;
  byLabel: string;
  tone: ProvenanceTone;
  isHidden: boolean;
  render:
    | { type: 'layer'; layerId: string; asText: boolean; separateMask: boolean }
    | { type: 'adjustment'; layerId: string; adjustment: 'brightness/contrast' | 'hue/saturation' }
    /** A layer's own "Light and colour" effect: an adjustment clipped to the layer below it. */
    | { type: 'clippedAdjustment'; layerId: string; effectId: string; adjustment: 'brightness/contrast' | 'hue/saturation' }
    | { type: 'option'; label: OptionLabel }
    | { type: 'original'; sourceImageId: string }
    | { type: 'group' };
  children: PsdPlanEntry[];
};

export type PsdPlanInput = {
  document: DesignDocument;
  psdOptions: PsdOptions;
  rejectedOptions: OptionLabel[];
  sourceImages: SourceImage[];
  /** Labels in PSD names are written without "you": the file is read by third parties. */
  names: Omit<ProvenanceContext, 'viewerUserId'>;
  /** Labels for the on-screen list, written for the viewer. */
  viewerUserId: string;
  /** Name of the user who rejected the other options (the one who picked this one). */
  decidedByName: string;
};

function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '');
}

/** Vietnamese names of the effects Photoshop draws itself as Layer Style. */
const STYLE_NAMES: Record<Exclude<LayerEffect['kind'], 'light'>, string> = { stroke: 'viền', shadow: 'đổ bóng', glow: 'phát sáng ngoài', rimLight: 'sáng viền trong' };

function entryFor(layer: Layer, input: PsdPlanInput): PsdPlanEntry[] {
  const entries = entryForLayer(layer, input);
  const effects = 'effects' in layer ? (layer.effects ?? []) : [];
  const main = entries[0];
  if (effects.length === 0 || !main) return entries;
  const styles = [...new Set(effects.flatMap((e) => (e.kind === 'light' ? [] : [STYLE_NAMES[e.kind]])))];
  if (styles.length > 0) main.note += ` · Layer Style: ${styles.join(', ')}, tắt bật được`;
  const psdLabel = provenanceLabel(layer.provenance, { ...input.names });
  const lights: PsdPlanEntry[] = [];
  // The first light in the list acts first, so it sits lowest in the clipped stack.
  for (const e of effects) {
    if (e.kind !== 'light') continue;
    const hasHueSat = e.hue !== 0 || e.saturation !== 0;
    const hasBc = e.brightness !== 0 || e.contrast !== 0 || !hasHueSat;
    const stack: PsdPlanEntry[] = [];
    const shared = { byLabel: main.byLabel, tone: main.tone, isHidden: main.isHidden || !e.isVisible, children: [] as PsdPlanEntry[] };
    if (hasBc) {
      stack.push({
        ...shared,
        key: `${layer.id}:${e.id}:bc`,
        psdName: `${layer.name} · Light [${psdLabel}]`,
        title: `${layer.name} · Light`,
        note: 'Chỉnh sáng và tương phản chỉ cho layer bên dưới (clipping mask), tắt bật được',
        render: { type: 'clippedAdjustment', layerId: layer.id, effectId: e.id, adjustment: 'brightness/contrast' },
      });
    }
    if (hasHueSat) {
      stack.push({
        ...shared,
        key: `${layer.id}:${e.id}:hs`,
        psdName: `${layer.name} · Light (hue) [${psdLabel}]`,
        title: `${layer.name} · Light (hue)`,
        note: 'Chỉnh tông màu và độ bão hoà chỉ cho layer bên dưới (clipping mask), tắt bật được',
        render: { type: 'clippedAdjustment', layerId: layer.id, effectId: e.id, adjustment: 'hue/saturation' },
      });
    }
    lights.unshift(...stack);
  }
  return [...lights, ...entries];
}

function entryForLayer(layer: Layer, input: PsdPlanInput): PsdPlanEntry[] {
  const psdCtx: ProvenanceContext = { ...input.names };
  const viewCtx: ProvenanceContext = { ...input.names, viewerUserId: input.viewerUserId };
  const prov: Provenance = layer.provenance;
  const psdLabel = provenanceLabel(prov, psdCtx);
  const common = {
    byLabel: provenanceLabel(prov, viewCtx),
    tone: provenanceTone(prov),
    isHidden: !layer.isVisible,
    children: [] as PsdPlanEntry[],
  };
  if (layer.kind === 'adjustment') {
    const out: PsdPlanEntry[] = [];
    const hasHueSat = layer.hue !== 0 || layer.saturation !== 0;
    const hasBc = layer.brightness !== 0 || layer.contrast !== 0 || !hasHueSat;
    const where = layer.region ? ', chỉ trong vùng đã khoanh (mask)' : '';
    if (hasBc) {
      out.push({
        ...common,
        key: `${layer.id}:bc`,
        psdName: `${layer.name} [${psdLabel}]`,
        title: layer.name,
        note: `Layer chỉnh độ sáng và tương phản, tắt bật được${where}`,
        render: { type: 'adjustment', layerId: layer.id, adjustment: 'brightness/contrast' },
      });
    }
    if (hasHueSat) {
      out.push({
        ...common,
        key: `${layer.id}:hs`,
        psdName: `${layer.name} (hue) [${psdLabel}]`,
        title: `${layer.name} (hue)`,
        note: `Layer chỉnh tông màu và độ bão hoà, tắt bật được${where}`,
        render: { type: 'adjustment', layerId: layer.id, adjustment: 'hue/saturation' },
      });
    }
    return out;
  }
  if (layer.kind === 'text') {
    const editable = input.psdOptions.keepTextEditable;
    return [
      {
        ...common,
        key: layer.id,
        psdName: `${layer.name} [${psdLabel}]`,
        title: layer.name,
        note: editable
          ? `Layer chữ còn sửa được · font ${layer.fontFamily}${layer.strokeWidth ? ', viền' : ''}${layer.shadow ? ', bóng' : ''}${layer.cuts?.length ? ' · phần xoá tay thành mask riêng' : ''}`
          : `Chữ đã chuyển thành ảnh, không sửa được${layer.cuts?.length ? ' · phần xoá tay đã áp vào ảnh' : ''}`,
        render: { type: 'layer', layerId: layer.id, asText: editable, separateMask: false },
      },
    ];
  }
  if (layer.kind === 'shape') {
    return [
      {
        ...common,
        key: layer.id,
        psdName: `${layer.name} [${psdLabel}]`,
        title: layer.name,
        note: `Hình vẽ đã chuyển thành ảnh, đổi cỡ và di chuyển được${layer.cuts?.length ? ' · phần xoá tay đã áp vào ảnh' : ''}`,
        render: { type: 'layer', layerId: layer.id, asText: false, separateMask: false },
      },
    ];
  }
  if (layer.kind === 'paint') {
    return [
      {
        ...common,
        key: layer.id,
        psdName: `${layer.name} [${psdLabel}]`,
        title: layer.name,
        note: `Nét vẽ tay đã chuyển thành ảnh, đổi cỡ và di chuyển được${layer.cuts?.length ? ' · phần cắt tay đã áp vào ảnh' : ''}`,
        render: { type: 'layer', layerId: layer.id, asText: false, separateMask: false },
      },
    ];
  }
  if (layer.kind === 'image') {
    const source = prov.sourceImageId ? input.sourceImages.find((s) => s.id === prov.sourceImageId) : undefined;
    const photo = source ? `Ảnh ${baseName(source.originalFileName)}` : prov.origin === 'agent' ? 'Ảnh do AI tạo' : 'Ảnh gộp từ layer bạn làm';
    // A merged picture already holds the mask, so there is no mask left to keep apart.
    const hasMask = Boolean(layer.maskFileId) && !layer.editedFileId;
    const separate = hasMask && input.psdOptions.keepMasks;
    const byHand = [layer.cuts?.length ? 'phần xoá tay' : '', layer.smooths?.length ? 'vùng làm mịn' : '', layer.clones?.length ? 'vùng sao chép' : ''].filter(Boolean);
    if (layer.editedFileId) byHand.unshift('các nét sửa đã gộp');
    const handNote = byHand.length > 0 ? ` · ${byHand.join(', ')} đã áp vào ảnh` : '';
    return [
      {
        ...common,
        key: layer.id,
        psdName: `${layer.name} [${psdLabel}]`,
        title: layer.name,
        note: `${hasMask ? `${photo} · ${separate ? 'mask cắt nền giữ riêng' : 'mask đã áp vào ảnh'}` : photo}${handNote}`,
        render: { type: 'layer', layerId: layer.id, asText: false, separateMask: separate },
      },
    ];
  }
  return [
    {
      ...common,
      key: layer.id,
      psdName: `${layer.name} [${psdLabel}]`,
      title: layer.name,
      note: `Nhóm ${layer.children.length} layer`,
      render: { type: 'group' },
      children: layer.children.flatMap((child) => entryFor(child, input)),
    },
  ];
}

/**
 * The PSD layer list, top to bottom. The export worker writes exactly this list and the
 * Export screen shows exactly this list, so the two cannot drift apart.
 */
export function buildPsdPlan(input: PsdPlanInput): PsdPlanEntry[] {
  const entries = input.document.layers.flatMap((layer) => entryFor(layer, input));
  if (input.rejectedOptions.length > 0) {
    entries.push({
      key: 'rejected',
      psdName: `Rejected options [AI · rejected by ${input.decidedByName}]`,
      title: `Group · Rejected options ${input.rejectedOptions.join(', ')}`,
      note: `Layer ẩn · ${input.rejectedOptions.length} phương án AI đề xuất, bạn không chọn`,
      byLabel: 'AI · you rejected',
      tone: 'agent',
      isHidden: true,
      render: { type: 'group' },
      children: input.rejectedOptions.map((label) => ({
        key: `rejected:${label}`,
        psdName: `Option ${label} [AI · Idea agent]`,
        title: `Option ${label}`,
        note: 'Ảnh phẳng của phương án bị loại',
        byLabel: 'AI · you rejected',
        tone: 'agent' as const,
        isHidden: false,
        render: { type: 'option' as const, label },
        children: [],
      })),
    });
  }
  if (input.psdOptions.embedOriginals && input.sourceImages.length > 0) {
    entries.push({
      key: 'originals',
      psdName: 'Originals [Photos]',
      title: 'Group · Originals',
      note: `Layer ẩn · ${input.sourceImages.length} ảnh gốc chưa chỉnh sửa`,
      byLabel: 'Your photos',
      tone: 'photo',
      isHidden: true,
      render: { type: 'group' },
      children: input.sourceImages.map((s) => ({
        key: `original:${s.id}`,
        psdName: `${baseName(s.originalFileName)} [Photo]`,
        title: baseName(s.originalFileName),
        note: 'Ảnh gốc',
        byLabel: 'Your photo',
        tone: 'photo' as const,
        isHidden: false,
        render: { type: 'original' as const, sourceImageId: s.id },
        children: [],
      })),
    });
  }
  return entries;
}
