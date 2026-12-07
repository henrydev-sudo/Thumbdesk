import {
  applyFades,
  BUILT_IN_FONTS,
  blendModeOf,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  CURVE_CHANNELS,
  DEFAULT_TEXT_LINE_HEIGHT,
  fadesOf,
  findLayer,
  isBuiltInFont,
  isClippedLayer,
  hasWordSizes,
  PSD_BLEND_NAMES,
  regionPixels,
  styledLines,
  type BlendMode as DesignBlendMode,
  type AdjustmentLayer,
  type DesignDocument,
  type Layer,
  type LayerEffect,
  type OptionLabel,
  type OrgFontInfo,
  type PsdPlanEntry,
  type Region,
  type SourceImage,
  type TextLayer,
} from '@thumbdesk/shared';
import type { BlendMode, Layer as PsdLayer, LayerEffectsInfo, Psd } from 'ag-psd';
import type { Assets } from '@/canvas/assets';
import { bitmapPixels, cutsMaskPixels, layerBox, maskPixels, renderDocument, renderExtrudePixels, renderLayerPixels, textBaselines, textLayout, type LayerPixels } from '@/canvas/render';
import type { PsdWorkerRequest, PsdWorkerResponse } from './psd.worker';

type Rgb = { r: number; g: number; b: number };

/** Parses "#rrggbb", "#rgb" and "rgba(r,g,b,a)". */
export function parseColor(value: string): { rgb: Rgb; alpha: number } {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (hex?.[1]) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return { rgb: { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) }, alpha: 1 };
  }
  const rgba = /^rgba?\(([^)]+)\)$/i.exec(value.trim());
  if (rgba?.[1]) {
    const [r = 0, g = 0, b = 0, a = 1] = rgba[1].split(',').map((p) => Number(p.trim()));
    return { rgb: { r, g, b }, alpha: a };
  }
  return { rgb: { r: 0, g: 0, b: 0 }, alpha: 1 };
}

/** PostScript names for the fonts ThumbDesk uses. */
/**
 * The name Photoshop looks a font up by: the bundled fonts' PostScript names, an uploaded
 * font's own name from its file (docs/12 #3; it has to be installed where the PSD is opened).
 */
function psdFontName(fontFamily: string, orgFonts: readonly Pick<OrgFontInfo, 'ref' | 'postscriptName'>[]): string {
  if (isBuiltInFont(fontFamily)) return BUILT_IN_FONTS[fontFamily].postscriptName;
  return orgFonts.find((f) => f.ref === fontFamily)?.postscriptName ?? fontFamily;
}

function textEffects(layer: TextLayer): LayerEffectsInfo | undefined {
  const scale = Math.abs(layer.transform.scaleY);
  const effects: LayerEffectsInfo = {};
  if (layer.strokeColor && layer.strokeWidth) {
    effects.stroke = [
      { enabled: true, position: 'outside', fillType: 'color', size: { units: 'Pixels', value: layer.strokeWidth * scale }, color: parseColor(layer.strokeColor).rgb, opacity: 1 },
    ];
  }
  if (layer.shadow) {
    const { rgb, alpha } = parseColor(layer.shadow.color);
    if (alpha > 0) {
      const distance = Math.hypot(layer.shadow.x, layer.shadow.y) * scale;
      // Photoshop's angle points at the light, the opposite of the shadow offset.
      const angle = Math.round((Math.atan2(layer.shadow.y, -layer.shadow.x) * 180) / Math.PI);
      effects.dropShadow = [
        { enabled: true, color: rgb, opacity: alpha, angle, distance: { units: 'Pixels', value: distance }, size: { units: 'Pixels', value: layer.shadow.blur * scale }, useGlobalLight: false },
      ];
    }
  }
  if (layer.fillGradient) {
    const g = layer.fillGradient;
    const stop = (color: string, location: number) => ({ color: parseColor(color).rgb, location, midpoint: 0.5 });
    effects.gradientOverlay = [
      {
        enabled: true,
        blendMode: 'normal',
        opacity: 1,
        align: true,
        scale: 1,
        type: 'linear',
        // Photoshop's angle turns the other way: 90 runs from the bottom up.
        angle: -g.angle,
        gradient: { name: 'ThumbDesk', type: 'solid', colorStops: [stop(g.from, 0), stop(g.to, 1)], opacityStops: [{ opacity: 1, location: 0, midpoint: 0.5 }, { opacity: 1, location: 1, midpoint: 0.5 }] },
      },
    ];
  }
  return effects.stroke || effects.dropShadow || effects.gradientOverlay ? effects : undefined;
}

