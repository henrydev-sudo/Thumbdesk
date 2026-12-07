import { createHash } from 'node:crypto';
import {
  DEFAULT_PRICES_MC,
  formatCredits,
  isActiveAgentId,
  PRICE_KEYS,
  priceKeyOf,
  uuidv7,
  type AgentId,
  type CreditEntryKind,
  type CreditPrices,
  type CreditSummary,
  type GrantCreditsRequest,
  type ModelPrice,
  type PriceKey,
} from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { env } from '../../env.js';
import { AppError } from '../../lib/app-error.js';
import { currentContext, currentOrganizationId, requireRole } from '../../lib/request-context.js';
import { CODE_AGENT_IDS, resolveAgent } from '../agents/registry.js';
import type { RunUsage } from '../agents/usage-meter.js';
import {
  balanceAfterLastTopUp,
  findCreditUser,
  findRunCreditMismatches,
  findStuckHolds,
  findEntries,
  findHolds,
  findLastEntry,
  findLatestPrices,
  findOpenHolds,
  hasEntry,
  insertEntry,
  insertPrices,
  lockLedger,
  setCreditLimit,
  setRunCost,
  walletBalance,
  type CreditEntryRow,
} from './credits.queries.js';

/*
 * The credit ledger (docs/09 section 4). Every change is a new row; a balance is the sum of its
 * wallet's rows. Rows of one organisation form a chain: each holds the hash of the one before,
 * written under a per-organisation lock, so a removed or edited row shows. Credits are counted
 * only in accounts mode, and only for work a real model does.
 */

/** True when the server counts credits: the commercial edition, not the single-user Mac app. */
export function isBillingOn(): boolean {
  return env.AUTH_MODE === 'accounts';
}

/** The price table in force: the latest saved version, else the built-in trial table (version 0). */
export async function currentPrices(dbx: DbOrTx = db): Promise<CreditPrices> {
  const row = await findLatestPrices(dbx);
  if (!row) return { version: 0, prices: { ...DEFAULT_PRICES_MC }, modelPrices: {}, updatedAt: null };
  return {
    version: row.version,
    prices: { ...DEFAULT_PRICES_MC, ...(row.prices as Partial<Record<PriceKey, number>>) },
    modelPrices: row.modelPrices as Record<string, ModelPrice>,
    updatedAt: row.createdAt.toISOString(),
  };
}

/** Whether this kind of work calls a real model now; simulated and code work is free. */
function isChargeable(key: PriceKey): boolean {
  const agentId: AgentId = key === 'standard_analysis' ? 'research' : key;
  return isActiveAgentId(agentId) && !CODE_AGENT_IDS.includes(agentId) && resolveAgent(agentId).isReal;
}

type NewEntry = {
  organizationId: string;
  wallet: 'organization' | 'member';
  memberUserId: string | null;
  actorUserId: string | null;
  kind: CreditEntryKind;
  amountMc: number;
  agentRunId?: string | null;
  standardAnalysisId?: string | null;
  priceKey?: PriceKey | null;
  priceVersion?: number | null;
  reference?: string | null;
  reason?: string | null;
  idempotencyKey: string;
};

type HashedFields = Omit<NewEntry, 'organizationId'> & { id: string; organizationId: string; createdAt: string };

/** sha256 over the previous row's hash and this row's fields, in a fixed order. */
export function entryHash(prevHash: string | null, e: HashedFields): string {
  const fields = [
    e.id,
    e.organizationId,
    e.wallet,
    e.memberUserId,
    e.actorUserId,
    e.kind,
    e.amountMc,
    e.agentRunId ?? null,
    e.standardAnalysisId ?? null,
    e.priceKey ?? null,
    e.priceVersion ?? null,
    e.reference ?? null,
    e.reason ?? null,
    e.idempotencyKey,
    e.createdAt,
  ];
  return createHash('sha256').update(`${prevHash ?? ''}\n${JSON.stringify(fields)}`).digest('hex');
}

/**
 * Adds one row to the organisation's chain. The caller holds the ledger lock (lockLedger).
 * A key already booked books nothing and returns false: the same intent never counts twice.
 */
