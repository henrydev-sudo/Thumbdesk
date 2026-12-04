import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { abTestResultsRequestSchema, startAbTestRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { getAbTest, getLatestAbTest, openTestImage, saveAbTestResults, startAbTest, stopAbTest } from './ab-tests.service.js';

const idParams = z.object({ id: z.string().uuid() });
const imageParams = idParams.extend({ optionId: z.string().uuid() });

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
    return ok(await stopAbTest(id, request.userId));
  });

  app.post('/ab-tests/:id/results', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(abTestResultsRequestSchema, request.body);
    return ok(await saveAbTestResults(id, body, request.userId));
  });

  /** The JPG of one option in a YouTube test, to upload in YouTube Studio. */
  app.get('/ab-tests/:id/images/:optionId', async (request, reply) => {
    const { id, optionId } = parse(imageParams, request.params);
    const file = await openTestImage(id, optionId);
    return reply
      .header('content-type', 'image/jpeg')
      .header('content-length', file.byteSize)
      .header('content-disposition', `attachment; filename="${file.fileName}"`)
      .send(file.stream);
  });
}
