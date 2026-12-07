import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createLessonRequestSchema, decideLessonRequestSchema, decideLessonsRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { createLesson, decideLesson, decideLessons, listProjectLessons, retireLesson } from './lessons.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function lessonsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/projects/:id/lessons', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await listProjectLessons(id));
  });

  app.post('/projects/:id/lessons', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(createLessonRequestSchema, request.body);
    return reply.status(201).send(ok(await createLesson(id, request.userId, body)));
  });

  app.post('/lessons/:id/decision', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(decideLessonRequestSchema, request.body);
    return ok(await decideLesson(id, body.decision, request.userId));
  });

  // Several at once: "Keep all" or the ones the user ticked (docs/08 #18).
  app.post('/lessons/decisions', async (request) => {
    const body = parse(decideLessonsRequestSchema, request.body);
    return ok(await decideLessons(body.ids, body.decision, request.userId));
  });

  app.delete('/lessons/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await retireLesson(id, request.userId);
    return reply.status(204).send();
  });
}