async function appendEntry(tx: DbOrTx, entry: NewEntry): Promise<boolean> {
  if (await hasEntry(tx, entry.organizationId, entry.idempotencyKey)) return false;
  const last = await findLastEntry(tx, entry.organizationId);
  const id = uuidv7();
  const createdAt = new Date();
  const prevHash = last?.hash ?? null;
  const hash = entryHash(prevHash, { ...entry, id, createdAt: createdAt.toISOString() });
  await insertEntry(tx, {
    id,
    createdAt,
    updatedAt: createdAt,
    updatedBy: entry.actorUserId ?? 'system',
    organizationId: entry.organizationId,
    wallet: entry.wallet,
    memberUserId: entry.memberUserId,
    actorUserId: entry.actorUserId,
    kind: entry.kind,
    amountMc: entry.amountMc,
    agentRunId: entry.agentRunId ?? null,
    standardAnalysisId: entry.standardAnalysisId ?? null,
    priceKey: entry.priceKey ?? null,
    priceVersion: entry.priceVersion ?? null,
    reference: entry.reference ?? null,
    reason: entry.reason ?? null,
    idempotencyKey: entry.idempotencyKey,
    prevHash,
    hash,
  });
  return true;
}

/** Walks the organisation's chain; the first row whose hash does not match, or null when all do. */
export async function verifyLedger(organizationId: string, dbx: DbOrTx = db): Promise<{ entries: number; brokenAt: string | null }> {
  const rows = await findEntries(dbx, organizationId);
  let prev: string | null = null;
  for (const row of rows) {
    const expected = entryHash(prev, {
      id: row.id,
      organizationId: row.organizationId,
      wallet: row.wallet,
      memberUserId: row.memberUserId,
      actorUserId: row.actorUserId,
      kind: row.kind,
      amountMc: row.amountMc,
      agentRunId: row.agentRunId,
      standardAnalysisId: row.standardAnalysisId,
      priceKey: row.priceKey as PriceKey | null,
      priceVersion: row.priceVersion,
      reference: row.reference,
      reason: row.reason,
      idempotencyKey: row.idempotencyKey,
      createdAt: row.createdAt.toISOString(),
    });
    if (row.prevHash !== prev || row.hash !== expected) return { entries: rows.length, brokenAt: row.id };
    prev = row.hash;
  }
  return { entries: rows.length, brokenAt: null };
}

/** The refusal of docs/09 section 4.3: how much is left, how much is needed, and who can add more. */
function exhausted(leftMc: number, neededMc: number, wallet: 'organization' | 'member'): AppError {
  const left = formatCredits(Math.max(0, leftMc));
  const needed = formatCredits(neededMc);
  if (wallet === 'member') return new AppError('CREDITS_EXHAUSTED', `Hạn mức của bạn còn ${left} credit, việc này cần ${needed}. Bạn nhờ chủ tổ chức cấp thêm.`);
  const isOwner = currentContext()?.role === 'org_owner';
  return new AppError(
    'CREDITS_EXHAUSTED',
    isOwner
      ? `Tổ chức còn ${left} credit, việc này cần ${needed}. Bạn liên hệ DIGINOVATE để mua thêm.`
      : `Tổ chức còn ${left} credit, việc này cần ${needed}. Bạn nhờ chủ tổ chức mua thêm.`,
  );
}

/** Refuses unless both wallets cover `neededMc`. Call with the ledger lock held to book after it. */
async function requireBalance(tx: DbOrTx, organizationId: string, userId: string, neededMc: number): Promise<{ isLimited: boolean }> {
  const organizationMc = await walletBalance(tx, organizationId, null);
  if (organizationMc < neededMc) throw exhausted(organizationMc, neededMc, 'organization');
  const user = await findCreditUser(tx, userId);
  const isLimited = Boolean(user?.hasCreditLimit && user.organizationId === organizationId);
  if (isLimited) {
    const allowanceMc = await walletBalance(tx, organizationId, userId);
    if (allowanceMc < neededMc) throw exhausted(allowanceMc, neededMc, 'member');
  }
  return { isLimited };
}

