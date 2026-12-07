import { z } from 'zod';
import { TEXT_FONTS } from '../constants.js';

/**
 * Fonts of text layers (docs/12 #3): one of the bundled fonts by its name, or a font the
 * organisation uploaded, referred to as "org-font:<file id>". The file id names the uploaded
 * bytes, which never change (CLAUDE.md trust rule 1), so a design keeps its font even when the
 * font is later removed from the organisation's list.
 */

export type BuiltInFont = (typeof TEXT_FONTS)[number];
export type OrgFontRef = `org-font:${string}`;
export type FontFamilyValue = BuiltInFont | OrgFontRef;

const ORG_FONT_REF = /^org-font:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isBuiltInFont(value: string): value is BuiltInFont {
  return (TEXT_FONTS as readonly string[]).includes(value);
}

export function isOrgFontRef(value: string): value is OrgFontRef {
  return ORG_FONT_REF.test(value);
}

export function orgFontRef(fileId: string): OrgFontRef {
  return `org-font:${fileId.toLowerCase()}`;
}

/** The stored file of an uploaded font. */
export function orgFontFileId(ref: OrgFontRef): string {
  return ref.slice('org-font:'.length);
}

/**
 * A bundled font name or an uploaded font's reference. Whether an uploaded font belongs to the
 * organisation, and is still in its list, is checked by the API where a font is chosen.
 */
export const fontFamilySchema = z.union([z.enum(TEXT_FONTS), z.string().regex(ORG_FONT_REF, 'Font không có sẵn') as z.ZodType<OrgFontRef>]);

/**
 * The family name both renderers draw a font under. Bundled fonts keep their name; an
 * uploaded font gets a name of its own (its file id), so two organisations' fonts with the
 * same family name are never mixed up.
 */
export function renderFontFamily(fontFamily: string): string {
  return isOrgFontRef(fontFamily) ? `TDF${orgFontFileId(fontFamily).replace(/-/g, '')}` : fontFamily;
}

/**
 * Where Vietnamese marks reach, as shares of the font size measured from the baseline (up for
 * tops, down for `hang`): what the "Accents may touch" warning needs to know of a font.
 */
export const fontShapeSchema = z.object({
  /** Top of capitals without marks (H). */
  capTop: z.number().min(0).max(3),
  /** Top of capitals with one mark above (Á, Ả, Â). */
  capOneMark: z.number().min(0).max(3),
  /** Top of capitals with two stacked marks (Ấ, Ẫ, Ằ). */
  capTwoMarks: z.number().min(0).max(3),
  /** Top of small letters with one mark above (á, ả, â). */
  lowOneMark: z.number().min(0).max(3),
  /** Top of small letters with two stacked marks (ấ, ẫ). */
  lowTwoMarks: z.number().min(0).max(3),
  /** How far the dot below reaches under the baseline (Ạ, ị); tails (g, y) are counted as reaching as far. */
  hang: z.number().min(0).max(3),
});
export type FontShape = z.infer<typeof fontShapeSchema>;

/** What the app knows of a font beyond its file: line metrics like the browser reads them, the shape of its marks, an average capital width. */
export type FontFacts = {
  /** hhea or typographic ascent and descent, shares of the font size (the browser's fontBoundingBox). */
  ascent: number;
  descent: number;
  shape: FontShape;
  /** Average advance of a capital letter, a share of the font size: agents' rough text widths. */
  glyphWidth: number;
};

export type BuiltInFontInfo = FontFacts & {
  /** What Photoshop looks the font up by (PSD export). */
  postscriptName: string;
  /** One line for the agents: what the letters look like. */
  look: string;
};

/**
 * Measured on the bundled files with the server renderer (font-shape.ts); a test checks the
 * numbers still match the files.
 */
