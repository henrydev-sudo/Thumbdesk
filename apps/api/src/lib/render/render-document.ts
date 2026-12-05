import sharp from 'sharp';
import {
  adjustPixels,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  regionPixels,
  shapeGeometry,
  type AdjustmentLayer,
  type DesignDocument,
  type ImageLayer,
  type Layer,
  type ShapeLayer,
  type TextLayer,
} from '@thumbdesk/shared';
import { configureFonts, TEXT_LINE_HEIGHT, textAscent } from './fonts.js';

/**
 * Server-side twin of apps/web/src/canvas/render.ts, for agents that need to look at a
 * design (the critic and the other vision agents) while no browser is involved, e.g. in
 * the middle of a team run. Same coordinate rules: layers[0] is the top layer; a layer's
 * transform is scale, then rotation around its top-left corner, then translation.
 *
 * Image, text and shape layers are drawn as SVG and rasterised by sharp (librsvg);
 * adjustment layers run the shared adjustPixels on the pixels below them, all of them or
 * only the layer's region. Exports still use the
 * browser renderer, so thumbnail.png and the PSD never depend on this file.
 */

export type LoadFile = (fileId: string) => Promise<Buffer>;

type DrawItem = { layer: ImageLayer | TextLayer | ShapeLayer | AdjustmentLayer; alpha: number };

/** Largest image side embedded in the SVG; bigger photos are downsampled (same box size). */
const MAX_EMBED_SIDE = 2560;

function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c] ?? c);
}

const num = (v: number) => Number(v.toFixed(3)).toString();

function transformAttr(layer: Layer): string {
  const t = layer.transform;
  return `translate(${num(t.x)} ${num(t.y)}) rotate(${num(t.rotation)}) scale(${num(t.scaleX)} ${num(t.scaleY)})`;
}

/** Bottom-to-top list of visible leaf layers, with group opacity folded in. */
function flatten(layers: Layer[], alpha: number, out: DrawItem[]): DrawItem[] {
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const layer = layers[i];
    if (!layer || !layer.isVisible) continue;
    if (layer.kind === 'group') flatten(layer.children, alpha * layer.opacity, out);
    else out.push({ layer, alpha });
  }
  return out;
}

type EmbeddedImage = { href: string; width: number; height: number };

