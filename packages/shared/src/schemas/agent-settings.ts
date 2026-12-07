import { z } from 'zod';
import { activeAgentIdSchema } from './design-document.js';
import { lessonSchema } from './api.js';

/**
 * How one agent runs, set on the Agents page (an exception to the scope guard that Henry
 * approved). Every save is a new version; old versions stay so a run can say which one it
 * used. auto follows the server's .env; real and simulated override it.
 */
export const AGENT_MODES = ['auto', 'real', 'simulated'] as const;
export const agentModeSchema = z.enum(AGENT_MODES);
export type AgentMode = z.infer<typeof agentModeSchema>;

export const MAX_AGENT_INSTRUCTIONS = 4000;
export const MAX_TRAINING_EXAMPLES = 8;
export const MAX_SYSTEM_PROMPT = 8000;

/** A model id as the provider names it. Empty means the server's default. */
const modelIdSchema = z
  .string()
  .trim()
  .max(120)
  .regex(/^$|^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/, 'Tên model chỉ gồm chữ, số và các dấu . _ : / @ -')
  .transform((v) => (v === '' ? null : v));

/** A worked example the agent reads: a situation and the answer the team wants for it. */
export const trainingExampleSchema = z.object({
  situation: z.string().trim().min(4, 'Bạn mô tả tình huống dài hơn một chút.').max(600),
  goodAnswer: z.string().trim().min(4, 'Bạn viết câu trả lời mong muốn dài hơn một chút.').max(1200),
});
export type TrainingExample = z.infer<typeof trainingExampleSchema>;

export const agentSettingsSchema = z.object({
  /** 0 until the first save: the built-in settings. */
  version: z.number().int().min(0),
  mode: agentModeSchema,
  textModel: z.string().nullable(),
  imageModel: z.string().nullable(),
  /** Critic only: the cheaper model a draft score uses (docs/12 #13); null when draft scores use the agent's model. */
  draftModel: z.string().nullable(),
  /** Added after the built-in system prompt; it outranks everything but the user's request. */
  instructions: z.string(),
  examples: z.array(trainingExampleSchema),
  /** System prompts the team replaced, by prompt id. */
  promptOverrides: z.record(z.string(), z.string()),
  updatedAt: z.string().nullable(),
  updatedByName: z.string().nullable(),
});
export type AgentSettings = z.infer<typeof agentSettingsSchema>;

export const saveAgentSettingsRequestSchema = z.object({
  /** The version the form was loaded from; a newer saved version refuses the save. */
  baseVersion: z.number().int().min(0),
  mode: agentModeSchema,
  textModel: modelIdSchema,
  imageModel: modelIdSchema,
  /** Critic only. Left out, the saved draft model is cleared like an empty field. */
  draftModel: modelIdSchema.optional(),
  instructions: z.string().trim().max(MAX_AGENT_INSTRUCTIONS),
  examples: z.array(trainingExampleSchema).max(MAX_TRAINING_EXAMPLES),
  /** Replacements for the agent's system prompts, by prompt id. Leave a prompt out to use the built-in one. */
  promptOverrides: z
    .record(z.string().max(40), z.string().trim().min(20, 'Khung lệnh quá ngắn. Bạn viết rõ vai trò của agent.').max(MAX_SYSTEM_PROMPT))
    .default({}),
});
export type SaveAgentSettingsRequest = z.input<typeof saveAgentSettingsRequestSchema>;

export const agentConfigSchema = z.object({
  agentId: activeAgentIdSchema,
  /** model: asks a model; code: does its work in code (export, copyright, simulated A/B test). */
  kind: z.enum(['model', 'code']),
  settings: agentSettingsSchema,
  /** What this agent is right now, and why, in one line for the user. */
  isReal: z.boolean(),
  reason: z.string(),
  usesTextModel: z.boolean(),
  /** Image agent: the drawing model on fal.ai; Cutout agent: the background removal model. */
  usesImageModel: z.boolean(),
  /** Critic: a second, cheaper model for draft scores. */
  usesDraftModel: z.boolean(),
  readsLessons: z.boolean(),
  /** What an empty model field means on this server. */
  defaults: z.object({ textModel: z.string().nullable(), imageModel: z.string().nullable() }),
  /** The agent's system prompts: the built-in text and the team's replacement, if any. */
  prompts: z.array(z.object({ id: z.string(), label: z.string(), builtIn: z.string(), override: z.string().nullable() })),
  stats: z.object({ runs: z.number().int(), kept: z.number().int(), discarded: z.number().int(), failed: z.number().int(), lastRunAt: z.string().nullable() }),
});
export type AgentConfig = z.infer<typeof agentConfigSchema>;

export const agentsOverviewSchema = z.object({
  /** mcp-bridge: answers come from a Claude session, so the model field has no effect there. */
  textProvider: z.enum(['claude-api', 'mcp-bridge']),
  hasFalKey: z.boolean(),
  agents: z.array(agentConfigSchema),
});
export type AgentsOverview = z.infer<typeof agentsOverviewSchema>;

export const agentActivitySchema = z.object({
  recentRuns: z.array(
    z.object({
      id: z.string(),
      projectId: z.string(),
      projectName: z.string(),
      status: z.enum(['idle', 'running', 'done', 'failed']),
      proposalLabel: z.string().nullable(),
      decision: z.enum(['kept', 'discarded']).nullable(),
      note: z.string().nullable(),
      settingsVersion: z.number().int().nullable(),
      startedAt: z.string().nullable(),
    }),
  ),
  /** Lessons this agent reads: its own and the ones for every design agent, kept or waiting. */
  lessons: z.array(lessonSchema),
  versions: z.array(z.object({ version: z.number().int(), mode: agentModeSchema, updatedAt: z.string(), updatedByName: z.string() })),
});
export type AgentActivity = z.infer<typeof agentActivitySchema>;