export const BUILT_IN_FONTS: Record<BuiltInFont, BuiltInFontInfo> = {
  Anton: { postscriptName: 'Anton-Regular', look: 'condensed heavy display capitals', ascent: 2409 / 2048, descent: 674 / 2048, glyphWidth: 0.46, shape: { capTop: 0.86, capOneMark: 1.17, capTwoMarks: 1.21, lowOneMark: 1.06, lowTwoMarks: 1.2, hang: 0.21 } },
  Inter: { postscriptName: 'Inter-Regular', look: 'plain sans', ascent: 1984 / 2048, descent: 494 / 2048, glyphWidth: 0.56, shape: { capTop: 0.73, capOneMark: 0.95, capTwoMarks: 1.11, lowOneMark: 0.76, lowTwoMarks: 0.93, hang: 0.21 } },
  'JetBrains Mono': { postscriptName: 'JetBrainsMono-Regular', look: 'monospace', ascent: 1.02, descent: 0.3, glyphWidth: 0.6, shape: { capTop: 0.73, capOneMark: 1, capTwoMarks: 1.02, lowOneMark: 0.83, lowTwoMarks: 0.93, hang: 0.22 } },
  'Be Vietnam Pro Black': { postscriptName: 'BeVietnamPro-Black', look: 'very heavy geometric sans drawn for Vietnamese', ascent: 1, descent: 0.265, glyphWidth: 0.7, shape: { capTop: 0.74, capOneMark: 1.06, capTwoMarks: 1.24, lowOneMark: 0.84, lowTwoMarks: 1.03, hang: 0.26 } },
  'Montserrat Black': { postscriptName: 'Montserrat-Black', look: 'wide heavy geometric sans', ascent: 0.968, descent: 0.251, glyphWidth: 0.74, shape: { capTop: 0.7, capOneMark: 0.99, capTwoMarks: 1.09, lowOneMark: 0.85, lowTwoMarks: 0.94, hang: 0.27 } },
  'Oswald Bold': { postscriptName: 'Oswald-Bold', look: 'tall condensed bold sans', ascent: 1.193, descent: 0.289, glyphWidth: 0.54, shape: { capTop: 0.81, capOneMark: 1.09, capTwoMarks: 1.26, lowOneMark: 0.86, lowTwoMarks: 1.02, hang: 0.21 } },
  'Roboto Condensed Bold': { postscriptName: 'RobotoCondensed-Bold', look: 'condensed neutral bold sans', ascent: 1900 / 2048, descent: 500 / 2048, glyphWidth: 0.55, shape: { capTop: 0.71, capOneMark: 0.97, capTwoMarks: 1.02, lowOneMark: 0.82, lowTwoMarks: 0.88, hang: 0.19 } },
  Bangers: { postscriptName: 'Bangers-Regular', look: 'comic-book slanted capitals', ascent: 0.883, descent: 0.181, glyphWidth: 0.42, shape: { capTop: 0.76, capOneMark: 1.12, capTwoMarks: 1.38, lowOneMark: 1.1, lowTwoMarks: 1.39, hang: 0.21 } },
  'Barlow Condensed ExtraBold': { postscriptName: 'BarlowCondensed-ExtraBold', look: 'condensed heavy sans with soft corners', ascent: 1, descent: 0.2, glyphWidth: 0.46, shape: { capTop: 0.7, capOneMark: 0.95, capTwoMarks: 1.07, lowOneMark: 0.76, lowTwoMarks: 0.89, hang: 0.26 } },
  'Saira Condensed Black': { postscriptName: 'SairaCondensed-Black', look: 'condensed heavy squared techy sans', ascent: 1.135, descent: 0.439, glyphWidth: 0.47, shape: { capTop: 0.69, capOneMark: 0.95, capTwoMarks: 1.12, lowOneMark: 0.84, lowTwoMarks: 0.99, hang: 0.22 } },
  'Kanit Black': { postscriptName: 'Kanit-Black', look: 'heavy slightly squared sans, common on Vietnamese thumbnails', ascent: 1.1, descent: 0.395, glyphWidth: 0.64, shape: { capTop: 0.65, capOneMark: 0.94, capTwoMarks: 1.1, lowOneMark: 0.77, lowTwoMarks: 0.94, hang: 0.22 } },
  'Paytone One': { postscriptName: 'PaytoneOne-Regular', look: 'rounded heavy friendly sans', ascent: 1.113, descent: 0.283, glyphWidth: 0.65, shape: { capTop: 0.69, capOneMark: 1.05, capTwoMarks: 1.21, lowOneMark: 0.87, lowTwoMarks: 1.03, hang: 0.26 } },
  Bungee: { postscriptName: 'Bungee-Regular', look: 'blocky signage capitals', ascent: 1.02, descent: 0.3, glyphWidth: 0.68, shape: { capTop: 0.72, capOneMark: 1.02, capTwoMarks: 1.27, lowOneMark: 1.02, lowTwoMarks: 1.27, hang: 0.24 } },
};

/** An uploaded font as the screens and the agents see it. */
export type OrgFontInfo = FontFacts & { ref: OrgFontRef; family: string; postscriptName: string };

/** The name a person reads for a font value: the bundled name, or the uploaded font's family. */
export function fontLabel(fontFamily: string, orgFonts: readonly Pick<OrgFontInfo, 'ref' | 'family'>[] = []): string {
  if (!isOrgFontRef(fontFamily)) return fontFamily;
  return orgFonts.find((f) => f.ref === fontFamily)?.family ?? 'Uploaded font (removed)';
}

/** Facts of a font, or null for a font the app does not know (an old design's font, a removed upload not in the list). */
export function fontFacts(fontFamily: string, orgFonts: readonly OrgFontInfo[] = []): FontFacts | null {
  if (isBuiltInFont(fontFamily)) return BUILT_IN_FONTS[fontFamily];
  return orgFonts.find((f) => f.ref === fontFamily) ?? null;
}
