import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { inOrg } from '../../db/org-scope.js';
import { designEvents, projects } from '../../db/schema.js';

export type EventRow = typeof designEvents.$inferSelect;

/**
 * Serialises history writes for one project. NO KEY UPDATE, not UPDATE: a transaction that has
 * already inserted a row pointing at the project holds a KEY SHARE lock on it, and FOR UPDATE
 * from two such transactions deadlocks (docs/08 #1); NO KEY UPDATE waits instead.
 */
export async function lockProject(tx: DbOrTx, projectId: string): Promise<void> {
  await tx.execute(sql`SELECT 1 FROM ${projects} WHERE ${projects.id} = ${projectId} AND ${inOrg(projects.organizationId)} FOR NO KEY UPDATE`);
}

export async function findLastEvent(tx: DbOrTx, projectId: string): Promise<{ seq: number; hash: string } | undefined> {
  const [last] = await tx
    .select({ seq: designEvents.seq, hash: designEvents.hash })
    .from(designEvents)
    .where(eq(designEvents.projectId, projectId))
    .orderBy(desc(designEvents.seq))
    .limit(1);
  return last;
}

export async function insertEvent(tx: DbOrTx, row: typeof designEvents.$inferInsert): Promise<EventRow> {
  const [inserted] = await tx.insert(designEvents).values(row).returning();
  if (!inserted) throw new Error('Could not append history event');
  return inserted;
}

export async function findProjectEvents(db: DbOrTx, projectId: string): Promise<EventRow[]> {
  return db.select().from(designEvents).where(eq(designEvents.projectId, projectId)).orderBy(asc(designEvents.seq));
}

export async function findLastProjectEventOfAction(tx: DbOrTx, projectId: string, action: string): Promise<EventRow | undefined> {
  const [last] = await tx
    .select()
    .from(designEvents)
    .where(and(eq(designEvents.projectId, projectId), eq(designEvents.action, action)))
    .orderBy(desc(designEvents.seq))
    .limit(1);
  return last;
}
