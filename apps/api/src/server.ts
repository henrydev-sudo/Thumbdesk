import { buildApp } from './app.js';
import { env } from './env.js';
import { resumeActiveTests } from './modules/ab-tests/ab-tests.service.js';
import { recoverInterruptedRuns } from './modules/agents/agents.service.js';

const app = await buildApp();
const failed = await recoverInterruptedRuns();
if (failed > 0) app.log.warn(`${failed} agent runs were interrupted by a restart and marked failed`);
await resumeActiveTests();
await app.listen({ port: env.API_PORT, host: '0.0.0.0' });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
