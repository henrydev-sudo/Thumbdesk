import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ACTIVE_AGENT_IDS, saveAgentSettingsRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { getAgentActivity, listAgents, saveAgentSettings } from './agent-settings.service.js';

const agentParams = z.object({ agentId: z.enum(ACTIVE_AGENT_IDS) });

/** The Agents page: how each agent runs, what it has done, and its training. */
export async function agentSettingsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/agents', async () => ok(await listAgents()));

  app.get('/agents/:agentId/activity', async (request) => {
    const { agentId } = parse(agentParams, request.params);
    return ok(await getAgentActivity(agentId));
  });

  app.put('/agents/:agentId/settings', async (request) => {
    const { agentId } = parse(agentParams, request.params);
    const body = parse(saveAgentSettingsRequestSchema, request.body);
    return ok(await saveAgentSettings(agentId, request.userId, body));
  });
}
