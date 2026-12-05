import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Which agent run the current code is working for. The AI gateway reads it to tag each model
 * request, so stopping a run can also drop the requests it is waiting on.
 */
export type RunScope = { projectId: string; runId?: string };

export const runScope = new AsyncLocalStorage<RunScope>();
