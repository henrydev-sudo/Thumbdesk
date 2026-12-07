import type { Color, Layer as PsdLayer, Psd } from 'ag-psd';
import {
  BLEND_MODES,
  BUILT_IN_FONTS,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  MAX_WORD_SIZE,
  MIN_WORD_SIZE,
  normalizeTextStyles,
  PSD_BLEND_NAMES,
  TEXT_FONTS,
  uuidv7,
  type BlendMode,
  type BuiltInFont,
  type OrgFont,
  type OrgFontRef,
  type PatchOp,
  type ImageLayer,
  type LayerKind,
  type SourceImage,
  type TextAlign,
  type TextLayer,
  type TextStyle,
} from '@thumbdesk/shared';

/** Blend mode, clipping and top-level group folder a PSD layer keeps (docs/11). */
type PsdExtras = { blendMode?: BlendMode; isClipped?: boolean; group?: string };

/** A pixel layer of the PSD, its mask applied, ready to become a PNG original. */
export type PsdPicture = PsdExtras & {
  kind: 'image';
  name: string;
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: number;
  isVisible: boolean;
  pixels: Uint8ClampedArray;
};

/** A type layer of the PSD, as close as ThumbDesk's text layer can show it. */
export type PsdText = PsdExtras & {
  kind: 'text';
  name: string;
  left: number;
  top: number;
  opacity: number;
  isVisible: boolean;
  text: string;
  fontName: string;
  fontSize: number;
  fill: string;
  strokeColor?: string;
  strokeWidth?: number;
  rotation: number;
  align: TextAlign;
  isItalic: boolean;
  /** Words in other colours or sizes than most of the text (docs/11). */
  styles?: TextStyle[];
};

export type PsdPiece = PsdPicture | PsdText;

/** What a PSD holds, bottom layer first, and what could not be brought over. */
export type PsdContents = { width: number; height: number; pieces: PsdPiece[]; skipped: string[] };

/** Where the pieces sit, without the pixels: enough to choose zones and build the patch. */
export type PsdLayout = { width: number; height: number; pieces: Array<PsdText | Omit<PsdPicture, 'pixels'>> };

const MAX_TEXT = 200;
const MAX_NAME = 100;

const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();

/** A PSD colour as #RRGGBB; colours in other models fall back to white. */
export function psdColor(color: Color | undefined, fallback = '#FFFFFF'): string {
  if (!color) return fallback;
  if ('r' in color) return `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
  if ('fr' in color) return `#${hex(color.fr * 255)}${hex(color.fg * 255)}${hex(color.fb * 255)}`;
  return fallback;
}

const fontKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * The font a PSD text layer gets: the same font when ThumbDesk has it (bundled, or uploaded by
 * the organisation, matched by PostScript or family name); otherwise the closest bundled one:
 * condensed display faces to Anton, monospace to JetBrains Mono, the rest to Inter.
 */
export function nearestFont(name: string, orgFonts: readonly Pick<OrgFont, 'ref' | 'family' | 'postscriptName'>[] = []): BuiltInFont | OrgFontRef {
  const key = fontKey(name);
  if (key) {
    const builtIn = TEXT_FONTS.find((f) => fontKey(f) === key || fontKey(BUILT_IN_FONTS[f].postscriptName) === key);
    if (builtIn) return builtIn;
    const uploaded = orgFonts.find((f) => fontKey(f.family) === key || fontKey(f.postscriptName) === key);
    if (uploaded) return uploaded.ref;
  }
  const n = name.toLowerCase();
  if (/mono|courier|consol|code/.test(n)) return 'JetBrains Mono';
  if (/anton|impact|bebas|oswald|condensed|compressed|league|knockout|heavy|black|ultra/.test(n)) return 'Anton';
  return 'Inter';
}

/** The layer's pixels with its own mask multiplied into the alpha. */
function maskedPixels(layer: PsdLayer, left: number, top: number, width: number, height: number): Uint8ClampedArray {
  const data = layer.imageData?.data;
  const pixels = new Uint8ClampedArray(width * height * 4);
  if (data) pixels.set(data.subarray(0, pixels.length));
  const mask = layer.mask;
  if (!mask || mask.disabled || !mask.imageData) return pixels;
  const mLeft = mask.left ?? 0;
  const mTop = mask.top ?? 0;
  const mWidth = mask.imageData.width;
  const mHeight = mask.imageData.height;
  const outside = mask.defaultColor ?? 255;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const mx = left + x - mLeft;
      const my = top + y - mTop;
      const value = mx >= 0 && my >= 0 && mx < mWidth && my < mHeight ? (mask.imageData.data[(my * mWidth + mx) * 4] ?? 255) : outside;
      const i = (y * width + x) * 4 + 3;
      pixels[i] = Math.round(((pixels[i] ?? 0) * value) / 255);
    }
  }
  return pixels;
}

/**
 * The runs that differ from the layer's own look, as word colours and sizes. Offsets only
 * hold when the line breaks kept their length, so a text with CR LF breaks keeps none.
 */
