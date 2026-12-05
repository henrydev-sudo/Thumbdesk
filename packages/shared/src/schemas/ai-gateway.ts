import { z } from 'zod';

/**
 * State of the AI gateway (docs/07-mcp-gateway.md): who answers the agents' model requests.
 * Shown as a dot plus a label in the app bar.
 */
export const AI_GATEWAY_STATES = [
  /** No agent asks a model: every model agent is simulated. */
  'simulated',
  /** A model can answer right now. */
  'ready',
  /** A model is answering a request. */
  'working',
  /** Requests are waiting and nothing has picked them up yet. */
  'waiting',
  /** Nothing is connected that could answer. */
  'not_connected',
] as const;

export const aiGatewayClientSchema = z.object({
  name: z.string(),
  /** `worker` is the Claude Code run the app starts by itself; `session` is one a person opened. */
  kind: z.enum(['session', 'worker']),
  lastSeenAt: z.string().datetime(),
  isListening: z.boolean(),
});
export type AiGatewayClient = z.infer<typeof aiGatewayClientSchema>;

export const aiGatewayStatusSchema = z.object({
  provider: z.enum(['none', 'claude-api', 'mcp-bridge']),
  state: z.enum(AI_GATEWAY_STATES),
  waitingCount: z.number().int().min(0),
  clients: z.array(aiGatewayClientSchema),
  worker: z.object({
    /** off: turned off. unavailable: Claude Code is not installed. error: its last run failed. */
    state: z.enum(['off', 'unavailable', 'ready', 'working', 'error']),
    lastError: z.string().nullable(),
  }),
  lastAnswer: z.object({ purpose: z.string(), by: z.string(), at: z.string().datetime() }).nullable(),
});
export type AiGatewayStatus = z.infer<typeof aiGatewayStatusSchema>;
