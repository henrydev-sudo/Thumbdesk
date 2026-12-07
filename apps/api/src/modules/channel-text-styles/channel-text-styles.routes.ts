import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createChannelTextStyleRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { createChannelTextStyle, listChannelTextStyles, removeChannelTextStyle } from './channel-text-styles.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function channelTextStylesRoutes(app: FastifyInstance): Promise<void> {
  app.get('/channels/:id/text-styles', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await listChannelTextStyles(id));
  });

  app.post('/channels/:id/text-styles', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(createChannelTextStyleRequestSchema, request.body);
    return reply.status(201).send(ok(await createChannelTextStyle(id, request.userId, body)));
  });

  app.delete('/text-styles/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await removeChannelTextStyle(id, request.userId);
    return reply.status(204).send();
  });
}
