import { and, asc, desc, eq } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { abTestDays, abTests } from '../../db/schema.js';

export type AbTestRow = typeof abTests.$inferSelect;
export type AbTestDayRow = typeof abTestDays.$inferSelect;

export async function insertAbTest(db: DbOrTx, row: typeof abTests.$inferInsert): Promise<AbTestRow> {
  const [inserted] = await db.insert(abTests).values(row).returning();
  if (!inserted) throw new Error('A/B test insert failed');
  return inserted;
}

export async function findAbTest(db: DbOrTx, id: string): Promise<AbTestRow | undefined> {
  const [row] = await db.select().from(abTests).where(eq(abTests.id, id));
  return row;
}

export async function findLatestAbTest(db: DbOrTx, projectId: string): Promise<AbTestRow | undefined> {
  const [row] = await db.select().from(abTests).where(eq(abTests.projectId, projectId)).orderBy(desc(abTests.createdAt)).limit(1);
  return row;
}

export async function findActiveAbTests(db: DbOrTx): Promise<AbTestRow[]> {
  return db.select().from(abTests).where(eq(abTests.status, 'active'));
}

export async function findActiveAbTestForProject(db: DbOrTx, projectId: string): Promise<AbTestRow | undefined> {
  const [row] = await db.select().from(abTests).where(and(eq(abTests.projectId, projectId), eq(abTests.status, 'active')));
  return row;
}

export async function updateAbTest(db: DbOrTx, id: string, changes: Partial<typeof abTests.$inferInsert>): Promise<AbTestRow> {
  const [row] = await db.update(abTests).set({ ...changes, updatedAt: new Date() }).where(eq(abTests.id, id)).returning();
  if (!row) throw new Error('A/B test update failed');
  return row;
}

export async function findAbTestDays(db: DbOrTx, abTestId: string): Promise<AbTestDayRow[]> {
  return db.select().from(abTestDays).where(eq(abTestDays.abTestId, abTestId)).orderBy(asc(abTestDays.day), asc(abTestDays.createdAt));
}

export async function insertAbTestDays(db: DbOrTx, rows: Array<typeof abTestDays.$inferInsert>): Promise<void> {
  if (rows.length > 0) await db.insert(abTestDays).values(rows).onConflictDoNothing();
}
