import sharp from 'sharp';
import {
  applyAdjustment,
  applyFades,
  applyLayerEffects,
  blendModeOf,
  clipBases,
  compositeSheet,
  cutStrokePasses,
  fadesOf,
  gradientLine,
  needsSheet,
  styledLines,
  textLineBoxes,
  type Gradient,
  type PixelSheet,
  type TextRun,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  cloneRuns,
  cutScale,
  hasPhotoEdits,
  DEFAULT_TEXT_LINE_HEIGHT,
  ITALIC_SLANT,
  isOrgFontRef,
  pointsPath,
  renderFontFamily,
  shapeGeometry,
  SMOOTH_PASSES,
  visibleEffects,
  type AdjustmentLayer,
  type Cut,
  type DesignDocument,
  type GroupLayer,
  type ImageLayer,
  type Layer,
  type PaintLayer,
  type ShapeLayer,
  type TextLayer,
} from '@thumbdesk/shared';
import { rasterize } from './font-host.js';
import { configureFonts, prepareOrgFonts, textAscent } from './fonts.js';

/**
 * Server-side twin of apps/web/src/canvas/render.ts, for agents that need to look at a
 * design (the critic and the other vision agents) while no browser is involved, e.g. in
 * the middle of a team run. Same coordinate rules: layers[0] is the top layer; a layer's
 * transform is scale, then rotation around its top-left corner, then translation.
 *
 * Image, text, shape and brush layers are drawn as SVG and rasterised by sharp (librsvg);
 * a photo's hand edits (softened lines, erased and cut-away parts) are applied to the photo
 * with sharp before it is embedded;
 * adjustment layers run the shared adjustPixels on the pixels below them, all of them or
 * only the layer's region. A layer with effects (docs/10) is drawn alone, run through the
 * shared applyLayerEffects, then laid on the canvas at its opacity. Exports still use the
 * browser renderer, so thumbnail.png and the PSD never depend on this file.
 */

export type LoadFile = (fileId: string) => Promise<Buffer>;

type DrawItem = {
  layer: ImageLayer | TextLayer | ShapeLayer | AdjustmentLayer | PaintLayer;
  alpha: number;
  /** For a clipped layer, the layer it clips to (docs/11). */
  base?: DrawItem;
  /** Hidden: a clipped layer whose base is hidden. */
  isHidden?: boolean;
};

/** Largest image side embedded in the SVG; bigger photos are downsampled (same box size). */
const MAX_EMBED_SIDE = 2560;

function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c] ?? c);
}

const num = (v: number) => Number(v.toFixed(4)).toString();

function transformAttr(layer: Layer): string {
  const t = layer.transform;
  return `translate(${num(t.x)} ${num(t.y)}) rotate(${num(t.rotation)}) scale(${num(t.scaleX)} ${num(t.scaleY)})`;
}

/**
 * Bottom-to-top list of visible leaf layers, with group opacity folded in. A clipped layer
 * carries the layer it clips to, found among the layers of its own level (clipBases).
 */
function flatten(layers: Layer[], alpha: number, out: DrawItem[]): DrawItem[] {
  const bases = clipBases(layers);
  const items = new Map<number, DrawItem>();
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const layer = layers[i];
    if (!layer || !layer.isVisible) continue;
    if (layer.kind === 'group') {
      flatten(layer.children, alpha * layer.opacity, out);
      continue;
    }
    const baseIndex = bases[i];
    const item: DrawItem = { layer, alpha };
    if (baseIndex !== null && baseIndex !== undefined) {
      const base = layers[baseIndex];
      // A clipped layer over a hidden layer is hidden too, as in Photoshop.
      if (!base?.isVisible) item.isHidden = true;
      else item.base = items.get(baseIndex);
    }
    items.set(i, item);
    if (!item.isHidden) out.push(item);
  }
  return out;
}

/** The fonts of every text layer, groups included. */
function textFonts(layers: readonly Layer[]): string[] {
  return layers.flatMap((l) => (l.kind === 'text' ? [l.fontFamily] : l.kind === 'group' ? textFonts(l.children) : []));
}

/**
 * The text layer in the fallback font, Anton, when its uploaded font may not be used by this
 * render (prepareOrgFonts): the renderer's copy of a font is shared by the process, so a
 * design never draws with another organisation's font.
 */
function usableFont(layer: TextLayer, usable: ReadonlySet<string>): TextLayer {
  return isOrgFontRef(layer.fontFamily) && !usable.has(layer.fontFamily) ? { ...layer, fontFamily: 'Anton' } : layer;
}

function withUsableFonts(layers: readonly Layer[], usable: ReadonlySet<string>): Layer[] {
  return layers.map((l): Layer => {
    if (l.kind === 'text') return usableFont(l, usable);
    if (l.kind === 'group') return { ...l, children: withUsableFonts(l.children, usable) } satisfies GroupLayer;
    return l;
  });
}

