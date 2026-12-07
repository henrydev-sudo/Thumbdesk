import { and, desc, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { agentRuns, channels, creditEntries, creditPrices, projects, standardAnalyses, standards, users } from '../../db/schema.js';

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
  const [row] = await tx
    .select({ id: users.id, role: users.role, organizationId: users.organizationId, hasCreditLimit: users.hasCreditLimit, monthlyAllowanceMc: users.monthlyAllowanceMc })
    .from(users)
    .where(eq(users.id, userId));
  return row;
}

export async function setCreditLimit(
  tx: DbOrTx,
  userId: string,
  limit: { hasCreditLimit: boolean; monthlyAllowanceMc: number | null; allowanceRefreshedFor: string | null },
  by: string,
): Promise<void> {
  await tx.update(users).set({ ...limit, updatedAt: new Date(), updatedBy: by }).where(eq(users.id, userId));
}

/** Members whose allowance is topped up each month and was not yet for this month, across organisations. */
export async function findMonthlyAllowancesDue(tx: DbOrTx, month: string) {
  return tx
    .select({ id: users.id, organizationId: users.organizationId, monthlyAllowanceMc: users.monthlyAllowanceMc })
    .from(users)
    .where(
      and(
        eq(users.hasCreditLimit, true),
        isNotNull(users.monthlyAllowanceMc),
        isNotNull(users.organizationId),
        eq(users.isDisabled, false),
        sql`${users.allowanceRefreshedFor} IS DISTINCT FROM ${month}`,
      ),
    );
}

/** Marks the month done for one member, only if no one did it meanwhile. True when this call did it. */
export async function claimAllowanceMonth(tx: DbOrTx, userId: string, month: string): Promise<boolean> {
  const rows = await tx
    .update(users)
    .set({ allowanceRefreshedFor: month, updatedAt: new Date(), updatedBy: 'system' })
    .where(and(eq(users.id, userId), eq(users.hasCreditLimit, true), isNotNull(users.monthlyAllowanceMc), sql`${users.allowanceRefreshedFor} IS DISTINCT FROM ${month}`))
    .returning({ id: users.id });
  return rows.length > 0;
}

/** The run's model, tokens, real cost and the credits it was charged. */
export type CostChanges = Partial<Pick<typeof agentRuns.$inferInsert, 'model' | 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'costMicroUsd' | 'creditMc' | 'usesOwnKey'>>;

export async function setRunCost(tx: DbOrTx, runId: string, changes: CostChanges): Promise<void> {
  await tx.update(agentRuns).set(changes).where(eq(agentRuns.id, runId));
}

