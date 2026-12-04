import sharp from 'sharp';

/** Downloads a video's thumbnail from YouTube's image host; null when none is found. */
export type ThumbnailFetcher = (videoId: string) => Promise<Buffer | null>;

/** YouTube video ids: 11 characters from this set. Anything else is never fetched. */
export const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** Largest first; hqdefault exists for every video but is 4:3 with black bars. */
const SIZES = ['maxresdefault', 'sddefault', 'hqdefault'] as const;

/**
 * Fetches from i.ytimg.com only, building the URL from a checked video id, so an answer
 * cannot point the server at another host. Returns a 640 × 360 JPEG; the 4:3 sizes are
 * cropped to 16:9, which removes their bars.
 */
export const fetchYoutubeThumbnail: ThumbnailFetcher = async (videoId) => {
  if (!YOUTUBE_VIDEO_ID.test(videoId)) return null;
  for (const size of SIZES) {
    try {
      const res = await fetch(`https://i.ytimg.com/vi/${videoId}/${size}.jpg`, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) continue;
      const data = Buffer.from(await res.arrayBuffer());
      const meta = await sharp(data).metadata();
      // YouTube answers missing sizes with a 120 × 90 grey picture on some hosts.
      if (!meta.width || meta.width < 320) continue;
      return await sharp(data).resize(640, 360, { fit: 'cover' }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    } catch {
      // Network error or not an image: try the next size.
    }
  }
  return null;
};
