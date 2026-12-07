import { z } from 'zod';
import { fontShapeSchema, type OrgFontRef } from '../lib/fonts.js';

/** Largest font file an organisation may upload (docs/12 #3). */
export const MAX_FONT_BYTES = 5 * 1024 * 1024;

/**
 * A font the organisation uploaded (docs/12 #3): stored once with its sha256 and never
 * changed; removing it only takes it out of the list, so designs that use it keep drawing.
 */
export const orgFontSchema = z.object({
  id: z.string(),
  /** What a text layer stores as its fontFamily. */
  ref: z.string().regex(/^org-font:/) as z.ZodType<OrgFontRef>,
  fileId: z.string(),
  /** The family name read from the file's name table. */
  family: z.string(),
  postscriptName: z.string(),
  format: z.enum(['ttf', 'otf']),
  byteSize: z.number().int(),
  sha256: z.string(),
  ascent: z.number(),
  descent: z.number(),
  shape: fontShapeSchema,
  glyphWidth: z.number(),
  /** Vietnamese letters the font has no glyph for; the screens warn when it is not empty. */
  missingVietnamese: z.array(z.string()),
  uploadedBy: z.object({ id: z.string(), name: z.string() }),
  createdAt: z.string(),
});
export type OrgFont = z.infer<typeof orgFontSchema>;
