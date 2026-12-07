import { createHash } from 'node:crypto';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILT_IN_FONTS, DEFAULT_TEXT_LINE_HEIGHT, isBuiltInFont, isOrgFontRef, orgFontFileId, renderFontFamily } from '@thumbdesk/shared';
import { readFontFile, renameFont } from '../font-file.js';

const FONT_DIR = new URL('../../../assets/fonts/render/', import.meta.url).pathname;

/** The browser renderer's fallback when a font reports no metrics. */
const FALLBACK_METRICS = { ascent: 0.9, descent: 0.22 };

/** Uploaded fonts ready for the renderer: the renamed copy on disk and its line metrics. */
const orgFonts = new Map<string, { path: string; ascent: number; descent: number }>();

/**
 * Line metrics as fractions of the font size, read the way the browser reads
 * TextMetrics.fontBoundingBoxAscent/Descent, so both renderers put the baseline in the
 * same place: the bundled fonts from the shared table, uploaded fonts from their file.
 */
function metricsOf(fontFamily: string): { ascent: number; descent: number } {
  if (isBuiltInFont(fontFamily)) return BUILT_IN_FONTS[fontFamily];
  return orgFonts.get(fontFamily) ?? FALLBACK_METRICS;
}

/** Distance from the top of a line box to the alphabetic baseline (same formula as the web renderer). */
export function textAscent(fontFamily: string, fontSize: number, lineHeight: number = DEFAULT_TEXT_LINE_HEIGHT): number {
  const m = metricsOf(fontFamily);
  const ascent = m.ascent * fontSize;
  const descent = m.descent * fontSize;
  return ascent + (fontSize * lineHeight - ascent - descent) / 2;
}

let isConfigured = false;

/** One folder per checkout: two checkouts on one machine (or their tests) never share a font list. */
const configDir = () => join(tmpdir(), `thumbdesk-fontconfig-${createHash('sha256').update(FONT_DIR).digest('hex').slice(0, 12)}`);

/** Written whole or not at all, so another process never reads half a file. */
function writeAtomic(path: string, data: string | Buffer): void {
  const partial = `${path}.${process.pid}.part`;
  writeFileSync(partial, data);
  renameSync(partial, path);
}

/** The renderer's copy of an uploaded font, or null when it was not prepared (or could not be). */
export function orgFontFile(ref: string): string | null {
  return orgFonts.get(ref)?.path ?? null;
}

/**
 * Gets the uploaded fonts among `fontFamilies` ready to draw and returns the ones this
 * render may use. Each font is read through `load`, which only returns the organisation's
 * own files, every time: the copy on disk is shared by the process, the right to use it is
 * not. The first read writes a copy named after the file id (renderFontFamily) where the font
 * host finds it. A font that cannot be loaded is left out; the renderer then draws that text
 * in the fallback font, as the browser does with a font it cannot get.
 */
export async function prepareOrgFonts(fontFamilies: Iterable<string>, load: (fileId: string) => Promise<Buffer>): Promise<Set<string>> {
  const wanted = [...new Set([...fontFamilies].filter(isOrgFontRef))];
  const usable = new Set<string>();
  if (wanted.length === 0) return usable;
  const dir = join(configDir(), 'org');
  mkdirSync(dir, { recursive: true });
  await Promise.all(
    wanted.map(async (ref) => {
      try {
        const data = await load(orgFontFileId(ref));
        if (!orgFonts.has(ref)) {
          const facts = readFontFile(data);
          const family = renderFontFamily(ref);
          const path = join(dir, `${family}.${facts.format}`);
          writeAtomic(path, renameFont(data, family));
          orgFonts.set(ref, { path, ascent: facts.ascent, descent: facts.descent });
        }
        usable.add(ref);
      } catch {
        // Not this organisation's file, or not a readable font: drawn in the fallback font.
      }
    }),
  );
  return usable;
}

/**
 * Points fontconfig at the bundled fonts only, so server renders look the same on every
 * machine. Must run before the first text is rendered in the process: fontconfig reads
 * FONTCONFIG_FILE once. server.ts and the tests call it first thing.
 */
export function configureFonts(): void {
  if (isConfigured) return;
  isConfigured = true;
  const dir = configDir();
  mkdirSync(join(dir, 'cache'), { recursive: true });
  const file = join(dir, 'fonts.conf');
  const alias = (family: string, prefer: string) =>
    `<alias binding="same"><family>${family}</family><prefer><family>${prefer}</family></prefer></alias>`;
  writeAtomic(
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
