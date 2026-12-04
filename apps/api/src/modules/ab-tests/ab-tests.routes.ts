import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { startAbTestRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { getAbTest, getLatestAbTest, startAbTest, stopAbTest } from './ab-tests.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function abTestsRoutes(app: FastifyInstance): Promise<void> {
  app.post('/projects/:id/ab-tests', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(startAbTestRequestSchema, request.body);
    return reply.status(202).send(ok(await startAbTest(id, body, request.userId)));
  });

  app.get('/projects/:id/ab-tests/latest', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getLatestAbTest(id));
  });

  app.get('/ab-tests/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getAbTest(id));
  });

  app.post('/ab-tests/:id/stop', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await stopAbTest(id));
  });
}
