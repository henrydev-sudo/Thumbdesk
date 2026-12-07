import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createMemberRequestSchema, resetPasswordRequestSchema, setAllowanceRequestSchema, updateMemberRequestSchema } from '@thumbdesk/shared';
import { clientInfo, ok, parse } from '../../lib/http.js';
import { addMember, listTeam, resetMemberPassword, setMemberAllowance, setMemberDisabled } from './team.service.js';

const idParams = z.object({ id: z.string().uuid() });

/** The owner's Team page (docs/09 section 6). Members and the platform admin get 403. */
export async function teamRoutes(app: FastifyInstance): Promise<void> {
  app.get('/team', async () => ok(await listTeam()));

  app.post('/team/members', async (request, reply) => {
    const body = parse(createMemberRequestSchema, request.body);
    return reply.status(201).send(ok(await addMember(body, clientInfo(request))));
  });

  app.patch('/team/members/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(updateMemberRequestSchema, request.body);
    return ok(await setMemberDisabled(id, body.isDisabled, clientInfo(request)));
  });

  app.post('/team/members/:id/reset-password', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(resetPasswordRequestSchema, request.body ?? {});
    return ok(await resetMemberPassword(id, body.resetTotp, clientInfo(request)));
  });

  app.put('/team/members/:id/allowance', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(setAllowanceRequestSchema, request.body);
    return ok(await setMemberAllowance(id, body));
  });
}