type EmbeddedImage = { href: string; width: number; height: number };

function svgSheet(width: number, height: number, body: string): Buffer {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`);
}

const LINE = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';

/** An eraser line in black: one pass, or the narrowing passes of a soft eraser (cutStrokePasses). */
function eraserLine(cut: Extract<Cut, { type: 'stroke' }>): string {
  return cutStrokePasses(cut.width, cut.softness)
    .map((pass) => `<path d="${pointsPath(cut.points, false)}" ${LINE} stroke="#000"${pass.alpha < 1 ? ` stroke-opacity="${num(pass.alpha)}"` : ''} stroke-width="${num(pass.width)}"/>`)
    .join('');
}

/**
 * The user's hand edits on a photo, like handEdited in the web renderer: softened along
 * the Retouch lines, painted over along the Clone lines, then the erased and cut-away parts
 * removed, in order.
 */
async function applyHandEdits(pixels: Buffer, width: number, height: number, layer: ImageLayer): Promise<Buffer> {
  let out: Buffer = pixels;
  const blurs = [...new Set((layer.smooths ?? []).map((s) => s.blur))];
  for (const blur of blurs) {
    const lines = SMOOTH_PASSES.map((pass) =>
      (layer.smooths ?? [])
        .filter((s) => s.blur === blur)
        .map((s) => `<path d="${pointsPath(s.points, false)}" ${LINE} stroke="#fff" stroke-opacity="${pass.alpha}" stroke-width="${num(s.width * pass.widthShare)}"/>`)
        .join(''),
    ).join('');
    // A Gaussian blur with half the radius as sigma; the browser blurs its copy the same way (ctx.filter).
    const soft = await sharp(out).blur(Math.max(0.3, blur / 2)).composite([{ input: svgSheet(width, height, lines), blend: 'dest-in' }]).png().toBuffer();
    out = await sharp(out).composite([{ input: soft }]).png().toBuffer();
  }
  for (const run of cloneRuns(layer.clones ?? [])) {
    const lines = SMOOTH_PASSES.map((pass) =>
      run.lines.map((c) => `<path d="${pointsPath(c.points, false)}" ${LINE} stroke="#fff" stroke-opacity="${pass.alpha}" stroke-width="${num(c.width * pass.widthShare)}"/>`).join(''),
    ).join('');
    // The photo moved so each pixel shows the one dx, dy away: pad it with transparency, then cut the window out.
    const padX = Math.abs(run.dx);
    const padY = Math.abs(run.dy);
    const padded = await sharp(out)
      .extend({ left: padX, right: padX, top: padY, bottom: padY, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    const moved = await sharp(padded).extract({ left: padX + run.dx, top: padY + run.dy, width, height }).png().toBuffer();
    const stamp = await sharp(moved).composite([{ input: svgSheet(width, height, lines), blend: 'dest-in' }]).png().toBuffer();
    out = await sharp(out).composite([{ input: stamp }]).png().toBuffer();
  }
  // Every cut only hides more, so all erased lines and areas go in one pass (drawn over each
  // other they hide as much as one after another), and each kept area is a pass of its own.
  const cuts = layer.cuts ?? [];
  const erased = cuts.map((cut) => (cut.type === 'stroke' ? eraserLine(cut) : cut.isKept ? '' : `<path d="${pointsPath(cut.points, true)}" fill="#000"/>`)).join('');
  const passes = [
    ...(erased ? [{ input: svgSheet(width, height, erased), blend: 'dest-out' as const }] : []),
    ...cuts.flatMap((cut) => (cut.type === 'area' && cut.isKept ? [{ input: svgSheet(width, height, `<path d="${pointsPath(cut.points, true)}" fill="#000"/>`), blend: 'dest-in' as const }] : [])),
  ];
  if (passes.length > 0) out = await sharp(out).composite(passes).png().toBuffer();
  return out;
}

/**
 * The hand-cut parts of a text, shape or brush layer as SVG masks over the whole layer
 * (its shadow included), like cutAway in the web renderer. One mask hides the erased lines
 * and areas; each "keep only inside" outline is a mask of its own, and masks nested in
 * each other multiply, as the cuts do in the browser.
 */
function cutsMask(layer: TextLayer | ShapeLayer | PaintLayer, id: number): { defs: string; wrap: (body: string) => string } {
  if (!layer.cuts?.length) return { defs: '', wrap: (body) => body };
  const area = `x="${-CANVAS_WIDTH}" y="${-CANVAS_HEIGHT}" width="${CANVAS_WIDTH * 3}" height="${CANVAS_HEIGHT * 3}"`;
  const k = cutScale(layer);
  const inLayer = (marks: string) => `<g transform="${transformAttr(layer)} scale(${num(k.x)} ${num(k.y)})">${marks}</g>`;
  const mask = (maskId: string, ground: string, marks: string) => `<mask id="${maskId}" maskUnits="userSpaceOnUse" ${area}><rect ${area} fill="${ground}"/>${inLayer(marks)}</mask>`;
  const erased = layer.cuts.map((cut) => (cut.type === 'stroke' ? eraserLine(cut) : cut.isKept ? '' : `<path d="${pointsPath(cut.points, true)}" fill="#000"/>`)).join('');
  const defs: string[] = [];
  const ids: string[] = [];
  if (erased) {
    ids.push(`cut${id}`);
    defs.push(mask(`cut${id}`, '#fff', erased));
  }
  layer.cuts.forEach((cut, n) => {
    if (cut.type !== 'area' || !cut.isKept) return;
    ids.push(`keep${id}-${n}`);
    defs.push(mask(`keep${id}-${n}`, '#000', `<path d="${pointsPath(cut.points, true)}" fill="#fff"/>`));
  });
  return { defs: defs.join(''), wrap: (body) => ids.reduce((inner, maskId) => `<g mask="url(#${maskId})">${inner}</g>`, body) };
}

/**
 * The photo as a layer shows it, at its full size: oriented like the browser shows it, with
 * its cut-out mask and its hand edits applied. A merged picture already holds the mask and
 * the earlier edits, so it is drawn in the photo's place and only newer edits are added.
 */
export async function photoPicture(layer: ImageLayer, load: LoadFile): Promise<{ png: Buffer; width: number; height: number }> {
  const oriented = await sharp(await load(layer.editedFileId ?? layer.fileId)).rotate().ensureAlpha().png().toBuffer({ resolveWithObject: true });
  const { width, height } = oriented.info;
  let pixels: Buffer = oriented.data;
  if (layer.maskFileId && !layer.editedFileId) {
    const mask = await sharp(await load(layer.maskFileId)).ensureAlpha().resize(width, height, { fit: 'fill' }).png().toBuffer();
    pixels = await sharp(pixels).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  }
  if (hasPhotoEdits(layer)) pixels = await applyHandEdits(pixels, width, height, layer);
  return { png: pixels, width, height };
}

/** The photo as an SVG image, downsampled when it is very large. */
async function embedImage(layer: ImageLayer, load: LoadFile, cache: Map<string, Promise<EmbeddedImage>>): Promise<EmbeddedImage> {
  const hasHandEdits = hasPhotoEdits(layer);
  const key = `${layer.fileId}|${layer.editedFileId ?? ''}|${layer.maskFileId ?? ''}|${hasHandEdits ? JSON.stringify([layer.smooths ?? [], layer.clones ?? [], layer.cuts ?? []]) : ''}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = (async () => {
      const picture = await photoPicture(layer, load);
      const { width, height } = picture;
      let pixels: Buffer = picture.png;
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

export function fontAttrs(fontFamily: string, fontSize: number): string {
  return `font-family="'${escapeXml(renderFontFamily(fontFamily))}', Impact, sans-serif" font-size="${num(fontSize)}" xml:space="preserve"`;
}

/** Advance widths already read, per font: text → width at a font size of 1. */
const advanceCache = new Map<string, number>();

/** Where a bar's edge is, to a fraction of a pixel: an edge column is as opaque as the part of it the bar covers. */
function inkEdges(data: Buffer, width: number, height: number, channels: number): { left: number; right: number } | null {
  const column = new Array<number>(width).fill(0);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) column[x] = Math.max(column[x] ?? 0, data[(y * width + x) * channels + 3] ?? 0);
  }
  const first = column.findIndex((a) => a > 0);
  if (first < 0) return null;
  let last = width - 1;
  while (last > first && (column[last] ?? 0) === 0) last -= 1;
  return { left: first + 1 - (column[first] ?? 0) / 255, right: last + (column[last] ?? 0) / 255 };
}

/**
 * The outer edges of "|H text H|" drawn at `size`, read through a thin strip across the bars.
 * The flat-sided H keeps the bars from touching the text or each other: some fonts draw "||"
 * narrower (JetBrains Mono joins it into one sign), which made every advance too wide.
 */
async function barSpan(fontFamily: string, text: string, size: number): Promise<number> {
  const strip = Math.ceil(size * 0.5);
  const width = Math.ceil(([...text].length + 6) * size * 1.1);
  // The baseline sits just below the strip, so it crosses the bars above the baseline only.
  const svg = svgSheet(width, strip, `<text x="${size}" y="${num(strip + size * 0.05)}" ${fontAttrs(fontFamily, size)} fill="#fff">|H${escapeXml(text)}H|</text>`);
  const { data, info } = await rasterize(svg.toString(), [fontFamily]);
  const edges = inkEdges(data, info.width, info.height, info.channels);
  return edges ? edges.right - edges.left : 0;
}

/**
 * How far the pen moves across each text at a font size of 1, like the browser's
 * measureText().width. Nothing here can ask the font, so each text is drawn between two
 * straight bars at a large size and the distance between the bars' outer edges is read,
 * less the same distance with nothing between them.
 */
export async function advances(fontFamily: string, texts: readonly string[]): Promise<number[]> {
  const key = (text: string) => `${fontFamily}\n${text}`;
  const missing = [...new Set(texts.filter((t) => t !== '' && !advanceCache.has(key(t))))];
  await Promise.all(
    missing.map(async (text) => {
      const size = Math.max(20, Math.min(200, Math.floor(30000 / ([...text].length + 4))));
      const [span, bars] = await Promise.all([barSpan(fontFamily, text, size), barSpan(fontFamily, '', size)]);
      advanceCache.set(key(text), Math.max(0, span - bars) / size);
    }),
  );
  return texts.map((t) => (t === '' ? 0 : (advanceCache.get(key(t)) ?? 0)));
}

/** A run of letters in one colour, placed from the start of its line (docs/11). */
type PlacedRun = TextRun & { x: number; letters: Array<{ text: string; x: number }> | null };

/** One line of a text layer: where it starts in the box, and its coloured runs. */
type LineLayout = { start: number; runs: PlacedRun[] };

/** The laid-out lines, and the widest line's width (the box without the outline). */
type TextLayout = { lines: LineLayout[]; inner: number };

/** Neighbouring runs of one size, measured as one piece (a line without word sizes is one piece). */
type SizeSegment = { from: number; text: string; size: number };

function sizeSegments(runs: readonly TextRun[]): SizeSegment[] {
  const out: SizeSegment[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && last.size === r.size) last.text += r.text;
    else out.push({ from: r.from, text: r.text, size: r.size });
  }
  return out;
}