/** The photo, oriented like the browser shows it, with its cut-out mask applied. */
async function embedImage(layer: ImageLayer, load: LoadFile, cache: Map<string, Promise<EmbeddedImage>>): Promise<EmbeddedImage> {
  const key = `${layer.fileId}|${layer.maskFileId ?? ''}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = (async () => {
      const oriented = await sharp(await load(layer.fileId)).rotate().ensureAlpha().png().toBuffer({ resolveWithObject: true });
      const { width, height } = oriented.info;
      let pixels = oriented.data;
      if (layer.maskFileId) {
        const mask = await sharp(await load(layer.maskFileId)).ensureAlpha().resize(width, height, { fit: 'fill' }).png().toBuffer();
        pixels = await sharp(pixels).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
      }
      const factor = Math.min(1, MAX_EMBED_SIDE / Math.max(width, height));
      if (factor < 1) pixels = await sharp(pixels).resize(Math.round(width * factor), Math.round(height * factor)).png().toBuffer();
      return { href: `data:image/png;base64,${pixels.toString('base64')}`, width, height };
    })();
    cache.set(key, hit);
  }
  return hit;
}

function imageSvg(layer: ImageLayer, alpha: number, image: EmbeddedImage): string {
  return `<g opacity="${num(alpha * layer.opacity)}"><image href="${image.href}" xlink:href="${image.href}" x="0" y="0" width="${image.width}" height="${image.height}" preserveAspectRatio="none" transform="${transformAttr(layer)}"/></g>`;
}

function textLinesSvg(layer: TextLayer, paint: string): string {
  const lineHeight = layer.fontSize * TEXT_LINE_HEIGHT;
  const ascent = textAscent(layer.fontFamily, layer.fontSize);
  const stroke = layer.strokeColor && layer.strokeWidth ? layer.strokeWidth : 0;
  const family = `'${escapeXml(layer.fontFamily)}', Impact, sans-serif`;
  return layer.text
    .split('\n')
    .map(
      (line, i) =>
        `<text x="${num(stroke)}" y="${num(i * lineHeight + ascent)}" font-family="${family}" font-size="${num(layer.fontSize)}" xml:space="preserve" ${paint}>${escapeXml(line)}</text>`,
    )
    .join('');
}

function textSvg(layer: TextLayer, alpha: number, id: number): { defs: string; body: string } {
  const stroke = layer.strokeColor && layer.strokeWidth ? layer.strokeWidth : 0;
  const strokePaint = stroke ? `stroke="${escapeXml(layer.strokeColor ?? '#000')}" stroke-width="${num(stroke * 2)}" stroke-linejoin="round"` : '';
  const transform = transformAttr(layer);
  let defs = '';
  let shadow = '';
  if (layer.shadow) {
    // Canvas shadows are not rotated or scaled by the layer transform, except for the
    // device scale (|scaleY|), so the filter sits outside the transformed group.
    const s = Math.abs(layer.transform.scaleY);
    const filterId = `shadow${id}`;
    defs = `<filter id="${filterId}" filterUnits="userSpaceOnUse" x="${-CANVAS_WIDTH}" y="${-CANVAS_HEIGHT}" width="${CANVAS_WIDTH * 3}" height="${CANVAS_HEIGHT * 3}" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="${num((layer.shadow.blur * s) / 2)}"/><feOffset dx="${num(layer.shadow.x * s)}" dy="${num(layer.shadow.y * s)}" result="offset"/><feFlood flood-color="${escapeXml(layer.shadow.color)}"/><feComposite in2="offset" operator="in"/></filter>`;
    // The canvas draws the shadow from the stroke when there is one, else from the fill.
    const shadowPaint = stroke ? `fill="none" ${strokePaint}` : `fill="${escapeXml(layer.fill)}"`;
    shadow = `<g filter="url(#${filterId})"><g transform="${transform}">${textLinesSvg(layer, shadowPaint)}</g></g>`;
  }
  const paint = `fill="${escapeXml(layer.fill)}" ${strokePaint} paint-order="stroke"`;
  const body = `<g opacity="${num(alpha * layer.opacity)}">${shadow}<g transform="${transform}">${textLinesSvg(layer, paint)}</g></g>`;
  return { defs, body };
}

function shapeSvg(layer: ShapeLayer, alpha: number): string {
  const { outline, stroke, join } = shapeGeometry(layer);
  const paint =
    `fill="${layer.isFilled ? escapeXml(layer.fill) : 'none'}"` +
    (stroke > 0 ? ` stroke="${escapeXml(layer.strokeColor)}" stroke-width="${num(stroke)}" stroke-linejoin="${join}"` : '');
  const element =
    outline.type === 'rect'
      ? `<rect x="${num(outline.x)}" y="${num(outline.y)}" width="${num(outline.width)}" height="${num(outline.height)}" ${paint}/>`
      : outline.type === 'ellipse'
        ? `<ellipse cx="${num(outline.cx)}" cy="${num(outline.cy)}" rx="${num(outline.rx)}" ry="${num(outline.ry)}" ${paint}/>`
        : `<polygon points="${outline.points.map(([x, y]) => `${num(x)},${num(y)}`).join(' ')}" ${paint}/>`;
  return `<g opacity="${num(alpha * layer.opacity)}"><g transform="${transformAttr(layer)}">${element}</g></g>`;
}

async function drawRun(canvas: Buffer, items: DrawItem[], load: LoadFile, cache: Map<string, Promise<EmbeddedImage>>): Promise<Buffer> {
  const defs: string[] = [];
  const body: string[] = [];
  for (const [i, item] of items.entries()) {
    if (item.layer.kind === 'image') body.push(imageSvg(item.layer, item.alpha, await embedImage(item.layer, load, cache)));
    else if (item.layer.kind === 'text') {
      const svg = textSvg(item.layer, item.alpha, i);
      defs.push(svg.defs);
      body.push(svg.body);
    } else if (item.layer.kind === 'shape') body.push(shapeSvg(item.layer, item.alpha));
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" viewBox="0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}"><defs>${defs.join('')}</defs>${body.join('')}</svg>`;
  return sharp(canvas, { raw: { width: CANVAS_WIDTH, height: CANVAS_HEIGHT, channels: 4 } })
    .composite([{ input: Buffer.from(svg) }])
    .raw()
    .toBuffer();
}

/** The design as a 1280 × 720 PNG on black, like the browser's renderPng. */
export async function renderDocumentPng(doc: DesignDocument, load: LoadFile): Promise<Buffer> {
  configureFonts();
  const items = flatten(doc.layers, 1, []);
  let canvas: Buffer = Buffer.alloc(CANVAS_WIDTH * CANVAS_HEIGHT * 4);
  for (let i = 3; i < canvas.length; i += 4) canvas[i] = 255;
  const cache = new Map<string, Promise<EmbeddedImage>>();
  let run: DrawItem[] = [];
  for (const item of items) {
    if (item.layer.kind === 'adjustment') {
      if (run.length > 0) canvas = await drawRun(canvas, run, load, cache);
      run = [];
      const region = item.layer.region;
      const area = region ? regionPixels(region, 1, CANVAS_WIDTH, CANVAS_HEIGHT) : undefined;
      // A region that is off the canvas changes nothing.
      if (!region) adjustPixels(canvas, item.layer);
      else if (area) adjustPixels(canvas, item.layer, { ...area, imageWidth: CANVAS_WIDTH });
    } else run.push(item);
  }
  if (run.length > 0) canvas = await drawRun(canvas, run, load, cache);
  return sharp(canvas, { raw: { width: CANVAS_WIDTH, height: CANVAS_HEIGHT, channels: 4 } }).png().toBuffer();
}

/** A smaller copy, e.g. the size a thumbnail has on a phone home feed. */
export async function resizePng(png: Buffer, width: number): Promise<Buffer> {
  return sharp(png).resize(width, Math.round((width * CANVAS_HEIGHT) / CANVAS_WIDTH)).png().toBuffer();
}
