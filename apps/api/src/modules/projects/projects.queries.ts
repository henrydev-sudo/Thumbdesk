import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { inOrg, projectInOrg } from '../../db/org-scope.js';
import {
  benchmarks,
  channels,
  designOptions,
  files,
  ideaReferences,
  projects,
  sourceImages,
  users,
} from '../../db/schema.js';

export type ProjectRow = typeof projects.$inferSelect;
export type ChannelRow = typeof channels.$inferSelect;
export type OptionRow = typeof designOptions.$inferSelect;

export async function findProject(db: DbOrTx, id: string): Promise<ProjectRow | undefined> {
  const [row] = await db.select().from(projects).where(and(eq(projects.id, id), isNull(projects.deletedAt), inOrg(projects.organizationId)));
  return row;
}

export async function findRecentProjects(db: DbOrTx, limit: number): Promise<ProjectRow[]> {
  return db.select().from(projects).where(and(isNull(projects.deletedAt), inOrg(projects.organizationId))).orderBy(desc(projects.updatedAt)).limit(limit);
}

export async function insertProject(db: DbOrTx, row: typeof projects.$inferInsert): Promise<ProjectRow> {
  const [inserted] = await db.insert(projects).values(row).returning();
  if (!inserted) throw new Error('Project insert failed');
  return inserted;
}

export async function updateProjectRow(
  db: DbOrTx,
  id: string,
  changes: Partial<typeof projects.$inferInsert>,
): Promise<ProjectRow> {
  const [row] = await db
    .update(projects)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(projects.id, id), inOrg(projects.organizationId)))
    .returning();
  if (!row) throw new Error('Project update failed');
  return row;
}

/** Removes the project from the user's lists. Its files and history rows stay. */
export async function softDeleteProject(db: DbOrTx, id: string, userId: string): Promise<void> {
  const now = new Date();
  await db.update(projects).set({ deletedAt: now, updatedAt: now, updatedBy: userId }).where(and(eq(projects.id, id), inOrg(projects.organizationId)));
}

export async function findFirstChannel(db: DbOrTx): Promise<ChannelRow | undefined> {
  const [row] = await db.select().from(channels).where(inOrg(channels.organizationId)).orderBy(asc(channels.createdAt)).limit(1);
  return row;
}

export async function findChannel(db: DbOrTx, id: string): Promise<ChannelRow | undefined> {
  const [row] = await db.select().from(channels).where(and(eq(channels.id, id), inOrg(channels.organizationId)));
  return row;
}

/** All channels, oldest first. There are few: one per YouTube channel the team works on. */
export async function findChannels(db: DbOrTx): Promise<ChannelRow[]> {
  return db.select().from(channels).where(inOrg(channels.organizationId)).orderBy(asc(channels.createdAt), asc(channels.id));
}

export async function insertChannel(db: DbOrTx, row: typeof channels.$inferInsert): Promise<ChannelRow> {
  const [inserted] = await db.insert(channels).values(row).returning();
  if (!inserted) throw new Error('Channel insert failed');
  return inserted;
}

export async function updateChannelRow(db: DbOrTx, id: string, changes: Partial<typeof channels.$inferInsert>): Promise<ChannelRow | undefined> {
  const [row] = await db
    .update(channels)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(channels.id, id), inOrg(channels.organizationId)))
    .returning();
  return row;
}

/** Channels that a project the user still has is on. */
export async function findChannelIdsInUse(db: DbOrTx): Promise<string[]> {
  const rows = await db.selectDistinct({ channelId: projects.channelId }).from(projects).where(and(isNull(projects.deletedAt), inOrg(projects.organizationId)));
  return rows.map((r) => r.channelId);
}

export async function findUsers(db: DbOrTx): Promise<Array<typeof users.$inferSelect>> {
  return db.select().from(users).where(inOrg(users.organizationId)).orderBy(asc(users.createdAt));
}

export async function findSourceImagesWithFiles(db: DbOrTx, projectId: string) {
  return db
    .select({ image: sourceImages, file: files })
    .from(sourceImages)
    .innerJoin(files, eq(files.id, sourceImages.fileId))
    .where(and(eq(sourceImages.projectId, projectId), isNull(sourceImages.deletedAt), inOrg(files.organizationId)))
    .orderBy(asc(sourceImages.createdAt));
}

export async function findBenchmarks(db: DbOrTx, projectId: string) {
  return db
    .select()
    .from(benchmarks)
    .where(and(eq(benchmarks.projectId, projectId), isNull(benchmarks.deletedAt), inOrg(benchmarks.organizationId)))
    .orderBy(asc(benchmarks.createdAt), asc(benchmarks.id));
}

export async function findIdeaReferences(db: DbOrTx, projectId: string) {
  return db
    .select()
    .from(ideaReferences)
    .where(and(eq(ideaReferences.projectId, projectId), isNull(ideaReferences.deletedAt)))
    .orderBy(asc(ideaReferences.createdAt));
}

export async function findOptions(db: DbOrTx, projectId: string): Promise<OptionRow[]> {
  return db.select().from(designOptions).where(eq(designOptions.projectId, projectId)).orderBy(asc(designOptions.label));
}

/** Labels of the given options of this organisation's projects. */
export async function findOptionLabels(db: DbOrTx, ids: string[]): Promise<Array<{ id: string; label: string }>> {
  if (ids.length === 0) return [];
  return db.select({ id: designOptions.id, label: designOptions.label }).from(designOptions).where(and(inArray(designOptions.id, ids), projectInOrg(designOptions.projectId)));
}
