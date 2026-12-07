import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { usageQuerySchema } from '@thumbdesk/shared';
import { ok, parse } from '../../lib/http.js';
import { organizationUsages, projectCredits, usageCsv, usageReport } from './usage.service.js';

const idParams = z.object({ id: z.string().uuid() });

/** The Usage page, its CSV, the Export cost line and the admin's cost against revenue (docs/09 section 4.5). */
export async function usageRoutes(app: FastifyInstance): Promise<void> {
  app.get('/usage', async (request) => ok(await usageReport(parse(usageQuerySchema, request.query))));

  app.get('/usage.csv', async (request, reply) => {
    const csv = await usageCsv(parse(usageQuerySchema, request.query));
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${csv.fileName}"`).send(csv.body);
  });

  app.get('/projects/:id/credits', async (request) => {
    const { id } = parse(idParams, request.params);
    return ok(await projectCredits(id));
  });

  app.get('/admin/usage', async (request) => ok(await organizationUsages(parse(usageQuerySchema, request.query))));
}
