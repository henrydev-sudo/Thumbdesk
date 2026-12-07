import { and, desc, eq, sql } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { agentRuns, creditEntries, creditPrices, users } from '../../db/schema.js';

export type CreditEntryRow = typeof creditEntries.$inferSelect;
export type CreditPricesRow = typeof creditPrices.$inferSelect;

/*
 * The ledger is read and written with an explicit organisation id: the platform admin grants
 * to an organisation that is not theirs, and restart recovery works across organisations. The
 * service takes that id from the request context or from the admin's checked request.
 */

/** Serialises the writes of one organisation's chain until the transaction ends. */
export async function lockLedger(tx: DbOrTx, organizationId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`credits:${organizationId}`}, 0))`);
}

export async function findLastEntry(tx: DbOrTx, organizationId: string): Promise<CreditEntryRow | undefined> {
  const [row] = await tx.select().from(creditEntries).where(eq(creditEntries.organizationId, organizationId)).orderBy(desc(creditEntries.seq)).limit(1);
  return row;
}

export async function hasEntry(tx: DbOrTx, organizationId: string, idempotencyKey: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: creditEntries.id })
    .from(creditEntries)
    .where(and(eq(creditEntries.organizationId, organizationId), eq(creditEntries.idempotencyKey, idempotencyKey)))
    .limit(1);
  return Boolean(row);
}

export async function insertEntry(tx: DbOrTx, row: typeof creditEntries.$inferInsert): Promise<void> {
  await tx.insert(creditEntries).values(row);
}

/** The organisation's wallet, or one member's allowance: the sum of its rows. */
export async function walletBalance(tx: DbOrTx, organizationId: string, memberUserId: string | null): Promise<number> {
  const [row] = await tx
    .select({ total: sql<string>`coalesce(sum(${creditEntries.amountMc}), 0)` })
    .from(creditEntries)
    .where(
      memberUserId
        ? and(eq(creditEntries.organizationId, organizationId), eq(creditEntries.wallet, 'member'), eq(creditEntries.memberUserId, memberUserId))
        : and(eq(creditEntries.organizationId, organizationId), eq(creditEntries.wallet, 'organization')),
    );
  return Number(row?.total ?? 0);
}

/** The holds booked for one agent run or one topic analysis. */
export async function findHolds(tx: DbOrTx, target: { agentRunId: string } | { standardAnalysisId: string }): Promise<CreditEntryRow[]> {
  const where = 'agentRunId' in target ? eq(creditEntries.agentRunId, target.agentRunId) : eq(creditEntries.standardAnalysisId, target.standardAnalysisId);
  return tx.select().from(creditEntries).where(and(where, eq(creditEntries.kind, 'hold')));
}

/** Holds with no release yet, in every organisation: the runs a restart cut short. */
export async function findOpenHolds(tx: DbOrTx): Promise<CreditEntryRow[]> {
  return tx
    .select()
    .from(creditEntries)
    .where(
      and(
        eq(creditEntries.kind, 'hold'),
        sql`NOT EXISTS (SELECT 1 FROM ${creditEntries} r WHERE r.organization_id = ${creditEntries.organizationId} AND r.idempotency_key = 'release:' || ${creditEntries.idempotencyKey})`,
      ),
    );
}

export async function findLatestPrices(tx: DbOrTx): Promise<CreditPricesRow | undefined> {
  const [row] = await tx.select().from(creditPrices).orderBy(desc(creditPrices.version)).limit(1);
  return row;
}

export async function insertPrices(tx: DbOrTx, row: typeof creditPrices.$inferInsert): Promise<CreditPricesRow> {
  const [inserted] = await tx.insert(creditPrices).values(row).returning();
  if (!inserted) throw new Error('Price insert failed');
  return inserted;
}

export async function findCreditUser(tx: DbOrTx, userId: string) {
  const [row] = await tx.select({ id: users.id, role: users.role, organizationId: users.organizationId, hasCreditLimit: users.hasCreditLimit }).from(users).where(eq(users.id, userId));
  return row;
}

export async function setCreditLimit(tx: DbOrTx, userId: string, hasCreditLimit: boolean, by: string): Promise<void> {
  await tx.update(users).set({ hasCreditLimit, updatedAt: new Date(), updatedBy: by }).where(eq(users.id, userId));
}

/** The run's model, tokens, real cost and the credits it was charged. */
export async function setRunCost(tx: DbOrTx, runId: string, changes: Partial<Pick<typeof agentRuns.$inferInsert, 'model' | 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'costMicroUsd' | 'creditMc'>>): Promise<void> {
  await tx.update(agentRuns).set(changes).where(eq(agentRuns.id, runId));
}

/** The organisation's whole chain in order, to check its hashes. */
export async function findEntries(tx: DbOrTx, organizationId: string): Promise<CreditEntryRow[]> {
  return tx.select().from(creditEntries).where(eq(creditEntries.organizationId, organizationId)).orderBy(creditEntries.seq);
}

/** Each member's allowance in one organisation, for the Team page. */
export async function memberBalances(tx: DbOrTx, organizationId: string): Promise<Map<string, number>> {
  const rows = await tx
    .select({ memberUserId: creditEntries.memberUserId, total: sql<string>`coalesce(sum(${creditEntries.amountMc}), 0)` })
    .from(creditEntries)
    .where(and(eq(creditEntries.organizationId, organizationId), eq(creditEntries.wallet, 'member')))
    .groupBy(creditEntries.memberUserId);
  return new Map(rows.flatMap((r) => (r.memberUserId ? [[r.memberUserId, Number(r.total)] as const] : [])));
}

/** Every organisation's wallet, for the Admin page. */
export async function organizationBalances(tx: DbOrTx): Promise<Map<string, number>> {
  const rows = await tx
    .select({ organizationId: creditEntries.organizationId, total: sql<string>`coalesce(sum(${creditEntries.amountMc}), 0)` })
    .from(creditEntries)
    .where(eq(creditEntries.wallet, 'organization'))
    .groupBy(creditEntries.organizationId);
  return new Map(rows.map((r) => [r.organizationId, Number(r.total)] as const));
}
