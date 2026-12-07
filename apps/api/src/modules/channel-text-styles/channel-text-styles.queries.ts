import { and, asc, eq, isNull } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { inOrg } from '../../db/org-scope.js';
import { channelTextStyles, users } from '../../db/schema.js';

export type ChannelTextStyleRow = typeof channelTextStyles.$inferSelect;
export type ChannelTextStyleListRow = ChannelTextStyleRow & { creatorName: string };

/** A channel's text styles in its list (not removed), oldest first. */
export async function findChannelTextStyles(db: DbOrTx, channelId: string): Promise<ChannelTextStyleListRow[]> {
  const rows = await db
    .select({ style: channelTextStyles, creatorName: users.name })
    .from(channelTextStyles)
    .innerJoin(users, eq(users.id, channelTextStyles.createdBy))
    .where(and(eq(channelTextStyles.channelId, channelId), isNull(channelTextStyles.deletedAt), inOrg(channelTextStyles.organizationId)))
    .orderBy(asc(channelTextStyles.createdAt), asc(channelTextStyles.id));
  return rows.map((r) => ({ ...r.style, creatorName: r.creatorName }));
}

export async function findActiveChannelTextStyle(db: DbOrTx, id: string): Promise<ChannelTextStyleRow | undefined> {
  const [row] = await db
    .select()
    .from(channelTextStyles)
    .where(and(eq(channelTextStyles.id, id), isNull(channelTextStyles.deletedAt), inOrg(channelTextStyles.organizationId)));
  return row;
}

export async function insertChannelTextStyle(db: DbOrTx, row: typeof channelTextStyles.$inferInsert): Promise<ChannelTextStyleRow> {
  const [inserted] = await db.insert(channelTextStyles).values(row).returning();
  if (!inserted) throw new Error('Text style insert failed');
  return inserted;
}

export async function softDeleteChannelTextStyle(db: DbOrTx, id: string, updatedBy: string): Promise<void> {
  await db
    .update(channelTextStyles)
    .set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy })
    .where(and(eq(channelTextStyles.id, id), isNull(channelTextStyles.deletedAt), inOrg(channelTextStyles.organizationId)));
}
