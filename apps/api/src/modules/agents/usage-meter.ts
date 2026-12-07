import { runScope } from './run-scope.js';

/** What one model did for a run: tokens for Claude, requests for models paid per call (fal.ai). */
export type ModelUsage = { inputTokens: number; outputTokens: number; cacheReadTokens: number; calls: number };

/** Tokens a run used, summed over its model requests (docs/09 section 4.4). */
export type RunUsage = {
  /** The model that answered last; a run that used two models still counts both in `byModel`. */
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  requests: number;
  byModel: Record<string, ModelUsage>;
};

const usageByRun = new Map<string, RunUsage>();

/**
 * Called by the providers after each answer (the Claude API with its tokens, fal.ai with one
 * call). The run is the one the code works for (run-scope.ts); a request outside any run is not counted.
 */
export function recordModelUsage(usage: { model: string; inputTokens?: number; outputTokens?: number; cacheReadTokens?: number }): void {
  const runId = runScope.getStore()?.runId;
  if (!runId) return;
  const input = usage.inputTokens ?? 0;
  const output = usage.outputTokens ?? 0;
  const cacheRead = usage.cacheReadTokens ?? 0;
  const sum = usageByRun.get(runId) ?? { model: null, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, requests: 0, byModel: {} };
  const forModel = sum.byModel[usage.model] ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, calls: 0 };
  usageByRun.set(runId, {
    model: usage.model,
    inputTokens: sum.inputTokens + input,
    outputTokens: sum.outputTokens + output,
    cacheReadTokens: sum.cacheReadTokens + cacheRead,
    requests: sum.requests + 1,
    byModel: {
      ...sum.byModel,
      [usage.model]: { inputTokens: forModel.inputTokens + input, outputTokens: forModel.outputTokens + output, cacheReadTokens: forModel.cacheReadTokens + cacheRead, calls: forModel.calls + 1 },
    },
  });
}

/** The run's usage, once: it is forgotten after it is read. */
export function takeRunUsage(runId: string): RunUsage | null {
  const usage = usageByRun.get(runId) ?? null;
  usageByRun.delete(runId);
  return usage;
}