/** The index of the piece a run belongs to. */
function segmentIndex(segments: readonly SizeSegment[], run: TextRun): number {
  return Math.max(0, segments.findIndex((s) => run.from >= s.from && run.from < s.from + s.text.length));
}

/**
 * Lines placed like the web renderer's textLayout: widths are advance widths, a line with
 * letter spacing is measured and drawn letter by letter, and shorter lines move right by
 * part of what they lack (none, half or all of it for left, centre and right). Each run
 * starts after the width of the letters before it, as the browser measures them; words in
 * their own size (docs/11) are measured at that size, the letters after them follow on.
 */
async function layoutLines(layer: TextLayer): Promise<TextLayout> {
  const styled = styledLines(layer);
  const spacing = layer.letterSpacing ?? 0;
  const share = { left: 0, center: 0.5, right: 1 }[layer.align ?? 'left'];
  if (!spacing) {
    const segments = styled.map(({ runs }) => sizeSegments(runs));
    const prefixes = styled.flatMap(({ line, runs }, i) => {
      const segs = segments[i] ?? [];
      return runs.map((r) => line.slice(segs[segmentIndex(segs, r)]?.from ?? 0, r.from));
    });
    const [pieceWidths, prefixWidths] = await Promise.all([advances(layer.fontFamily, segments.flat().map((s) => s.text)), advances(layer.fontFamily, prefixes)]);
    let piece = 0;
    let n = 0;
    const placed = styled.map(({ runs }, i) => {
      const segs = segments[i] ?? [];
      const starts: number[] = [];
      let width = 0;
      for (const seg of segs) {
        starts.push(width);
        width += (pieceWidths[piece++] ?? 0) * layer.fontSize * seg.size;
      }
      return {
        width,
        runs: runs.map((r) => {
          const k = segmentIndex(segs, r);
          return { ...r, x: (starts[k] ?? 0) + (prefixWidths[n++] ?? 0) * layer.fontSize * (segs[k]?.size ?? 1), letters: null };
        }),
      };
    });
    const inner = Math.max(1, ...placed.map((p) => p.width));
    return { lines: placed.map((p) => ({ start: (inner - p.width) * share, runs: p.runs })), inner };
  }
  const distinct = [...new Set(styled.flatMap(({ line }) => [...line]))];
  const sizes = await advances(layer.fontFamily, distinct);
  const advance = new Map(distinct.map((letter, i) => [letter, (sizes[i] ?? 0) * layer.fontSize]));
  const placed = styled.map(({ line, runs }) => {
    const scaleAt = new Array<number>(line.length).fill(1);
    for (const r of runs) scaleAt.fill(r.size, r.from, r.from + r.text.length);
    let at = 0;
    let unit = 0;
    const letters = [...line].map((letter) => {
      const out = { text: letter, x: at, unit };
      at += (advance.get(letter) ?? 0) * (scaleAt[unit] ?? 1) + spacing;
      unit += letter.length;
      return out;
    });
    const width = letters.length > 0 ? at - spacing : 0;
    return {
      width,
      runs: runs.map((r) => {
        const own = letters.filter((l) => l.unit >= r.from && l.unit < r.from + r.text.length);
        return { ...r, x: 0, letters: own.map((l) => ({ text: l.text, x: l.x })) };
      }),
    };
  });
  const inner = Math.max(1, ...placed.map((p) => p.width));
  return { lines: placed.map((p) => ({ start: (inner - p.width) * share, runs: p.runs })), inner };
}

