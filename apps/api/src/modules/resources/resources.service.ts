import { ideaReferenceLabel, LAYER_KIND_LABELS as ZONE_LABEL, parseYoutubeVideoId, uuidv7, youtubeWatchUrl, type IdeaReference, type LayerKind, type SourceImage } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { storage } from '../../deps.js';
import { env } from '../../env.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { fetchLinkImage } from '../../lib/link-image.js';
import { fetchYoutubeThumbnail } from '../../lib/youtube-thumbnail.js';
import { findFile } from '../files/files.queries.js';
import { saveImage } from '../files/files.service.js';
import { appendEvent } from '../history/history.service.js';
import { lockProject } from '../history/history.queries.js';
import { listSourceImages, requireProject, toIdeaReference } from '../projects/projects.service.js';
import {
  countIdeaReferences,
  countZoneImages,
  findIdeaReference,
  findIdeaReferenceByVideo,
  softDeleteIdeaBenchmarks,
  findSourceImage,
  insertIdeaReference,
  insertSourceImage,
  softDeleteIdeaReference,
  softDeleteSourceImage,
  updateSourceImageKind,
} from './resources.queries.js';

const MAX_IDEA_REFERENCES = 12;

/** Stores an original exactly as uploaded, with its sha256 and upload time (trust rule 1). */
export async function addSourceImage(input: {
  projectId: string;
  userId: string;
  layerKind: LayerKind;
  fileName: string;
  data: Buffer;
  /** The link the picture was downloaded from, kept in the history. */
  sourceUrl?: string;
  /** Where the picture came from, kept on the record and in the history (a frame of a video file). */
  originNote?: string;
}): Promise<SourceImage> {
  if (input.data.byteLength > env.MAX_IMAGE_BYTES) {
    throw new AppError('FILE_TOO_LARGE', `Ảnh quá lớn. Tối đa ${Math.round(env.MAX_IMAGE_BYTES / 1024 / 1024)} MB mỗi ảnh`);
  }
  await requireProject(db, input.projectId);
  const id = await db.transaction(async (tx) => {
    // Lock first, so uploads at the same moment count the zone one after another.
    await lockProject(tx, input.projectId);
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
      originNote: input.originNote ?? null,
      updatedBy: input.userId,
    });
    await appendEvent(tx, {
      projectId: input.projectId,
      actorType: 'user',
      actorUserId: input.userId,
      action: 'source_image_added',
      summary: `Added photo ${input.fileName} (${ZONE_LABEL[input.layerKind]})${input.sourceUrl ? ` from ${input.sourceUrl.slice(0, 300)}` : ''}${input.originNote ? `, ${input.originNote}` : ''} · sha256 ${file.sha256.slice(0, 12)}`,
    });
    return row.id;
  });
  const all = await listSourceImages(db, input.projectId);
  const created = all.find((s) => s.id === id);
  if (!created) throw notFound('Source image');
  return created;
}

/**
 * Downloads a picture from a public https link and keeps it as an original, exactly like an
 * upload: stored once with its sha256, never overwritten. The zone is checked before the
 * download so a full zone costs no traffic; the link is written into the history.
 */
export async function addSourceImageFromLink(input: { projectId: string; userId: string; layerKind: LayerKind; url: string }): Promise<SourceImage> {
  await requireProject(db, input.projectId);
  if ((await countZoneImages(db, input.projectId, input.layerKind)) >= env.MAX_IMAGES_PER_ZONE) {
    throw new AppError('ZONE_FULL', `Vùng ${ZONE_LABEL[input.layerKind]} đã đủ ${env.MAX_IMAGES_PER_ZONE} ảnh`);
  }
  const image = await fetchLinkImage(input.url, env.MAX_IMAGE_BYTES);
  return addSourceImage({ projectId: input.projectId, userId: input.userId, layerKind: input.layerKind, fileName: image.fileName, data: image.data, sourceUrl: image.url });
}

/**
 * Moves a picture to another zone, for one dropped in the wrong place. Only the label
 * changes: the stored original, its sha256 and any cut-out made of it stay as they are.
 */
