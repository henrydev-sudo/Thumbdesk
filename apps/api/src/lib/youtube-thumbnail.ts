import sharp from 'sharp';
import { z } from 'zod';
import { youtubeWatchUrl } from '@thumbdesk/shared';
import { AppError } from './app-error.js';

const TIMEOUT_MS = 10_000;
/** Largest first. The two 4:3 files carry black bars above and below a 16:9 picture. */
const VARIANTS = ['maxresdefault', 'hq720', 'sddefault', 'hqdefault'] as const;
const oembedSchema = z.object({ title: z.string().optional(), author_name: z.string().optional() });

type Reply = { ok: boolean; arrayBuffer(): Promise<ArrayBuffer>; json(): Promise<unknown> };
export type YoutubeFetcher = (url: string) => Promise<Reply>;

const realFetcher: YoutubeFetcher = (url) => fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
let fetcher: YoutubeFetcher = realFetcher;

/** Calls YouTube through the current fetcher, so tests can answer in its place. */
export function youtubeFetch(url: string): Promise<Reply> {
  return fetcher(url);
}

/** Tests answer in place of YouTube; null puts the real one back. */
export function setYoutubeFetcherForTests(replacement: YoutubeFetcher | null): void {
  fetcher = replacement ?? realFetcher;
}

/** Cuts the black bars off a 4:3 file so the picture is 16:9 like the thumbnail viewers see. */
async function toWidescreen(data: Buffer): Promise<Buffer> {
  const { width = 0, height = 0 } = await sharp(data).metadata();
  if (width === 0 || height === 0) throw new Error('not a picture');
  const target = Math.round((width * 9) / 16);
  if (height <= target + 2) return data;
  return sharp(data).extract({ left: 0, top: Math.round((height - target) / 2), width, height: target }).jpeg({ quality: 92 }).toBuffer();
}

export type YoutubeThumbnail = { data: Buffer; title: string | null; channelTitle: string | null };

/**
 * The public thumbnail of a YouTube video, plus its title and channel name when YouTube
 * gives them. Only the two fixed YouTube hosts are called, with an id that passed
 * parseYoutubeVideoId; no key is needed.
 */
export async function fetchYoutubeThumbnail(videoId: string, options: { withTitle?: boolean } = {}): Promise<YoutubeThumbnail> {
  let data: Buffer | null = null;
  let isReachable = false;
  for (const variant of VARIANTS) {
    try {
      const reply = await fetcher(`https://i.ytimg.com/vi/${videoId}/${variant}.jpg`);
      isReachable = true;
      if (!reply.ok) continue;
      data = await toWidescreen(Buffer.from(await reply.arrayBuffer()));
      break;
    } catch {
      // Try the next size; a network that is down fails all four and is reported below.
    }
  }
  if (!data) {
    throw new AppError(
      isReachable ? 'NOT_FOUND' : 'AGENT_FAILED',
      isReachable
        ? 'Không tìm thấy thumbnail của video này. Bạn kiểm tra lại link, hoặc tải ảnh thumbnail lên.'
        : 'Không kết nối được tới YouTube để lấy thumbnail. Bạn kiểm tra mạng rồi thử lại, hoặc tải ảnh thumbnail lên.',
    );
  }
  let title: string | null = null;
  let channelTitle: string | null = null;
  if (options.withTitle === false) return { data, title, channelTitle };
  try {
    const reply = await fetcher(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(youtubeWatchUrl(videoId))}`);
    if (reply.ok) {
      const parsed = oembedSchema.safeParse(await reply.json());
      if (parsed.success) {
        title = parsed.data.title?.trim().slice(0, 200) || null;
        channelTitle = parsed.data.author_name?.trim().slice(0, 120) || null;
      }
    }
  } catch {
    // The picture is what matters; the title and channel are shown when known.
  }
  return { data, title, channelTitle };
}
