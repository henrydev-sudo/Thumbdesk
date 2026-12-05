import { uuidv7, type IdeaReference, type LayerKind, type SourceImage } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { storage } from '../../deps.js';
import { env } from '../../env.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { findFile } from '../files/files.queries.js';
import { saveImage } from '../files/files.service.js';
import { appendEvent } from '../history/history.service.js';
import { listSourceImages, requireProject } from '../projects/projects.service.js';
import {
  countZoneImages,
  findIdeaReference,
  findSourceImage,
  insertIdeaReference,
  insertSourceImage,
  softDeleteIdeaReference,
  softDeleteSourceImage,
} from './resources.queries.js';

const ZONE_LABEL: Record<LayerKind, string> = { character: 'Character', background: 'Background', prop: 'Props' };

/** Stores an original exactly as uploaded, with its sha256 and upload time (trust rule 1). */
export async function addSourceImage(input: {
  projectId: string;
  userId: string;
  layerKind: LayerKind;
  fileName: string;
  data: Buffer;
}): Promise<SourceImage> {
  if (input.data.byteLength > env.MAX_IMAGE_BYTES) {
    throw new AppError('FILE_TOO_LARGE', `Ảnh quá lớn. Tối đa ${Math.round(env.MAX_IMAGE_BYTES / 1024 / 1024)} MB mỗi ảnh`);
  }
  await requireProject(db, input.projectId);
  const id = await db.transaction(async (tx) => {
    const n = await countZoneImages(tx, input.projectId, input.layerKind);
    if (n >= env.MAX_IMAGES_PER_ZONE) {
      throw new AppError('ZONE_FULL', `Vùng ${ZONE_LABEL[input.layerKind]} đã đủ ${env.MAX_IMAGES_PER_ZONE} ảnh`);
    }
    const file = await saveImage(tx, storage, input.data, input.userId);
    const row = await insertSourceImage(tx, {
      id: uuidv7(),
      projectId: input.projectId,
      fileId: file.id,
      layerKind: input.layerKind,
      originalFileName: input.fileName,
      updatedBy: input.userId,
    });
    await appendEvent(tx, {
      projectId: input.projectId,
      actorType: 'user',
      actorUserId: input.userId,
      action: 'source_image_added',
      summary: `Added photo ${input.fileName} (${ZONE_LABEL[input.layerKind]}) · sha256 ${file.sha256.slice(0, 12)}`,
    });
    return row.id;
  });
  const all = await listSourceImages(db, input.projectId);
  const created = all.find((s) => s.id === id);
  if (!created) throw notFound('Source image');
  return created;
}

/** Removes the image from the project. The stored original stays (soft delete). */
export async function removeSourceImage(sourceImageId: string, userId: string): Promise<void> {
  const row = await findSourceImage(db, sourceImageId);
  if (!row) throw notFound('Source image');
  await db.transaction(async (tx) => {
    await softDeleteSourceImage(tx, sourceImageId, userId);
    await appendEvent(tx, {
      projectId: row.projectId,
      actorType: 'user',
      actorUserId: userId,
      action: 'source_image_removed',
      summary: `Removed photo ${row.originalFileName} from the project (original kept)`,
    });
  });
}

export async function addIdeaReference(input: { projectId: string; userId: string; fileId: string; learnNote: string }): Promise<IdeaReference> {
  await requireProject(db, input.projectId);
  const file = await findFile(db, input.fileId);
  if (!file) throw notFound('File');
  const row = await db.transaction(async (tx) => {
    const inserted = await insertIdeaReference(tx, {
      id: uuidv7(),
      projectId: input.projectId,
      fileId: input.fileId,
      learnNote: input.learnNote,
      updatedBy: input.userId,
    });
    await appendEvent(tx, {
      projectId: input.projectId,
      actorType: 'user',
      actorUserId: input.userId,
      action: 'idea_reference_added',
      summary: `Added an idea reference: ${input.learnNote}`,
    });
    return inserted;
  });
  return { id: row.id, fileId: row.fileId, learnNote: row.learnNote, createdAt: row.createdAt.toISOString() };
}

/** Takes the reference off the project, so agents no longer read its note. The stored picture stays (soft delete). */
export async function removeIdeaReference(ideaReferenceId: string, userId: string): Promise<void> {
  const row = await findIdeaReference(db, ideaReferenceId);
  if (!row) throw notFound('Idea reference');
  await requireProject(db, row.projectId);
  await db.transaction(async (tx) => {
    await softDeleteIdeaReference(tx, ideaReferenceId, userId);
    await appendEvent(tx, {
      projectId: row.projectId,
      actorType: 'user',
      actorUserId: userId,
      action: 'idea_reference_removed',
      summary: `Removed an idea reference: ${row.learnNote} (picture kept)`,
    });
  });
}
