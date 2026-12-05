import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { decisionRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { decideCriteria, decideTemplate, getLatestAnalysis, startAnalysis } from './standard-analyses.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function standardAnalysesRoutes(app: FastifyInstance): Promise<void> {
  app.get('/standards/:id/analysis', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getLatestAnalysis(id));
  });

  app.post('/standards/:id/analyses', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    return reply.status(201).send(ok(await startAnalysis(id, request.userId)));
  });

  app.post('/standard-analyses/:id/criteria-decision', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(decisionRequestSchema, request.body);
    return ok(await decideCriteria(id, body.decision, request.userId));
  });

  app.post('/standard-templates/:id/decision', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(decisionRequestSchema, request.body);
    return ok(await decideTemplate(id, body.decision, request.userId));
  });
}
