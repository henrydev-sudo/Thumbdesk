import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  addStandardReferenceRequestSchema,
  addStandardTemplateRequestSchema,
  updateStandardTemplateRequestSchema,
  createStandardRequestSchema,
  createStandardVersionRequestSchema,
  updateStandardReferenceRequestSchema,
  updateStandardRequestSchema,
} from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import {
  addReference,
  addTemplate,
  removeTemplate,
  updateTemplate,
  createStandard,
  getStandard,
  listStandards,
  removeReference,
  removeStandard,
  saveCriteria,
  updateReference,
  updateStandard,
} from './standards.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function standardsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/standards', async () => ok(await listStandards()));

  app.post('/standards', async (request, reply) => {
    const body = parse(createStandardRequestSchema, request.body);
    return reply.status(201).send(ok(await createStandard(request.userId, body)));
  });

  app.get('/standards/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getStandard(id));
  });

  app.patch('/standards/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(updateStandardRequestSchema, request.body);
    return ok(await updateStandard(id, request.userId, body));
  });

  app.delete('/standards/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await removeStandard(id, request.userId);
    return reply.status(204).send();
  });

  app.post('/standards/:id/versions', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(createStandardVersionRequestSchema, request.body);
    return reply.status(201).send(ok(await saveCriteria(id, request.userId, body.criteria)));
  });

  app.post('/standards/:id/references', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(addStandardReferenceRequestSchema, request.body);
    return reply.status(201).send(ok(await addReference(id, request.userId, body)));
  });

  app.post('/standards/:id/templates', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(addStandardTemplateRequestSchema, request.body);
    return reply.status(201).send(ok(await addTemplate(id, request.userId, body)));
  });

  app.patch('/standard-templates/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(updateStandardTemplateRequestSchema, request.body);
    return ok(await updateTemplate(id, request.userId, body));
  });

  app.delete('/standard-templates/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await removeTemplate(id, request.userId);
    return reply.status(204).send();
  });

  app.patch('/standard-references/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(updateStandardReferenceRequestSchema, request.body);
    return ok(await updateReference(id, request.userId, body));
  });

  app.delete('/standard-references/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await removeReference(id, request.userId);
    return reply.status(204).send();
  });
}
