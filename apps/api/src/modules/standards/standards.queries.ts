import { and, asc, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { standardReferences, standards, standardTemplates, standardVersions } from '../../db/schema.js';
import { inOrg } from '../../db/org-scope.js';

export type StandardRow = typeof standards.$inferSelect;
export type StandardVersionRow = typeof standardVersions.$inferSelect;
export type StandardReferenceRow = typeof standardReferences.$inferSelect;
export type StandardTemplateRow = typeof standardTemplates.$inferSelect;

export async function findStandards(db: DbOrTx): Promise<StandardRow[]> {
  return db.select().from(standards).where(and(inOrg(standards.organizationId), isNull(standards.deletedAt))).orderBy(asc(standards.name), asc(standards.id));
}

/** Includes removed standards: a project that chose one still reads it. */
export async function findStandard(db: DbOrTx, id: string): Promise<StandardRow | undefined> {
  const [row] = await db.select().from(standards).where(and(eq(standards.id, id), inOrg(standards.organizationId)));
  return row;
}

export async function insertStandard(db: DbOrTx, row: typeof standards.$inferInsert): Promise<StandardRow> {
  const [inserted] = await db.insert(standards).values(row).returning();
  if (!inserted) throw new Error('Standard insert failed');
  return inserted;
}

export async function updateStandardRow(db: DbOrTx, id: string, changes: Partial<typeof standards.$inferInsert>): Promise<StandardRow | undefined> {
  const [row] = await db
    .update(standards)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(standards.id, id), inOrg(standards.organizationId)))
    .returning();
  return row;
}

export async function findLatestVersion(db: DbOrTx, standardId: string): Promise<StandardVersionRow | undefined> {
  const [row] = await db.select().from(standardVersions).where(and(eq(standardVersions.standardId, standardId), inOrg(standardVersions.organizationId))).orderBy(desc(standardVersions.version)).limit(1);
  return row;
}

export async function findVersion(db: DbOrTx, id: string): Promise<StandardVersionRow | undefined> {
  const [row] = await db.select().from(standardVersions).where(and(eq(standardVersions.id, id), inOrg(standardVersions.organizationId)));
  return row;
}

export async function insertVersion(db: DbOrTx, row: typeof standardVersions.$inferInsert): Promise<StandardVersionRow> {
  const [inserted] = await db.insert(standardVersions).values(row).returning();
  if (!inserted) throw new Error('Standard version insert failed');
  return inserted;
}

export async function findReferences(db: DbOrTx, standardId: string): Promise<StandardReferenceRow[]> {
  return db
    .select()
    .from(standardReferences)
    .where(and(eq(standardReferences.standardId, standardId), inOrg(standardReferences.organizationId), isNull(standardReferences.deletedAt)))
    .orderBy(asc(standardReferences.createdAt), asc(standardReferences.id));
}

export async function countReferences(db: DbOrTx, standardId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(standardReferences)
    .where(and(eq(standardReferences.standardId, standardId), inOrg(standardReferences.organizationId), isNull(standardReferences.deletedAt)));
  return row?.n ?? 0;
}

export async function findReference(db: DbOrTx, id: string): Promise<StandardReferenceRow | undefined> {
  const [row] = await db
    .select()
    .from(standardReferences)
    .where(and(eq(standardReferences.id, id), inOrg(standardReferences.organizationId), isNull(standardReferences.deletedAt)));
  return row;
}

export async function insertReference(db: DbOrTx, row: typeof standardReferences.$inferInsert): Promise<StandardReferenceRow> {
  const [inserted] = await db.insert(standardReferences).values(row).returning();
  if (!inserted) throw new Error('Reference insert failed');
  return inserted;
}

export async function updateReferenceRow(db: DbOrTx, id: string, changes: Partial<typeof standardReferences.$inferInsert>): Promise<StandardReferenceRow | undefined> {
  const [row] = await db
    .update(standardReferences)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(standardReferences.id, id), inOrg(standardReferences.organizationId)))
    .returning();
  return row;
}

/** The templates in use: the user's own and the agent's ones the user kept. */
export async function findTemplates(db: DbOrTx, standardId: string): Promise<StandardTemplateRow[]> {
  return db
    .select()
    .from(standardTemplates)
    .where(and(eq(standardTemplates.standardId, standardId), inOrg(standardTemplates.organizationId), eq(standardTemplates.status, 'kept'), isNull(standardTemplates.deletedAt)))
    .orderBy(asc(standardTemplates.createdAt), asc(standardTemplates.id));
}

/** Templates the research agent proposed that still wait for the user's decision. */
export async function findProposedTemplates(db: DbOrTx, standardId: string): Promise<StandardTemplateRow[]> {
  return db
    .select()
    .from(standardTemplates)
    .where(and(eq(standardTemplates.standardId, standardId), inOrg(standardTemplates.organizationId), eq(standardTemplates.status, 'proposed'), isNull(standardTemplates.deletedAt)))
    .orderBy(asc(standardTemplates.createdAt), asc(standardTemplates.id));
}

export async function countTemplates(db: DbOrTx, standardId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(standardTemplates)
    .where(and(eq(standardTemplates.standardId, standardId), inOrg(standardTemplates.organizationId), eq(standardTemplates.status, 'kept'), isNull(standardTemplates.deletedAt)));
  return row?.n ?? 0;
}

/** The picture of each reference, removed ones included: a template keeps showing where it came from. */
export async function findReferenceFileIds(db: DbOrTx, referenceIds: string[]): Promise<Map<string, string>> {
  if (referenceIds.length === 0) return new Map();
  const rows = await db.select({ id: standardReferences.id, fileId: standardReferences.fileId }).from(standardReferences).where(and(inArray(standardReferences.id, referenceIds), inOrg(standardReferences.organizationId)));
  return new Map(rows.map((r) => [r.id, r.fileId]));
}

export async function findTemplateForUpdate(db: DbOrTx, id: string): Promise<StandardTemplateRow | undefined> {
  const [row] = await db
    .select()
    .from(standardTemplates)
    .where(and(eq(standardTemplates.id, id), inOrg(standardTemplates.organizationId), isNull(standardTemplates.deletedAt)))
    .for('update');
  return row;
}

export async function findStandardForUpdate(db: DbOrTx, id: string): Promise<StandardRow | undefined> {
  const [row] = await db.select().from(standards).where(and(eq(standards.id, id), inOrg(standards.organizationId))).for('update');
  return row;
}

/** A template in any state (proposed, kept, discarded) that was not removed. */
export async function findTemplate(db: DbOrTx, id: string): Promise<StandardTemplateRow | undefined> {
  const [row] = await db
    .select()
    .from(standardTemplates)
    .where(and(eq(standardTemplates.id, id), inOrg(standardTemplates.organizationId), isNull(standardTemplates.deletedAt)));
  return row;
}

export async function insertTemplate(db: DbOrTx, row: typeof standardTemplates.$inferInsert): Promise<StandardTemplateRow> {
  const [inserted] = await db.insert(standardTemplates).values(row).returning();
  if (!inserted) throw new Error('Template insert failed');
  return inserted;
}

export async function updateTemplateRow(db: DbOrTx, id: string, changes: Partial<typeof standardTemplates.$inferInsert>): Promise<StandardTemplateRow | undefined> {
  const [row] = await db
    .update(standardTemplates)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(standardTemplates.id, id), inOrg(standardTemplates.organizationId)))
    .returning();
  return row;
}
