import type { FastifyInstance } from 'fastify';
import { approveRequestSchema } from '@thumbdesk/shared';
import { z } from 'zod';
import { ok, parse } from '../../lib/http.js';
import { approveProject, getLatestEvaluation, listProjectEvaluations, startEvaluation } from './evaluations.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function evaluationsRoutes(app: FastifyInstance): Promise<void> {
  app.post('/design-options/:id/evaluations', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    return reply.status(202).send(ok(await startEvaluation(id, request.userId)));
  });

  app.get('/design-options/:id/evaluations/latest', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getLatestEvaluation(id));
  });

  app.get('/projects/:id/evaluations', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await listProjectEvaluations(id));
  });

  app.post('/projects/:id/approve', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await approveProject(id, request.userId, parse(approveRequestSchema, request.body ?? {})));
  });
}