function runStyles(text: NonNullable<PsdLayer['text']>, words: string, fill: string, fontSize: number): TextStyle[] {
  const runs = text.styleRuns ?? [];
  if (runs.length < 2 || /\r\n/.test(text.text)) return [];
  const out: TextStyle[] = [];
  let at = 0;
  for (const run of runs) {
    const look = { ...text.style, ...run.style };
    const runFill = psdColor(look.fillColor, fill);
    const size = Math.round(Math.min(MAX_WORD_SIZE, Math.max(MIN_WORD_SIZE, (look.fontSize ?? fontSize) / fontSize)) * 100) / 100;
    if (runFill !== fill || size !== 1) out.push({ start: at, end: at + run.length, ...(runFill !== fill ? { fill: runFill } : {}), ...(size !== 1 ? { size } : {}) });
    at += run.length;
  }
  return normalizeTextStyles(words, out);
}

function textPiece(layer: PsdLayer, name: string, isVisible: boolean): PsdText | null {
  const text = layer.text;
  if (!text) return null;
  // The run with the most letters is the layer's own look; the others become word colours and sizes.
  const main = (text.styleRuns ?? []).reduce<NonNullable<typeof text.styleRuns>[number] | undefined>((best, r) => (r.length > (best?.length ?? 0) ? r : best), undefined);
  const style = { ...text.style, ...main?.style };
  const [xx = 1, xy = 0, , yy = 1] = text.transform ?? [];
  const words = text.text.replace(/\r\n?/g, '\n').replace(/\u0003/g, '\n').trimEnd();
  if (!words.trim()) return null;
  const styles = runStyles(text, words.slice(0, MAX_TEXT), psdColor(style.fillColor), style.fontSize ?? 48);
  const stroke = layer.effects?.stroke?.find((s) => s.enabled !== false);
  const justification = text.paragraphStyle?.justification ?? text.paragraphStyleRuns?.[0]?.style.justification ?? 'left';
  return {
    kind: 'text',
    name,
    left: layer.left ?? 0,
    top: layer.top ?? 0,
    opacity: layer.opacity ?? 1,
    isVisible,
    text: words.slice(0, MAX_TEXT),
    fontName: style.font?.name ?? '',
    fontSize: (style.fontSize ?? 48) * Math.abs(yy || 1),
    fill: psdColor(style.fillColor),
    ...(stroke ? { strokeColor: psdColor(stroke.color, '#000000'), strokeWidth: stroke.size?.value ?? 0 } : {}),
    rotation: Math.round((Math.atan2(xy, xx) * 180) / Math.PI),
    align: justification.endsWith('center') ? 'center' : justification.endsWith('right') ? 'right' : 'left',
    isItalic: Boolean(style.fauxItalic) || /italic|oblique/i.test(style.font?.name ?? ''),
    ...(styles.length > 0 ? { styles } : {}),
  };
}

/**
 * Walks a PSD read with `useImageData`: groups are opened (a hidden group hides its
 * layers), pixel layers keep their mask, type layers become text. Adjustment and empty
 * layers are listed as skipped. A PSD with no layers gives its flattened picture.
 */
/** Our blend mode for a PSD one; modes ThumbDesk does not have become normal and are listed. */
const FROM_PSD_BLEND = new Map<string, BlendMode>(BLEND_MODES.map((m) => [PSD_BLEND_NAMES[m], m]));

export function piecesFromPsd(psd: Psd): PsdContents {
  const pieces: PsdPiece[] = [];
  const skipped: string[] = [];
  const walk = (layers: PsdLayer[], path: string, isGroupVisible: boolean, group: string | undefined) => {
    for (const layer of layers) {
      const name = (layer.name?.trim() || 'Layer').slice(0, MAX_NAME);
      const isVisible = isGroupVisible && !layer.hidden;
      if (layer.children) {
        // A top-level folder becomes a ThumbDesk group; folders inside it join that group.
        walk(layer.children, `${path}${name} / `, isVisible, group ?? name);
        continue;
      }
      const label = `${path}${name}`;
      const psdMode = layer.blendMode ?? 'normal';
      const blendMode = FROM_PSD_BLEND.get(psdMode);
      if (!blendMode) skipped.push(`${label} (chế độ hoà trộn ${psdMode} chưa có, dùng Normal)`);
      const extras: PsdExtras = {
        ...(blendMode && blendMode !== 'normal' ? { blendMode } : {}),
        ...(layer.clipping ? { isClipped: true } : {}),
        ...(group ? { group } : {}),
      };
      if (layer.text) {
        const text = textPiece(layer, name, isVisible);
        const piece = text ? { ...text, ...extras } : null;
        if (piece) pieces.push(piece);
        else skipped.push(`${label} (chữ trống)`);
        if (layer.text.text.length > MAX_TEXT) skipped.push(`${label} (chữ bị cắt còn ${MAX_TEXT} ký tự)`);
        continue;
      }
      if (layer.adjustment) {
        skipped.push(`${label} (layer điều chỉnh)`);
        continue;
      }
      const left = layer.left ?? 0;
      const top = layer.top ?? 0;
      const width = (layer.right ?? left) - left;
      const height = (layer.bottom ?? top) - top;
      if (width <= 0 || height <= 0 || !layer.imageData) {
        skipped.push(`${label} (không có điểm ảnh)`);
        continue;
      }
      pieces.push({ kind: 'image', name, left, top, width, height, opacity: layer.opacity ?? 1, isVisible, pixels: maskedPixels(layer, left, top, width, height), ...extras });
    }
  };
  walk(psd.children ?? [], '', true, undefined);
  if (pieces.length === 0 && psd.imageData) {
    pieces.push({ kind: 'image', name: 'Background', left: 0, top: 0, width: psd.width, height: psd.height, opacity: 1, isVisible: true, pixels: new Uint8ClampedArray(psd.imageData.data) });
  }
  return { width: psd.width, height: psd.height, pieces, skipped };
}

