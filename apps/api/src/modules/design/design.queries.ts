import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { projectInOrg } from '../../db/org-scope.js';
import { designEvents, designOptions, mergedPictures, sourceImages } from '../../db/schema.js';
import type { DesignDocument } from '@thumbdesk/shared';

export type OptionRow = typeof designOptions.$inferSelect;

export async function findOption(db: DbOrTx, id: string): Promise<OptionRow | undefined> {
  const [row] = await db.select().from(designOptions).where(and(eq(designOptions.id, id), projectInOrg(designOptions.projectId)));
  return row;
}

/** Locks the option row until the transaction ends, so versions advance one at a time. */
export async function findOptionForUpdate(tx: DbOrTx, id: string): Promise<OptionRow | undefined> {
  await tx.execute(sql`SELECT 1 FROM ${designOptions} WHERE ${designOptions.id} = ${id} FOR UPDATE`);
  return findOption(tx, id);
}

export async function updateOptionDocument(
  tx: DbOrTx,
  id: string,
  document: DesignDocument,
  documentVersion: number,
  updatedBy: string,
): Promise<OptionRow> {
  const [row] = await tx
    .update(designOptions)
    .set({ document, documentVersion, updatedAt: new Date(), updatedBy })
    .where(and(eq(designOptions.id, id), projectInOrg(designOptions.projectId)))
    .returning();
  if (!row) throw new Error('Option update failed');
  return row;
}

export async function insertOptions(tx: DbOrTx, rows: Array<typeof designOptions.$inferInsert>): Promise<OptionRow[]> {
  return tx.insert(designOptions).values(rows).returning();
}

export async function findOptionDocumentEvents(db: DbOrTx, optionId: string, actions: readonly string[]) {
  return db
    .select()
    .from(designEvents)
    .where(and(eq(designEvents.optionId, optionId), inArray(designEvents.action, [...actions]), projectInOrg(designEvents.projectId)))
    .orderBy(asc(designEvents.seq));
}

export async function findOptionEvents(db: DbOrTx, projectId: string, optionId: string) {
  return db
    .select()
    .from(designEvents)
    .where(and(eq(designEvents.projectId, projectId), sql`(${designEvents.optionId} = ${optionId} OR ${designEvents.optionId} IS NULL)`))
    .orderBy(asc(designEvents.seq));
}

export async function insertMergedPicture(tx: DbOrTx, row: typeof mergedPictures.$inferInsert): Promise<void> {
  await tx.insert(mergedPictures).values(row);
}

/** Original (uploaded) file id → source image id, for provenance of photo layers. */
export async function findOriginalFileMap(db: DbOrTx, projectId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ id: sourceImages.id, fileId: sourceImages.fileId })
    .from(sourceImages)
    .where(and(eq(sourceImages.projectId, projectId), isNull(sourceImages.deletedAt)));
  return new Map(rows.map((r) => [r.fileId, r.id]));
}