/** What the work costs now; 0 when billing is off or no real model does it. */
export async function priceOf(key: PriceKey | null, dbx: DbOrTx = db): Promise<{ priceMc: number; version: number }> {
  if (!key || !isBillingOn() || !isChargeable(key)) return { priceMc: 0, version: 0 };
  const prices = await currentPrices(dbx);
  return { priceMc: prices.prices[key] ?? DEFAULT_PRICES_MC[key], version: prices.version };
}

/**
 * Early refusal for work that runs several agents (a team, or the brief before an agent):
 * the wallets must cover all of it before the first agent starts. Each run still holds its own price.
 */
export async function requireSpendable(agentIds: readonly AgentId[], userId: string): Promise<void> {
  if (!isBillingOn()) return;
  let neededMc = 0;
  for (const agentId of agentIds) neededMc += (await priceOf(priceKeyOf(agentId))).priceMc;
  if (neededMc === 0) return;
  await requireBalance(db, currentOrganizationId(), userId, neededMc);
}

type HoldTarget = { agentRunId: string; standardAnalysisId?: undefined } | { standardAnalysisId: string; agentRunId?: undefined };

function holdKey(target: HoldTarget): string {
  return target.agentRunId ? `hold:run:${target.agentRunId}` : `hold:analysis:${target.standardAnalysisId}`;
}

/**
 * Holds the price of one run or analysis, in the transaction that creates it: when the wallets
 * cannot cover it, the run is never created. The person's allowance is held too when the owner
 * set them a limit. Returns the price held (0 when nothing is charged).
 */
export async function holdFor(tx: DbOrTx, target: HoldTarget, key: PriceKey | null, userId: string): Promise<number> {
  const { priceMc, version } = await priceOf(key, tx);
  if (priceMc === 0) return 0;
  const organizationId = currentOrganizationId();
  await lockLedger(tx, organizationId);
  const { isLimited } = await requireBalance(tx, organizationId, userId, priceMc);
  const base = { organizationId, actorUserId: userId, kind: 'hold' as const, amountMc: -priceMc, agentRunId: target.agentRunId ?? null, standardAnalysisId: target.standardAnalysisId ?? null, priceKey: key, priceVersion: version };
  await appendEntry(tx, { ...base, wallet: 'organization', memberUserId: userId, idempotencyKey: holdKey(target) });
  if (isLimited) await appendEntry(tx, { ...base, wallet: 'member', memberUserId: userId, idempotencyKey: `${holdKey(target)}:member` });
  return priceMc;
}

/** Gives a hold back, and on success books the spend: hold −p, release +p, spend −p. */
async function closeHold(tx: DbOrTx, hold: CreditEntryRow, succeeded: boolean): Promise<boolean> {
  const price = -hold.amountMc;
  const base = {
    organizationId: hold.organizationId,
    wallet: hold.wallet,
    memberUserId: hold.memberUserId,
    actorUserId: hold.actorUserId,
    agentRunId: hold.agentRunId,
    standardAnalysisId: hold.standardAnalysisId,
    priceKey: hold.priceKey as PriceKey | null,
    priceVersion: hold.priceVersion,
  };
  const released = await appendEntry(tx, { ...base, kind: 'release', amountMc: price, idempotencyKey: `release:${hold.idempotencyKey}` });
  // A hold released already (a restart, a stop) is never charged afterwards.
  return released && succeeded && (await appendEntry(tx, { ...base, kind: 'spend', amountMc: -price, idempotencyKey: `spend:${hold.idempotencyKey}` }));
}

/**
 * Ends the holds of a run or an analysis: spend when it succeeded, release otherwise. Safe to
 * call twice. Returns the credits charged to the organisation (null when nothing was held).
 */
export async function settle(tx: DbOrTx, target: HoldTarget, succeeded: boolean): Promise<number | null> {
  const holds = await findHolds(tx, target.agentRunId ? { agentRunId: target.agentRunId } : { standardAnalysisId: target.standardAnalysisId as string });
  const first = holds[0];
  if (!first) return null;
  await lockLedger(tx, first.organizationId);
  let chargedMc = 0;
  for (const hold of holds) {
    const isSpent = await closeHold(tx, hold, succeeded);
    if (isSpent && hold.wallet === 'organization') chargedMc += -hold.amountMc;
  }
  return chargedMc;
}

