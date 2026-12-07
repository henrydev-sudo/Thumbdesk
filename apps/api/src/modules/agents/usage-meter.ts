import { runScope } from './run-scope.js';

/** Tokens a run used, summed over its model requests (docs/09 section 4.4). */
export type RunUsage = { model: string | null; inputTokens: number; outputTokens: number; cacheReadTokens: number; requests: number };

const usageByRun = new Map<string, RunUsage>();

/**
 * Called by the Claude provider after each answer. The run is the one the code works for
 * (run-scope.ts); a request outside any run is not counted.
 */
export function recordModelUsage(usage: { model: string; inputTokens: number; outputTokens: number; cacheReadTokens: number }): void {
  const runId = runScope.getStore()?.runId;
  if (!runId) return;
  const sum = usageByRun.get(runId) ?? { model: null, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, requests: 0 };
  usageByRun.set(runId, {
    // A run that used two models is named by the last one; the tokens are still all counted.
    model: usage.model,
    inputTokens: sum.inputTokens + usage.inputTokens,
    outputTokens: sum.outputTokens + usage.outputTokens,
    cacheReadTokens: sum.cacheReadTokens + usage.cacheReadTokens,
    requests: sum.requests + 1,
  });
}

/** The run's usage, once: it is forgotten after it is read. */
export function takeRunUsage(runId: string): RunUsage | null {
  const usage = usageByRun.get(runId) ?? null;
  usageByRun.delete(runId);
  return usage;
}
