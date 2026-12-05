import { isYoutubeChannelId, youtubeChannelPageUrl, type YoutubeChannelRef } from '@thumbdesk/shared';
import { AppError } from './app-error.js';
import { youtubeFetch } from './youtube-thumbnail.js';

export type ChannelVideo = { videoId: string; title: string | null; viewCount: number | null; publishedAt: Date | null };
export type ChannelFeed = { channelTitle: string | null; videos: ChannelVideo[] };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#x') || name.startsWith('#X')) return String.fromCodePoint(parseInt(name.slice(2), 16));
    if (name.startsWith('#')) return String.fromCodePoint(parseInt(name.slice(1), 10));
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

function tag(xml: string, name: string): string | null {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml);
  return match?.[1] !== undefined ? decodeXml(match[1].trim()) : null;
}

/**
 * The uploads in a channel's public feed (youtube.com/feeds/videos.xml), newest first.
 * Shorts are left out: they are shown in their own shelf, not as 16:9 thumbnails.
 */
export function parseChannelFeed(xml: string): ChannelFeed {
  const head = xml.split('<entry>')[0] ?? '';
  const channelTitle = tag(head, 'title');
  const videos: ChannelVideo[] = [];
  for (const entry of xml.split('<entry>').slice(1)) {
    const videoId = tag(entry, 'yt:videoId');
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) continue;
    if (/<link[^>]+href="https:\/\/www\.youtube\.com\/shorts\//.test(entry)) continue;
    const views = /<media:statistics[^>]*views="(\d+)"/.exec(entry)?.[1];
    const published = tag(entry, 'published');
    const date = published ? new Date(published) : null;
    videos.push({
      videoId,
      title: tag(entry, 'title')?.slice(0, 200) || null,
      viewCount: views === undefined ? null : Number(views),
      publishedAt: date && !Number.isNaN(date.getTime()) ? date : null,
    });
  }
  return { channelTitle: channelTitle?.slice(0, 120) || null, videos };
}

/** The channel id in a channel's web page; YouTube writes it in several places. */
export function findChannelId(html: string): string | null {
  const patterns = [/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"/, /"externalId":"(UC[A-Za-z0-9_-]{22})"/, /<meta itemprop="identifier" content="(UC[A-Za-z0-9_-]{22})"/, /"channelId":"(UC[A-Za-z0-9_-]{22})"/];
  for (const p of patterns) {
    const id = p.exec(html)?.[1];
    if (id && isYoutubeChannelId(id)) return id;
  }
  return null;
}

async function text(url: string): Promise<{ ok: boolean; body: string } | null> {
  try {
    const reply = await youtubeFetch(url);
    return { ok: reply.ok, body: reply.ok ? Buffer.from(await reply.arrayBuffer()).toString('utf8') : '' };
  } catch {
    return null;
  }
}

const OFFLINE = 'Không kết nối được tới YouTube để đọc kênh. Bạn kiểm tra mạng rồi thử lại.';

/** A channel's latest uploads, from its public feed; no key is needed. */
export async function fetchChannelVideos(ref: YoutubeChannelRef): Promise<ChannelFeed> {
  let channelId = ref.kind === 'id' ? ref.id : null;
  if (!channelId) {
    const page = await text(youtubeChannelPageUrl(ref));
    if (!page) throw new AppError('AGENT_FAILED', OFFLINE);
    channelId = page.ok ? findChannelId(page.body) : null;
    if (!channelId) throw new AppError('NOT_FOUND', 'Không tìm thấy kênh này trên YouTube. Bạn kiểm tra lại link kênh.');
  }
  const feed = await text(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
  if (!feed) throw new AppError('AGENT_FAILED', OFFLINE);
  if (!feed.ok) throw new AppError('NOT_FOUND', 'YouTube không trả danh sách video của kênh này. Bạn thử dán link từng video.');
  return parseChannelFeed(feed.body);
}