/**
 * The zone each picture of a PSD is stored in, bottom picture first; null when the project
 * has no room for all of them. A bottom picture that fills the canvas is the background;
 * the rest go to Graphic (kept as they are, never cut out), then to the other zones.
 */
export function zonesForPictures(contents: PsdLayout, room: Record<LayerKind, number>): LayerKind[] | null {
  const left = { ...room };
  const order: LayerKind[] = ['graphic', 'prop', 'character', 'background'];
  const zones: LayerKind[] = [];
  for (const [i, p] of contents.pieces.filter((x) => x.kind === 'image').entries()) {
    const isBackdrop = i === 0 && p.width * p.height >= contents.width * contents.height * 0.9;
    const zone = isBackdrop && left.background > 0 ? 'background' : order.find((k) => left[k] > 0);
    if (!zone) return null;
    left[zone] -= 1;
    zones.push(zone);
  }
  return zones;
}

const round = (v: number, places = 2) => Math.round(v * 10 ** places) / 10 ** places;

/**
 * One patch that adds every piece on top of the design, keeping the PSD's order. The PSD is
 * fitted inside the 1280×720 canvas and centred. Pictures point at the originals just
 * uploaded (the server stamps them "user photo"); text is the user's own (trust rule 3).
 */
export function psdPatch(contents: PsdLayout, sources: SourceImage[], orgFonts: readonly OrgFont[] = []): { ops: PatchOp[]; layerIds: string[] } {
  const scale = Math.min(CANVAS_WIDTH / contents.width, CANVAS_HEIGHT / contents.height);
  const offX = (CANVAS_WIDTH - contents.width * scale) / 2;
  const offY = (CANVAS_HEIGHT - contents.height * scale) / 2;
  let picture = 0;
  // One group per top-level folder of the PSD (docs/11).
  const groupIds = new Map<string, string>();
  for (const piece of contents.pieces) if (piece.group && !groupIds.has(piece.group)) groupIds.set(piece.group, uuidv7());
  const layers = contents.pieces.map((piece): ImageLayer | TextLayer => {
    const groupId = piece.group ? groupIds.get(piece.group) : undefined;
    const base = {
      id: uuidv7(),
      name: piece.name,
      isVisible: piece.isVisible,
      isLocked: false,
      opacity: round(Math.max(0, Math.min(1, piece.opacity))),
      ...(piece.blendMode ? { blendMode: piece.blendMode } : {}),
      ...(piece.isClipped ? { isClipped: true } : {}),
      ...(groupId ? { groupId } : {}),
    };
    const at = { x: round(offX + piece.left * scale, 1), y: round(offY + piece.top * scale, 1) };
    if (piece.kind === 'image') {
      const source = sources[picture];
      picture += 1;
      if (!source) throw new Error('A PSD picture was not uploaded');
      return { ...base, kind: 'image', fileId: source.fileId, transform: { ...at, scaleX: round(scale, 4), scaleY: round(scale, 4), rotation: 0 }, provenance: { origin: 'user_photo', sourceImageId: source.id } };
    }
    return {
      ...base,
      kind: 'text',
      text: piece.text,
      fontFamily: nearestFont(piece.fontName, orgFonts),
      fontSize: round(Math.max(4, Math.min(600, piece.fontSize * scale)), 1),
      fill: piece.fill,
      ...(piece.strokeColor && piece.strokeWidth ? { strokeColor: piece.strokeColor, strokeWidth: round(Math.min(80, piece.strokeWidth * scale), 1) } : {}),
      ...(piece.align !== 'left' ? { align: piece.align } : {}),
      ...(piece.isItalic ? { italic: true } : {}),
      ...(piece.styles?.length ? { styles: piece.styles } : {}),
      transform: { ...at, scaleX: 1, scaleY: 1, rotation: piece.rotation },
      provenance: { origin: 'user' },
    };
  });
  // Bottom first in the PSD; each one goes on top of the last, so the order is kept.
  const groups: PatchOp[] = [...groupIds].map(([name, id]) => ({ op: 'addGroup', group: { id, name: name.slice(0, 120) } }));
  return { ops: [...groups, ...layers.map((layer): PatchOp => ({ op: 'addLayer', layer, index: 0 }))], layerIds: layers.map((l) => l.id) };
}

