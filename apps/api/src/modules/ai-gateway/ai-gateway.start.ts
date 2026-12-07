import { env, usesModelBridge } from '../../env.js';
import { hasRealModelAgent } from '../agents/registry.js';
import { startWorker } from './ai-gateway.worker.js';

let isStarted = false;

/**
 * Starts the worker that answers model requests with Claude Code, once, as soon as an agent
 * that asks Claude runs for real: at start-up, or later when the Agents page turns one on.
 */
export function startModelWorkerIfNeeded(): boolean {
  if (isStarted || !usesModelBridge(env) || !hasRealModelAgent()) return false;
  startWorker({ mode: env.AI_WORKER, command: env.AI_WORKER_COMMAND, model: env.AI_WORKER_MODEL, apiPort: env.API_PORT, runTimeoutMs: env.AI_WORKER_TIMEOUT_MS });
  isStarted = true;
  return true;
}