export async function moveSourceImage(sourceImageId: string, userId: string, layerKind: LayerKind): Promise<SourceImage> {
  const row = await findSourceImage(db, sourceImageId);
  if (!row) throw notFound('Source image');
  if (row.layerKind !== layerKind) {
    await db.transaction(async (tx) => {
      await lockProject(tx, row.projectId);
      if ((await countZoneImages(tx, row.projectId, layerKind)) >= env.MAX_IMAGES_PER_ZONE) {
        throw new AppError('ZONE_FULL', `Vùng ${ZONE_LABEL[layerKind]} đã đủ ${env.MAX_IMAGES_PER_ZONE} ảnh`);
      }
      await updateSourceImageKind(tx, sourceImageId, layerKind, userId);
      await appendEvent(tx, {
        projectId: row.projectId,
        actorType: 'user',
        actorUserId: userId,
        action: 'source_image_moved',
        summary: `Moved photo ${row.originalFileName} from ${ZONE_LABEL[row.layerKind]} to ${ZONE_LABEL[layerKind]}`,
      });
    });
  }
  const moved = (await listSourceImages(db, row.projectId)).find((s) => s.id === sourceImageId);
  if (!moved) throw notFound('Source image');
  return moved;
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

/**
 * Adds a thumbnail to learn from: an uploaded picture, or a YouTube link whose public
 * thumbnail the server fetches. The picture is stored as a file like any other (sha256,
 * never overwritten). The note is the user's own and may be empty.
 */
export async function addIdeaReference(input: { projectId: string; userId: string; fileId?: string; url?: string; learnNote: string }): Promise<IdeaReference> {
  await requireProject(db, input.projectId);
  if ((await countIdeaReferences(db, input.projectId)) >= MAX_IDEA_REFERENCES) {
    throw new AppError('ZONE_FULL', `Mỗi thumbnail có tối đa ${MAX_IDEA_REFERENCES} mẫu ý tưởng. Bạn gỡ bớt mẫu cũ rồi thêm.`);
  }
  let video: { id: string; data: Buffer; title: string | null; channelTitle: string | null } | null = null;
  if (input.url !== undefined) {
    const videoId = parseYoutubeVideoId(input.url);
    if (!videoId) throw new AppError('VALIDATION_FAILED', 'Link này không phải link video YouTube. Bạn dán link dạng youtube.com/watch?v=… hoặc youtu.be/…');
    if (await findIdeaReferenceByVideo(db, input.projectId, videoId)) throw new AppError('CONFLICT', 'Video này đã có trong danh sách mẫu.');
    // The network call happens before the transaction opens.
    video = { id: videoId, ...(await fetchYoutubeThumbnail(videoId)) };
  } else {
    const file = input.fileId ? await findFile(db, input.fileId) : undefined;
    if (!file) throw notFound('File');
  }
  const row = await db.transaction(async (tx) => {
    const fileId = video ? (await saveImage(tx, storage, video.data, input.userId)).id : (input.fileId as string);
    const inserted = await insertIdeaReference(tx, {
      id: uuidv7(),
      projectId: input.projectId,
      fileId,
      learnNote: input.learnNote,
      youtubeVideoId: video?.id ?? null,
      title: video?.title ?? null,
      channelTitle: video?.channelTitle ?? null,
      updatedBy: input.userId,
    });
    const from = video ? ` from YouTube (${youtubeWatchUrl(video.id)}${video.channelTitle ? `, channel ${video.channelTitle}` : ''})` : ' (uploaded picture)';
    await appendEvent(tx, {
      projectId: input.projectId,
      actorType: 'user',
      actorUserId: input.userId,
      action: 'idea_reference_added',
      summary: `Added an idea reference${from}: ${ideaReferenceLabel(inserted)}`.slice(0, 400),
    });
    return inserted;
  });
  return toIdeaReference(row);
}

/** Takes the reference off the project, so agents no longer read its note. The stored picture stays (soft delete). */
export async function removeIdeaReference(ideaReferenceId: string, userId: string): Promise<void> {
  const row = await findIdeaReference(db, ideaReferenceId);
  if (!row) throw notFound('Idea reference');
  await requireProject(db, row.projectId);
  await db.transaction(async (tx) => {
    await softDeleteIdeaReference(tx, ideaReferenceId, userId);
    // Its scores leave the comparison with it.
    await softDeleteIdeaBenchmarks(tx, ideaReferenceId);
    await appendEvent(tx, {
      projectId: row.projectId,
      actorType: 'user',
      actorUserId: userId,
      action: 'idea_reference_removed',
      summary: `Removed an idea reference: ${ideaReferenceLabel(row)} (picture kept)`,
    });
  });
}
