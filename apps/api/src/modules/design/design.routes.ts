import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { applyPatchRequestSchema, mergeLayerEditsRequestSchema, selectOptionRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import {
  applyManualPatch,
  getOption,
  getUndoState,
  listOptionEvents,
  mergeLayerEdits,
  redoLastChange,
  selectOption,
  undoLastChange,
} from './design.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function designRoutes(app: FastifyInstance): Promise<void> {
  app.get('/design-options/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const [option, undoState] = await Promise.all([getOption(id), getUndoState(id)]);
    return ok({ ...option, ...undoState });
  });

  app.post('/design-options/:id/patches', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(applyPatchRequestSchema, request.body);
    return ok(await applyManualPatch({ optionId: id, userId: request.userId, ...body }));
  });

  app.post('/design-options/:id/layers/:layerId/merge-edits', async (request) => {
    const { id, layerId } = parse(z.object({ id: z.string().uuid(), layerId: z.string().min(1).max(200) }), request.params);
    const { baseVersion } = parse(mergeLayerEditsRequestSchema, request.body);
    return ok(await mergeLayerEdits({ optionId: id, layerId, userId: request.userId, baseVersion }));
  });

  app.post('/design-options/:id/undo', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await undoLastChange(id, request.userId));
  });

  app.post('/design-options/:id/redo', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await redoLastChange(id, request.userId));
  });

  app.get('/design-options/:id/events', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await listOptionEvents(id));
  });

  app.post('/projects/:id/select-option', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(selectOptionRequestSchema, request.body);
    await selectOption(id, body.optionId, request.userId);
    return reply.status(204).send();
  });
}