const px = (value: number) => ({ units: 'Pixels' as const, value });

/**
 * The layer's outline, shadow, glow and rim light as Photoshop Layer Style, hidden ones
 * switched off, so Photoshop draws them and they stay editable. Photoshop has one outer and
 * one inner glow per layer: the first visible one is kept. Effect sizes are canvas pixels.
 */
function styleEffects(layer: Layer): LayerEffectsInfo | undefined {
  const all: LayerEffect[] = 'effects' in layer ? (layer.effects ?? []) : [];
  const out: LayerEffectsInfo = {};
  const firstOf = <K extends LayerEffect['kind']>(kind: K) => {
    const list = all.filter((e): e is Extract<LayerEffect, { kind: K }> => e.kind === kind);
    return list.find((e) => e.isVisible) ?? list[0];
  };
  for (const e of all) {
    if (e.kind === 'stroke') {
      (out.stroke ??= []).push({ enabled: e.isVisible, position: 'outside', fillType: 'color', size: px(e.size), color: parseColor(e.color).rgb, opacity: e.opacity });
    } else if (e.kind === 'shadow') {
      // Photoshop's angle points at the light, opposite the way the shadow falls.
      const angle = ((((180 - e.angle) % 360) + 540) % 360) - 180;
      (out.dropShadow ??= []).push({ enabled: e.isVisible, color: parseColor(e.color).rgb, opacity: e.opacity, angle, distance: px(e.distance), size: px(e.blur), useGlobalLight: false, blendMode: 'multiply' });
    }
  }
  const glow = firstOf('glow');
  if (glow) out.outerGlow = { enabled: glow.isVisible, color: parseColor(glow.color).rgb, opacity: glow.opacity, size: px(glow.size), blendMode: 'screen' };
  const rim = firstOf('rimLight');
  if (rim) out.innerGlow = { enabled: rim.isVisible, color: parseColor(rim.color).rgb, opacity: rim.opacity, size: px(rim.size), source: 'edge', blendMode: 'screen' };
  return out.stroke || out.dropShadow || out.outerGlow || out.innerGlow ? out : undefined;
}

/** Text effects first (the text's own outline and shadow), then the layer's effects after them. */
function mergeEffects(a: LayerEffectsInfo | undefined, b: LayerEffectsInfo | undefined): LayerEffectsInfo | undefined {
  if (!a || !b) return a ?? b;
  return {
    ...b,
    ...(a.stroke || b.stroke ? { stroke: [...(a.stroke ?? []), ...(b.stroke ?? [])] } : {}),
    ...(a.dropShadow || b.dropShadow ? { dropShadow: [...(a.dropShadow ?? []), ...(b.dropShadow ?? [])] } : {}),
  };
}

function pixelLayer(px: LayerPixels | null): Pick<PsdLayer, 'left' | 'top' | 'imageData'> {
  if (!px) return {};
  return { left: px.left, top: px.top, imageData: { width: px.width, height: px.height, data: px.data } };
}

function textData(layer: TextLayer, orgFonts: PsdSources['orgFonts']): NonNullable<PsdLayer['text']> {
  const t = layer.transform;
  const rad = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Baseline origin of the first line, in document coordinates: its left end, its middle or
  // its right end, the point Photoshop justifies the lines around.
  const align = layer.align ?? 'left';
  const { inner } = textLayout(layer);
  const stroke = layer.strokeColor && layer.strokeWidth ? layer.strokeWidth : 0;
  const lx = (stroke + inner * (align === 'center' ? 0.5 : align === 'right' ? 1 : 0)) * t.scaleX;
  const ly = (textBaselines(layer)[0] ?? 0) * t.scaleY;
  const x = t.x + lx * cos - ly * sin;
  const y = t.y + lx * sin + ly * cos;
  return {
    text: layer.text,
    transform: [cos * t.scaleX, sin * t.scaleX, -sin * t.scaleY, cos * t.scaleY, x, y],
    style: {
      font: { name: psdFontName(layer.fontFamily, orgFonts ?? []) },
      fontSize: layer.fontSize,
      fillColor: parseColor(layer.fill).rgb,
      leading: layer.fontSize * (layer.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT),
      // Photoshop counts tracking in thousandths of the font size.
      ...(layer.letterSpacing ? { tracking: Math.round((layer.letterSpacing / layer.fontSize) * 1000) } : {}),
      // Photoshop's faux italic is the same kind of slant ThumbDesk draws.
      ...(layer.italic ? { fauxItalic: true } : {}),
    },
    paragraphStyle: { justification: align },
    ...(layer.styles?.length ? { styleRuns: styleRuns(layer) } : {}),
  };
}

