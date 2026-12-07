import { CANVAS_HEIGHT, CANVAS_WIDTH, diacriticClashes, fontFacts, styledLines, type DesignDocument, type Layer } from '@thumbdesk/shared';
import { useEffect, useMemo, useState } from 'react';
import { loadAssets } from '@/canvas/assets';
import { layerBounds, renderDocument } from '@/canvas/render';
import { useDocumentAssets } from '@/canvas/use-document-assets';
import { useOrgFonts } from '@/data/use-org-fonts';
import { meanColor, parseHexColor, type Pixels, type Rgb, type TextColors } from './pixel-checks';
import type { TextBox } from './placements';

/** Pictures are checked at this width: enough for edges, colour and grey spread, and fast. */
const CHECK_WIDTH = 160;

/** Capital letters are about 0.7 of the font size in the fonts the editor offers. */
const CAP_HEIGHT = 0.7;

function visibleTexts(layers: Layer[], out: Array<Extract<Layer, { kind: 'text' }>>): void {
  for (const layer of layers) {
    if (!layer.isVisible) continue;
    if (layer.kind === 'group') visibleTexts(layer.children, out);
    else if (layer.kind === 'text' && layer.text.trim()) out.push(layer);
  }
}

function pixelsOf(draw: (ctx: OffscreenCanvasRenderingContext2D, width: number, height: number) => void, width: number): Pixels | null {
  const height = Math.round((width * CANVAS_HEIGHT) / CANVAS_WIDTH);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  draw(ctx, width, height);
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
}

/** A text layer whose accents may touch the line above, and the line height that clears them. */
export type AccentClash = { name: string; lines: number[]; neededLineHeight: number };

export type ThumbnailFacts = { texts: TextBox[]; pixels: Pixels | null; allText: string; textColors: TextColors[]; accentClashes: AccentClash[] };

/** What the checks read from the design: its text boxes and a small render of the picture. */
export function useThumbnailFacts(doc: DesignDocument | null): { facts: ThumbnailFacts | null; error: string | null; retry: () => void } {
  const { assets, error, retry } = useDocumentAssets(doc);
  const orgFonts = useOrgFonts().data;
  const facts = useMemo(() => {
    if (!doc || !assets) return null;
    const layers: Array<Extract<Layer, { kind: 'text' }>> = [];
    visibleTexts(doc.layers, layers);
    // Words in their own size (docs/11): the smallest letters are the ones that must stay readable.
    const smallest = (l: Extract<Layer, { kind: 'text' }>) => {
      const sizes = styledLines(l).flatMap(({ runs }) => runs.map((r) => r.size));
      return sizes.length > 0 ? Math.min(...sizes) : 1;
    };
    const texts: TextBox[] = layers.map((l) => ({ id: l.id, name: l.name, text: l.text, bounds: layerBounds(l, assets), capHeight: l.fontSize * smallest(l) * CAP_HEIGHT * Math.abs(l.transform.scaleY) }));
    const pixels = pixelsOf((ctx, width) => renderDocument(ctx, doc, assets, { scale: width / CANVAS_WIDTH, background: '#000000' }), CHECK_WIDTH);
    const k = CHECK_WIDTH / CANVAS_WIDTH;
    const textColors = layers.flatMap((l, i): TextColors[] => {
      const fill = parseHexColor(l.fill);
      const box = texts[i]?.bounds;
      if (!fill || !box) return [];
      const stroke = l.strokeColor && (l.strokeWidth ?? 0) > 0 ? parseHexColor(l.strokeColor) : null;
      return [{ name: l.name, fill, stroke, box: { left: box.left * k, top: box.top * k, right: box.right * k, bottom: box.bottom * k } }];
    });
    const accentClashes = layers.flatMap((l): AccentClash[] => {
      const found = diacriticClashes(l, fontFacts(l.fontFamily, orgFonts ?? []));
      return found.length > 0 ? [{ name: l.name, lines: found.map((c) => c.line), neededLineHeight: Math.max(...found.map((c) => c.neededLineHeight)) }] : [];
    });
    return { texts, pixels, allText: layers.map((l) => l.text).join(' '), textColors, accentClashes };
  }, [doc, assets, orgFonts]);
  return { facts, error, retry };
}

/** Average colour of each reference picture; failed pictures are left out and counted. */
export function useReferenceColors(fileIds: string[]): { colors: Rgb[] | null; failed: number } {
  const key = fileIds.join(',');
  const [state, setState] = useState<{ key: string; colors: Rgb[]; failed: number } | null>(null);
  useEffect(() => {
    let isCancelled = false;
    const ids = key ? key.split(',') : [];
    Promise.allSettled(ids.map((id) => loadAssets([id]))).then((results) => {
      if (isCancelled) return;
      const colors: Rgb[] = [];
      for (const r of results) {
        const img = r.status === 'fulfilled' ? [...r.value.values()][0] : undefined;
        const pixels = img ? pixelsOf((ctx, w, h) => ctx.drawImage(img, 0, 0, w, h), 32) : null;
        if (pixels) colors.push(meanColor(pixels));
      }
      setState({ key, colors, failed: ids.length - colors.length });
    });
    return () => {
      isCancelled = true;
    };
  }, [key]);
  return state && state.key === key ? { colors: state.colors, failed: state.failed } : { colors: null, failed: 0 };
}
