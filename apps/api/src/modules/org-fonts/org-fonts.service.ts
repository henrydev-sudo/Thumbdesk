import { isBuiltInFont, isOrgFontRef, MAX_FONT_BYTES, orgFontFileId, orgFontRef, TEXT_FONTS, uuidv7, type OrgFont, type OrgFontInfo } from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { storage } from '../../deps.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { FontFileError, readFontFile } from '../../lib/font-file.js';
import { measureFontShape } from '../../lib/render/font-shape.js';
import { prepareOrgFonts } from '../../lib/render/fonts.js';
import { requireRole } from '../../lib/request-context.js';
import { isUniqueViolation } from '../agents/agents.queries.js';
import { saveFile } from '../files/files.service.js';
import {
  findActiveOrgFont,
  findActiveOrgFontByFile,
  findAllOrgFontFiles,
  findOrgFontListRow,
  findOrgFonts,
  insertOrgFont,
  softDeleteOrgFont,
  type OrgFontListRow,
} from './org-fonts.queries.js';

/**
 * Fonts an organisation uploads (docs/12 #3). TrueType and OpenType files only, read and
 * checked from their bytes; stored once with their sha256 and never changed. Everyone in the
 * organisation may upload one; only the owner may take one out of the list, because a font in
 * the list is what every design, channel and agent of the organisation may use.
 */

const FONT_MIME = { ttf: 'font/ttf', otf: 'font/otf' } as const;

function toDto(row: OrgFontListRow): OrgFont {
  return {
    id: row.id,
    ref: orgFontRef(row.fileId),
    fileId: row.fileId,
    family: row.family,
    postscriptName: row.postscriptName,
    format: row.format,
    byteSize: row.byteSize,
    sha256: row.sha256,
    ascent: row.facts.ascent,
    descent: row.facts.descent,
    shape: row.facts.shape,
    glyphWidth: row.facts.glyphWidth,
    missingVietnamese: row.facts.missingVietnamese,
    uploadedBy: { id: row.createdBy, name: row.uploaderName },
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listOrgFonts(): Promise<OrgFont[]> {
  return (await findOrgFonts(db)).map(toDto);
}

/** The fonts in the list, as the renderers, the agents and the screens use them. */
export async function orgFontInfos(tx: DbOrTx = db): Promise<OrgFontInfo[]> {
  return (await findOrgFonts(tx)).map(toDto);
}

export async function uploadOrgFont(data: Buffer, userId: string): Promise<OrgFont> {
  if (data.byteLength === 0) throw new AppError('VALIDATION_FAILED', 'Tệp font trống.');
  if (data.byteLength > MAX_FONT_BYTES) throw new AppError('FILE_TOO_LARGE', 'Font lớn hơn 5 MB. Bạn chọn tệp font nhỏ hơn.');
  let facts: ReturnType<typeof readFontFile>;
  try {
    facts = readFontFile(data);
  } catch (error) {
    if (error instanceof FontFileError) throw new AppError('UNSUPPORTED_FILE', error.message);
    throw error;
  }
  const file = await saveFile(db, storage, data, FONT_MIME[facts.format], userId);
  if (await findActiveOrgFontByFile(db, file.id)) throw new AppError('CONFLICT', `Font ${facts.family} đã có trong danh sách của tổ chức.`);
  const ref = orgFontRef(file.id);
  // Measured once with the server renderer, like the bundled fonts: where its marks reach and how wide it runs.
  await prepareOrgFonts([ref], async () => data);
  const measured = await measureFontShape(ref);
  try {
    const row = await insertOrgFont(db, {
      id: uuidv7(),
      fileId: file.id,
      family: facts.family,
      postscriptName: facts.postscriptName,
      format: facts.format,
      facts: { ascent: facts.ascent, descent: facts.descent, shape: measured.shape, glyphWidth: measured.glyphWidth, missingVietnamese: facts.missingVietnamese },
      createdBy: userId,
      updatedBy: userId,
    });
    const listed = await findOrgFontListRow(db, row.id);
    if (!listed) throw notFound('Font');
    return toDto(listed);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('CONFLICT', `Font ${facts.family} đã có trong danh sách của tổ chức.`);
    throw error;
  }
}

/** Takes a font out of the list. Only the owner; designs that use it keep drawing with it. */
export async function removeOrgFont(id: string, userId: string): Promise<void> {
  requireRole('org_owner');
  const row = await findActiveOrgFont(db, id);
  if (!row) throw notFound('Font');
  await softDeleteOrgFont(db, id, userId);
}

/**
 * Refuses fonts a design, a channel or a template may not use: anything but a bundled font or
 * a font in the organisation's list. A font `alreadyUsed` (on the layer or the design before
 * this change) stays allowed when it is one the organisation uploaded and later removed, so
 * old designs keep working.
 */
export async function assertUsableFonts(tx: DbOrTx, fonts: Iterable<string>, alreadyUsed: Iterable<string> = []): Promise<void> {
  const wanted = [...new Set(fonts)].filter((f) => !isBuiltInFont(f));
  if (wanted.length === 0) return;
  const unknownName = wanted.find((f) => !isOrgFontRef(f));
  if (unknownName !== undefined) throw new AppError('VALIDATION_FAILED', `Font "${unknownName}" không có sẵn. Bạn chọn một font có sẵn (${TEXT_FONTS.join(', ')}) hoặc font tổ chức đã tải lên.`);
  const used = new Set(alreadyUsed);
  const rows = await findAllOrgFontFiles(tx);
  for (const font of wanted) {
    if (!isOrgFontRef(font)) continue;
    const fileId = orgFontFileId(font);
    const isListed = rows.some((r) => r.fileId === fileId && r.deletedAt === null);
    const wasOurs = rows.some((r) => r.fileId === fileId);
    if (!isListed && !(wasOurs && used.has(font))) throw new AppError('VALIDATION_FAILED', 'Font này không có trong danh sách font của tổ chức. Bạn chọn font khác.');
  }
}