/** After a restart: every hold whose run was cut short is given back. */
export async function releaseOpenHolds(): Promise<number> {
  const holds = await findOpenHolds(db);
  for (const hold of holds) {
    await db.transaction(async (tx) => {
      await lockLedger(tx, hold.organizationId);
      await closeHold(tx, hold, false);
    });
  }
  return holds.length;
}

/** What a run's tokens cost DIGINOVATE, in millionths of a USD, from the admin's model prices. */
export function costOf(usage: RunUsage, modelPrices: Record<string, ModelPrice>): number | null {
  if (!usage.model) return null;
  const model = usage.model;
  // "claude-x" also prices "claude-x-20261001": the longest matching name wins.
  const key = Object.keys(modelPrices)
    .filter((k) => model === k || model.startsWith(`${k}-`))
    .sort((a, b) => b.length - a.length)[0];
  const price = key ? modelPrices[key] : undefined;
  if (!price) return null;
  // USD per million tokens is micro-USD per token.
  return Math.round(usage.inputTokens * price.inputUsdPerMTok + usage.outputTokens * price.outputUsdPerMTok + usage.cacheReadTokens * price.cacheReadUsdPerMTok);
}

/** Writes the run's model, tokens, real cost and the credits charged. */
export async function recordRunCost(tx: DbOrTx, runId: string, usage: RunUsage | null, creditMc: number | null): Promise<void> {
  const changes: Parameters<typeof setRunCost>[2] = {};
  if (creditMc !== null) changes.creditMc = creditMc;
  if (usage) {
    const prices = await currentPrices(tx);
    Object.assign(changes, {
      model: usage.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      costMicroUsd: costOf(usage, prices.modelPrices),
    });
  }
  if (Object.keys(changes).length > 0) await setRunCost(tx, runId, changes);
}

/** Under 10% of the balance after the last top-up; a wallet never topped up is low when empty. */
async function isWalletLow(organizationId: string, memberUserId: string | null, balanceMc: number): Promise<boolean> {
  const reference = await balanceAfterLastTopUp(db, organizationId, memberUserId);
  return reference === null || reference <= 0 ? balanceMc <= 0 : balanceMc < reference / 10;
}

/** What the signed-in person may spend now, and the prices the buttons show. */
export async function creditSummary(): Promise<CreditSummary> {
  const prices = await currentPrices();
  const freeKeys = PRICE_KEYS.filter((k) => !isChargeable(k));
  if (!isBillingOn()) {
    return { isBillingOn: false, organizationBalanceMc: 0, allowanceMc: null, spendableMc: 0, prices: prices.prices, priceVersion: prices.version, freeKeys: [...PRICE_KEYS], isLow: false };
  }
  const context = currentContext();
  const organizationId = currentOrganizationId();
  const organizationBalanceMc = await walletBalance(db, organizationId, null);
  const user = context ? await findCreditUser(db, context.userId) : undefined;
  const allowanceMc = user?.hasCreditLimit ? await walletBalance(db, organizationId, user.id) : null;
  const isLow = (await isWalletLow(organizationId, null, organizationBalanceMc)) || (allowanceMc !== null && user ? await isWalletLow(organizationId, user.id, allowanceMc) : false);
  return {
    isBillingOn: true,
    organizationBalanceMc,
    allowanceMc,
    spendableMc: Math.max(0, allowanceMc === null ? organizationBalanceMc : Math.min(organizationBalanceMc, allowanceMc)),
    prices: prices.prices,
    priceVersion: prices.version,
    freeKeys,
    isLow,
  };
}

/**
 * Checks one organisation's ledger: the hash chain, each run's credits against the ledger, and
 * holds left open for work that has ended. Returns the problems found, in words.
 */
