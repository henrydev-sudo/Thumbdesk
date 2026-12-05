import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { chatRequestSchema, decisionRequestSchema, runAgentRequestSchema, runTeamRequestSchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { chat, decideRun, decideTeamRun, getAgentRun, getAgentState, getTeamRun, startAgentRun, startTeamRun, stopAgents } from './agents.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function agentsRoutes(app: FastifyInstance): Promise<void> {
  app.post('/projects/:id/agent-runs', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(runAgentRequestSchema, request.body);
    const run = await startAgentRun({ projectId: id, agentId: body.agentId, optionId: body.optionId, input: body.input, userId: request.userId });
    return reply.status(202).send(ok(run));
  });

  app.post('/projects/:id/team-runs', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(runTeamRequestSchema, request.body);
    const team = await startTeamRun({ projectId: id, team: body.team, optionId: body.optionId, userId: request.userId });
    return reply.status(202).send(ok(team));
  });

  app.get('/projects/:id/agent-state', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getAgentState(id));
  });

  app.post('/projects/:id/agent-runs/stop', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await stopAgents(id, request.userId));
  });

  app.get('/agent-runs/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getAgentRun(id));
  });

  app.post('/agent-runs/:id/decision', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(decisionRequestSchema, request.body);
    return ok(await decideRun(id, body.decision, request.userId));
  });

  app.get('/team-runs/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await getTeamRun(id));
  });

  app.post('/team-runs/:id/decision', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(decisionRequestSchema, request.body);
    return ok(await decideTeamRun(id, body.decision, request.userId));
  });

  app.post('/projects/:id/chat', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    const body = parse(chatRequestSchema, request.body);
    const run = await chat({ projectId: id, optionId: body.optionId, message: body.message, layerId: body.layerId, userId: request.userId });
    return reply.status(202).send(ok(run));
  });
}
