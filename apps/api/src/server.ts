import { buildApp } from './app.js';
import { configureFonts } from './lib/render/fonts.js';
import { env } from './env.js';
import { resumeActiveTests } from './modules/ab-tests/ab-tests.service.js';
import { startModelWorkerIfNeeded } from './modules/ai-gateway/ai-gateway.start.js';
import { workerStatus } from './modules/ai-gateway/ai-gateway.worker.js';
import { loadAgentSettings } from './modules/agent-settings/agent-settings.service.js';
import { loadAiKeys } from './modules/ai-keys/ai-keys.service.js';
import { recoverInterruptedRuns } from './modules/agents/agents.service.js';
import { fakeAgentIds } from './modules/agents/registry.js';
import { refillMonthlyAllowances, releaseOpenHolds } from './modules/credits/credits.service.js';
import { recoverInterruptedAnalyses } from './modules/standard-analyses/standard-analyses.service.js';

// Before anything draws SVG text (placeholder images, the agents' renderer).
configureFonts();
const app = await buildApp();
// Before anything picks an agent: the modes, models and instructions saved on the Agents page.
await loadAgentSettings();
// And each organisation's own AI keys, which decide whether an agent can run for real.
await loadAiKeys();
app.log.info({ fakeAgents: fakeAgentIds() }, 'agents with simulated results');
const failed = await recoverInterruptedRuns();
if (failed > 0) app.log.warn(`${failed} agent runs were interrupted by a restart and marked failed`);
await recoverInterruptedAnalyses();
// The runs and analyses a restart cut short give their held credits back.
const released = await releaseOpenHolds();
if (released > 0) app.log.warn(`${released} credit holds of interrupted work were released`);
await resumeActiveTests();
// Monthly allowances: now (a restart on the 1st) and every hour after.
const refillAllowances = () =>
  refillMonthlyAllowances()
    .then((n) => (n > 0 ? app.log.info(`${n} monthly allowances topped up`) : undefined))
    .catch((error: unknown) => app.log.error(error, 'monthly allowance refill failed'));
await refillAllowances();
setInterval(() => void refillAllowances(), 60 * 60 * 1000).unref();
await app.listen({ port: env.API_PORT, host: env.API_HOST });
if (startModelWorkerIfNeeded()) {
  app.log.info({ worker: workerStatus().state, hasToken: Boolean(env.AI_GATEWAY_TOKEN) }, 'AI gateway is on (MCP at /mcp)');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
