import type * as z from 'zod/v4';

/** A picture shown to the model, with a caption that says what it is. */
export type ProviderImage = { caption: string; mediaType: 'image/png' | 'image/jpeg' | 'image/webp'; data: Buffer };

export type TextRequest<T> = {
  /** Short name for logs, e.g. "critic.score". */
  purpose: string;
  system: string;
  /** Pictures first, then the instruction. */
  images?: ProviderImage[];
  prompt: string;
  /** Zod v4 schema of the JSON answer (the SDK's structured-output helper needs v4). */
  schema: z.ZodType<T>;
  effort?: 'low' | 'medium' | 'high' | 'xhigh';
  maxTokens?: number;
  /** Overrides the provider's default model (claude-api only; the MCP bridge's session picks its own). */
  model?: string;
  /** A quick draft (docs/12 #13): the agent's draft model answers it when one is set on the Agents page. */
  isDraft?: boolean;
};

/**
 * The language and vision model behind the agents (docs/02-ai-agents.md §6). Agents only
 * see this interface, so the provider can change without touching them.
 */
export type TextProvider = {
  generate<T>(request: TextRequest<T>): Promise<T>;
};
