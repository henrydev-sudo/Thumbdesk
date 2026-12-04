import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createProjectRequestSchema, updateProjectRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { createProject, getProjectBundle, listRecentProjects, updateProject } from './projects.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function projectsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/projects', async () => ok(await listRecentProjects()));

  app.post('/projects', async (request, reply) => {
    const body = parse(createProjectRequestSchema, request.body ?? {});
    const project = await createProject(request.userId, body.fileName);
    return reply.status(201).send(ok(project));
  });

  app.get('/projects/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getProjectBundle(id, request.userId));
  });

  app.patch('/projects/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(updateProjectRequestSchema, request.body);
    return ok(await updateProject(id, request.userId, body));
  });
}
