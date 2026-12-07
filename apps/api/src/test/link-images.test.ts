/**
 * Pictures from a link (docs/03): only public https addresses are opened, every redirect is
 * checked again, size and format are checked on the bytes, and the picture is stored like an
 * upload with the link in the history. A stub network answers; nothing leaves the machine.
 * Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { DesignEvent, Project, SourceImage } from '@thumbdesk/shared';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
process.env.REAL_AGENTS = '';
process.env.MAX_IMAGE_BYTES = String(400 * 1024);

const { configureFonts } = await import('../lib/render/fonts.js');
configureFonts();
const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const link = await import('../lib/link-image.js');
const sharp = (await import('sharp')).default;

const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#E53935' } }).png().toBuffer();
const big = await sharp({ create: { width: 1600, height: 1600, channels: 3, background: '#000' } }).raw().toBuffer();

/** Host name to addresses, and URL to reply. */
const dns: Record<string, string[]> = { 'cdn.example.com': ['93.184.216.34'], 'sneaky.example.com': ['10.0.0.5'], 'v6.example.com': ['2606:4700::1111'] };
type Answer = { status: number; type?: string; location?: string; body?: Buffer; length?: number };
const web: Record<string, Answer> = {
  'https://cdn.example.com/nextep/look%20maeve.png?sig=1': { status: 200, type: 'image/png', body: png },
  'https://cdn.example.com/hop': { status: 302, location: '/nextep/look%20maeve.png?sig=1' },
  'https://cdn.example.com/to-inside': { status: 301, location: 'https://sneaky.example.com/x.png' },
  'https://cdn.example.com/page': { status: 200, type: 'text/html; charset=utf-8', body: Buffer.from('<html></html>') },
  'https://cdn.example.com/text.png': { status: 200, type: 'image/png', body: Buffer.from('not a picture') },
  'https://cdn.example.com/huge.png': { status: 200, type: 'application/octet-stream', body: big },
  'https://cdn.example.com/expired.png': { status: 403 },
};
const opened: string[] = [];
link.setLinkNetworkForTests({
  async lookup(host) {
    const found = dns[host];
    if (!found) throw new Error('ENOTFOUND');
    return found;
  },
  async fetch(url) {
    opened.push(url);
    const answer = web[url] ?? { status: 404 };
    const headers = new Headers();
    if (answer.type) headers.set('content-type', answer.type);
    if (answer.location) headers.set('location', answer.location);
    const body = answer.body ? new Blob([answer.body]).stream() : null;
    return { status: answer.status, headers, body };
  },
});

let app: FastifyInstance;
type Json<T> = { data: T; error?: { code: string; message: string } };
async function call<T = Record<string, unknown>>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<{ status: number; json: Json<T> }> {
  const res = await app.inject({ method, url: `/api${url}`, ...(body !== undefined ? { payload: body as object } : {}) });
  return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : {}) as Json<T> };
}

let pid = '';
const fromLink = (url: string, layerKind = 'character') => call<SourceImage>('POST', `/projects/${pid}/source-images/from-link`, { url, layerKind });

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
  pid = (await call<Project>('POST', '/projects', { fileName: 'Links' })).json.data.id;
});

after(async () => {
  link.setLinkNetworkForTests(null);
  await app?.close();
  await sqlClient.end();
});

test('a picture from a link is stored like an upload, with the link in the history', async () => {
  const made = await fromLink('https://cdn.example.com/hop');
  assert.equal(made.status, 201, JSON.stringify(made.json.error));
  assert.equal(made.json.data.originalFileName, 'look maeve.png', 'named from the link, after the redirect');
  assert.equal(made.json.data.layerKind, 'character');
  assert.equal(made.json.data.width, 64);
  const file = await app.inject({ method: 'GET', url: `/api/files/${made.json.data.fileId}` });
  assert.ok(Buffer.from(file.rawPayload).equals(png), 'the bytes are kept exactly as downloaded');
  const events = (await call<DesignEvent[]>('GET', `/projects/${pid}/events`)).json.data;
  const added = events.find((e) => e.action === 'source_image_added');
  assert.match(added?.summary ?? '', /from https:\/\/cdn\.example\.com\/nextep\/look%20maeve\.png\?sig=1/);
  assert.equal(added?.actorType, 'user');
});

test('links to this machine, the local network or other schemes are refused before any request', async () => {
  opened.length = 0;
  for (const url of ['http://cdn.example.com/a.png', 'https://localhost/a.png', 'https://127.0.0.1/a.png', 'https://[::1]/a.png', 'https://169.254.169.254/latest/meta-data', 'https://sneaky.example.com/a.png', 'https://user:pw@cdn.example.com/a.png', 'https://cdn.example.com:8443/a.png', 'file:///etc/passwd', 'not a link']) {
    const res = await fromLink(url);
    assert.equal(res.status, 400, `${url}: ${JSON.stringify(res.json.error)}`);
  }
  assert.deepEqual(opened, [], 'nothing was opened');
  const v6 = await fromLink('https://v6.example.com/a.png');
  assert.equal(v6.status, 404, 'a public IPv6 host is allowed; the stub has no such picture');
  assert.equal((await fromLink('https://nowhere.example.com/a.png')).status, 404);
});

test('a redirect to the local network, a web page, a fake picture and an oversized file are refused', async () => {
  opened.length = 0;
  assert.equal((await fromLink('https://cdn.example.com/to-inside')).status, 400);
  assert.deepEqual(opened, ['https://cdn.example.com/to-inside'], 'the redirect target was checked, not opened');
  const page = await fromLink('https://cdn.example.com/page');
  assert.equal(page.status, 400);
  assert.match(page.json.error?.message ?? '', /Copy image address/);
  assert.equal((await fromLink('https://cdn.example.com/text.png')).status, 415);
  assert.equal((await fromLink('https://cdn.example.com/huge.png')).status, 413);
  assert.equal((await fromLink('https://cdn.example.com/expired.png')).status, 400);
  assert.equal((await call('POST', `/projects/${pid}/source-images/from-link`, { url: 'https://cdn.example.com/hop', layerKind: 'face' })).status, 400);
});

test('a full zone is refused before downloading', async () => {
  const limit = 12;
  for (let i = 0; i < limit; i += 1) {
    const data = await sharp({ create: { width: 20 + i, height: 20, channels: 3, background: '#123456' } }).png().toBuffer();
    await app.inject({ method: 'POST', url: `/api/projects/${pid}/source-images?layerKind=prop&fileName=p${i}.png`, payload: data, headers: { 'content-type': 'image/png' } });
  }
  opened.length = 0;
  const full = await fromLink('https://cdn.example.com/hop', 'prop');
  assert.equal(full.status, 409);
  assert.deepEqual(opened, []);
});
