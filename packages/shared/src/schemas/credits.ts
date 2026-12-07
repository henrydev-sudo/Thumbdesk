import { z } from 'zod';
import type { AgentId } from '../constants.js';
import { isFaceEdit, photoEditOf } from '../lib/photo-edits.js';

/**
 * Credits (docs/09 section 4). 1 credit = 1 USD, kept as whole millicredits (1 credit = 1,000 mc)
 * so sums never drift. Only runs that call a real model cost credits, and only in accounts mode.
 */
export const MC_PER_CREDIT = 1000;

/**
 * What a price is for: an AI agent's run, a draft score (critic_draft), a topic analysis on the
 * Standards page, or an AI edit of a photo by the Image agent (photo_edit: expand, remove,
 * sharpen; face_edit: expression, light).
 */
export const PRICE_KEYS = ['brief', 'cutout', 'research', 'idea', 'layout', 'text', 'retouch', 'color', 'critic', 'critic_draft', 'image', 'coach', 'standard_analysis', 'photo_edit', 'face_edit'] as const;
export type PriceKey = (typeof PRICE_KEYS)[number];
export const priceKeySchema = z.enum(PRICE_KEYS);

/** The trial table of docs/09 section 4.1: 1 price point = 0.01 credit = 10 mc. Not the selling price yet. */
export const DEFAULT_PRICES_MC: Record<PriceKey, number> = {
  brief: 10,
  cutout: 20,
  research: 20,
  idea: 30,
  layout: 10,
  text: 10,
  retouch: 10,
  color: 10,
  critic: 20,
  critic_draft: 10,
  image: 50,
  coach: 10,
  standard_analysis: 30,
  photo_edit: 60,
  face_edit: 80,
};

export const PRICE_LABELS: Record<PriceKey, string> = {
  brief: 'Brief',
  cutout: 'Cut-out, one photo',
  research: 'Research',
  idea: 'Idea',
  layout: 'Layout',
  text: 'Text',
  retouch: 'Retouch',
  color: 'Color',
  critic: 'Score',
  critic_draft: 'Draft score',
  image: 'Draw a new picture',
  coach: 'Coach',
  standard_analysis: 'Topic analysis',
  photo_edit: 'AI photo edit (expand, remove, sharpen)',
  face_edit: 'AI face edit (expression, light)',
};

/** The price of an agent's run; agents that work in code (export, copyright, test) are free. */
export function priceKeyOf(agentId: AgentId): PriceKey | null {
  return (PRICE_KEYS as readonly string[]).includes(agentId) ? (agentId as PriceKey) : null;
}

/**
 * The price of one run with its input: an Image agent run with a photo edit is priced as that
 * edit, a draft score (docs/12 #13) has its own, lower price; every other run costs its agent's price.
 */
export function priceKeyOfRun(agentId: AgentId, input?: unknown): PriceKey | null {
  const edit = agentId === 'image' ? photoEditOf(input) : null;
  if (edit) return isFaceEdit(edit.kind) ? 'face_edit' : 'photo_edit';
  if (agentId === 'critic' && typeof input === 'object' && input !== null && (input as { isDraft?: unknown }).isDraft === true) return 'critic_draft';
  return priceKeyOf(agentId);
}

/** "0.02", "12.80", "0.005": two decimals, three when a millicredit would be lost. */
export function formatCredits(mc: number): string {
  const credits = mc / MC_PER_CREDIT;
  return credits.toFixed(mc % 10 === 0 ? 2 : 3);
}

const mc = z.number().int().min(0).max(1_000_000_000);
const usdPerMTok = z.number().min(0).max(10_000);

export const modelPriceSchema = z.object({
  inputUsdPerMTok: usdPerMTok,
  outputUsdPerMTok: usdPerMTok,
  cacheReadUsdPerMTok: usdPerMTok,
  /** For models paid per request rather than per token (fal.ai pictures and cut-outs). */
  usdPerCall: z.number().min(0).max(100).optional(),
});
export type ModelPrice = z.infer<typeof modelPriceSchema>;

export const creditPricesSchema = z.object({
  /** 0 is the built-in trial table, never saved. */
  version: z.number().int(),
  prices: z.record(priceKeySchema, mc),
  /** What a model costs DIGINOVATE, entered by the platform admin, for the real cost of each run. */
  modelPrices: z.record(z.string(), modelPriceSchema),
  /** Work done with an organisation's own AI keys costs this percent of the price (the software fee). */
  ownKeyPercent: z.number().int().min(0).max(100),
  updatedAt: z.string().nullable(),
});
export type CreditPrices = z.infer<typeof creditPricesSchema>;

export const updateCreditPricesRequestSchema = z.object({
  baseVersion: z.number().int().min(0),
  prices: z.record(priceKeySchema, mc),
  modelPrices: z.record(z.string().trim().min(1).max(80).regex(/^[\w.:/-]+$/), modelPriceSchema).default({}),
  ownKeyPercent: z.number().int().min(0).max(100).default(20),
});

