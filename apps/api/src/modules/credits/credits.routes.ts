import type { FastifyInstance } from 'fastify';
import { ok } from '../../lib/http.js';
import { creditSummary } from './credits.service.js';

/** What the signed-in person may spend, and the prices the AI buttons show. */
export async function creditsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/credits/summary', async () => ok(await creditSummary()));
}
