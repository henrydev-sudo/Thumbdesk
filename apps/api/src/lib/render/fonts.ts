import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_TEXT_LINE_HEIGHT } from '@thumbdesk/shared';

const FONT_DIR = new URL('../../../assets/fonts/render/', import.meta.url).pathname;

/**
 * Line metrics of the bundled fonts as fractions of the font size (hhea ascent and
 * descent over units per em). The browser reads the same numbers through
 * TextMetrics.fontBoundingBoxAscent/Descent, so both renderers put the baseline in the
 * same place.
 */
const FONT_METRICS: Record<string, { ascent: number; descent: number }> = {
  Anton: { ascent: 2409 / 2048, descent: 674 / 2048 },
  Inter: { ascent: 1984 / 2048, descent: 494 / 2048 },
  'JetBrains Mono': { ascent: 1020 / 1000, descent: 300 / 1000 },
};

/** The browser renderer's fallback when a font reports no metrics. */
const FALLBACK_METRICS = { ascent: 0.9, descent: 0.22 };

/** Distance from the top of a line box to the alphabetic baseline (same formula as the web renderer). */
export function textAscent(fontFamily: string, fontSize: number, lineHeight: number = DEFAULT_TEXT_LINE_HEIGHT): number {
  const m = FONT_METRICS[fontFamily] ?? FALLBACK_METRICS;
  const ascent = m.ascent * fontSize;
  const descent = m.descent * fontSize;
  return ascent + (fontSize * lineHeight - ascent - descent) / 2;
}

let isConfigured = false;

/**
 * Points fontconfig at the bundled fonts only, so server renders look the same on every
 * machine. Must run before the first text is rendered in the process: fontconfig reads
 * FONTCONFIG_FILE once. server.ts and the tests call it first thing.
 */
export function configureFonts(): void {
  if (isConfigured) return;
  isConfigured = true;
  const dir = join(tmpdir(), 'thumbdesk-fontconfig');
  mkdirSync(join(dir, 'cache'), { recursive: true });
  const file = join(dir, 'fonts.conf');
  const alias = (family: string, prefer: string) =>
    `<alias binding="same"><family>${family}</family><prefer><family>${prefer}</family></prefer></alias>`;
  writeFileSync(
    file,
    `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>${FONT_DIR}</dir>
  <cachedir>${join(dir, 'cache')}</cachedir>
  ${alias('sans-serif', 'Inter')}
  ${alias('Impact', 'Anton')}
  ${alias('monospace', 'JetBrains Mono')}
</fontconfig>
`,
  );
  process.env.FONTCONFIG_FILE = file;
}
