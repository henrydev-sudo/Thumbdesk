import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { storage } from '../../deps.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { ok, parse } from '../../lib/http.js';
import { findFile } from './files.queries.js';
import { saveFile, saveImage, sniffImage } from './files.service.js';

const PSD_MIME = 'image/vnd.adobe.photoshop';
const MAX_ARTEFACT_BYTES = 200 * 1024 * 1024;

export async function filesRoutes(app: FastifyInstance): Promise<void> {
  /** Uploads an export artefact made in the browser (composite PNG, PSD) or an idea reference image. */
  app.post('/files', { bodyLimit: MAX_ARTEFACT_BYTES }, async (request) => {
    const { kind } = parse(z.object({ kind: z.enum(['image', 'png', 'psd']) }), request.query);
    const body = request.body;
    if (!Buffer.isBuffer(body) || body.byteLength === 0) throw new AppError('VALIDATION_FAILED', 'Empty upload');
    if (kind === 'psd') {
      if (body.subarray(0, 4).toString('latin1') !== '8BPS') throw new AppError('UNSUPPORTED_FILE', 'Not a PSD file');
      const row = await saveFile(db, storage, body, PSD_MIME, request.userId);
      return ok({ id: row.id, sha256: row.sha256, byteSize: row.byteSize });
    }
    if (kind === 'png') {
      const sniffed = await sniffImage(body);
      if (sniffed?.mimeType !== 'image/png') throw new AppError('UNSUPPORTED_FILE', 'Expected a PNG image');
    }
    const row = await saveImage(db, storage, body, request.userId);
    return ok({ id: row.id, sha256: row.sha256, byteSize: row.byteSize });
  });

  app.get('/files/:id', async (request, reply) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params);
    const row = await findFile(db, id);
    if (!row) throw notFound('File');
    return reply
      .header('content-type', row.mimeType)
      .header('content-length', row.byteSize)
      .header('cache-control', 'private, max-age=31536000, immutable')
      .header('etag', `"${row.sha256}"`)
      .send(storage.stream(row.storageKey));
  });
}
