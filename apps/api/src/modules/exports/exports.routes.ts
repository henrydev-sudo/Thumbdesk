import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createExportRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import {
  createExport,
  getExport,
  getHumanWork,
  getLatestExport,
  getProjectHistory,
  openDownload,
  startChannelUpload,
} from './exports.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function exportsRoutes(app: FastifyInstance): Promise<void> {
  app.post('/projects/:id/exports', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(createExportRequestSchema, request.body);
    return reply.status(202).send(ok(await createExport(id, body, request.userId)));
  });

  app.get('/projects/:id/exports/latest', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getLatestExport(id));
  });

  app.get('/exports/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getExport(id));
  });

  app.get('/exports/:id/download', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const file = await openDownload(id);
    return reply
      .header('content-type', 'application/zip')
      .header('content-length', file.byteSize)
      .header('content-disposition', `attachment; filename="${file.fileName.replace(/"/g, '')}"`)
      .send(file.stream);
  });

  app.post('/exports/:id/channel-uploads', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    return reply.status(202).send(ok(await startChannelUpload(id, request.userId)));
  });

  app.get('/projects/:id/human-work', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getHumanWork(id));
  });

  app.get('/projects/:id/events', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getProjectHistory(id));
  });
}
