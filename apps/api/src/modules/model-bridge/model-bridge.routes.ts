import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok, parse } from '../../lib/http.js';
import { answerBridgeRequest, getBridgeRequest, listBridgeRequests } from './model-bridge.service.js';

const idParams = z.object({ id: z.string().uuid() });
const answerBody = z.object({ answer: z.unknown() });

/** Registered only when TEXT_PROVIDER is mcp-bridge (never in production). */
export async function modelBridgeRoutes(app: FastifyInstance): Promise<void> {
  app.get('/model-bridge/requests', async () => ok(listBridgeRequests()));

  app.get('/model-bridge/requests/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(getBridgeRequest(id));
  });

  app.post('/model-bridge/requests/:id/answer', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(answerBody, request.body);
    return ok(answerBridgeRequest(id, body.answer));
  });
}
