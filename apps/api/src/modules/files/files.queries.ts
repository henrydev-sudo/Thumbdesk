import { and, eq, inArray } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { inOrg } from '../../db/org-scope.js';
import { files } from '../../db/schema.js';

export type FileRow = typeof files.$inferSelect;

export async function findFileBySha(db: DbOrTx, sha: string, mimeType: string): Promise<FileRow | undefined> {
  const [row] = await db.select().from(files).where(and(eq(files.sha256, sha), eq(files.mimeType, mimeType), inOrg(files.organizationId)));
  return row;
}

export async function findFile(db: DbOrTx, id: string): Promise<FileRow | undefined> {
  const [row] = await db.select().from(files).where(and(eq(files.id, id), inOrg(files.organizationId)));
  return row;
}

export async function findFiles(db: DbOrTx, ids: string[]): Promise<FileRow[]> {
  if (ids.length === 0) return [];
  return db.select().from(files).where(and(inArray(files.id, ids), inOrg(files.organizationId)));
}

export async function insertFile(db: DbOrTx, row: typeof files.$inferInsert): Promise<FileRow> {
  const [inserted] = await db.insert(files).values(row).onConflictDoNothing().returning();
  if (inserted) return inserted;
  const existing = await findFileBySha(db, row.sha256, row.mimeType);
  if (!existing) throw new Error('File insert failed');
  return existing;
}
