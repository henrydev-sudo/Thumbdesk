import {
  CHANNEL_ASSET_KIND_LABELS,
  CHANNEL_ASSET_ZONE,
  LAYER_KIND_LABELS as ZONE_LABEL,
  MAX_CHANNEL_ASSETS,
  uuidv7,
  type ChannelAsset,
  type ChannelAssetKind,
  type LayerKind,
  type SourceImage,
  type UpdateChannelAssetRequest,
} from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { storage } from '../../deps.js';
import { env } from '../../env.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { findFile } from '../files/files.queries.js';
import { saveImage } from '../files/files.service.js';
import { appendEvent } from '../history/history.service.js';
import { lockProject } from '../history/history.queries.js';
import { findChannel } from '../projects/projects.queries.js';
import { listSourceImages, requireProject } from '../projects/projects.service.js';
import { countZoneImages, insertSourceImage } from '../resources/resources.queries.js';
import {
  countChannelAssets,
  findChannelAsset,
  findChannelAssetsWithFiles,
  findProjectSourceImageByFile,
  insertChannelAsset,
  softDeleteChannelAsset,
  updateChannelAssetRow,
  type ChannelAssetRow,
} from './channel-assets.queries.js';

function toDto(asset: ChannelAssetRow, file: { sha256: string; width: number | null; height: number | null }): ChannelAsset {
  return {
    id: asset.id,
    channelId: asset.channelId,
    kind: asset.kind,
    name: asset.name,
    fileId: asset.fileId,
    originalFileName: asset.originalFileName,
    sha256: file.sha256,
    width: file.width ?? 0,
    height: file.height ?? 0,
    cutoutFileId: asset.cutoutFileId,
    maskFileId: asset.maskFileId,
    cutoutMethod: asset.cutoutMethod,
    createdAt: asset.createdAt.toISOString(),
  };
}

async function requireChannel(dbx: DbOrTx, channelId: string) {
  const channel = await findChannel(dbx, channelId);
  if (!channel) throw notFound('Channel');
  return channel;
}

async function requireAsset(dbx: DbOrTx, assetId: string): Promise<ChannelAssetRow> {
  const asset = await findChannelAsset(dbx, assetId);
  if (!asset) throw notFound('Channel asset');
  return asset;
}

export async function listChannelAssets(dbx: DbOrTx, channelId: string): Promise<ChannelAsset[]> {
  await requireChannel(dbx, channelId);
  const rows = await findChannelAssetsWithFiles(dbx, channelId);
  return rows.map(({ asset, file }) => toDto(asset, file));
}

/** Stores an asset as an original: once, with its sha256, never overwritten (trust rule 1). */
export async function addChannelAsset(input: { channelId: string; userId: string; kind: ChannelAssetKind; name: string; fileName: string; data: Buffer }): Promise<ChannelAsset> {
  if (input.data.byteLength > env.MAX_IMAGE_BYTES) {
    throw new AppError('FILE_TOO_LARGE', `Ảnh quá lớn. Tối đa ${Math.round(env.MAX_IMAGE_BYTES / 1024 / 1024)} MB mỗi ảnh`);
  }
  await requireChannel(db, input.channelId);
  if ((await countChannelAssets(db, input.channelId)) >= MAX_CHANNEL_ASSETS) {
    throw new AppError('ZONE_FULL', `Kênh đã có ${MAX_CHANNEL_ASSETS} tài sản. Bạn gỡ bớt tài sản cũ rồi thêm.`);
  }
  const id = await db.transaction(async (tx) => {
    const file = await saveImage(tx, storage, input.data, input.userId);
    const row = await insertChannelAsset(tx, {
      id: uuidv7(),
      channelId: input.channelId,
      kind: input.kind,
      name: input.name,
      fileId: file.id,
      originalFileName: input.fileName,
      updatedBy: input.userId,
    });
    return row.id;
  });
  const created = (await listChannelAssets(db, input.channelId)).find((a) => a.id === id);
  if (!created) throw notFound('Channel asset');
  return created;
}