/**
 * The coloured and sized words as Photoshop style runs: every letter (line breaks too) in a
 * run, in order. With word sizes (docs/11) each run has its own font size, and every run of a
 * line has the distance from the baseline above as its leading: Photoshop moves a line down
 * by the largest leading on it, so its baselines land where ThumbDesk draws them.
 */
function styleRuns(layer: TextLayer): NonNullable<NonNullable<PsdLayer['text']>['styleRuns']> {
  const lines = styledLines(layer);
  const sized = hasWordSizes(layer);
  const baselines = sized ? textBaselines(layer) : [];
  const ownLeading = layer.fontSize * (layer.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT);
  return lines.flatMap(({ runs }, i) => {
    const leading = i === 0 ? ownLeading * Math.max(1, ...runs.map((r) => r.size)) : (baselines[i] ?? 0) - (baselines[i - 1] ?? 0);
    const sizeOf = (size: number) => (sized ? { fontSize: layer.fontSize * size, leading } : {});
    const out = runs.map((r) => ({ length: r.text.length, style: { fillColor: parseColor(r.fill ?? layer.fill).rgb, ...sizeOf(r.size) } }));
    // The line break belongs to the run before it.
    if (i < lines.length - 1) {
      const last = out[out.length - 1];
      if (last) last.length += 1;
      else out.push({ length: 1, style: { fillColor: parseColor(layer.fill).rgb, ...sizeOf(1) } });
    }
    return out;
  });
}

/** The layer's fades as a whole-canvas PSD mask: white where it shows, darker where it fades (docs/11). Null without fades. */
function fadeMask(layer: Layer, assets: Assets): LayerPixels | null {
  const fades = fadesOf(layer);
  if (fades.length === 0) return null;
  const data = new Uint8ClampedArray(CANVAS_WIDTH * CANVAS_HEIGHT * 4).fill(255);
  const sheet = { left: 0, top: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, data };
  applyFades(sheet, fades, layer.transform, layerBox(layer, assets), 1);
  // The share ended up in alpha; a PSD mask reads it as grey.
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] ?? 255;
    data[i] = a;
    data[i + 1] = a;
    data[i + 2] = a;
    data[i + 3] = 255;
  }
  return { left: 0, top: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, data };
}

/** Two masks multiplied, over the whole canvas; outside a mask's rectangle counts as its default grey. */
function multiplyMasks(a: NonNullable<PsdLayer['mask']>, b: LayerPixels): NonNullable<PsdLayer['mask']> {
  const data = new Uint8ClampedArray(b.data);
  const left = a.left ?? 0;
  const top = a.top ?? 0;
  const width = a.imageData?.width ?? 0;
  const height = a.imageData?.height ?? 0;
  for (let y = 0; y < CANVAS_HEIGHT; y += 1) {
    for (let x = 0; x < CANVAS_WIDTH; x += 1) {
      const inside = x >= left && y >= top && x < left + width && y < top + height;
      const v = inside ? (a.imageData?.data[((y - top) * width + (x - left)) * 4] ?? 0) : (a.defaultColor ?? 0);
      const i = (y * CANVAS_WIDTH + x) * 4;
      const m = Math.round(((data[i] ?? 0) * v) / 255);
      data[i] = m;
      data[i + 1] = m;
      data[i + 2] = m;
    }
  }
  return { left: 0, top: 0, right: CANVAS_WIDTH, bottom: CANVAS_HEIGHT, defaultColor: 0, imageData: { width: CANVAS_WIDTH, height: CANVAS_HEIGHT, data } };
}

/** Blend mode, clipping and fades (docs/11) on a PSD pixel or text layer. */
function withLayerExtras(out: PsdLayer, layer: Layer, assets: Assets): PsdLayer {
  const mode: DesignBlendMode = blendModeOf(layer);
  const next: PsdLayer = { ...out };
  if (mode !== 'normal') next.blendMode = PSD_BLEND_NAMES[mode] as BlendMode;
  if (isClippedLayer(layer)) next.clipping = true;
  const fades = fadeMask(layer, assets);
  if (fades) {
    next.mask = next.mask ? multiplyMasks(next.mask, fades) : { left: 0, top: 0, right: CANVAS_WIDTH, bottom: CANVAS_HEIGHT, defaultColor: 0, imageData: { width: fades.width, height: fades.height, data: fades.data } };
  }
  return next;
}

