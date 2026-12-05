import { AsyncLocalStorage } from 'node:async_hooks';
import type { ActiveAgentId } from '@thumbdesk/shared';

/**
 * Which agent run the current code is working for. The AI gateway reads it to tag each model
 * request, so stopping a run can also drop the requests it is waiting on; the text provider
 * reads `agentId` to apply that agent's settings (model, instructions, examples).
 */
export type RunScope = { projectId?: string; runId?: string; agentId?: ActiveAgentId };

export const runScope = new AsyncLocalStorage<RunScope>();
