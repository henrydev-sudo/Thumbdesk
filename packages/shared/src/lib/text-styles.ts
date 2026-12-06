import { MAX_TEXT_STYLES, type TextLayer, type TextStyle } from '../schemas/design-document.js';

/**
 * Letters of a text layer in their own colours (docs/11). Offsets count UTF-16 units of the
 * whole text, line breaks included, the same as a textarea's selection.
 */

/** One piece of a line drawn in one colour. `from` counts UTF-16 units from the start of the line. Null colours are the layer's own. */
export type TextRun = { text: string; from: number; fill: string | null; strokeColor: string | null };

type Look = { fill: string | null; strokeColor: string | null };

/** The colours of each UTF-16 unit of `text`: later styles win over earlier ones. */
function looks(text: string, styles: readonly TextStyle[] | undefined): Look[] {
  const out: Look[] = Array.from({ length: text.length }, () => ({ fill: null, strokeColor: null }));
  for (const s of styles ?? []) {
    for (let i = Math.max(0, s.start); i < Math.min(text.length, s.end); i += 1) {
      const look = out[i] as Look;
      if (s.fill) look.fill = s.fill;
      if (s.strokeColor) look.strokeColor = s.strokeColor;
    }
  }
  return out;
}

/** The text's lines, each as runs of letters that share colours. */
export function styledLines(layer: Pick<TextLayer, 'text' | 'styles'>): Array<{ line: string; runs: TextRun[] }> {
  const all = looks(layer.text, layer.styles);
  let offset = 0;
  return layer.text.split('\n').map((line) => {
    const runs: TextRun[] = [];
    for (let i = 0; i < line.length; i += 1) {
      const look = all[offset + i] as Look;
      const last = runs[runs.length - 1];
      if (last && last.fill === look.fill && last.strokeColor === look.strokeColor) last.text += line[i];
      else runs.push({ text: line[i] as string, from: i, ...look });
    }
    offset += line.length + 1;
    return { line, runs };
  });
}

export function hasTextStyles(layer: Pick<TextLayer, 'styles'>): boolean {
  return (layer.styles?.length ?? 0) > 0;
}

/**
 * The fewest styles that colour the text as `styles` do, without line breaks in them and
 * without runs that change nothing. Kept within MAX_TEXT_STYLES (the last runs are dropped).
 */
export function normalizeTextStyles(text: string, styles: readonly TextStyle[] | undefined): TextStyle[] {
  const all = looks(text, styles);
  const out: TextStyle[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const look = all[i] as Look;
    if (text[i] === '\n' || (!look.fill && !look.strokeColor)) continue;
    const last = out[out.length - 1];
    if (last && last.end === i && (last.fill ?? null) === look.fill && (last.strokeColor ?? null) === look.strokeColor) last.end = i + 1;
    else out.push({ start: i, end: i + 1, ...(look.fill ? { fill: look.fill } : {}), ...(look.strokeColor ? { strokeColor: look.strokeColor } : {}) });
  }
  return out.slice(0, MAX_TEXT_STYLES);
}

/** Colours the letters from `start` to `end` (the editor's selection); null clears that colour there. */
export function styleRange(text: string, styles: readonly TextStyle[] | undefined, start: number, end: number, look: { fill?: string | null; strokeColor?: string | null }): TextStyle[] {
  const from = Math.max(0, Math.min(start, end));
  const to = Math.min(text.length, Math.max(start, end));
  if (to <= from) return normalizeTextStyles(text, styles);
  const all = looks(text, styles);
  for (let i = from; i < to; i += 1) {
    const l = all[i] as Look;
    if (look.fill !== undefined) l.fill = look.fill;
    if (look.strokeColor !== undefined) l.strokeColor = look.strokeColor;
  }
  // Rebuild from the per-letter colours.
  const rebuilt: TextStyle[] = all.flatMap((l, i) => (l.fill || l.strokeColor ? [{ start: i, end: i + 1, ...(l.fill ? { fill: l.fill } : {}), ...(l.strokeColor ? { strokeColor: l.strokeColor } : {}) }] : []));
  return normalizeTextStyles(text, rebuilt);
}

/**
 * The styles after the text changed from `before` to `after`: letters before and after the
 * edited part keep their colours; letters typed inside a coloured run take its colour.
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
 * Styles that colour every place `phrase` appears in `text` (any letter case), for an agent
 * that names the words to highlight. Empty when the phrase is not in the text.
 */
export function phraseStyles(text: string, phrase: string, look: { fill?: string; strokeColor?: string }): TextStyle[] {
  const wanted = phrase.trim().toLocaleLowerCase('vi');
  if (!wanted || (!look.fill && !look.strokeColor)) return [];
  const haystack = text.toLocaleLowerCase('vi');
  // Lower-casing keeps UTF-16 lengths for the scripts thumbnails use; check before trusting offsets.
  if (haystack.length !== text.length) return [];
  const out: TextStyle[] = [];
  for (let at = haystack.indexOf(wanted); at >= 0; at = haystack.indexOf(wanted, at + wanted.length)) {
    out.push({ start: at, end: at + wanted.length, ...(look.fill ? { fill: look.fill } : {}), ...(look.strokeColor ? { strokeColor: look.strokeColor } : {}) });
  }
  return normalizeTextStyles(text, out);
}
