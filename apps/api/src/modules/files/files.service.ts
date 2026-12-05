import sharp from 'sharp';
import { uuidv7 } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import { AppError, notFound } from '../../lib/app-error.js';
import type { Storage } from '../../lib/storage.js';
import { findFile, insertFile, type FileRow } from './files.queries.js';

const IMAGE_FORMATS: Record<string, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Reads the real format from the bytes, not from the file name or header. */
export async function sniffImage(data: Buffer): Promise<{ mimeType: string; width: number; height: number } | null> {
  try {
    const meta = await sharp(data).metadata();
    const mimeType = meta.format ? IMAGE_FORMATS[meta.format] : undefined;
    if (!mimeType || !meta.width || !meta.height) return null;
    return { mimeType, width: meta.width, height: meta.height };
  } catch {
    return null;
  }
}

/** Stores bytes once (content-addressed) and returns the files row. Never overwrites. */
export async function saveFile(
  db: DbOrTx,
  storage: Storage,
  data: Buffer,
  mimeType: string,
  updatedBy: string,
  size?: { width: number; height: number },
): Promise<FileRow> {
  const { key } = await storage.put(data);
  return insertFile(db, {
    id: uuidv7(),
    storageKey: key,
    mimeType,
    byteSize: data.byteLength,
    sha256: key,
    width: size?.width ?? null,
    height: size?.height ?? null,
    updatedBy,
  });
}

export async function saveImage(db: DbOrTx, storage: Storage, data: Buffer, updatedBy: string): Promise<FileRow> {
  const sniffed = await sniffImage(data);
  if (!sniffed) throw new AppError('UNSUPPORTED_FILE', 'Chỉ nhận ảnh JPG, PNG hoặc WebP');
  return saveFile(db, storage, data, sniffed.mimeType, updatedBy, sniffed);
}

export async function readFileBytes(db: DbOrTx, storage: Storage, fileId: string): Promise<{ row: FileRow; data: Buffer }> {
  const row = await findFile(db, fileId);
  if (!row) throw notFound('File');
  return { row, data: await storage.get(row.storageKey) };
}
