import { MAX_TEXT_STYLES, MAX_WORD_SIZE, MIN_WORD_SIZE, type TextLayer, type TextStyle } from '../schemas/design-document.js';

/**
 * Letters of a text layer in their own colours and sizes (docs/11). Offsets count UTF-16
 * units of the whole text, line breaks included, the same as a textarea's selection.
 */

/**
 * One piece of a line drawn in one colour and size. `from` counts UTF-16 units from the start
 * of the line. Null colours are the layer's own; `size` is a multiple of the layer's font size.
 */
export type TextRun = { text: string; from: number; fill: string | null; strokeColor: string | null; size: number };

type Look = { fill: string | null; strokeColor: string | null; size: number | null };

/** A word size kept on the allowed range and to two decimals; 1 (the layer's own size) is null. */
function cleanSize(size: number | null | undefined): number | null {
  if (size === null || size === undefined || !Number.isFinite(size)) return null;
  const v = Math.round(Math.min(MAX_WORD_SIZE, Math.max(MIN_WORD_SIZE, size)) * 100) / 100;
  return v === 1 ? null : v;
}

/** The colours and size of each UTF-16 unit of `text`: later styles win over earlier ones. */
function looks(text: string, styles: readonly TextStyle[] | undefined): Look[] {
  const out: Look[] = Array.from({ length: text.length }, () => ({ fill: null, strokeColor: null, size: null }));
  for (const s of styles ?? []) {
    for (let i = Math.max(0, s.start); i < Math.min(text.length, s.end); i += 1) {
      const look = out[i] as Look;
      if (s.fill) look.fill = s.fill;
      if (s.strokeColor) look.strokeColor = s.strokeColor;
      if (s.size !== undefined) look.size = cleanSize(s.size);
    }
  }
  return out;
}

const sameLook = (a: Look, b: Look) => a.fill === b.fill && a.strokeColor === b.strokeColor && a.size === b.size;
const hasLook = (l: Look) => Boolean(l.fill || l.strokeColor || l.size !== null);
const styleOf = (start: number, end: number, l: Look): TextStyle => ({
  start,
  end,
  ...(l.fill ? { fill: l.fill } : {}),
  ...(l.strokeColor ? { strokeColor: l.strokeColor } : {}),
  ...(l.size !== null ? { size: l.size } : {}),
});

/** The text's lines, each as runs of letters that share colours and size. */
export function styledLines(layer: Pick<TextLayer, 'text' | 'styles'>): Array<{ line: string; runs: TextRun[] }> {
  const all = looks(layer.text, layer.styles);
  let offset = 0;
  return layer.text.split('\n').map((line) => {
    const runs: TextRun[] = [];
    let lastLook: Look | null = null;
    for (let i = 0; i < line.length; i += 1) {
      const look = all[offset + i] as Look;
      const last = runs[runs.length - 1];
      if (last && lastLook && sameLook(lastLook, look)) last.text += line[i];
      else runs.push({ text: line[i] as string, from: i, fill: look.fill, strokeColor: look.strokeColor, size: look.size ?? 1 });
      lastLook = look;
    }
    offset += line.length + 1;
    return { line, runs };
  });
}

export function hasTextStyles(layer: Pick<TextLayer, 'styles'>): boolean {
  return (layer.styles?.length ?? 0) > 0;
}

/** Whether some letters of the layer have their own size. */
export function hasWordSizes(layer: Pick<TextLayer, 'styles'>): boolean {
  return (layer.styles ?? []).some((s) => cleanSize(s.size) !== null);
}

/**
 * Where the lines of a text layer sit when some words have their own size (docs/11). Each
 * line is as tall as the line height of its largest letters, and its baseline sits that
 * much lower in its box, so every renderer and the PSD place mixed sizes the same way.
 * `top` and `height` count line heights of the layer's own font size; `scale` is the
 * line's largest size (1 for a line with no letters). Without word sizes every line is 1.
 */
export function textLineBoxes(layer: Pick<TextLayer, 'text' | 'styles'>): { lines: Array<{ top: number; scale: number }>; height: number; maxScale: number } {
  const scales = styledLines(layer).map(({ runs }) => (runs.length > 0 ? Math.max(...runs.map((r) => r.size)) : 1));
  let top = 0;
  const lines = scales.map((scale) => {
    const box = { top, scale };
    top += scale;
    return box;
  });
  return { lines, height: top, maxScale: Math.max(1, ...scales) };
}

