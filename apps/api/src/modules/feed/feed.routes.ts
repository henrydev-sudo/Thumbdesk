import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { addFeedVideosRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { addFeedVideos, clearFeed, listFeedVideos, removeFeedVideo } from './feed.service.js';

const idParams = z.object({ id: z.string().uuid() });

/** The project's YouTube feed simulation: videos from pasted video or channel links. */
export async function feedRoutes(app: FastifyInstance): Promise<void> {
  app.get('/projects/:id/feed-videos', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await listFeedVideos(id));
  });

  app.post('/projects/:id/feed-videos', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(addFeedVideosRequestSchema, request.body);
    return reply.status(201).send(ok(await addFeedVideos({ projectId: id, userId: request.userId, url: body.url })));
  });

  app.delete('/projects/:id/feed-videos', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await clearFeed(id, request.userId);
    return reply.status(204).send();
  });

  app.delete('/feed-videos/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await removeFeedVideo(id, request.userId);
    return reply.status(204).send();
  });
}
