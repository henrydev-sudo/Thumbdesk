import { DEFAULT_TEXT_LINE_HEIGHT } from '../schemas/design-document.js';

/** Vietnamese marks drawn above a letter: grave, acute, circumflex, tilde, breve, hook above. */
const ABOVE = /[̀́̂̃̆̉]/gu;
/** The dot below (nặng tone) and the letters whose tails hang under the baseline. */
const BELOW = /̣|[gjpqyçƒ]/u;

/** How many marks a line stacks above its letters at most. On lower-case letters one mark sits in the space capitals fill, so it counts one less. */
function aboveDepth(line: string): number {
  let most = 0;
  for (const letter of line) {
    const parts = letter.normalize('NFD');
    const marks = parts.match(ABOVE)?.length ?? 0;
    if (marks === 0) continue;
    const base = parts[0] ?? '';
    const isCapital = base !== base.toLowerCase();
    most = Math.max(most, isCapital ? marks : marks - 1);
  }
  return most;
}

function hangsBelow(line: string): boolean {
  return BELOW.test(line.normalize('NFD'));
}

export type DiacriticClash = {
  /** The lower of the two lines, counted from 1. */
  line: number;
  /** The smallest line height, rounded up to 0.05, at which the marks clear the line above. */
  neededLineHeight: number;
};

/**
 * Lines whose accents may touch the line above: Vietnamese capitals stack up to two marks
 * (Ấ, Ồ, Ẫ), which reach into the space between lines, and a dot below or a tail on the line
 * above meets them halfway. An outline makes both thicker. A rule of thumb tuned on the
 * shipped display fonts, so it warns and never blocks.
 */
export function diacriticClashes(layer: { text: string; fontSize: number; lineHeight?: number; strokeWidth?: number; strokeColor?: string }): DiacriticClash[] {
  const lines = layer.text.split('\n');
  const lineHeight = layer.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT;
  const outline = layer.strokeColor && layer.strokeWidth ? (2 * layer.strokeWidth) / layer.fontSize : 0;
  const clashes: DiacriticClash[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const depth = aboveDepth(lines[i] ?? '');
    const below = hangsBelow(lines[i - 1] ?? '');
    if (depth === 0 && !below) continue;
    const needed = 1 + 0.12 * depth + (below ? 0.1 : 0) + outline;
    if (lineHeight + 0.005 < needed) clashes.push({ line: i + 1, neededLineHeight: Math.ceil(needed * 20) / 20 });
  }
  return clashes;
}
