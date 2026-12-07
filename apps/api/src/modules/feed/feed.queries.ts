import { and, asc, count, eq, isNull } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { inOrg } from '../../db/org-scope.js';
import { feedVideos } from '../../db/schema.js';

export type FeedVideoRow = typeof feedVideos.$inferSelect;

const live = (projectId: string) => and(eq(feedVideos.projectId, projectId), isNull(feedVideos.deletedAt), inOrg(feedVideos.organizationId));

export async function findFeedVideos(db: DbOrTx, projectId: string): Promise<FeedVideoRow[]> {
  return db.select().from(feedVideos).where(live(projectId)).orderBy(asc(feedVideos.createdAt), asc(feedVideos.id));
}

export async function countFeedVideos(db: DbOrTx, projectId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(feedVideos).where(live(projectId));
  return row?.n ?? 0;
}

export async function findFeedVideo(db: DbOrTx, id: string): Promise<FeedVideoRow | undefined> {
  const [row] = await db.select().from(feedVideos).where(and(eq(feedVideos.id, id), isNull(feedVideos.deletedAt), inOrg(feedVideos.organizationId)));
  return row;
}

/** Inserts the video unless the feed already holds it; returns undefined then. */
export async function insertFeedVideo(db: DbOrTx, row: typeof feedVideos.$inferInsert): Promise<FeedVideoRow | undefined> {
  const [inserted] = await db.insert(feedVideos).values(row).onConflictDoNothing().returning();
  return inserted;
}

export async function softDeleteFeedVideo(db: DbOrTx, id: string, userId: string): Promise<void> {
  await db.update(feedVideos).set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: userId }).where(and(eq(feedVideos.id, id), inOrg(feedVideos.organizationId)));
}

export async function softDeleteProjectFeed(db: DbOrTx, projectId: string, userId: string): Promise<void> {
  await db.update(feedVideos).set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: userId }).where(live(projectId));
}