/** The picture under an adjustment with the adjustment applied, inside its region (docs/11). */
function bakedAdjustment(doc: DesignDocument, layer: AdjustmentLayer, assets: Assets): LayerPixels | null {
  const index = doc.layers.findIndex((l) => l.id === layer.id);
  if (index < 0) return null;
  const flat = flatOption({ ...doc, layers: doc.layers.slice(index).map((l, i) => (i === 0 ? { ...l, isVisible: true } : l)) }, assets);
  const area = layer.region ? regionPixels(layer.region, 1, CANVAS_WIDTH, CANVAS_HEIGHT) : { left: 0, top: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT };
  if (!area) return null;
  const data = new Uint8ClampedArray(area.width * area.height * 4);
  for (let y = 0; y < area.height; y += 1) {
    const from = ((area.top + y) * CANVAS_WIDTH + area.left) * 4;
    data.set(flat.data.subarray(from, from + area.width * 4), y * area.width * 4);
  }
  return { ...area, data };
}

function adjustmentData(
  layer: Pick<AdjustmentLayer, 'brightness' | 'contrast' | 'saturation' | 'hue'> & Partial<Pick<AdjustmentLayer, 'curves'>>,
  which: 'brightness/contrast' | 'hue/saturation' | 'curves',
): NonNullable<PsdLayer['adjustment']> {
  if (which === 'brightness/contrast') return { type: 'brightness/contrast', brightness: layer.brightness, contrast: layer.contrast, useLegacy: false };
  // Photoshop's channels in order: the master (RGB), then red, green and blue; an empty channel is left out.
  if (which === 'curves') return { type: 'curves', channels: CURVE_CHANNELS.map((c) => (layer.curves?.[c] ?? []).map((p) => ({ input: p.x, output: p.y }))) };
  return { type: 'hue/saturation', master: { hue: layer.hue, saturation: layer.saturation, lightness: 0 } };
}

/** White inside the region, black (hidden) everywhere else: the adjustment only acts in the region. */
function regionMask(region: Region): NonNullable<PsdLayer['mask']> {
  const onCanvas = regionPixels(region, 1, CANVAS_WIDTH, CANVAS_HEIGHT);
  // A region that is off the canvas becomes one black pixel: the adjustment acts nowhere.
  const area = onCanvas ?? { left: 0, top: 0, width: 1, height: 1 };
  const data = new Uint8ClampedArray(area.width * area.height * 4).fill(255);
  if (!onCanvas) data.fill(0, 0, 3);
  return { left: area.left, top: area.top, right: area.left + area.width, bottom: area.top + area.height, defaultColor: 0, imageData: { width: area.width, height: area.height, data } };
}

export type PsdSources = {
  document: DesignDocument;
  assets: Assets;
  sourceImages: SourceImage[];
  optionDocuments: Partial<Record<OptionLabel, { document: DesignDocument; assets: Assets }>>;
  /** The organisation's uploaded fonts, for their PostScript names. */
  orgFonts?: readonly Pick<OrgFontInfo, 'ref' | 'postscriptName'>[];
};

function flatOption(doc: DesignDocument, assets: Assets): LayerPixels {
  const canvas = new OffscreenCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is not available');
  renderDocument(ctx, doc, assets, { scale: 1, background: '#000000' });
  return { left: 0, top: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, data: ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data };
}

function toPsdLayer(entry: PsdPlanEntry, src: PsdSources): PsdLayer {
  const base: PsdLayer = { name: entry.psdName, hidden: entry.isHidden };
  const r = entry.render;
  if (r.type === 'group') return { ...base, opened: !entry.isHidden, children: entry.children.map((c) => toPsdLayer(c, src)).reverse() };
  if (r.type === 'option') {
    const opt = src.optionDocuments[r.label];
    return { ...base, ...pixelLayer(opt ? flatOption(opt.document, opt.assets) : null) };
  }
  if (r.type === 'original') {
    const source = src.sourceImages.find((s) => s.id === r.sourceImageId);
    const img = source ? src.assets.get(source.fileId) : undefined;
    return { ...base, ...pixelLayer(img ? bitmapPixels(img) : null) };
  }
  const layer = findLayer(src.document, r.layerId);
  if (!layer) return base;
  const opacity = layer.opacity;
  if (r.type === 'bakedAdjustment' && layer.kind === 'adjustment') {
    return { ...base, ...pixelLayer(bakedAdjustment(src.document, layer, src.assets)) };
  }
  if (r.type === 'adjustment' && layer.kind === 'adjustment') {
    return { ...base, opacity, adjustment: adjustmentData(layer, r.adjustment), ...(layer.region ? { mask: regionMask(layer.region) } : {}) };
  }
  if (r.type === 'extrudeBaked') {
    // The 3D depth (docs/12 #8): a picture under the layer, at the layer's opacity, as the canvas draws it.
    return { ...base, opacity, ...pixelLayer(renderExtrudePixels(layer, r.effectId, src.assets)) };
  }
  if (r.type === 'clippedAdjustment') {
    const light = 'effects' in layer ? layer.effects?.find((e) => e.id === r.effectId) : undefined;
    return light?.kind === 'light' ? { ...base, clipping: true, adjustment: adjustmentData(light, r.adjustment) } : base;
  }
  if (r.type !== 'layer') return base;
  const out = withLayerExtras(layerEntry(base, layer, r, src), layer, src.assets);
  const effects = mergeEffects(out.effects, styleEffects(layer));
  return effects ? { ...out, effects } : out;
}

