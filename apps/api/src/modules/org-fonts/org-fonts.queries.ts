import { and, asc, eq, isNull } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { inOrg } from '../../db/org-scope.js';
import { files, orgFonts, users } from '../../db/schema.js';

export type OrgFontRow = typeof orgFonts.$inferSelect;
export type OrgFontListRow = OrgFontRow & { uploaderName: string; byteSize: number; sha256: string };

const listColumns = { font: orgFonts, uploaderName: users.name, byteSize: files.byteSize, sha256: files.sha256 };

/** The organisation's fonts in its list (not removed), oldest first. */
export async function findOrgFonts(db: DbOrTx): Promise<OrgFontListRow[]> {
  const rows = await db
    .select(listColumns)
    .from(orgFonts)
    .innerJoin(users, eq(users.id, orgFonts.createdBy))
    .innerJoin(files, eq(files.id, orgFonts.fileId))
    .where(and(inOrg(orgFonts.organizationId), isNull(orgFonts.deletedAt)))
    .orderBy(asc(orgFonts.createdAt), asc(orgFonts.id));
  return rows.map((r) => ({ ...r.font, uploaderName: r.uploaderName, byteSize: r.byteSize, sha256: r.sha256 }));
}

/** Every font the organisation ever uploaded, removed ones included: designs that use them keep drawing. */
export async function findAllOrgFontFiles(db: DbOrTx): Promise<Array<Pick<OrgFontRow, 'fileId' | 'deletedAt'>>> {
  return db.select({ fileId: orgFonts.fileId, deletedAt: orgFonts.deletedAt }).from(orgFonts).where(inOrg(orgFonts.organizationId));
}

export async function findOrgFontListRow(db: DbOrTx, id: string): Promise<OrgFontListRow | undefined> {
  const [row] = await db
    .select(listColumns)
    .from(orgFonts)
    .innerJoin(users, eq(users.id, orgFonts.createdBy))
    .innerJoin(files, eq(files.id, orgFonts.fileId))
    .where(and(eq(orgFonts.id, id), inOrg(orgFonts.organizationId)));
  return row ? { ...row.font, uploaderName: row.uploaderName, byteSize: row.byteSize, sha256: row.sha256 } : undefined;
}

export async function findActiveOrgFontByFile(db: DbOrTx, fileId: string): Promise<OrgFontRow | undefined> {
  const [row] = await db
    .select()
    .from(orgFonts)
    .where(and(eq(orgFonts.fileId, fileId), isNull(orgFonts.deletedAt), inOrg(orgFonts.organizationId)));
  return row;
}

export async function findActiveOrgFont(db: DbOrTx, id: string): Promise<OrgFontRow | undefined> {
  const [row] = await db
    .select()
    .from(orgFonts)
    .where(and(eq(orgFonts.id, id), isNull(orgFonts.deletedAt), inOrg(orgFonts.organizationId)));
  return row;
}

export async function insertOrgFont(db: DbOrTx, row: typeof orgFonts.$inferInsert): Promise<OrgFontRow> {
  const [inserted] = await db.insert(orgFonts).values(row).returning();
  if (!inserted) throw new Error('Font insert failed');
  return inserted;
}

export async function softDeleteOrgFont(db: DbOrTx, id: string, updatedBy: string): Promise<void> {
  await db
    .update(orgFonts)
    .set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy })
    .where(and(eq(orgFonts.id, id), isNull(orgFonts.deletedAt), inOrg(orgFonts.organizationId)));
}
