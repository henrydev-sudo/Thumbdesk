import type { ActiveAgentId, AgentMode, TrainingExample } from '@thumbdesk/shared';
import { currentContext } from '../../lib/request-context.js';

/** The settings in force for one agent: the highest saved version, or the built-in ones. */
export type CurrentAgentSettings = {
  version: number;
  mode: AgentMode;
  textModel: string | null;
  imageModel: string | null;
  /** Critic only: the model of a draft score; null uses textModel. */
  draftModel: string | null;
  instructions: string;
  examples: TrainingExample[];
  /** System prompts the team replaced, by prompt id (`system-prompts.ts`). */
  promptOverrides: Record<string, string>;
  updatedAt: Date | null;
  updatedBy: string | null;
};

export const BUILT_IN_SETTINGS: CurrentAgentSettings = {
  version: 0,
  mode: 'auto',
  textModel: null,
  imageModel: null,
  draftModel: null,
  instructions: '',
  examples: [],
  promptOverrides: {},
  updatedAt: null,
  updatedBy: null,
};

/**
 * In memory, so picking an agent's handler stays synchronous. One map per organisation, each
 * agent's newest saved version; filled from the database at start-up and replaced on every
 * save. One API process owns it.
 */
const cache = new Map<string, Map<ActiveAgentId, CurrentAgentSettings>>();

/**
 * The settings of this request's organisation. Without a request context (a status check)
 * the built-in settings: they hold nothing of any organisation.
 */
export function currentSettings(agentId: ActiveAgentId, organizationId: string | null = currentContext()?.organizationId ?? null): CurrentAgentSettings {
  return (organizationId ? cache.get(organizationId)?.get(agentId) : undefined) ?? BUILT_IN_SETTINGS;
}

export function putCurrentSettings(organizationId: string, agentId: ActiveAgentId, settings: CurrentAgentSettings): void {
  let forOrg = cache.get(organizationId);
  if (!forOrg) {
    forOrg = new Map();
    cache.set(organizationId, forOrg);
  }
  forOrg.set(agentId, settings);
}

/** Tests start from the built-in settings. */
export function clearSettingsCache(): void {
  cache.clear();
}

/**
 * The agent's own instructions and examples, after its built-in system prompt. Below the
 * fixed prompt so the answer format still holds; above the request, which outranks it.
 */
export function withTraining(system: string, settings: Pick<CurrentAgentSettings, 'instructions' | 'examples'>): string {
  const parts = [system];
  if (settings.instructions.trim()) {
    parts.push(`Instructions from the team for this agent. Follow them; only the user's request for this thumbnail and the required answer format outrank them:\n${settings.instructions.trim()}`);
  }
  if (settings.examples.length > 0) {
    const examples = settings.examples.map((e, i) => `Example ${i + 1}\nSituation: ${e.situation}\nWanted answer: ${e.goodAnswer}`).join('\n\n');
    parts.push(`Worked examples the team wrote of what they want from you. Learn the judgement, do not copy the words:\n${examples}`);
  }
  return parts.join('\n\n');
}