/** What the signed-in person may spend, for the top bar and the prices on AI buttons. */
export const creditSummarySchema = z.object({
  /** False in single-user mode: nothing is counted and the buttons show no price. */
  isBillingOn: z.boolean(),
  organizationBalanceMc: z.number().int(),
  /** The member's own allowance; null when the owner set no limit for them (or for an owner). */
  allowanceMc: z.number().int().nullable(),
  /** What this person can spend now: the smaller of the two. */
  spendableMc: z.number().int(),
  prices: z.record(priceKeySchema, z.number().int()),
  priceVersion: z.number().int(),
  /** Runs of agents that are simulated here cost nothing; their buttons show no price. */
  freeKeys: z.array(priceKeySchema),
  /** Work done with the organisation's own AI keys: its price above is already the software fee. */
  ownKeyKeys: z.array(priceKeySchema),
  /** Under 10% of the balance after the last top-up: the top bar warns (docs/09 section 4.5). */
  isLow: z.boolean(),
});
export type CreditSummary = z.infer<typeof creditSummarySchema>;

export const CREDIT_ENTRY_KINDS = ['grant', 'adjust', 'allocate', 'reclaim', 'hold', 'release', 'spend'] as const;
export type CreditEntryKind = (typeof CREDIT_ENTRY_KINDS)[number];

/** Platform admin: credits bought by bank transfer (grant) or a correction with its reason (adjust). */
export const grantCreditsRequestSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('grant'),
    amountMc: z.number().int().min(1).max(1_000_000_000),
    reference: z.string().trim().min(1, 'Bạn ghi số chứng từ chuyển khoản.').max(120),
    idempotencyKey: z.string().uuid(),
  }),
  z.object({
    kind: z.literal('adjust'),
    amountMc: z.number().int().min(-1_000_000_000).max(1_000_000_000).refine((v) => v !== 0, 'Số điều chỉnh khác 0.'),
    reason: z.string().trim().min(5, 'Bạn ghi lý do điều chỉnh.').max(300),
    idempotencyKey: z.string().uuid(),
  }),
]);
export type GrantCreditsRequest = z.infer<typeof grantCreditsRequestSchema>;

/** Owner: a member's allowance. No limit, or a balance the owner sets (the difference is booked). */
export const setAllowanceRequestSchema = z.discriminatedUnion('hasLimit', [
  z.object({ hasLimit: z.literal(false) }),
  /** isMonthly: the balance is also topped back up to this amount on the first day of each month. */
  z.object({ hasLimit: z.literal(true), balanceMc: mc, isMonthly: z.boolean().default(false) }),
]);
export type SetAllowanceRequest = z.infer<typeof setAllowanceRequestSchema>;

/** One group of a usage report: a day, a project, an agent, a member or a channel. */
export const usageGroupSchema = z.object({ key: z.string(), label: z.string(), amountMc: z.number().int(), count: z.number().int() });
export type UsageGroup = z.infer<typeof usageGroupSchema>;

/** The Usage page (docs/09 section 4.5): what was spent, by day, project and agent; owners also by member and channel. */
export const usageReportSchema = z.object({
  from: z.string(),
  to: z.string(),
  /** mine: a member's own work; organization: everyone's, for the owner. */
  scope: z.enum(['mine', 'organization']),
  totalMc: z.number().int(),
  count: z.number().int(),
  byDay: z.array(usageGroupSchema),
  byProject: z.array(usageGroupSchema),
  byAgent: z.array(usageGroupSchema),
  byMember: z.array(usageGroupSchema).nullable(),
  byChannel: z.array(usageGroupSchema).nullable(),
});
export type UsageReport = z.infer<typeof usageReportSchema>;

/** A date range of whole days, at most a year; the last 30 days when left out. */
export const usageQuerySchema = z
  .object({
    from: z.string().date().optional(),
    to: z.string().date().optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, 'Ngày bắt đầu phải trước ngày kết thúc.');
export type UsageQuery = z.infer<typeof usageQuerySchema>;

/** The Export screen's cost line: what this thumbnail used, by agent. */
export const projectCreditsSchema = z.object({
  isBillingOn: z.boolean(),
  totalMc: z.number().int(),
  byAgent: z.array(usageGroupSchema),
});
export type ProjectCredits = z.infer<typeof projectCreditsSchema>;

/** The Admin page: credits earned against what the models really cost, per organisation and agent. */
export const organizationUsageSchema = z.object({
  organizationId: z.string().uuid(),
  name: z.string(),
  balanceMc: z.number().int(),
  /** Credits spent in the period: 1 credit = 1 USD. */
  revenueMc: z.number().int(),
  /** What the models cost, in millionths of a USD, for the runs with a known model price. */
  costMicroUsd: z.number().int(),
  /** Runs that used a model with no price entered: their cost is not counted above. */
  unpricedRuns: z.number().int(),
  byAgent: z.array(z.object({ key: z.string(), label: z.string(), revenueMc: z.number().int(), costMicroUsd: z.number().int(), count: z.number().int() })),
  /** The ledger's hash chain holds and every run's credits match the ledger. */
  isLedgerSound: z.boolean(),
  ledgerProblems: z.array(z.string()),
});
export type OrganizationUsage = z.infer<typeof organizationUsageSchema>;
