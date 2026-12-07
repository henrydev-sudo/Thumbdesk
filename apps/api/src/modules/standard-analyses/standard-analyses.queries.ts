import { and, desc, eq } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { standardAnalyses } from '../../db/schema.js';
import { inOrg } from '../../db/org-scope.js';

export type StandardAnalysisRow = typeof standardAnalyses.$inferSelect;

export async function insertAnalysis(db: DbOrTx, row: typeof standardAnalyses.$inferInsert): Promise<StandardAnalysisRow> {
  const [inserted] = await db.insert(standardAnalyses).values(row).returning();
  if (!inserted) throw new Error('Analysis insert failed');
  return inserted;
}

export async function findAnalysis(db: DbOrTx, id: string): Promise<StandardAnalysisRow | undefined> {
  const [row] = await db.select().from(standardAnalyses).where(and(eq(standardAnalyses.id, id), inOrg(standardAnalyses.organizationId)));
  return row;
}

export async function findAnalysisForUpdate(db: DbOrTx, id: string): Promise<StandardAnalysisRow | undefined> {
  const [row] = await db.select().from(standardAnalyses).where(and(eq(standardAnalyses.id, id), inOrg(standardAnalyses.organizationId))).for('update');
  return row;
}

export async function findLatestAnalysis(db: DbOrTx, standardId: string): Promise<StandardAnalysisRow | undefined> {
  const [row] = await db.select().from(standardAnalyses).where(and(eq(standardAnalyses.standardId, standardId), inOrg(standardAnalyses.organizationId))).orderBy(desc(standardAnalyses.startedAt), desc(standardAnalyses.id)).limit(1);
  return row;
}

export async function findRunningAnalysis(db: DbOrTx, standardId: string): Promise<StandardAnalysisRow | undefined> {
  const [row] = await db
    .select()
    .from(standardAnalyses)
    .where(and(eq(standardAnalyses.standardId, standardId), inOrg(standardAnalyses.organizationId), eq(standardAnalyses.status, 'running')))
    .limit(1);
  return row;
}

export async function updateAnalysis(db: DbOrTx, id: string, changes: Partial<typeof standardAnalyses.$inferInsert>): Promise<StandardAnalysisRow | undefined> {
  const [row] = await db
    .update(standardAnalyses)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(standardAnalyses.id, id), inOrg(standardAnalyses.organizationId)))
    .returning();
  return row;
}

/** True while the research agent is reading some topic's thumbnails. */
export async function hasRunningAnalyses(db: DbOrTx): Promise<boolean> {
  const [row] = await db.select({ id: standardAnalyses.id }).from(standardAnalyses).where(eq(standardAnalyses.status, 'running')).limit(1);
  return Boolean(row);
}

/** After a restart nothing is running any more: mark leftovers as failed. */
export async function failInterruptedAnalyses(db: DbOrTx, message: string): Promise<void> {
  const now = new Date();
  await db.update(standardAnalyses).set({ status: 'failed', errorMessage: message, finishedAt: now, updatedAt: now }).where(eq(standardAnalyses.status, 'running'));
}
