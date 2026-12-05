import { and, count, eq, isNull } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { ideaReferences, sourceImages } from '../../db/schema.js';

export type SourceImageRow = typeof sourceImages.$inferSelect;
export type IdeaReferenceRow = typeof ideaReferences.$inferSelect;

export async function countZoneImages(db: DbOrTx, projectId: string, layerKind: SourceImageRow['layerKind']): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(sourceImages)
    .where(and(eq(sourceImages.projectId, projectId), eq(sourceImages.layerKind, layerKind), isNull(sourceImages.deletedAt)));
  return row?.n ?? 0;
}

export async function insertSourceImage(db: DbOrTx, row: typeof sourceImages.$inferInsert): Promise<SourceImageRow> {
  const [inserted] = await db.insert(sourceImages).values(row).returning();
  if (!inserted) throw new Error('Source image insert failed');
  return inserted;
}

export async function findSourceImage(db: DbOrTx, id: string): Promise<SourceImageRow | undefined> {
  const [row] = await db.select().from(sourceImages).where(and(eq(sourceImages.id, id), isNull(sourceImages.deletedAt)));
  return row;
}

export async function softDeleteSourceImage(db: DbOrTx, id: string, userId: string): Promise<void> {
  await db.update(sourceImages).set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: userId }).where(eq(sourceImages.id, id));
}

export async function insertIdeaReference(db: DbOrTx, row: typeof ideaReferences.$inferInsert) {
  const [inserted] = await db.insert(ideaReferences).values(row).returning();
  if (!inserted) throw new Error('Idea reference insert failed');
  return inserted;
}

export async function findIdeaReference(db: DbOrTx, id: string): Promise<IdeaReferenceRow | undefined> {
  const [row] = await db.select().from(ideaReferences).where(and(eq(ideaReferences.id, id), isNull(ideaReferences.deletedAt)));
  return row;
}

export async function softDeleteIdeaReference(db: DbOrTx, id: string, userId: string): Promise<void> {
  await db.update(ideaReferences).set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: userId }).where(eq(ideaReferences.id, id));
}
