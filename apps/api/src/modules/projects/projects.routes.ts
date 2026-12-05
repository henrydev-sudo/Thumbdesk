import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createProjectRequestSchema, updateProjectRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { createProject, getProjectBundle, listChannelsInUse, listRecentProjects, removeProject, updateProject } from './projects.service.js';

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

  /** Soft delete: the project leaves the recent list; nothing stored is erased. */
  app.delete('/projects/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await removeProject(id, request.userId);
    return reply.status(204).send();
  });

  /** Channel names already in use, offered when the user types a project's channel. */
  app.get('/channels', async () => ok(await listChannelsInUse()));
}
