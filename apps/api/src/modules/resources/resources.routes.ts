import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createIdeaReferenceRequestSchema, layerKindSchema, VIDEO_FRAME_NOTE_MAX, sourceImageFromLinkRequestSchema, updateSourceImageRequestSchema } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { env } from '../../env.js';
import { AppError } from '../../lib/app-error.js';
import { ok, parse } from '../../lib/http.js';
import { listBenchmarks, requireProject } from '../projects/projects.service.js';
import { addIdeaReference, addSourceImage, addSourceImageFromLink, moveSourceImage, removeIdeaReference, removeSourceImage } from './resources.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function resourcesRoutes(app: FastifyInstance): Promise<void> {
  /**
   * Uploads one original. The body is the raw image bytes (no multipart, so the browser can
   * report per-image progress); the zone and the original file name come in the query.
   */
  app.post('/projects/:id/source-images', { bodyLimit: env.MAX_IMAGE_BYTES + 1024 }, async (request, reply) => {
    const { id } = parse(idParams, request.params);
    // `note`: where the picture came from, e.g. "frame 01:23.4 of interview.mp4" for a frame the browser took from a video.
    const query = parse(z.object({ layerKind: layerKindSchema, fileName: z.string().trim().min(1).max(200), note: z.string().trim().min(1).max(VIDEO_FRAME_NOTE_MAX).optional() }), request.query);
    if (!Buffer.isBuffer(request.body) || request.body.byteLength === 0) {
      throw new AppError('VALIDATION_FAILED', 'Không nhận được dữ liệu ảnh');
    }
    const image = await addSourceImage({ projectId: id, userId: request.userId, layerKind: query.layerKind, fileName: query.fileName, data: request.body, originNote: query.note });
    return reply.status(201).send(ok(image));
  });

  /** Downloads one original from a public https link; stored like an upload. */
  app.post('/projects/:id/source-images/from-link', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(sourceImageFromLinkRequestSchema, request.body);
    const image = await addSourceImageFromLink({ projectId: id, userId: request.userId, layerKind: body.layerKind, url: body.url });
    return reply.status(201).send(ok(image));
  });

  app.patch('/source-images/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(updateSourceImageRequestSchema, request.body);
    return ok(await moveSourceImage(id, request.userId, body.layerKind));
  });

  app.delete('/source-images/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await removeSourceImage(id, request.userId);
    return reply.status(204).send();
  });

  app.post('/projects/:id/idea-references', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(createIdeaReferenceRequestSchema, request.body);
    const reference = await addIdeaReference({ projectId: id, userId: request.userId, ...body });
    return reply.status(201).send(ok(reference));
  });

  app.delete('/idea-references/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await removeIdeaReference(id, request.userId);
    return reply.status(204).send();
  });

  app.get('/projects/:id/benchmarks', async (request) => {
    const { id } = parse(idParams, request.params);
    await requireProject(db, id);
    return ok(await listBenchmarks(db, id));
  });
}
