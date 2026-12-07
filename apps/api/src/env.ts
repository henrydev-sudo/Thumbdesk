import { z } from 'zod';

/** Agents that have a real implementation, plus `chat` for the Design screen's chat router. */
export const REAL_AGENT_CHOICES = ['brief', 'cutout', 'research', 'idea', 'layout', 'text', 'retouch', 'color', 'critic', 'coach', 'chat', 'image'] as const;
export type RealAgentChoice = (typeof REAL_AGENT_CHOICES)[number];

/** Real agents that call Claude through TEXT_PROVIDER (cutout calls fal.ai; image calls both). */
const CLAUDE_AGENTS: readonly RealAgentChoice[] = ['brief', 'research', 'idea', 'layout', 'text', 'retouch', 'color', 'critic', 'coach', 'chat', 'image'];

/** An empty value in .env means "not set". */
const optionalText = z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional());

function isRealAgentChoice(name: string): name is RealAgentChoice {
  return (REAL_AGENT_CHOICES as readonly string[]).includes(name);
}

/**
 * Names this version does not know are skipped with a warning, not refused: a .env written
 * for a newer version must not stop an older one from starting (an update rolled back).
 */
const realAgentsSchema = z
  .string()
  .default('')
  .transform((v) => {
    const names = v.split(',').map((s) => s.trim()).filter(Boolean);
    const unknown = names.filter((n) => !isRealAgentChoice(n));
    if (unknown.length > 0) console.warn(`REAL_AGENTS: skipped unknown agents ${unknown.join(', ')}`);
    return names.filter(isRealAgentChoice);
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(3001),
  /** The API listens on this machine only; the web app reaches it through its own server. */
  API_HOST: z.string().min(1).default('localhost'),
  DATABASE_URL: z.string().url(),
  STORAGE_DIR: z.string().min(1).default('./storage'),
  DEV_USER_NAME: z.string().min(1).default('Henry'),
  /**
   * single-user: no sign-in, every request acts as DEV_USER_NAME (the Mac app). accounts:
   * people sign in with email and password; organisations and roles apply (docs/09).
   */
  AUTH_MODE: z.enum(['single-user', 'accounts']).default('single-user'),
  /** 32 random bytes in base64 that encrypt two-step sign-in secrets. Required in accounts mode. */
  TOTP_ENCRYPTION_KEY: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes in base64 (openssl rand -base64 32)')
      .optional(),
  ),
  /**
   * Mail for password resets: smtp://user:password@host:587 (STARTTLS) or smtps://…:465. Empty:
   * no "Forgot password?"; owners reset their staff's passwords as before. TLS is required
   * except to a server on this machine.
   */
  SMTP_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^smtps?:\/\//, 'must start with smtp:// or smtps://').optional()),
  /** The sender of those emails, e.g. "ThumbDesk <no-reply@example.com>". */
  MAIL_FROM: optionalText,
  /** The address people open ThumbDesk at, e.g. https://thumbdesk.example.com, for links in emails. */
  APP_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional()),
  /** A session ends after this many hours without a request. */
  SESSION_IDLE_HOURS: z.coerce.number().positive().default(12),
  /** A session ends this many days after sign-in, used or not. */
  SESSION_MAX_DAYS: z.coerce.number().positive().default(7),
  /** auto: Secure cookies in production only (browsers keep them on http://localhost too, except Safari). */
  COOKIE_SECURE: z.enum(['auto', 'true', 'false']).default('auto'),
  /** true when a reverse proxy sits in front of the API and sets X-Forwarded-For. */
  TRUST_PROXY: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(false),
  FAKE_AGENT_DELAY_MS: z.coerce.number().int().min(0).default(1000),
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
   * mcp-bridge: requests wait in the AI gateway until an AI client connected over MCP
   * answers them; no key needed (docs/07-mcp-gateway.md).
   */
  TEXT_PROVIDER: z.enum(['claude-api', 'mcp-bridge']).default('claude-api'),
  /** How long a gateway request waits for an answer. */
  MODEL_BRIDGE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(15 * 60 * 1000),
  /** How long a gateway request waits for any AI client before the run fails with "not connected". */
  AI_GATEWAY_CONNECT_GRACE_MS: z.coerce.number().int().min(100).default(45 * 1000),
  /**
   * Secret that AI clients send as a bearer token to the gateway. The Mac installer writes
   * one. Without it the gateway is open to programs on this machine (development only).
   */
  AI_GATEWAY_TOKEN: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(24).optional()),
  /**
   * auto: when a request waits and no AI session is listening, the API starts Claude Code
   * by itself (headless, signed in with the user's Claude account) to answer it. off: never.
   */
  AI_WORKER: z.enum(['auto', 'off']).default('auto'),
  /** Path of the Claude Code program. Empty: looked up in PATH and the usual install folders. */
  AI_WORKER_COMMAND: optionalText,
  /** Model for the worker. Empty: the default of the Claude Code install. */
  AI_WORKER_MODEL: optionalText,
  /** The longest one worker run may take. */
  AI_WORKER_TIMEOUT_MS: z.coerce.number().int().min(1000).default(5 * 60 * 1000),
  /** Read by the Anthropic SDK. Required when a Claude agent is in REAL_AGENTS. */
  ANTHROPIC_API_KEY: optionalText,
  /** Claude model id. Required when a Claude agent is in REAL_AGENTS; no default on purpose. */
  CLAUDE_MODEL: optionalText,
  /** Read by the fal.ai client. Cut-outs use it when set. */
  FAL_KEY: optionalText,
  /**
   * Program on this machine that cuts a photo's subject out (`<command> <in> <out>`), used
   * when there is no FAL_KEY. Empty: ~/.thumbdesk/bin/thumbdesk-cutout, which the Mac
   * installer builds. When it exists, cut-outs are real without `cutout` in REAL_AGENTS.
   */
  CUTOUT_COMMAND: optionalText,
  FAL_CUTOUT_MODEL: z.string().min(1).default('fal-ai/birefnet/v2'),
  /** fal.ai model the Image agent draws with. It must take prompt and image_size like FLUX. */
  FAL_IMAGE_MODEL: z.string().min(1).default('fal-ai/flux/dev'),
  /**
   * fal.ai models of the AI photo edits (docs/02 §6, Image agent). Expand takes image_url,
   * canvas_size, original_image_size and original_image_location; remove takes image_url and
   * mask_url; sharpen takes image_url and upscale_factor; the face edits take image_url and an
   * instruction in prompt.
   */
  FAL_EXPAND_MODEL: z.string().min(1).regex(/^[\w.:/-]+$/).default('fal-ai/bria/expand'),
  FAL_ERASE_MODEL: z.string().min(1).regex(/^[\w.:/-]+$/).default('fal-ai/bria/eraser'),
  FAL_UPSCALE_MODEL: z.string().min(1).regex(/^[\w.:/-]+$/).default('fal-ai/clarity-upscaler'),
  FAL_FACE_MODEL: z.string().min(1).regex(/^[\w.:/-]+$/).default('fal-ai/flux-pro/kontext'),
  FAL_RELIGHT_MODEL: z.string().min(1).regex(/^[\w.:/-]+$/).default('fal-ai/flux-pro/kontext'),
  /** Set by the Mac service (scripts/mac/thumbdesk.sh): the installed commit and when it was built. */
  APP_VERSION: z.string().min(1).default('dev'),
  APP_BUILT_AT: optionalText,
}).superRefine((v, ctx) => {
  const usesClaudeApi = v.TEXT_PROVIDER === 'claude-api' && v.REAL_AGENTS.some((a) => CLAUDE_AGENTS.includes(a));
  if (usesClaudeApi && !v.ANTHROPIC_API_KEY) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ANTHROPIC_API_KEY'], message: 'required when REAL_AGENTS includes a Claude agent' });
  }
  if (usesClaudeApi && !v.CLAUDE_MODEL) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['CLAUDE_MODEL'], message: 'required when REAL_AGENTS includes a Claude agent' });
  }
  if (v.TEXT_PROVIDER === 'mcp-bridge' && v.NODE_ENV === 'production' && !v.AI_GATEWAY_TOKEN) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['AI_GATEWAY_TOKEN'], message: 'required when TEXT_PROVIDER is mcp-bridge in production' });
  }
  if (v.AUTH_MODE === 'accounts' && !v.TOTP_ENCRYPTION_KEY) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['TOTP_ENCRYPTION_KEY'], message: 'required when AUTH_MODE is accounts' });
  }
  if (v.SMTP_URL && !v.MAIL_FROM) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['MAIL_FROM'], message: 'required when SMTP_URL is set' });
  if (v.SMTP_URL && !v.APP_URL) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['APP_URL'], message: 'required when SMTP_URL is set' });
  if (v.REAL_AGENTS.includes('cutout') && !v.FAL_KEY && !v.CUTOUT_COMMAND) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['FAL_KEY'], message: 'FAL_KEY or CUTOUT_COMMAND is required when REAL_AGENTS includes cutout' });
  }
});

export type Env = z.infer<typeof envSchema>;

/** The AI gateway serves the Claude agents in mcp-bridge mode. */
export function usesModelBridge(v: Pick<Env, 'TEXT_PROVIDER'>): boolean {
  return v.TEXT_PROVIDER === 'mcp-bridge';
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

export function cookiesAreSecure(v: Pick<Env, 'COOKIE_SECURE' | 'NODE_ENV'> = env): boolean {
  return v.COOKIE_SECURE === 'auto' ? v.NODE_ENV === 'production' : v.COOKIE_SECURE === 'true';
}
