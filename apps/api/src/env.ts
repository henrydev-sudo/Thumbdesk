import { z } from 'zod';

/** Agents that have a real implementation, plus `chat` for the Design screen's chat router. */
export const REAL_AGENT_CHOICES = ['brief', 'cutout', 'research', 'idea', 'layout', 'text', 'retouch', 'color', 'critic', 'chat'] as const;
export type RealAgentChoice = (typeof REAL_AGENT_CHOICES)[number];

/** Real agents that call Claude through TEXT_PROVIDER (cutout calls fal.ai; research also reads TubeIQ through the bridge). */
const CLAUDE_AGENTS: readonly RealAgentChoice[] = ['brief', 'research', 'idea', 'layout', 'text', 'retouch', 'color', 'critic', 'chat'];

/** An empty value in .env means "not set". */
const optionalText = z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional());

const realAgentsSchema = z
  .string()
  .default('')
  .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))
  .pipe(z.array(z.enum(REAL_AGENT_CHOICES)));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().url(),
  STORAGE_DIR: z.string().min(1).default('./storage'),
  DEV_USER_NAME: z.string().min(1).default('Henry'),
  FAKE_AGENT_DELAY_MS: z.coerce.number().int().min(0).default(1000),
  FAKE_TUBEIQ_DOWN: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  AB_TEST_DAY_MS: z.coerce.number().int().min(10).default(1000),
  MAX_IMAGE_BYTES: z.coerce.number().int().positive().default(25 * 1024 * 1024),
  MAX_IMAGES_PER_ZONE: z.coerce.number().int().positive().default(12),
  /**
   * Comma-separated agents that run for real (docs/06 phase 5); the rest stay fake.
   * Example: REAL_AGENTS=critic,brief,cutout. Use "all" for every real agent.
   */
  REAL_AGENTS: z.preprocess((v) => (v === 'all' ? REAL_AGENT_CHOICES.join(',') : v), realAgentsSchema),
  /**
   * Where Claude agents get their answers. claude-api: the Claude API with ANTHROPIC_API_KEY.
   * mcp-bridge: requests wait until a Claude session connected through the ThumbDesk MCP
   * server answers them (development only, no key needed).
   */
  TEXT_PROVIDER: z.enum(['claude-api', 'mcp-bridge']).default('claude-api'),
  /** How long a bridged request waits for an answer. */
  MODEL_BRIDGE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(15 * 60 * 1000),
  /** Read by the Anthropic SDK. Required when a Claude agent is in REAL_AGENTS. */
  ANTHROPIC_API_KEY: optionalText,
  /** Claude model id. Required when a Claude agent is in REAL_AGENTS; no default on purpose. */
  CLAUDE_MODEL: optionalText,
  /** Read by the fal.ai client. Required when cutout is in REAL_AGENTS. */
  FAL_KEY: optionalText,
  FAL_CUTOUT_MODEL: z.string().min(1).default('fal-ai/birefnet/v2'),
}).superRefine((v, ctx) => {
  const usesClaudeApi = v.TEXT_PROVIDER === 'claude-api' && v.REAL_AGENTS.some((a) => CLAUDE_AGENTS.includes(a));
  if (usesClaudeApi && !v.ANTHROPIC_API_KEY) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ANTHROPIC_API_KEY'], message: 'required when REAL_AGENTS includes a Claude agent' });
  }
  if (usesClaudeApi && !v.CLAUDE_MODEL) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['CLAUDE_MODEL'], message: 'required when REAL_AGENTS includes a Claude agent' });
  }
  if (v.TEXT_PROVIDER === 'mcp-bridge' && v.NODE_ENV === 'production') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['TEXT_PROVIDER'], message: 'mcp-bridge is for development only' });
  }
  if (v.REAL_AGENTS.includes('research') && v.NODE_ENV === 'production') {
    // TubeIQ is read through the model bridge until it has an API address.
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['REAL_AGENTS'], message: 'research reads TubeIQ through the model bridge, which is for development only' });
  }
  if (v.REAL_AGENTS.includes('cutout') && !v.FAL_KEY) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['FAL_KEY'], message: 'required when REAL_AGENTS includes cutout' });
  }
});

export type Env = z.infer<typeof envSchema>;

/** The model bridge serves the Claude agents in mcp-bridge mode, and the real research agent always. */
export function usesModelBridge(v: Pick<Env, 'TEXT_PROVIDER' | 'REAL_AGENTS'>): boolean {
  return v.TEXT_PROVIDER === 'mcp-bridge' || v.REAL_AGENTS.includes('research');
}

function load(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  return parsed.data;
}

export const env = load();
