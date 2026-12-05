const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);

/**
 * The video id in a YouTube link (watch, youtu.be, shorts, live, embed), or in a bare
 * 11-character id. Null for anything else: only an id that passed this check is ever put
 * into an address the server fetches.
 */
export function parseYoutubeVideoId(input: string): string | null {
  const text = input.trim();
  if (VIDEO_ID.test(text)) return text;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!HOSTS.has(url.hostname.toLowerCase())) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const candidate = url.hostname.toLowerCase().endsWith('youtu.be')
    ? parts[0]
    : parts[0] === 'watch'
      ? url.searchParams.get('v')
      : parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'embed' || parts[0] === 'v'
        ? parts[1]
        : null;
  return candidate && VIDEO_ID.test(candidate) ? candidate : null;
}

export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const CHANNEL_NAME = /^[\p{L}\p{N}._-]{1,100}$/u;

/** Where a channel link points: its id, its @handle, or an old /c/ or /user/ name. */
export type YoutubeChannelRef = { kind: 'id'; id: string } | { kind: 'handle'; handle: string } | { kind: 'legacy'; path: 'c' | 'user'; name: string };

/**
 * The channel in a YouTube channel link (youtube.com/@name, /channel/UC…, /c/name,
 * /user/name) or a bare @handle. Null for anything else, video links included. Only a
 * value that passed these checks is ever put into an address the server fetches.
 */
export function parseYoutubeChannel(input: string): YoutubeChannelRef | null {
  const text = input.trim();
  if (text.startsWith('@')) {
    const handle = text.slice(1);
    return CHANNEL_NAME.test(handle) ? { kind: 'handle', handle } : null;
  }
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!HOSTS.has(host) || host.endsWith('youtu.be')) return null;
  let parts: string[];
  try {
    parts = url.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  } catch {
    return null;
  }
  const [first = '', second = ''] = parts;
  if (first.startsWith('@')) {
    const handle = first.slice(1);
    return CHANNEL_NAME.test(handle) ? { kind: 'handle', handle } : null;
  }
  if (first === 'channel') return CHANNEL_ID.test(second) ? { kind: 'id', id: second } : null;
  if ((first === 'c' || first === 'user') && CHANNEL_NAME.test(second)) return { kind: 'legacy', path: first, name: second };
  return null;
}

/** The page of a channel, for finding its id from a handle or an old name. */
export function youtubeChannelPageUrl(ref: YoutubeChannelRef): string {
  if (ref.kind === 'id') return `https://www.youtube.com/channel/${ref.id}`;
  if (ref.kind === 'handle') return `https://www.youtube.com/@${encodeURIComponent(ref.handle)}`;
  return `https://www.youtube.com/${ref.path}/${encodeURIComponent(ref.name)}`;
}

export function isYoutubeChannelId(value: string): boolean {
  return CHANNEL_ID.test(value);
}