function layerEntry(base: PsdLayer, layer: Layer, r: Extract<PsdPlanEntry['render'], { type: 'layer' }>, src: PsdSources): PsdLayer {
  const opacity = layer.opacity;
  if (layer.kind === 'text') {
    if (r.asText) {
      const effects = textEffects(layer);
      // Photoshop draws editable text itself, so the hand-cut parts go into a layer mask.
      const cuts = cutsMaskPixels(layer);
      const out: PsdLayer = { ...base, opacity, ...pixelLayer(renderLayerPixels({ ...layer, cuts: undefined }, src.assets, { applyMask: false, textEffects: false })), text: textData(layer, src.orgFonts), ...(effects ? { effects } : {}) };
      if (cuts) out.mask = { left: 0, top: 0, right: cuts.width, bottom: cuts.height, defaultColor: 255, imageData: { width: cuts.width, height: cuts.height, data: cuts.data } };
      return out;
    }
    return { ...base, opacity, ...pixelLayer(renderLayerPixels(layer, src.assets, { applyMask: false, textEffects: true })) };
  }
  if (layer.kind === 'shape' || layer.kind === 'paint') return { ...base, opacity, ...pixelLayer(renderLayerPixels(layer, src.assets, { applyMask: false, textEffects: true })) };
  if (layer.kind === 'image') {
    const pixels = renderLayerPixels(layer, src.assets, { applyMask: !r.separateMask, textEffects: true });
    const out: PsdLayer = { ...base, opacity, ...pixelLayer(pixels) };
    if (r.separateMask) {
      const mask = maskPixels(layer, src.assets);
      if (mask) out.mask = { left: mask.left, top: mask.top, right: mask.left + mask.width, bottom: mask.top + mask.height, defaultColor: 0, imageData: { width: mask.width, height: mask.height, data: mask.data } };
    }
    return out;
  }
  return base;
}

function collectBuffers(layers: PsdLayer[] | undefined, into: Set<ArrayBufferLike>): void {
  for (const l of layers ?? []) {
    if (l.imageData) into.add(l.imageData.data.buffer);
    if (l.mask?.imageData) into.add(l.mask.imageData.data.buffer);
    collectBuffers(l.children, into);
  }
}

/**
 * Writes design.psd from the same plan the "Inside the PSD" list shows. Pixels are drawn
 * here with the shared renderer; the ag-psd encoding runs in a Web Worker.
 */
export async function buildPsd(plan: PsdPlanEntry[], src: PsdSources): Promise<Blob> {
  const composite = flatOption(src.document, src.assets);
  const psd: Psd = {
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    imageData: { width: composite.width, height: composite.height, data: composite.data },
    // ag-psd lists layers bottom to top; the plan is top to bottom.
    children: plan.map((entry) => toPsdLayer(entry, src)).reverse(),
  };
  const buffers = new Set<ArrayBufferLike>([composite.data.buffer]);
  collectBuffers(psd.children, buffers);
  const worker = new Worker(new URL('./psd.worker.ts', import.meta.url), { type: 'module' });
  try {
    const result = await new Promise<PsdWorkerResponse>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<PsdWorkerResponse>) => resolve(e.data);
      worker.onerror = (e) => reject(new Error(e.message || 'PSD worker failed'));
      const request: PsdWorkerRequest = { psd };
      worker.postMessage(request, [...buffers].filter((b): b is ArrayBuffer => b instanceof ArrayBuffer));
    });
    if (!result.ok) throw new Error(result.message);
    return new Blob([result.buffer], { type: 'image/vnd.adobe.photoshop' });
  } finally {
    worker.terminate();
  }
}
