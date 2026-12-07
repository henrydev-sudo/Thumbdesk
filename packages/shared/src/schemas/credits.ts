import { z } from 'zod';
import type { AgentId } from '../constants.js';

/**
 * Credits (docs/09 section 4). 1 credit = 1 USD, kept as whole millicredits (1 credit = 1,000 mc)
 * so sums never drift. Only runs that call a real model cost credits, and only in accounts mode.
 */
export const MC_PER_CREDIT = 1000;

/** What a price is for: an AI agent's run, or a topic analysis on the Standards page. */
export const PRICE_KEYS = ['brief', 'cutout', 'research', 'idea', 'layout', 'text', 'retouch', 'color', 'critic', 'image', 'coach', 'standard_analysis'] as const;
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
  image: 50,
  coach: 10,
  standard_analysis: 30,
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
  image: 'Draw a new picture',
  coach: 'Coach',
  standard_analysis: 'Topic analysis',
};

/** The price of an agent's run; agents that work in code (export, copyright, test) are free. */
export function priceKeyOf(agentId: AgentId): PriceKey | null {
  return (PRICE_KEYS as readonly string[]).includes(agentId) ? (agentId as PriceKey) : null;
}

/** "0.02", "12.80", "0.005": two decimals, three when a millicredit would be lost. */
export function formatCredits(mc: number): string {
  const credits = mc / MC_PER_CREDIT;
  return credits.toFixed(mc % 10 === 0 ? 2 : 3);
}

const mc = z.number().int().min(0).max(1_000_000_000);
const usdPerMTok = z.number().min(0).max(10_000);

export const modelPriceSchema = z.object({ inputUsdPerMTok: usdPerMTok, outputUsdPerMTok: usdPerMTok, cacheReadUsdPerMTok: usdPerMTok });
export type ModelPrice = z.infer<typeof modelPriceSchema>;

export const creditPricesSchema = z.object({
  /** 0 is the built-in trial table, never saved. */
  version: z.number().int(),
  prices: z.record(priceKeySchema, mc),
  /** What a model costs DIGINOVATE, entered by the platform admin, for the real cost of each run. */
  modelPrices: z.record(z.string(), modelPriceSchema),
  updatedAt: z.string().nullable(),
});
export type CreditPrices = z.infer<typeof creditPricesSchema>;

export const updateCreditPricesRequestSchema = z.object({
  baseVersion: z.number().int().min(0),
  prices: z.record(priceKeySchema, mc),
  modelPrices: z.record(z.string().trim().min(1).max(80).regex(/^[\w.:-]+$/), modelPriceSchema).default({}),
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
  z.object({ hasLimit: z.literal(true), balanceMc: mc }),
]);
export type SetAllowanceRequest = z.infer<typeof setAllowanceRequestSchema>;
