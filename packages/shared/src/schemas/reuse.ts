import { z } from 'zod';
import { LAYER_KINDS, type LayerKind } from '../constants.js';

/**
 * Reusing earlier work (docs/12 #2, #4, #5, #6): the channel's asset shelf, starting a new
 * thumbnail from an earlier design, pasting layers from another option or project, and frames
 * taken from a video file in the browser.
 */

/** What a channel asset is. Each kind goes into one zone of a project's source images. */
export const CHANNEL_ASSET_KINDS = ['logo', 'person', 'prop', 'graphic'] as const;
export type ChannelAssetKind = (typeof CHANNEL_ASSET_KINDS)[number];

export const CHANNEL_ASSET_KIND_LABELS: Record<ChannelAssetKind, string> = { logo: 'Logo', person: 'Person', prop: 'Prop', graphic: 'Graphic' };

/** The zone an asset is attached to: a person is cut out like a character, a logo is kept whole. */
export const CHANNEL_ASSET_ZONE: Record<ChannelAssetKind, LayerKind> = { logo: 'graphic', person: 'character', prop: 'prop', graphic: 'graphic' };

/** Most assets one channel keeps; the user removes old ones to add more. */
export const MAX_CHANNEL_ASSETS = 40;

const id = z.string().uuid();
const isoDate = z.string();

export const channelAssetSchema = z.object({
  id: z.string(),
  channelId: z.string(),
  kind: z.enum(CHANNEL_ASSET_KINDS),
  name: z.string(),
  fileId: z.string(),
  originalFileName: z.string(),
  sha256: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  cutoutFileId: z.string().nullable(),
  maskFileId: z.string().nullable(),
  cutoutMethod: z.enum(['simulated', 'model', 'user']).nullable(),
  createdAt: isoDate,
});
export type ChannelAsset = z.infer<typeof channelAssetSchema>;

export const channelAssetNameSchema = z.string().trim().min(1).max(80);

/** The query of the upload route; the body is the raw image bytes, as for source images. */
export const createChannelAssetQuerySchema = z.object({
  kind: z.enum(CHANNEL_ASSET_KINDS),
  name: channelAssetNameSchema,
  fileName: z.string().trim().min(1).max(200),
});

export const updateChannelAssetRequestSchema = z.object({ name: channelAssetNameSchema.optional(), kind: z.enum(CHANNEL_ASSET_KINDS).optional() }).strict();
export type UpdateChannelAssetRequest = z.infer<typeof updateChannelAssetRequestSchema>;

/** Places a channel asset in the project as a source image that points at the asset's stored file. */
export const attachChannelAssetRequestSchema = z.object({ assetId: id, layerKind: z.enum(LAYER_KINDS).optional() }).strict();
export type AttachChannelAssetRequest = z.infer<typeof attachChannelAssetRequestSchema>;

/** Which design of a project a new thumbnail would start from. Null: the project has no design yet. */
export const copySourceSchema = z.object({ optionId: z.string(), optionLabel: z.string(), isApproved: z.boolean() });
export type CopySource = z.infer<typeof copySourceSchema>;

/**
 * Pastes layers of one option into another (the same option, another option of the project, or
 * an option of another project of the same organisation). The server reads the layers from the
 * stored source design, so their provenance is never taken from the browser.
 */
export const pasteLayersRequestSchema = z
  .object({
    baseVersion: z.number().int().min(1),
    fromOptionId: id,
    layerIds: z.array(z.string().min(1)).min(1).max(100),
  })
  .strict();
export type PasteLayersRequest = z.infer<typeof pasteLayersRequestSchema>;

/** A frame the browser took from a video file: the note recorded with the upload. */
export const VIDEO_FRAME_NOTE_MAX = 200;

/** "01:23.4": minutes, seconds and tenths, the way the frame picker shows the time. */
export function formatFrameTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const tenths = Math.floor(safe * 10 + 1e-6);
  const minutes = Math.floor(tenths / 600);
  const rest = (tenths % 600) / 10;
  return `${String(minutes).padStart(2, '0')}:${rest.toFixed(1).padStart(4, '0')}`;
}

/** The note kept with a frame: "frame 01:23.4 of interview.mp4". */
export function videoFrameNote(seconds: number, videoFileName: string): string {
  return `frame ${formatFrameTime(seconds)} of ${videoFileName}`.slice(0, VIDEO_FRAME_NOTE_MAX);
}
