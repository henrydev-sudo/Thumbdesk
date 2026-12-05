import { FEED_VIDEOS_PER_CHANNEL, MAX_FEED_VIDEOS, parseYoutubeChannel, parseYoutubeVideoId, uuidv7, type AddFeedVideosResult, type FeedVideo } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { storage } from '../../deps.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { fetchChannelVideos } from '../../lib/youtube-channel.js';
import { fetchYoutubeThumbnail, type YoutubeThumbnail } from '../../lib/youtube-thumbnail.js';
import { saveImage } from '../files/files.service.js';
import { requireProject } from '../projects/projects.service.js';
import { countFeedVideos, findFeedVideo, findFeedVideos, insertFeedVideo, softDeleteFeedVideo, softDeleteProjectFeed, type FeedVideoRow } from './feed.queries.js';

/** Thumbnails fetched at the same time for one channel. */
const PARALLEL = 4;

export function toFeedVideo(row: FeedVideoRow): FeedVideo {
  return {
    id: row.id,
    youtubeVideoId: row.youtubeVideoId,
    title: row.title,
    channelTitle: row.channelTitle,
    thumbnailFileId: row.thumbnailFileId,
    viewCount: row.viewCount,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    sourceUrl: row.sourceUrl,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listFeedVideos(projectId: string): Promise<FeedVideo[]> {
  await requireProject(db, projectId);
  return (await findFeedVideos(db, projectId)).map(toFeedVideo);
}

type Candidate = { videoId: string; title: string | null; channelTitle: string | null; viewCount: number | null; publishedAt: Date | null };

async function mapLimited<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next;
        next += 1;
        results[i] = await work(items[i] as T);
      }
    }),
  );
  return results;
}

/**
 * Adds the video of a video link, or the latest uploads of a channel link, to the project's
 * feed simulation. Each thumbnail is fetched and stored as a file. Videos already in the
 * feed are skipped; videos whose thumbnail cannot be fetched are counted, not fatal.
 */
export async function addFeedVideos(input: { projectId: string; userId: string; url: string }): Promise<AddFeedVideosResult> {
  await requireProject(db, input.projectId);
  const videoId = parseYoutubeVideoId(input.url);
  const channel = videoId ? null : parseYoutubeChannel(input.url);
  if (!videoId && !channel) {
    throw new AppError('VALIDATION_FAILED', 'Link này không phải link video hay link kênh YouTube. Bạn dán link dạng youtube.com/watch?v=…, youtu.be/… hoặc youtube.com/@ten-kenh.');
  }
  const room = MAX_FEED_VIDEOS - (await countFeedVideos(db, input.projectId));
  if (room <= 0) throw new AppError('ZONE_FULL', `Feed giả lập có tối đa ${MAX_FEED_VIDEOS} video. Bạn gỡ bớt video rồi thêm.`);

  let channelTitle: string | null = null;
  let candidates: Candidate[];
  if (videoId) {
    candidates = [{ videoId, title: null, channelTitle: null, viewCount: null, publishedAt: null }];
  } else {
    // The network calls happen before any write.
    const feed = await fetchChannelVideos(channel as NonNullable<typeof channel>);
    channelTitle = feed.channelTitle;
    candidates = feed.videos.slice(0, FEED_VIDEOS_PER_CHANNEL).map((v) => ({ ...v, channelTitle: feed.channelTitle }));
    if (candidates.length === 0) throw new AppError('NOT_FOUND', 'Kênh này chưa có video dài nào để đưa vào feed.');
  }
  const existing = new Set((await findFeedVideos(db, input.projectId)).map((r) => r.youtubeVideoId));
  const fresh = candidates.filter((c) => !existing.has(c.videoId)).slice(0, room);
  const alreadyIn = candidates.length - candidates.filter((c) => !existing.has(c.videoId)).length;

  let lastError: unknown = null;
  const fetched = await mapLimited(fresh, PARALLEL, async (c): Promise<YoutubeThumbnail | null> => {
    try {
      // A channel feed already gives the title; a single video asks YouTube for it.
      return await fetchYoutubeThumbnail(c.videoId, { withTitle: Boolean(videoId) });
    } catch (e) {
      lastError = e;
      return null;
    }
  });
  // Nothing to show at all: say why (offline, or no such video) instead of an empty result.
  if (alreadyIn === 0 && fresh.length > 0 && fetched.every((f) => f === null)) throw lastError instanceof AppError ? lastError : new AppError('AGENT_FAILED', 'Không lấy được thumbnail từ YouTube.');

  const added = await db.transaction(async (tx) => {
    const rows: FeedVideoRow[] = [];
    for (const [i, c] of fresh.entries()) {
      const thumb = fetched[i];
      if (!thumb) continue;
      const file = await saveImage(tx, storage, thumb.data, input.userId);
      const row = await insertFeedVideo(tx, {
        id: uuidv7(),
        projectId: input.projectId,
        youtubeVideoId: c.videoId,
        title: c.title ?? thumb.title,
        channelTitle: c.channelTitle ?? thumb.channelTitle,
        thumbnailFileId: file.id,
        viewCount: c.viewCount,
        publishedAt: c.publishedAt,
        sourceUrl: input.url.trim().slice(0, 500),
        updatedBy: input.userId,
      });
      if (row) rows.push(row);
    }
    return rows;
  });
  return {
    added: added.map(toFeedVideo),
    // A video added by someone else meanwhile is skipped by the insert and counted here.
    alreadyIn: alreadyIn + fetched.filter(Boolean).length - added.length,
    failed: fetched.filter((f) => f === null).length,
    channelTitle,
  };
}

export async function removeFeedVideo(id: string, userId: string): Promise<void> {
  const row = await findFeedVideo(db, id);
  if (!row) throw notFound('Feed video');
  await requireProject(db, row.projectId);
  await softDeleteFeedVideo(db, id, userId);
}

export async function clearFeed(projectId: string, userId: string): Promise<void> {
  await requireProject(db, projectId);
  await softDeleteProjectFeed(db, projectId, userId);
}
