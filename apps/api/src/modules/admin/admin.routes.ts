import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createOrganizationRequestSchema, resetPasswordRequestSchema, updateOrganizationRequestSchema } from '@thumbdesk/shared';
import { clientInfo, ok, parse } from '../../lib/http.js';
import { changeOrganization, createOrganization, listOrganizations, resetOwnerPassword } from './admin.service.js';

const idParams = z.object({ id: z.string().uuid() });

/** The platform admin's page (docs/09 section 6). Everyone else gets 403. */
export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.get('/admin/organizations', async () => ok(await listOrganizations()));

  app.post('/admin/organizations', async (request, reply) => {
    const body = parse(createOrganizationRequestSchema, request.body);
    return reply.status(201).send(ok(await createOrganization(body, clientInfo(request))));
  });

  app.patch('/admin/organizations/:id', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(updateOrganizationRequestSchema, request.body);
    return ok(await changeOrganization(id, body, clientInfo(request)));
  });

  app.post('/admin/organizations/:id/reset-owner-password', async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(resetPasswordRequestSchema, request.body ?? {});
    return ok(await resetOwnerPassword(id, body.resetTotp, clientInfo(request)));
  });
}