/** The text layer's own box (the web renderer's layerBox): widest line, outline on both sides, and the italic lean. */
function textBox(layer: TextLayer, layout: TextLayout): { width: number; height: number } {
  const boxes = textLineBoxes(layer);
  const lean = layer.italic ? ITALIC_SLANT * layer.fontSize * boxes.maxScale * 0.9 : 0;
  const lineHeight = layer.fontSize * (layer.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT);
  return { width: layout.inner + (layer.strokeWidth ?? 0) * 2 + lean, height: boxes.height * lineHeight };
}

/** An SVG gradient across a layer's own box, like the browser's createLinearGradient. */
function gradientDef(id: string, g: Gradient, width: number, height: number): string {
  const line = gradientLine(g, width, height);
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${num(line.x1)}" y1="${num(line.y1)}" x2="${num(line.x2)}" y2="${num(line.y2)}"><stop offset="0" stop-color="${g.from}"/><stop offset="1" stop-color="${g.to}"/></linearGradient>`;
}

/** The lines of a text layer, each run of letters painted by `paint`. */
function textLinesSvg(layer: TextLayer, paint: (run: PlacedRun) => string, layout: TextLayout): string {
  const lineHeight = layer.fontSize * (layer.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT);
  const ascent = textAscent(layer.fontFamily, layer.fontSize, layer.lineHeight);
  const stroke = layer.strokeColor && layer.strokeWidth ? layer.strokeWidth : 0;
  // Each line as tall as the line height of its largest words (docs/11), as in the web renderer.
  const boxes = textLineBoxes(layer).lines;
  return layout.lines
    .map((at, i) => {
      const x = stroke + at.start;
      const box = boxes[i] ?? { top: i, scale: 1 };
      const baseline = box.top * lineHeight + box.scale * ascent;
      const y = num(baseline);
      const drawn = at.runs
        .map((run) => {
          const font = fontAttrs(layer.fontFamily, layer.fontSize * run.size);
          return !run.letters
            ? `<text x="${num(x + run.x)}" y="${y}" ${font} ${paint(run)}>${escapeXml(run.text)}</text>`
            : run.letters
                .filter((l) => l.text.trim() !== '')
                .map((l) => `<text x="${num(x + l.x)}" y="${y}" ${font} ${paint(run)}>${escapeXml(l.text)}</text>`)
                .join('');
        })
        .join('');
      // Italic: the same slant around the baseline as the web renderer.
      return layer.italic ? `<g transform="matrix(1 0 ${num(-ITALIC_SLANT)} 1 ${num(ITALIC_SLANT * baseline)} 0)">${drawn}</g>` : drawn;
    })
    .join('');
}

