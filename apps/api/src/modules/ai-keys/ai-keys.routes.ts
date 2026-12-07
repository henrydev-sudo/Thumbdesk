import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { aiKeyProviderSchema, setAiKeyRequestSchema } from '@thumbdesk/shared';
import { clientInfo, ok, parse } from '../../lib/http.js';
import { readAiKeys, removeAiKey, setAiKey } from './ai-keys.service.js';

const providerParams = z.object({ provider: aiKeyProviderSchema });

/** The organisation's own AI keys, on the owner's Team page (under /team: owners only). */
export async function aiKeysRoutes(app: FastifyInstance): Promise<void> {
  app.get('/team/ai-keys', async () => ok(await readAiKeys()));

  app.put('/team/ai-keys/:provider', async (request) => {
    const { provider } = parse(providerParams, request.params);
    const { key } = parse(setAiKeyRequestSchema, request.body);
    return ok(await setAiKey(provider, key, clientInfo(request).ip));
  });

  app.delete('/team/ai-keys/:provider', async (request) => {
    const { provider } = parse(providerParams, request.params);
    return ok(await removeAiKey(provider, clientInfo(request).ip));
  });
}
