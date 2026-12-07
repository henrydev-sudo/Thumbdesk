import { and, asc, count, eq, isNull, or, sql } from 'drizzle-orm';
import type { CutoutMethod } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import { inOrg, projectInOrg } from '../../db/org-scope.js';
import { channelAssets, files, sourceImages } from '../../db/schema.js';

export type ChannelAssetRow = typeof channelAssets.$inferSelect;
type FileRow = typeof files.$inferSelect;

/** The channel's assets still on the shelf, oldest first, with their stored files. */
export async function findChannelAssetsWithFiles(db: DbOrTx, channelId: string): Promise<Array<{ asset: ChannelAssetRow; file: FileRow }>> {
  return db
    .select({ asset: channelAssets, file: files })
    .from(channelAssets)
    .innerJoin(files, eq(files.id, channelAssets.fileId))
    .where(and(eq(channelAssets.channelId, channelId), isNull(channelAssets.deletedAt), inOrg(channelAssets.organizationId)))
    .orderBy(asc(channelAssets.createdAt), asc(channelAssets.id));
}

export async function findChannelAsset(db: DbOrTx, id: string): Promise<ChannelAssetRow | undefined> {
  const [row] = await db.select().from(channelAssets).where(and(eq(channelAssets.id, id), isNull(channelAssets.deletedAt), inOrg(channelAssets.organizationId)));
  return row;
}

export async function countChannelAssets(db: DbOrTx, channelId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(channelAssets)
    .where(and(eq(channelAssets.channelId, channelId), isNull(channelAssets.deletedAt), inOrg(channelAssets.organizationId)));
  return row?.n ?? 0;
}

export async function insertChannelAsset(db: DbOrTx, row: typeof channelAssets.$inferInsert): Promise<ChannelAssetRow> {
  const [inserted] = await db.insert(channelAssets).values(row).returning();
  if (!inserted) throw new Error('Channel asset insert failed');
  return inserted;
}

export async function updateChannelAssetRow(db: DbOrTx, id: string, changes: Partial<Pick<typeof channelAssets.$inferInsert, 'name' | 'kind' | 'updatedBy'>>): Promise<void> {
  await db
    .update(channelAssets)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(channelAssets.id, id), inOrg(channelAssets.organizationId)));
}

/** Takes the asset off the shelf. Its file, and projects that already use it, are kept. */
export async function softDeleteChannelAsset(db: DbOrTx, id: string, userId: string): Promise<void> {
  const now = new Date();
  await db
    .update(channelAssets)
    .set({ deletedAt: now, updatedAt: now, updatedBy: userId })
    .where(and(eq(channelAssets.id, id), inOrg(channelAssets.organizationId)));
}

/** The project's source image that already shows this file, if any. */
export async function findProjectSourceImageByFile(db: DbOrTx, projectId: string, fileId: string): Promise<typeof sourceImages.$inferSelect | undefined> {
  const [row] = await db
    .select()
    .from(sourceImages)
    .where(and(eq(sourceImages.projectId, projectId), eq(sourceImages.fileId, fileId), isNull(sourceImages.deletedAt), projectInOrg(sourceImages.projectId)));
  return row;
}

/**
 * A cut-out made for a project photo that came from the shelf is kept on the asset too, so the
 * next project reuses it instead of cutting again. A simulated mask never replaces a real one.
 */
export async function shareCutoutWithAsset(db: DbOrTx, sourceImageId: string, cutoutFileId: string, maskFileId: string, cutoutMethod: CutoutMethod): Promise<void> {
  const fromAsset = sql`(SELECT ${sourceImages.channelAssetId} FROM ${sourceImages} WHERE ${sourceImages.id} = ${sourceImageId})`;
  await db
    .update(channelAssets)
    .set({ cutoutFileId, maskFileId, cutoutMethod, updatedAt: new Date(), updatedBy: 'system' })
    .where(
      and(
        sql`${channelAssets.id} = ${fromAsset}`,
        inOrg(channelAssets.organizationId),
        cutoutMethod === 'simulated' ? isNull(channelAssets.maskFileId) : or(isNull(channelAssets.maskFileId), eq(channelAssets.cutoutMethod, 'simulated')),
      ),
    );
}