function textSvg(layer: TextLayer, alpha: number, id: number, layout: TextLayout): { defs: string; body: string } {
  const stroke = layer.strokeColor && layer.strokeWidth ? layer.strokeWidth : 0;
  const strokeOf = (run: PlacedRun) => `stroke="${escapeXml(run.strokeColor ?? layer.strokeColor ?? '#000')}" stroke-width="${num(stroke * 2)}" stroke-linejoin="round"`;
  const transform = transformAttr(layer);
  const defs: string[] = [];
  let ownFill = escapeXml(layer.fill);
  if (layer.fillGradient) {
    const box = textBox(layer, layout);
    defs.push(gradientDef(`fill${id}`, layer.fillGradient, box.width, box.height));
    ownFill = `url(#fill${id})`;
  }
  const fillOf = (run: PlacedRun) => (run.fill ? escapeXml(run.fill) : ownFill);
  let shadow = '';
  if (layer.shadow) {
    // Canvas shadows are not rotated or scaled by the layer transform, except for the
    // device scale (|scaleY|), so the filter sits outside the transformed group.
    const s = Math.abs(layer.transform.scaleY);
    const filterId = `shadow${id}`;
    defs.push(`<filter id="${filterId}" filterUnits="userSpaceOnUse" x="${-CANVAS_WIDTH}" y="${-CANVAS_HEIGHT}" width="${CANVAS_WIDTH * 3}" height="${CANVAS_HEIGHT * 3}" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="${num((layer.shadow.blur * s) / 2)}"/><feOffset dx="${num(layer.shadow.x * s)}" dy="${num(layer.shadow.y * s)}" result="offset"/><feFlood flood-color="${escapeXml(layer.shadow.color)}"/><feComposite in2="offset" operator="in"/></filter>`);
    // The canvas draws the shadow from the stroke when there is one, else from the fill.
    const shadowPaint = stroke ? (run: PlacedRun) => `fill="none" ${strokeOf(run)}` : (run: PlacedRun) => `fill="${fillOf(run)}"`;
    shadow = `<g filter="url(#${filterId})"><g transform="${transform}">${textLinesSvg(layer, shadowPaint, layout)}</g></g>`;
  }
  // Every outline first, then every fill, as the browser paints them, so an outline never covers the letters next to it.
  const outlines = stroke ? textLinesSvg(layer, (run) => `fill="none" ${strokeOf(run)}`, layout) : '';
  const fills = textLinesSvg(layer, (run) => `fill="${fillOf(run)}"`, layout);
  const body = `<g opacity="${num(alpha * layer.opacity)}">${shadow}<g transform="${transform}">${outlines}${fills}</g></g>`;
  return { defs: defs.join(''), body };
}