/** The same for a topic analysis on the Standards page. */
export async function setAnalysisCost(tx: DbOrTx, analysisId: string, changes: CostChanges): Promise<void> {
  await tx.update(standardAnalyses).set(changes).where(eq(standardAnalyses.id, analysisId));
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

/**
 * The wallet's balance right after its last top-up (a grant or a positive adjustment for the
 * organisation, an allocation for a member); null when it was never topped up.
 */
export async function balanceAfterLastTopUp(tx: DbOrTx, organizationId: string, memberUserId: string | null): Promise<number | null> {
  const wallet = memberUserId
    ? and(eq(creditEntries.organizationId, organizationId), eq(creditEntries.wallet, 'member'), eq(creditEntries.memberUserId, memberUserId))
    : and(eq(creditEntries.organizationId, organizationId), eq(creditEntries.wallet, 'organization'));
  const topUp = memberUserId ? eq(creditEntries.kind, 'allocate') : sql`(${creditEntries.kind} = 'grant' OR (${creditEntries.kind} = 'adjust' AND ${creditEntries.amountMc} > 0))`;
  const [last] = await tx.select({ seq: creditEntries.seq }).from(creditEntries).where(and(wallet, topUp)).orderBy(desc(creditEntries.seq)).limit(1);
  if (!last) return null;
  const [row] = await tx
    .select({ total: sql<string>`coalesce(sum(${creditEntries.amountMc}), 0)` })
    .from(creditEntries)
    .where(and(wallet, sql`${creditEntries.seq} <= ${last.seq}`));
  return Number(row?.total ?? 0);
}

export type SpendLine = {
  at: Date;
  amountMc: number;
  priceKey: string | null;
  priceVersion: number | null;
  memberUserId: string | null;
  memberName: string | null;
  projectId: string | null;
  projectName: string | null;
  channelName: string | null;
  standardName: string | null;
};

/** What the organisation spent in [from, to), oldest first; one member's spending when given. */
export async function findSpendLines(tx: DbOrTx, organizationId: string, range: { from: Date; to: Date }, memberUserId: string | null): Promise<SpendLine[]> {
  const rows = await tx
    .select({
      at: creditEntries.createdAt,
      amountMc: creditEntries.amountMc,
      priceKey: creditEntries.priceKey,
      priceVersion: creditEntries.priceVersion,
      memberUserId: creditEntries.memberUserId,
      memberName: users.name,
      projectId: projects.id,
      projectName: projects.fileName,
      channelName: channels.name,
      standardName: standards.name,
    })
    .from(creditEntries)
    .leftJoin(users, eq(users.id, creditEntries.memberUserId))
    .leftJoin(agentRuns, eq(agentRuns.id, creditEntries.agentRunId))
    .leftJoin(projects, eq(projects.id, agentRuns.projectId))
    .leftJoin(channels, eq(channels.id, projects.channelId))
    .leftJoin(standardAnalyses, eq(standardAnalyses.id, creditEntries.standardAnalysisId))
    .leftJoin(standards, eq(standards.id, standardAnalyses.standardId))
    .where(
      and(
        eq(creditEntries.organizationId, organizationId),
        eq(creditEntries.wallet, 'organization'),
        eq(creditEntries.kind, 'spend'),
        gte(creditEntries.createdAt, range.from),
        lt(creditEntries.createdAt, range.to),
        memberUserId ? eq(creditEntries.memberUserId, memberUserId) : undefined,
      ),
    )
    .orderBy(creditEntries.seq);
  return rows.map((r) => ({ ...r, amountMc: -r.amountMc }));
}

/** What one project's runs spent, by kind of work. */
export async function findProjectSpends(tx: DbOrTx, organizationId: string, projectId: string): Promise<Array<{ priceKey: string | null; amountMc: number; count: number }>> {
  const rows = await tx
    .select({ priceKey: creditEntries.priceKey, total: sql<string>`coalesce(-sum(${creditEntries.amountMc}), 0)`, count: sql<number>`count(*)::int` })
    .from(creditEntries)
    .innerJoin(agentRuns, eq(agentRuns.id, creditEntries.agentRunId))
    .where(and(eq(creditEntries.organizationId, organizationId), eq(creditEntries.wallet, 'organization'), eq(creditEntries.kind, 'spend'), eq(agentRuns.projectId, projectId)))
    .groupBy(creditEntries.priceKey);
  return rows.map((r) => ({ priceKey: r.priceKey, amountMc: Number(r.total), count: r.count }));
}

/** Credits earned in [from, to) by kind of work, in every organisation. */
export async function findRevenue(tx: DbOrTx, range: { from: Date; to: Date }): Promise<Array<{ organizationId: string; priceKey: string | null; amountMc: number; count: number }>> {
  const rows = await tx
    .select({ organizationId: creditEntries.organizationId, priceKey: creditEntries.priceKey, total: sql<string>`coalesce(-sum(${creditEntries.amountMc}), 0)`, count: sql<number>`count(*)::int` })
    .from(creditEntries)
    .where(and(eq(creditEntries.wallet, 'organization'), eq(creditEntries.kind, 'spend'), gte(creditEntries.createdAt, range.from), lt(creditEntries.createdAt, range.to)))
    .groupBy(creditEntries.organizationId, creditEntries.priceKey);
  return rows.map((r) => ({ ...r, amountMc: Number(r.total) }));
}

/** What the models cost in [from, to), by organisation and agent, and how many runs had no model price. */
/**
 * What the models cost DIGINOVATE, per organisation and agent (topic analyses as
 * 'standard_analysis'). Work done on an organisation's own key is left out: that cost is theirs.
 */
export async function findModelCosts(tx: DbOrTx, range: { from: Date; to: Date }): Promise<Array<{ organizationId: string; agentId: string; costMicroUsd: number; unpriced: number }>> {
  const runs = await tx
    .select({
      organizationId: projects.organizationId,
      agentId: agentRuns.agentId,
      cost: sql<string>`coalesce(sum(${agentRuns.costMicroUsd}), 0)`,
      unpriced: sql<number>`count(*) FILTER (WHERE ${agentRuns.costMicroUsd} IS NULL)::int`,
    })
    .from(agentRuns)
    .innerJoin(projects, eq(projects.id, agentRuns.projectId))
    .where(and(isNotNull(agentRuns.model), eq(agentRuns.usesOwnKey, false), gte(agentRuns.startedAt, range.from), lt(agentRuns.startedAt, range.to)))
    .groupBy(projects.organizationId, agentRuns.agentId);
  const analyses = await tx
    .select({
      organizationId: standardAnalyses.organizationId,
      cost: sql<string>`coalesce(sum(${standardAnalyses.costMicroUsd}), 0)`,
      unpriced: sql<number>`count(*) FILTER (WHERE ${standardAnalyses.costMicroUsd} IS NULL)::int`,
    })
    .from(standardAnalyses)
    .where(and(isNotNull(standardAnalyses.model), eq(standardAnalyses.usesOwnKey, false), gte(standardAnalyses.startedAt, range.from), lt(standardAnalyses.startedAt, range.to)))
    .groupBy(standardAnalyses.organizationId);
  return [
    ...runs.map((r) => ({ organizationId: r.organizationId, agentId: r.agentId as string, costMicroUsd: Number(r.cost), unpriced: r.unpriced })),
    ...analyses.map((r) => ({ organizationId: r.organizationId, agentId: 'standard_analysis', costMicroUsd: Number(r.cost), unpriced: r.unpriced })),
  ];
}

/** Runs whose recorded credits differ from what the ledger spent on them. */
export async function findRunCreditMismatches(tx: DbOrTx, organizationId: string): Promise<string[]> {
  const spent = tx
    .select({ runId: sql<string>`${creditEntries.agentRunId}`.as('run_id'), total: sql<string>`-sum(${creditEntries.amountMc})`.as('total') })
    .from(creditEntries)
    .where(and(eq(creditEntries.organizationId, organizationId), eq(creditEntries.wallet, 'organization'), eq(creditEntries.kind, 'spend'), isNotNull(creditEntries.agentRunId)))
    .groupBy(creditEntries.agentRunId)
    .as('spent');
  const rows = await tx
    .select({ id: agentRuns.id })
    .from(agentRuns)
    .innerJoin(projects, eq(projects.id, agentRuns.projectId))
    .leftJoin(spent, eq(spent.runId, agentRuns.id))
    .where(and(eq(projects.organizationId, organizationId), sql`coalesce(${agentRuns.creditMc}, 0) <> coalesce(${spent.total}, 0)`));
  return rows.map((r) => r.id);
}

/** Topic analyses whose recorded credits differ from what the ledger spent on them. */
export async function findAnalysisCreditMismatches(tx: DbOrTx, organizationId: string): Promise<string[]> {
  const spent = tx
    .select({ analysisId: sql<string>`${creditEntries.standardAnalysisId}`.as('analysis_id'), total: sql<string>`-sum(${creditEntries.amountMc})`.as('total') })
    .from(creditEntries)
    .where(and(eq(creditEntries.organizationId, organizationId), eq(creditEntries.wallet, 'organization'), eq(creditEntries.kind, 'spend'), isNotNull(creditEntries.standardAnalysisId)))
    .groupBy(creditEntries.standardAnalysisId)
    .as('spent');
  const rows = await tx
    .select({ id: standardAnalyses.id })
    .from(standardAnalyses)
    .leftJoin(spent, eq(spent.analysisId, standardAnalyses.id))
    .where(and(eq(standardAnalyses.organizationId, organizationId), sql`coalesce(${standardAnalyses.creditMc}, 0) <> coalesce(${spent.total}, 0)`));
  return rows.map((r) => r.id);
}

/** Holds still open for work that is no longer running: credits stuck until a restart. */
export async function findStuckHolds(tx: DbOrTx, organizationId: string): Promise<CreditEntryRow[]> {
  const open = (await findOpenHolds(tx)).filter((h) => h.organizationId === organizationId);
  const runIds = open.flatMap((h) => (h.agentRunId ? [h.agentRunId] : []));
  const analysisIds = open.flatMap((h) => (h.standardAnalysisId ? [h.standardAnalysisId] : []));
  const running = new Set<string>();
  if (runIds.length > 0) {
    for (const r of await tx.select({ id: agentRuns.id }).from(agentRuns).where(and(inArray(agentRuns.id, runIds), eq(agentRuns.status, 'running')))) running.add(r.id);
  }
  if (analysisIds.length > 0) {
    for (const r of await tx.select({ id: standardAnalyses.id }).from(standardAnalyses).where(and(inArray(standardAnalyses.id, analysisIds), eq(standardAnalyses.status, 'running')))) running.add(r.id);
  }
  return open.filter((h) => !running.has(h.agentRunId ?? h.standardAnalysisId ?? ''));
}