/**
 * The fewest styles that colour and size the text as `styles` do, without line breaks in
 * them and without runs that change nothing. Kept within MAX_TEXT_STYLES (the last runs are dropped).
 */
export function normalizeTextStyles(text: string, styles: readonly TextStyle[] | undefined): TextStyle[] {
  const all = looks(text, styles);
  const out: TextStyle[] = [];
  let lastLook: Look | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const look = all[i] as Look;
    if (text[i] === '\n' || !hasLook(look)) continue;
    const last = out[out.length - 1];
    if (last && last.end === i && lastLook && sameLook(lastLook, look)) last.end = i + 1;
    else out.push(styleOf(i, i + 1, look));
    lastLook = look;
  }
  return out.slice(0, MAX_TEXT_STYLES);
}

/**
 * Colours or sizes the letters from `start` to `end` (the editor's selection); null clears
 * that colour there, and a size of null or 1 gives the letters the layer's size again.
 */
export function styleRange(
  text: string,
  styles: readonly TextStyle[] | undefined,
  start: number,
  end: number,
  look: { fill?: string | null; strokeColor?: string | null; size?: number | null },
): TextStyle[] {
  const from = Math.max(0, Math.min(start, end));
  const to = Math.min(text.length, Math.max(start, end));
  if (to <= from) return normalizeTextStyles(text, styles);
  const all = looks(text, styles);
  for (let i = from; i < to; i += 1) {
    const l = all[i] as Look;
    if (look.fill !== undefined) l.fill = look.fill;
    if (look.strokeColor !== undefined) l.strokeColor = look.strokeColor;
    if (look.size !== undefined) l.size = cleanSize(look.size);
  }
  // Rebuild from the per-letter looks.
  const rebuilt: TextStyle[] = all.flatMap((l, i) => (hasLook(l) ? [styleOf(i, i + 1, l)] : []));
  return normalizeTextStyles(text, rebuilt);
}

/** The size of the letter at `index` (a multiple of the layer's font size; 1 is the layer's own). */
export function sizeAt(text: string, styles: readonly TextStyle[] | undefined, index: number): number {
  return looks(text, styles)[index]?.size ?? 1;
}

/**
 * The styles after the text changed from `before` to `after`: letters before and after the
 * edited part keep their colours and sizes; letters typed inside a styled run take its look.
 */
export function shiftTextStyles(before: string, after: string, styles: readonly TextStyle[] | undefined): TextStyle[] {
  if (!styles?.length) return [];
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix += 1;
  const oldEnd = before.length - suffix;
  const delta = after.length - before.length;
  const newEnd = after.length - suffix;
  // A position inside the edited part goes to its start (a start) or to its new end (an end).
  const move = (pos: number, isEnd: boolean) => (pos <= prefix ? pos : pos >= oldEnd ? pos + delta : isEnd ? newEnd : prefix);
  const moved = styles.map((s) => ({ ...s, start: move(s.start, false), end: move(s.end, true) })).filter((s) => s.end > s.start);
  return normalizeTextStyles(after, moved);
}

/**
 * Styles that colour or size every place `phrase` appears in `text` (any letter case), for
 * an agent that names the words to highlight. Empty when the phrase is not in the text.
 */
export function phraseStyles(text: string, phrase: string, look: { fill?: string; strokeColor?: string; size?: number }): TextStyle[] {
  const wanted = phrase.trim().toLocaleLowerCase('vi');
  const size = cleanSize(look.size);
  if (!wanted || (!look.fill && !look.strokeColor && size === null)) return [];
  const haystack = text.toLocaleLowerCase('vi');
  // Lower-casing keeps UTF-16 lengths for the scripts thumbnails use; check before trusting offsets.
  if (haystack.length !== text.length) return [];
  const out: TextStyle[] = [];
  for (let at = haystack.indexOf(wanted); at >= 0; at = haystack.indexOf(wanted, at + wanted.length)) {
    out.push(styleOf(at, at + wanted.length, { fill: look.fill ?? null, strokeColor: look.strokeColor ?? null, size }));
  }
  return normalizeTextStyles(text, out);
}