function shapeSvg(layer: ShapeLayer, alpha: number, id: number): { defs: string; body: string } {
  const { outline, stroke, join } = shapeGeometry(layer);
  const defs = layer.isFilled && layer.fillGradient ? gradientDef(`shapefill${id}`, layer.fillGradient, layer.width, layer.height) : '';
  const fill = !layer.isFilled ? 'none' : layer.fillGradient ? `url(#shapefill${id})` : escapeXml(layer.fill);
  const paint =
    `fill="${fill}"` +
    (stroke > 0 ? ` stroke="${escapeXml(layer.strokeColor)}" stroke-width="${num(stroke)}" stroke-linejoin="${join}"` : '');
  const element =
    outline.type === 'parts'
      ? outline.parts.map((part) => `<path d="${part.d}" fill="${escapeXml(part.fill)}"${part.rule ? ` fill-rule="${part.rule}"` : ''}/>`).join('')
      : outline.type === 'path'
        ? `<path d="${outline.d}" fill="${fill}"${stroke > 0 ? ` stroke="${escapeXml(layer.strokeColor)}" stroke-width="${num(stroke)}" stroke-linejoin="round" stroke-linecap="round"` : ''}/>`
        : outline.type === 'rect'
          ? `<rect x="${num(outline.x)}" y="${num(outline.y)}" width="${num(outline.width)}" height="${num(outline.height)}" ${paint}/>`
          : outline.type === 'ellipse'
            ? `<ellipse cx="${num(outline.cx)}" cy="${num(outline.cy)}" rx="${num(outline.rx)}" ry="${num(outline.ry)}" ${paint}/>`
            : `<polygon points="${outline.points.map(([x, y]) => `${num(x)},${num(y)}`).join(' ')}" ${paint}/>`;
  return { defs, body: `<g opacity="${num(alpha * layer.opacity)}"><g transform="${transformAttr(layer)}">${element}</g></g>` };
}

/**
 * Brush lines in order. An eraser line removes what the lines before it painted, so each
 * run of painted lines is masked by the eraser lines that come after it.
 */
function paintSvg(layer: PaintLayer, alpha: number, id: number): { defs: string; body: string } {
  const defs: string[] = [];
  const body: string[] = [];
  const line = (s: PaintLayer['strokes'][number], color: string) => `<path d="${pointsPath(s.points, false)}" ${LINE} stroke="${escapeXml(color)}" stroke-width="${num(s.width)}"/>`;
  let run: string[] = [];
  const flush = (from: number) => {
    if (run.length === 0) return;
    const erasers = layer.strokes.slice(from).filter((s) => s.isEraser);
    if (erasers.length === 0) body.push(run.join(''));
    else {
      const maskId = `paint${id}-${defs.length}`;
      defs.push(`<mask id="${maskId}" maskUnits="userSpaceOnUse" x="-20000" y="-20000" width="40000" height="40000"><rect x="-20000" y="-20000" width="40000" height="40000" fill="#fff"/>${erasers.map((s) => line(s, '#000')).join('')}</mask>`);
      body.push(`<g mask="url(#${maskId})">${run.join('')}</g>`);
    }
    run = [];
  };
  layer.strokes.forEach((s, i) => {
    if (s.isEraser) flush(i);
    else run.push(line(s, s.color));
  });
  flush(layer.strokes.length);
  return { defs: defs.join(''), body: `<g opacity="${num(alpha * layer.opacity)}"><g transform="${transformAttr(layer)}">${body.join('')}</g></g>` };
}

