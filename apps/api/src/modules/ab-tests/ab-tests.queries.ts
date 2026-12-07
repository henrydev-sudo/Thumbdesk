import { and, asc, desc, eq } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { inOrg } from '../../db/org-scope.js';
import { abTestArms, abTestDays, abTests } from '../../db/schema.js';

export type AbTestRow = typeof abTests.$inferSelect;
export type AbTestDayRow = typeof abTestDays.$inferSelect;
export type AbTestArmRow = typeof abTestArms.$inferSelect;

export async function insertAbTest(db: DbOrTx, row: typeof abTests.$inferInsert): Promise<AbTestRow> {
  const [inserted] = await db.insert(abTests).values(row).returning();
  if (!inserted) throw new Error('A/B test insert failed');
  return inserted;
}

export async function findAbTest(db: DbOrTx, id: string): Promise<AbTestRow | undefined> {
  const [row] = await db.select().from(abTests).where(and(eq(abTests.id, id), inOrg(abTests.organizationId)));
  return row;
}

export async function findLatestAbTest(db: DbOrTx, projectId: string): Promise<AbTestRow | undefined> {
  const [row] = await db.select().from(abTests).where(and(eq(abTests.projectId, projectId), inOrg(abTests.organizationId))).orderBy(desc(abTests.createdAt)).limit(1);
  return row;
}

/** Every organisation's running tests, for resuming them after a restart (each is resumed in its own organisation). */
export async function findActiveAbTests(db: DbOrTx): Promise<AbTestRow[]> {
  return db.select().from(abTests).where(eq(abTests.status, 'active'));
}

export async function findActiveAbTestForProject(db: DbOrTx, projectId: string): Promise<AbTestRow | undefined> {
  const [row] = await db.select().from(abTests).where(and(eq(abTests.projectId, projectId), eq(abTests.status, 'active'), inOrg(abTests.organizationId)));
  return row;
}

export async function updateAbTest(db: DbOrTx, id: string, changes: Partial<typeof abTests.$inferInsert>): Promise<AbTestRow> {
  const [row] = await db.update(abTests).set({ ...changes, updatedAt: new Date() }).where(and(eq(abTests.id, id), inOrg(abTests.organizationId))).returning();
  if (!row) throw new Error('A/B test update failed');
  return row;
}

export async function findAbTestDays(db: DbOrTx, abTestId: string): Promise<AbTestDayRow[]> {
  return db.select().from(abTestDays).where(eq(abTestDays.abTestId, abTestId)).orderBy(asc(abTestDays.day), asc(abTestDays.createdAt));
}

export async function insertAbTestDays(db: DbOrTx, rows: Array<typeof abTestDays.$inferInsert>): Promise<void> {
  if (rows.length > 0) await db.insert(abTestDays).values(rows).onConflictDoNothing();
}

export async function insertAbTestArms(db: DbOrTx, rows: Array<typeof abTestArms.$inferInsert>): Promise<void> {
  if (rows.length > 0) await db.insert(abTestArms).values(rows);
}

export async function findAbTestArms(db: DbOrTx, abTestId: string): Promise<AbTestArmRow[]> {
  return db.select().from(abTestArms).where(eq(abTestArms.abTestId, abTestId)).orderBy(asc(abTestArms.createdAt), asc(abTestArms.id));
}

export async function updateAbTestArm(
  db: DbOrTx,
  abTestId: string,
  optionId: string,
  changes: Pick<typeof abTestArms.$inferInsert, 'watchTimeShareBp' | 'impressions' | 'ctrBp' | 'updatedBy'>,
): Promise<void> {
  await db.update(abTestArms).set({ ...changes, updatedAt: new Date() }).where(and(eq(abTestArms.abTestId, abTestId), eq(abTestArms.optionId, optionId)));
}

/** Locks the test row for the rest of the transaction, so two result entries cannot race. */
export async function lockAbTest(db: DbOrTx, id: string): Promise<AbTestRow | undefined> {
  const [row] = await db.select().from(abTests).where(and(eq(abTests.id, id), inOrg(abTests.organizationId))).for('update');
  return row;
}
