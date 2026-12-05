import { buildApp } from './app.js';
import { configureFonts } from './lib/render/fonts.js';
import { env, usesModelAgents, usesModelBridge } from './env.js';
import { resumeActiveTests } from './modules/ab-tests/ab-tests.service.js';
import { startWorker, workerStatus } from './modules/ai-gateway/ai-gateway.worker.js';
import { recoverInterruptedRuns } from './modules/agents/agents.service.js';
import { fakeAgentIds } from './modules/agents/registry.js';
import { recoverInterruptedAnalyses } from './modules/standard-analyses/standard-analyses.service.js';

// Before anything draws SVG text (placeholder images, the agents' renderer).
configureFonts();
const app = await buildApp();
app.log.info({ fakeAgents: fakeAgentIds() }, 'agents with simulated results');
const failed = await recoverInterruptedRuns();
if (failed > 0) app.log.warn(`${failed} agent runs were interrupted by a restart and marked failed`);
await recoverInterruptedAnalyses();
await resumeActiveTests();
await app.listen({ port: env.API_PORT, host: env.API_HOST });
if (usesModelBridge(env) && usesModelAgents(env)) {
  startWorker({ mode: env.AI_WORKER, command: env.AI_WORKER_COMMAND, model: env.AI_WORKER_MODEL, apiPort: env.API_PORT, runTimeoutMs: env.AI_WORKER_TIMEOUT_MS });
  app.log.info({ worker: workerStatus().state, hasToken: Boolean(env.AI_GATEWAY_TOKEN) }, 'AI gateway is on (MCP at /mcp)');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
