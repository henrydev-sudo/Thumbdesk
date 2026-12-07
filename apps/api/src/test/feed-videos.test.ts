/**
 * The YouTube feed simulation: videos added from a video link or a channel link (its public
 * feed), stored thumbnails, duplicates, removal. A stub YouTube: no network.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AddFeedVideosResult, FeedVideo } from '@thumbdesk/shared';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));

const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const shared = await import('@thumbdesk/shared');
const youtube = await import('../lib/youtube-thumbnail.js');
const channelLib = await import('../lib/youtube-channel.js');
const sharp = (await import('sharp')).default;

const CHANNEL_ID = 'UC_x5XG1OV2P6uZZ5FSM9Ttw';
const ids = ['aaaaaaaaaa1', 'aaaaaaaaaa2', 'aaaaaaaaaa3', 'shortshort1'];
const entry = (id: string, title: string, views: number, isShort = false) => `
 <entry>
  <id>yt:video:${id}</id>
  <yt:videoId>${id}</yt:videoId>
  <yt:channelId>${CHANNEL_ID}</yt:channelId>
  <title>${title}</title>
  <link rel="alternate" href="https://www.youtube.com/${isShort ? `shorts/${id}` : `watch?v=${id}`}"/>
  <published>2026-11-0${views % 9 + 1}T10:00:00+00:00</published>
  <media:group>
   <media:title>${title}</media:title>
   <media:community><media:starRating count="10" average="5.00" min="1" max="5"/><media:statistics views="${views}"/></media:community>
  </media:group>
 </entry>`;
const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <link rel="self" href="http://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}"/>
 <yt:channelId>${CHANNEL_ID}</yt:channelId>
 <title>Xe C&#7893; &amp; Garage</title>
 <author><name>Xe Cổ</name></author>
${entry(ids[0] as string, 'Nổ máy sau 20 năm &amp; hơn', 1234)}
${entry(ids[3] as string, 'A short', 99, true)}
${entry(ids[1] as string, 'Second &quot;video&quot;', 50)}
${entry(ids[2] as string, 'Third', 7)}
</feed>`;

const tube = { pictures: new Set(ids.filter((i) => i !== 'aaaaaaaaaa3')), isDown: false, calls: [] as string[] };
let picture: Buffer;
const text = (body: string, isOk = true) => ({ ok: isOk, arrayBuffer: async () => new Uint8Array(Buffer.from(body)).buffer, json: async () => JSON.parse(body) as unknown });
youtube.setYoutubeFetcherForTests(async (url) => {
  tube.calls.push(url);
  if (tube.isDown) throw new Error('network down');
  const u = new URL(url);
  if (u.hostname === 'i.ytimg.com') {
    const id = u.pathname.split('/')[2] ?? '';
    const has = tube.pictures.has(id);
    return { ok: has, arrayBuffer: async () => (has ? new Uint8Array(picture).buffer : new ArrayBuffer(0)), json: async () => ({}) };
  }
  if (u.pathname === '/oembed') return text(JSON.stringify({ title: 'A single video', author_name: 'Somebody' }));
  if (u.pathname === '/feeds/videos.xml') return text(u.searchParams.get('channel_id') === CHANNEL_ID ? FEED : '', u.searchParams.get('channel_id') === CHANNEL_ID);
  if (u.pathname === '/@XeCo') return text(`<html><link rel="canonical" href="https://www.youtube.com/channel/${CHANNEL_ID}"></html>`);
  return text('<html>nothing</html>', false);
});

let app: FastifyInstance;
type Json<T> = { data: T; error?: { code: string; message: string } };
async function call<T>(method: 'GET' | 'POST' | 'DELETE', url: string, body?: unknown): Promise<{ status: number; json: Json<T> }> {
  const res = await app.inject({ method, url: `/api${url}`, ...(body === undefined ? {} : { payload: body as object }) });
  return { status: res.statusCode, json: res.body ? (JSON.parse(res.body) as Json<T>) : ({ data: {} } as Json<T>) };
}
let pid = '';

before(async () => {
  picture = await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#c0392b' } }).jpeg().toBuffer();
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, organization_id, updated_by, name, youtube_channel_id, style_notes) VALUES ('${shared.uuidv7()}', '01930000-0000-7000-8000-000000000001', 'system', 'Garage Zero', NULL, '')`);
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
  pid = (await call<{ id: string }>('POST', '/projects', { fileName: 'Feed test' })).json.data.id;
});

after(async () => {
  youtube.setYoutubeFetcherForTests(null);
  await app?.close();
  await sqlClient.end();
});

test('the channel feed is read: titles decoded, views and dates kept, Shorts left out', () => {
  const feed = channelLib.parseChannelFeed(FEED);
  assert.equal(feed.channelTitle, 'Xe Cổ & Garage');
  assert.deepEqual(feed.videos.map((v) => v.videoId), ['aaaaaaaaaa1', 'aaaaaaaaaa2', 'aaaaaaaaaa3']);
  assert.equal(feed.videos[0]?.title, 'Nổ máy sau 20 năm & hơn');
  assert.equal(feed.videos[1]?.title, 'Second "video"');
  assert.equal(feed.videos[0]?.viewCount, 1234);
  assert.ok(feed.videos[0]?.publishedAt instanceof Date);
  assert.equal(channelLib.findChannelId(`<meta itemprop="identifier" content="${CHANNEL_ID}">`), CHANNEL_ID);
  assert.equal(channelLib.findChannelId('<html></html>'), null);
});

test('a channel link adds its latest videos with stored thumbnails; one without a picture is counted', async () => {
  const res = await call<AddFeedVideosResult>('POST', `/projects/${pid}/feed-videos`, { url: 'https://www.youtube.com/@XeCo/videos' });
  assert.equal(res.status, 201, JSON.stringify(res.json.error));
  assert.equal(res.json.data.channelTitle, 'Xe Cổ & Garage');
  assert.deepEqual(res.json.data.added.map((v) => v.youtubeVideoId), ['aaaaaaaaaa1', 'aaaaaaaaaa2']);
  assert.equal(res.json.data.failed, 1);
  assert.equal(res.json.data.added[0]?.viewCount, 1234);
  assert.equal(res.json.data.added[0]?.channelTitle, 'Xe Cổ & Garage');
  // The channel feed gave the titles, so no oEmbed call was made.
  assert.equal(tube.calls.filter((c) => c.includes('/oembed')).length, 0);
  const file = await app.inject({ method: 'GET', url: `/api/files/${res.json.data.added[0]?.thumbnailFileId}` });
  assert.equal(file.statusCode, 200);

  const again = await call<AddFeedVideosResult>('POST', `/projects/${pid}/feed-videos`, { url: `youtube.com/channel/${CHANNEL_ID}` });
  assert.equal(again.status, 201);
  assert.equal(again.json.data.added.length, 0);
  assert.equal(again.json.data.alreadyIn, 2);
  assert.equal(again.json.data.failed, 1);
});

test('a video link adds one video with its title; links that are neither are refused', async () => {
  const res = await call<AddFeedVideosResult>('POST', `/projects/${pid}/feed-videos`, { url: 'https://youtu.be/shortshort1' });
  assert.equal(res.status, 201);
  assert.equal(res.json.data.added[0]?.title, 'A single video');
  assert.equal(res.json.data.added[0]?.viewCount, null);
  for (const url of ['https://vimeo.com/1', 'https://www.youtube.com/@x/../<b>', 'hello']) {
    const bad = await call('POST', `/projects/${pid}/feed-videos`, { url });
    assert.equal(bad.status, 400, url);
  }
  const unknown = await call('POST', `/projects/${pid}/feed-videos`, { url: 'https://www.youtube.com/@Nobody' });
  assert.equal(unknown.status, 404);
  tube.isDown = true;
  const down = await call<unknown>('POST', `/projects/${pid}/feed-videos`, { url: 'https://youtu.be/aaaaaaaaaa9' });
  tube.isDown = false;
  assert.equal(down.status, 500);
  assert.match(down.json.error?.message ?? '', /kết nối/);
});

test('videos are listed in the order added, removed one by one or all at once, and can come back', async () => {
  const list = await call<FeedVideo[]>('GET', `/projects/${pid}/feed-videos`);
  assert.deepEqual(list.json.data.map((v) => v.youtubeVideoId), ['aaaaaaaaaa1', 'aaaaaaaaaa2', 'shortshort1']);
  const first = list.json.data[0] as FeedVideo;
  assert.equal((await call('DELETE', `/feed-videos/${first.id}`)).status, 204);
  assert.equal((await call('DELETE', `/feed-videos/${first.id}`)).status, 404);
  assert.equal((await call<FeedVideo[]>('GET', `/projects/${pid}/feed-videos`)).json.data.length, 2);
  // A removed video can be added again: the row is soft-deleted, the new one is fresh.
  const back = await call<AddFeedVideosResult>('POST', `/projects/${pid}/feed-videos`, { url: 'https://www.youtube.com/watch?v=aaaaaaaaaa1' });
  assert.equal(back.json.data.added.length, 1);
  assert.equal((await call('DELETE', `/projects/${pid}/feed-videos`)).status, 204);
  assert.equal((await call<FeedVideo[]>('GET', `/projects/${pid}/feed-videos`)).json.data.length, 0);
  const rows = await sqlClient.unsafe('SELECT count(*)::int AS n FROM feed_videos');
  assert.equal(rows[0]?.n, 4);
});