/** Renames an asset or changes its kind. The stored file stays as it is. */
export async function updateChannelAsset(assetId: string, userId: string, changes: UpdateChannelAssetRequest): Promise<ChannelAsset> {
  const asset = await requireAsset(db, assetId);
  if (changes.name !== undefined || changes.kind !== undefined) await updateChannelAssetRow(db, assetId, { ...changes, updatedBy: userId });
  const updated = (await listChannelAssets(db, asset.channelId)).find((a) => a.id === assetId);
  if (!updated) throw notFound('Channel asset');
  return updated;
}

/** Soft delete: the asset leaves the shelf; its file and the projects that use it keep it. */
export async function removeChannelAsset(assetId: string, userId: string): Promise<void> {
  await requireAsset(db, assetId);
  await softDeleteChannelAsset(db, assetId, userId);
}

/**
 * Places a channel asset in a project: a source image that points at the asset's stored file
 * (same file id, same sha256, no new bytes) and reuses the cut-out the asset already has. The
 * history notes it came from the channel's assets. A project that already has the file gets
 * that source image back instead of a second one.
 */
export async function attachChannelAsset(input: { projectId: string; userId: string; assetId: string; layerKind?: LayerKind }): Promise<SourceImage> {
  await requireProject(db, input.projectId);
  const asset = await requireAsset(db, input.assetId);
  const file = await findFile(db, asset.fileId);
  if (!file) throw notFound('File');
  const layerKind = input.layerKind ?? CHANNEL_ASSET_ZONE[asset.kind];
  const id = await db.transaction(async (tx) => {
    await lockProject(tx, input.projectId);
    const existing = await findProjectSourceImageByFile(tx, input.projectId, asset.fileId);
    if (existing) return existing.id;
    if ((await countZoneImages(tx, input.projectId, layerKind)) >= env.MAX_IMAGES_PER_ZONE) {
      throw new AppError('ZONE_FULL', `Vùng ${ZONE_LABEL[layerKind]} đã đủ ${env.MAX_IMAGES_PER_ZONE} ảnh`);
    }
    const row = await insertSourceImage(tx, {
      id: uuidv7(),
      projectId: input.projectId,
      fileId: asset.fileId,
      layerKind,
      originalFileName: asset.originalFileName,
      cutoutFileId: asset.cutoutFileId,
      maskFileId: asset.maskFileId,
      cutoutMethod: asset.cutoutMethod,
      originNote: `from channel assets: ${asset.name}`.slice(0, 200),
      channelAssetId: asset.id,
      updatedBy: input.userId,
    });
    await appendEvent(tx, {
      projectId: input.projectId,
      actorType: 'user',
      actorUserId: input.userId,
      action: 'source_image_added',
      summary: `Added photo ${asset.originalFileName} (${ZONE_LABEL[layerKind]}) from channel assets: "${asset.name}" (${CHANNEL_ASSET_KIND_LABELS[asset.kind]}), the same stored file · sha256 ${file.sha256.slice(0, 12)}`.slice(0, 400),
    });
    return row.id;
  });
  const attached = (await listSourceImages(db, input.projectId)).find((s) => s.id === id);
  if (!attached) throw notFound('Source image');
  return attached;
}

/**
 * The channel's assets in words, for the agents' prompts (names and kinds, never the pictures).
 * Assets already in the project carry their photo id, so an agent can place them; the others
 * the user adds with "From this channel".
 */
export async function describeChannelAssets(dbx: DbOrTx, channelId: string, sourceImages: readonly Pick<SourceImage, 'id' | 'channelAssetId' | 'fileId'>[]): Promise<string> {
  const assets = await findChannelAssetsWithFiles(dbx, channelId);
  if (assets.length === 0) return '';
  const lines = assets.map(({ asset }) => {
    const inProject = sourceImages.find((s) => s.channelAssetId === asset.id || s.fileId === asset.fileId);
    return `- "${asset.name}" (${CHANNEL_ASSET_KIND_LABELS[asset.kind].toLowerCase()})${inProject ? `, in this project as photoId ${inProject.id}` : ', not in this project yet'}`;
  });
  return `Channel assets the user keeps for every thumbnail of this channel (logos, the host, recurring props). Use them the way this channel usually does, for example the logo in its usual corner; you only propose, the user decides. Assets not in this project yet cannot be placed: say so in your note if one is needed.\n${lines.join('\n')}`;
}
