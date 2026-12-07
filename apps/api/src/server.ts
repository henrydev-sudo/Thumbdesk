import { buildApp } from './app.js';
import { configureFonts } from './lib/render/fonts.js';
import { env } from './env.js';
import { resumeActiveTests } from './modules/ab-tests/ab-tests.service.js';
import { startModelWorkerIfNeeded } from './modules/ai-gateway/ai-gateway.start.js';
import { workerStatus } from './modules/ai-gateway/ai-gateway.worker.js';
import { loadAgentSettings } from './modules/agent-settings/agent-settings.service.js';
import { recoverInterruptedRuns } from './modules/agents/agents.service.js';
import { fakeAgentIds } from './modules/agents/registry.js';
import { releaseOpenHolds } from './modules/credits/credits.service.js';
import { recoverInterruptedAnalyses } from './modules/standard-analyses/standard-analyses.service.js';

// Before anything draws SVG text (placeholder images, the agents' renderer).
configureFonts();
const app = await buildApp();
// Before anything picks an agent: the modes, models and instructions saved on the Agents page.
await loadAgentSettings();
app.log.info({ fakeAgents: fakeAgentIds() }, 'agents with simulated results');
const failed = await recoverInterruptedRuns();
if (failed > 0) app.log.warn(`${failed} agent runs were interrupted by a restart and marked failed`);
await recoverInterruptedAnalyses();
// The runs and analyses a restart cut short give their held credits back.
const released = await releaseOpenHolds();
if (released > 0) app.log.warn(`${released} credit holds of interrupted work were released`);
await resumeActiveTests();
await app.listen({ port: env.API_PORT, host: env.API_HOST });
if (startModelWorkerIfNeeded()) {
  app.log.info({ worker: workerStatus().state, hasToken: Boolean(env.AI_GATEWAY_TOKEN) }, 'AI gateway is on (MCP at /mcp)');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