/** A lone layer is drawn for its merged picture over the canvas and a margin around it, at twice the design size. */
const PICTURE_SCALE = 2;
const PICTURE_MARGIN = { x: CANVAS_WIDTH / 4, y: CANVAS_HEIGHT / 4 };

/** A text, shape or brush layer turned into pixels, and where they sit in design units. */
export type LayerPicture = { png: Buffer; x: number; y: number; scale: number };

/**
 * The layer as it looks, hand-cut parts removed, as a picture trimmed to what is drawn,
 * without the layer's own opacity (the picture layer keeps that). Null when nothing shows.
 * Parts further than a quarter of the canvas outside it are not kept.
 */
export async function layerPicture(layer: TextLayer | ShapeLayer | PaintLayer, load: LoadFile): Promise<LayerPicture | null> {
  configureFonts();
  const usable = layer.kind === 'text' ? usableFont(layer, await prepareOrgFonts([layer.fontFamily], load)) : layer;
  const solid = { ...usable, opacity: 1 };
  const svg =
    solid.kind === 'text'
      ? textSvg(solid, 1, 0, await layoutLines(solid))
      : solid.kind === 'shape'
        ? shapeSvg(solid, 1, 0)
        : paintSvg(solid, 1, 0);
  const cuts = cutsMask(solid, 0);
  const viewWidth = CANVAS_WIDTH + PICTURE_MARGIN.x * 2;
  const viewHeight = CANVAS_HEIGHT + PICTURE_MARGIN.y * 2;
  const width = viewWidth * PICTURE_SCALE;
  const height = viewHeight * PICTURE_SCALE;
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${-PICTURE_MARGIN.x} ${-PICTURE_MARGIN.y} ${viewWidth} ${viewHeight}"><defs>${svg.defs}${cuts.defs}</defs>${cuts.wrap(svg.body)}</svg>`;
  const { data, info } = await rasterize(doc, solid.kind === 'text' ? [solid.fontFamily] : []);
  let left = info.width;
  let top = info.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if ((data[(y * info.width + x) * info.channels + 3] ?? 0) === 0) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < left || bottom < top) return null;
  const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
    .extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
    .png()
    .toBuffer();
  return { png, x: left / PICTURE_SCALE - PICTURE_MARGIN.x, y: top / PICTURE_SCALE - PICTURE_MARGIN.y, scale: 1 / PICTURE_SCALE };
}

