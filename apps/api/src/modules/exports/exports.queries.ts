import { desc, eq } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { channelUploads, exports } from '../../db/schema.js';

export type ExportRow = typeof exports.$inferSelect;
export type ChannelUploadRow = typeof channelUploads.$inferSelect;

export async function insertExport(db: DbOrTx, row: typeof exports.$inferInsert): Promise<ExportRow> {
  const [inserted] = await db.insert(exports).values(row).returning();
  if (!inserted) throw new Error('Export insert failed');
  return inserted;
}

export async function findExport(db: DbOrTx, id: string): Promise<ExportRow | undefined> {
  const [row] = await db.select().from(exports).where(eq(exports.id, id));
  return row;
}

export async function findLatestExport(db: DbOrTx, projectId: string): Promise<ExportRow | undefined> {
  const [row] = await db.select().from(exports).where(eq(exports.projectId, projectId)).orderBy(desc(exports.createdAt)).limit(1);
  return row;
}

export async function updateExport(db: DbOrTx, id: string, changes: Partial<typeof exports.$inferInsert>): Promise<ExportRow> {
  const [row] = await db.update(exports).set({ ...changes, updatedAt: new Date() }).where(eq(exports.id, id)).returning();
  if (!row) throw new Error('Export update failed');
  return row;
}

export async function insertChannelUpload(db: DbOrTx, row: typeof channelUploads.$inferInsert): Promise<ChannelUploadRow> {
  const [inserted] = await db.insert(channelUploads).values(row).returning();
  if (!inserted) throw new Error('Channel upload insert failed');
  return inserted;
}

export async function findLatestChannelUpload(db: DbOrTx, exportId: string): Promise<ChannelUploadRow | undefined> {
  const [row] = await db.select().from(channelUploads).where(eq(channelUploads.exportId, exportId)).orderBy(desc(channelUploads.createdAt)).limit(1);
  return row;
}