export async function reconcileLedger(organizationId: string, dbx: DbOrTx = db): Promise<string[]> {
  const problems: string[] = [];
  const chain = await verifyLedger(organizationId, dbx);
  if (chain.brokenAt) problems.push(`Chuỗi mã băm hỏng từ dòng ${chain.brokenAt}.`);
  const mismatched = await findRunCreditMismatches(dbx, organizationId);
  if (mismatched.length > 0) problems.push(`${mismatched.length} lần chạy có số credit khác sổ: ${mismatched.slice(0, 5).join(', ')}.`);
  const stuck = await findStuckHolds(dbx, organizationId);
  if (stuck.length > 0) problems.push(`${stuck.length} khoản giữ chỗ chưa trả cho việc đã xong.`);
  return problems;
}

/** The organisation's wallet, for the platform admin. */
export async function organizationBalance(organizationId: string): Promise<number> {
  return walletBalance(db, organizationId, null);
}

/**
 * Platform admin: credits bought by bank transfer, or a correction with its reason. The same
 * idempotency key twice books once (a double click, a retried request).
 */
export async function grantCredits(organizationId: string, request: GrantCreditsRequest): Promise<number> {
  const { userId } = requireRole('platform_admin');
  return db.transaction(async (tx) => {
    await lockLedger(tx, organizationId);
    if (request.kind === 'adjust' && request.amountMc < 0) {
      const balance = await walletBalance(tx, organizationId, null);
      if (balance + request.amountMc < 0) throw new AppError('VALIDATION_FAILED', `Tổ chức chỉ còn ${formatCredits(balance)} credit, không trừ được ${formatCredits(-request.amountMc)}.`);
    }
    await appendEntry(tx, {
      organizationId,
      wallet: 'organization',
      memberUserId: null,
      actorUserId: userId,
      kind: request.kind,
      amountMc: request.amountMc,
      reference: request.kind === 'grant' ? request.reference : null,
      reason: request.kind === 'adjust' ? request.reason : null,
      idempotencyKey: `${request.kind}:${request.idempotencyKey}`,
    });
    return walletBalance(tx, organizationId, null);
  });
}

/**
 * Owner: a member's allowance. A limit sets the balance to the amount given and books the
 * difference (allocate or reclaim); removing the limit reclaims what was left. The allowance
 * is a cap on the member: the organisation's wallet pays for every run either way.
 */
export async function setAllowance(memberUserId: string, limit: { hasLimit: false } | { hasLimit: true; balanceMc: number }): Promise<number | null> {
  const { userId } = requireRole('org_owner');
  const organizationId = currentOrganizationId();
  return db.transaction(async (tx) => {
    await lockLedger(tx, organizationId);
    const balance = await walletBalance(tx, organizationId, memberUserId);
    const target = limit.hasLimit ? limit.balanceMc : 0;
    const difference = target - balance;
    if (difference !== 0) {
      await appendEntry(tx, {
        organizationId,
        wallet: 'member',
        memberUserId,
        actorUserId: userId,
        kind: difference > 0 ? 'allocate' : 'reclaim',
        amountMc: difference,
        idempotencyKey: `allowance:${uuidv7()}`,
      });
    }
    await setCreditLimit(tx, memberUserId, limit.hasLimit, userId);
    return limit.hasLimit ? target : null;
  });
}

/** Platform admin: the price table in force, with the model prices behind the real cost. */
export async function readPrices(): Promise<CreditPrices> {
  requireRole('platform_admin');
  return currentPrices();
}

/** Platform admin: a new price version. The old ones stay, so every charge keeps its price. */
export async function savePrices(input: { baseVersion: number; prices: Partial<Record<PriceKey, number>>; modelPrices: Record<string, ModelPrice> }): Promise<CreditPrices> {
  const { userId } = requireRole('platform_admin');
  return db.transaction(async (tx) => {
    // One lock for the price table, so two admins saving at once do not both win.
    await lockLedger(tx, 'prices');
    const current = await currentPrices(tx);
    if (current.version !== input.baseVersion) throw new AppError('CONFLICT', 'Bảng giá vừa được người khác sửa. Bạn tải lại rồi sửa tiếp.');
    await insertPrices(tx, {
      id: uuidv7(),
      version: current.version + 1,
      prices: { ...current.prices, ...input.prices },
      modelPrices: input.modelPrices,
      updatedBy: userId,
    });
    return currentPrices(tx);
  });
}
