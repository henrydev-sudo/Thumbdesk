import { DEFAULT_TEXT_LINE_HEIGHT, type TextStyle } from '../schemas/design-document.js';
import type { FontFacts } from './fonts.js';
import { styledLines, textLineBoxes } from './text-styles.js';

/** Vietnamese marks drawn above a letter: grave, acute, circumflex, tilde, breve, hook above. */
const ABOVE = /[̀́̂̃̆̉]/gu;
/** The dot below (nặng tone) and the letters whose tails hang under the baseline. */
const BELOW = /̣|[gjpqyçƒ]/u;

/**
 * How high a line stacks marks above its letters at most, in multiples of the layer's font
 * size: one mark per mark on a capital, one less on lower-case letters (one mark sits in the
 * space capitals fill), each as big as its letter (`sizes`, per UTF-16 unit of the line).
 */
function aboveDepth(line: string, sizes: readonly number[]): number {
  let most = 0;
  let unit = 0;
  for (const letter of line) {
    const size = sizes[unit] ?? 1;
    unit += letter.length;
    const parts = letter.normalize('NFD');
    const marks = parts.match(ABOVE)?.length ?? 0;
    if (marks === 0) continue;
    const base = parts[0] ?? '';
    const isCapital = base !== base.toLowerCase();
    most = Math.max(most, (isCapital ? marks : marks - 1) * size);
  }
  return most;
}

/** The size of the largest letter that hangs under the baseline (a dot below or a tail), 0 when none does. */
function hangsBelow(line: string, sizes: readonly number[]): number {
  let most = 0;
  let unit = 0;
  for (const letter of line) {
    const size = sizes[unit] ?? 1;
    unit += letter.length;
    if (BELOW.test(letter.normalize('NFD'))) most = Math.max(most, size);
  }
  return most;
}

/**
 * Ascent less descent of the shipped display fonts, as a share of the font size (Anton 0.85,
 * Inter 0.73): how much lower a bigger line's baseline sits in its taller line box.
 */
const ASCENT_LESS_DESCENT = 0.8;

/**
 * How high the letters of a line reach above its baseline in this font, in multiples of the
 * layer's font size: each letter by its marks (none, one, two stacked), capital or not.
 */
function reachAbove(line: string, sizes: readonly number[], shape: FontFacts['shape']): number {
  let most = 0;
  let unit = 0;
  for (const letter of line) {
    const size = sizes[unit] ?? 1;
    unit += letter.length;
    const parts = letter.normalize('NFD');
    const base = parts[0] ?? '';
    if (!/\p{L}/u.test(base)) continue;
    const marks = parts.match(ABOVE)?.length ?? 0;
    const isCapital = base !== base.toLowerCase();
    const reach = marks === 0 ? shape.capTop : isCapital ? (marks === 1 ? shape.capOneMark : shape.capTwoMarks) : marks === 1 ? shape.lowOneMark : shape.lowTwoMarks;
    most = Math.max(most, reach * size);
  }
  return most;
}

function hasMarksAbove(line: string): boolean {
  return (line.normalize('NFD').match(ABOVE)?.length ?? 0) > 0;
}

/** Space kept between the marks and the line above, a share of the font size. */
const CLEARANCE = 0.03;

export type DiacriticClash = {
  /** The lower of the two lines, counted from 1. */
  line: number;
  /** The smallest line height, rounded up to 0.05, at which the marks clear the line above. */
  neededLineHeight: number;
};

/**
 * Lines whose accents may touch the line above: Vietnamese capitals stack up to two marks
 * (Ấ, Ồ, Ẫ), which reach into the space between lines, and a dot below or a tail on the line
 * above meets them halfway. An outline makes both thicker. Words in their own size (docs/11)
 * make their marks and their line box bigger. With the font's facts (docs/12 #3) the marks
 * are as high as that font draws them and the baselines sit where the renderers put them;
 * without them, a rule of thumb tuned on Anton and Inter. It warns and never blocks.
 */
export function diacriticClashes(
  layer: { text: string; fontSize: number; lineHeight?: number; strokeWidth?: number; strokeColor?: string; styles?: TextStyle[] },
  font: Pick<FontFacts, 'ascent' | 'descent' | 'shape'> | null = null,
): DiacriticClash[] {
  const lines = styledLines({ text: layer.text, styles: layer.styles });
  const sizes = lines.map(({ line, runs }) => {
    const out = new Array<number>(line.length).fill(1);
    for (const run of runs) out.fill(run.size, run.from, run.from + run.text.length);
    return out;
  });
  const scales = textLineBoxes({ text: layer.text, styles: layer.styles }).lines.map((l) => l.scale);
  const lineHeight = layer.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT;
  const outline = layer.strokeColor && layer.strokeWidth ? (2 * layer.strokeWidth) / layer.fontSize : 0;
  const clashes: DiacriticClash[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const depth = aboveDepth(lines[i]?.line ?? '', sizes[i] ?? []);
    const below = hangsBelow(lines[i - 1]?.line ?? '', sizes[i - 1] ?? []);
    if (depth === 0 && below === 0) continue;
    const upper = scales[i - 1] ?? 1;
    const lower = scales[i] ?? 1;
    let needed: number;
    let ascentLessDescent = ASCENT_LESS_DESCENT;
    if (font) {
      if (!hasMarksAbove(lines[i]?.line ?? '') && below === 0) continue;
      // The tops of the lower line's letters and the dots under the upper line's, from their baselines.
      needed = reachAbove(lines[i]?.line ?? '', sizes[i] ?? [], font.shape) + below * font.shape.hang + outline + CLEARANCE;
      ascentLessDescent = font.ascent - font.descent;
    } else {
      needed = (upper + lower) / 2 + 0.12 * depth + 0.1 * below + outline;
    }
    // Baselines are lineHeight × (upper + lower) / 2 apart, plus how much lower a bigger line's baseline sits in its box.
    const neededLineHeight = ((needed - (ascentLessDescent * (lower - upper)) / 2) * 2) / (upper + lower);
    if (lineHeight + 0.005 < neededLineHeight) clashes.push({ line: i + 1, neededLineHeight: Math.ceil(neededLineHeight * 20) / 20 });
  }
  return clashes;
}
