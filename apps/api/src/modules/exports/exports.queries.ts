import { and, desc, eq } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { projectInOrg } from '../../db/org-scope.js';
import { exports } from '../../db/schema.js';

export type ExportRow = typeof exports.$inferSelect;

export async function insertExport(db: DbOrTx, row: typeof exports.$inferInsert): Promise<ExportRow> {
  const [inserted] = await db.insert(exports).values(row).returning();
  if (!inserted) throw new Error('Export insert failed');
  return inserted;
}

export async function findExport(db: DbOrTx, id: string): Promise<ExportRow | undefined> {
  const [row] = await db.select().from(exports).where(and(eq(exports.id, id), projectInOrg(exports.projectId)));
  return row;
}

export async function findLatestExport(db: DbOrTx, projectId: string): Promise<ExportRow | undefined> {
  const [row] = await db.select().from(exports).where(eq(exports.projectId, projectId)).orderBy(desc(exports.createdAt)).limit(1);
  return row;
}

export async function updateExport(db: DbOrTx, id: string, changes: Partial<typeof exports.$inferInsert>): Promise<ExportRow> {
  const [row] = await db.update(exports).set({ ...changes, updatedAt: new Date() }).where(and(eq(exports.id, id), projectInOrg(exports.projectId))).returning();
  if (!row) throw new Error('Export update failed');
  return row;
}
