import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { attachChannelAssetRequestSchema, createChannelAssetQuerySchema, updateChannelAssetRequestSchema } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { env } from '../../env.js';
import { AppError } from '../../lib/app-error.js';
import { ok, parse } from '../../lib/http.js';
import { addChannelAsset, attachChannelAsset, listChannelAssets, removeChannelAsset, updateChannelAsset } from './channel-assets.service.js';

const idParams = z.object({ id: z.string().uuid() });

/** The channel's asset shelf (docs/12 #5) and placing an asset in a project. */
export async function channelAssetsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/channels/:id/assets', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await listChannelAssets(db, id));
  });

  /** The body is the raw image bytes, as for source images; kind, name and file name come in the query. */
  app.post('/channels/:id/assets', { bodyLimit: env.MAX_IMAGE_BYTES + 1024 }, async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const query = parse(createChannelAssetQuerySchema, request.query);
    if (!Buffer.isBuffer(request.body) || request.body.byteLength === 0) {
      throw new AppError('VALIDATION_FAILED', 'Không nhận được dữ liệu ảnh');
    }
    const asset = await addChannelAsset({ channelId: id, userId: request.userId, ...query, data: request.body });
    return reply.status(201).send(ok(asset));
  });

  app.patch('/channel-assets/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(updateChannelAssetRequestSchema, request.body);
    return ok(await updateChannelAsset(id, request.userId, body));
  });

  app.delete('/channel-assets/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await removeChannelAsset(id, request.userId);
    return reply.status(204).send();
  });

  app.post('/projects/:id/source-images/from-channel-asset', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(attachChannelAssetRequestSchema, request.body);
    const image = await attachChannelAsset({ projectId: id, userId: request.userId, assetId: body.assetId, layerKind: body.layerKind });
    return reply.status(201).send(ok(image));
  });
}
