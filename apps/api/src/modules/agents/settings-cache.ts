import type { ActiveAgentId, AgentMode, TrainingExample } from '@thumbdesk/shared';

/** The settings in force for one agent: the highest saved version, or the built-in ones. */
export type CurrentAgentSettings = {
  version: number;
  mode: AgentMode;
  textModel: string | null;
  imageModel: string | null;
  instructions: string;
  examples: TrainingExample[];
  updatedAt: Date | null;
  updatedBy: string | null;
};

export const BUILT_IN_SETTINGS: CurrentAgentSettings = {
  version: 0,
  mode: 'auto',
  textModel: null,
  imageModel: null,
  instructions: '',
  examples: [],
  updatedAt: null,
  updatedBy: null,
};

/**
 * In memory, so picking an agent's handler stays synchronous. Filled from the database at
 * start-up and replaced on every save; one API process owns it.
 */
const cache = new Map<ActiveAgentId, CurrentAgentSettings>();

export function currentSettings(agentId: ActiveAgentId): CurrentAgentSettings {
  return cache.get(agentId) ?? BUILT_IN_SETTINGS;
}

export function putCurrentSettings(agentId: ActiveAgentId, settings: CurrentAgentSettings): void {
  cache.set(agentId, settings);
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

/** The system prompts each agent sent since the server started, by purpose, for the Agents page. */
const prompts = new Map<ActiveAgentId, Map<string, string>>();

export function recordPrompt(agentId: ActiveAgentId, purpose: string, system: string): void {
  let byPurpose = prompts.get(agentId);
  if (!byPurpose) prompts.set(agentId, (byPurpose = new Map()));
  byPurpose.set(purpose, system);
}

export function promptsOf(agentId: ActiveAgentId): Array<{ purpose: string; system: string }> {
  return [...(prompts.get(agentId)?.entries() ?? [])].map(([purpose, system]) => ({ purpose, system }));
}
