import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MAX_FONT_BYTES } from '@thumbdesk/shared';
import { AppError } from '../../lib/app-error.js';
import { ok, parse } from '../../lib/http.js';
import { listOrgFonts, removeOrgFont, uploadOrgFont } from './org-fonts.service.js';

const idParams = z.object({ id: z.string().uuid() });

export async function orgFontsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/org-fonts', async () => ok(await listOrgFonts()));

  /** The font file as the raw body (application/octet-stream). Read and checked from its bytes, not its name. */
  app.post('/org-fonts', { bodyLimit: MAX_FONT_BYTES }, async (request) => {
    const body = request.body;
    if (!Buffer.isBuffer(body)) throw new AppError('UNSUPPORTED_FILE', 'Bạn gửi tệp font (TTF hoặc OTF).');
    return ok(await uploadOrgFont(body, request.userId));
  });

  app.delete('/org-fonts/:id', async (request, reply) => {
    const { id } = parse(idParams, request.params);
    await removeOrgFont(id, request.userId);
    return reply.status(204).send();
  });
}