async function drawRun(canvas: Buffer, items: DrawItem[], load: LoadFile, cache: Map<string, Promise<EmbeddedImage>>): Promise<Buffer> {
  const defs: string[] = [];
  const body: string[] = [];
  for (const [i, item] of items.entries()) {
    if (item.layer.kind === 'image') body.push(imageSvg(item.layer, item.alpha, await embedImage(item.layer, load, cache)));
    else if (item.layer.kind === 'text' || item.layer.kind === 'shape' || item.layer.kind === 'paint') {
      const svg =
        item.layer.kind === 'text'
          ? textSvg(item.layer, item.alpha, i, await layoutLines(item.layer))
          : item.layer.kind === 'shape'
            ? shapeSvg(item.layer, item.alpha, i)
            : paintSvg(item.layer, item.alpha, i);
      const cuts = cutsMask(item.layer, i);
      defs.push(svg.defs, cuts.defs);
      body.push(cuts.wrap(svg.body));
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" viewBox="0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}"><defs>${defs.join('')}</defs>${body.join('')}</svg>`;
  const uploaded = items.flatMap((item) => (item.layer.kind === 'text' && isOrgFontRef(item.layer.fontFamily) ? [item.layer.fontFamily] : []));
  // Text in an uploaded font is drawn by the font host (font-host.ts), then laid on like the SVG.
  const overlay = uploaded.length === 0 ? { input: Buffer.from(svg) } : await rasterize(svg, uploaded).then(({ data, info }) => ({ input: data, raw: { width: info.width, height: info.height, channels: 4 as const } }));
  return sharp(canvas, { raw: { width: CANVAS_WIDTH, height: CANVAS_HEIGHT, channels: 4 } })
    .composite([overlay])
    .raw()
    .toBuffer();
}

const rawOptions = { raw: { width: CANVAS_WIDTH, height: CANVAS_HEIGHT, channels: 4 as const } };

/** The layer's own box before its transform, as the web renderer's layerBox: fades are shares of it. */
async function ownBox(layer: DrawItem['layer'], load: LoadFile, cache: Map<string, Promise<EmbeddedImage>>): Promise<{ width: number; height: number }> {
  if (layer.kind === 'image') return embedImage(layer, load, cache);
  if (layer.kind === 'text') return textBox(layer, await layoutLines(layer));
  if (layer.kind === 'shape' || layer.kind === 'paint') return { width: layer.width, height: layer.height };
  return { width: CANVAS_WIDTH, height: CANVAS_HEIGHT };
}

/**
 * The layer drawn alone at full opacity over the whole canvas, faded (docs/11), and with its
 * effects (docs/10) unless it is only wanted as a clipping base. Same steps as the browser's
 * layerSheet.
 */
async function aloneSheet(layer: DrawItem['layer'], withEffects: boolean, load: LoadFile, cache: Map<string, Promise<EmbeddedImage>>): Promise<PixelSheet & { data: Uint8ClampedArray }> {
  const alone = await drawRun(Buffer.alloc(CANVAS_WIDTH * CANVAS_HEIGHT * 4), [{ layer: { ...layer, opacity: 1 }, alpha: 1 }], load, cache);
  const data = new Uint8ClampedArray(alone.buffer, alone.byteOffset, alone.length);
  const sheet = { left: 0, top: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT, data };
  const fades = fadesOf(layer);
  if (fades.length > 0) applyFades(sheet, fades, layer.transform, await ownBox(layer, load, cache), 1);
  if (withEffects) applyLayerEffects(data, CANVAS_WIDTH, CANVAS_HEIGHT, visibleEffects(layer), 1);
  return sheet;
}

/**
 * One layer with its fades, effects, blend mode and clipping, laid on the canvas at its
 * opacity. A plain normal layer with effects keeps sharp's compositing, as before; a blend
 * mode or a clipping base uses the shared compositing maths, as the browser does.
 */
async function drawAlone(canvas: Buffer, item: DrawItem, bases: Map<DrawItem, PixelSheet>, load: LoadFile, cache: Map<string, Promise<EmbeddedImage>>): Promise<Buffer> {
  const sheet = await aloneSheet(item.layer, true, load, cache);
  const opacity = item.alpha * item.layer.opacity;
  const blendMode = blendModeOf(item.layer);
  let clip: PixelSheet | null = null;
  if (item.base) {
    clip = bases.get(item.base) ?? (await aloneSheet(item.base.layer, false, load, cache));
    bases.set(item.base, clip);
  }
  if (blendMode === 'normal' && !clip) {
    const pixels: Uint8ClampedArray = sheet.data;
    if (opacity < 1) for (let i = 3; i < pixels.length; i += 4) pixels[i] = (pixels[i] ?? 0) * opacity;
    return sharp(canvas, rawOptions).composite([{ input: Buffer.from(pixels.buffer, pixels.byteOffset, pixels.length), ...rawOptions }]).raw().toBuffer();
  }
  compositeSheet(canvas, CANVAS_WIDTH, CANVAS_HEIGHT, sheet, { blendMode, opacity, clip });
  return canvas;
}

/** The design as a 1280 × 720 PNG on black, like the browser's renderPng. */
export async function renderDocumentPng(doc: DesignDocument, load: LoadFile): Promise<Buffer> {
  configureFonts();
  const items = flatten(withUsableFonts(doc.layers, await prepareOrgFonts(textFonts(doc.layers), load)), 1, []);
  let canvas: Buffer = Buffer.alloc(CANVAS_WIDTH * CANVAS_HEIGHT * 4);
  for (let i = 3; i < canvas.length; i += 4) canvas[i] = 255;
  const cache = new Map<string, Promise<EmbeddedImage>>();
  const bases = new Map<DrawItem, PixelSheet>();
  let run: DrawItem[] = [];
  for (const item of items) {
    if (item.layer.kind === 'adjustment') {
      if (run.length > 0) canvas = await drawRun(canvas, run, load, cache);
      run = [];
      applyAdjustment(canvas, CANVAS_WIDTH, CANVAS_HEIGHT, item.layer, 1);
    } else if (item.base || needsSheet(item.layer) || visibleEffects(item.layer).length > 0) {
      if (run.length > 0) canvas = await drawRun(canvas, run, load, cache);
      run = [];
      canvas = await drawAlone(canvas, item, bases, load, cache);
    } else run.push(item);
  }
  if (run.length > 0) canvas = await drawRun(canvas, run, load, cache);
  return sharp(canvas, { raw: { width: CANVAS_WIDTH, height: CANVAS_HEIGHT, channels: 4 } }).png().toBuffer();
}

/** A smaller copy, e.g. the size a thumbnail has on a phone home feed. */
export async function resizePng(png: Buffer, width: number): Promise<Buffer> {
  return sharp(png).resize(width, Math.round((width * CANVAS_HEIGHT) / CANVAS_WIDTH)).png().toBuffer();
}
