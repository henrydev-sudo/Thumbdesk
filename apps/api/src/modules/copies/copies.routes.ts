import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pasteLayersRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { copyDesignToNewProject, pasteLayers } from './copies.service.js';

const idParams = z.object({ id: z.string().uuid() });

/** Reusing a design: a new project from an earlier one (docs/12 #4), pasting layers (docs/12 #6). */
export async function copiesRoutes(app: FastifyInstance): Promise<void> {
  /** "Start a new thumbnail from this design": one new project, never a batch. */
  app.post('/projects/:id/copy', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    return reply.status(201).send(ok(await copyDesignToNewProject(id, request.userId)));
  });

  app.post('/design-options/:id/paste-layers', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(pasteLayersRequestSchema, request.body);
    return ok(await pasteLayers(id, request.userId, body));
  });
}
