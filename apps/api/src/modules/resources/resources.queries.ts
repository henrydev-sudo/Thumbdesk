import { and, count, eq, isNull } from 'drizzle-orm';
import type { ReferenceIdea } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import { inOrg, projectInOrg } from '../../db/org-scope.js';
import { benchmarks, ideaReferences, sourceImages } from '../../db/schema.js';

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
  const [row] = await db.select().from(sourceImages).where(and(eq(sourceImages.id, id), isNull(sourceImages.deletedAt), projectInOrg(sourceImages.projectId)));
  return row;
}

export async function updateSourceImageKind(db: DbOrTx, id: string, layerKind: SourceImageRow['layerKind'], userId: string): Promise<void> {
  await db.update(sourceImages).set({ layerKind, updatedAt: new Date(), updatedBy: userId }).where(and(eq(sourceImages.id, id), projectInOrg(sourceImages.projectId)));
}

export async function softDeleteSourceImage(db: DbOrTx, id: string, userId: string): Promise<void> {
  await db.update(sourceImages).set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: userId }).where(and(eq(sourceImages.id, id), projectInOrg(sourceImages.projectId)));
}

export async function insertIdeaReference(db: DbOrTx, row: typeof ideaReferences.$inferInsert) {
  const [inserted] = await db.insert(ideaReferences).values(row).returning();
  if (!inserted) throw new Error('Idea reference insert failed');
  return inserted;
}

export async function findIdeaReference(db: DbOrTx, id: string): Promise<IdeaReferenceRow | undefined> {
  const [row] = await db.select().from(ideaReferences).where(and(eq(ideaReferences.id, id), isNull(ideaReferences.deletedAt), projectInOrg(ideaReferences.projectId)));
  return row;
}

export async function softDeleteIdeaReference(db: DbOrTx, id: string, userId: string): Promise<void> {
  await db.update(ideaReferences).set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: userId }).where(and(eq(ideaReferences.id, id), projectInOrg(ideaReferences.projectId)));
}

export async function countIdeaReferences(db: DbOrTx, projectId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(ideaReferences).where(and(eq(ideaReferences.projectId, projectId), isNull(ideaReferences.deletedAt)));
  return row?.n ?? 0;
}

export async function findIdeaReferenceByVideo(db: DbOrTx, projectId: string, youtubeVideoId: string): Promise<IdeaReferenceRow | undefined> {
  const [row] = await db
    .select()
    .from(ideaReferences)
    .where(and(eq(ideaReferences.projectId, projectId), eq(ideaReferences.youtubeVideoId, youtubeVideoId), isNull(ideaReferences.deletedAt)));
  return row;
}

/** Stores what the idea agent read in the picture. */
export async function updateIdeaReferenceIdea(db: DbOrTx, id: string, idea: ReferenceIdea): Promise<void> {
  await db.update(ideaReferences).set({ idea, updatedAt: new Date(), updatedBy: 'system' }).where(and(eq(ideaReferences.id, id), projectInOrg(ideaReferences.projectId)));
}

/** Takes the scores of one idea reference off the project (it was removed, or is scored again). */
export async function softDeleteIdeaBenchmarks(db: DbOrTx, ideaReferenceId: string): Promise<void> {
  await db
    .update(benchmarks)
    .set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: 'system' })
    .where(and(eq(benchmarks.ideaReferenceId, ideaReferenceId), isNull(benchmarks.deletedAt), inOrg(benchmarks.organizationId)));
}
