/**
 * Source pictures by zone: the Graphics zone (kept whole, never cut out), moving a picture
 * to another zone without touching the stored original, and the low-resolution flags.
 * Fake agents: no network, no keys. Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentState, DesignEvent, Project, ProjectBundle, SourceImage } from '@thumbdesk/shared';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
process.env.REAL_AGENTS = '';
process.env.MAX_IMAGES_PER_ZONE = '2';
process.env.TEXT_PROVIDER = 'claude-api';

const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const shared = await import('@thumbdesk/shared');
const images = await import('../lib/placeholder-images.js');
const sharp = (await import('sharp')).default;

let app: FastifyInstance;
type Json<T> = { data: T; error?: { code: string; message: string } };

async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<{ status: number; json: Json<T> }> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(raw ? { payload: raw.data, headers: { 'content-type': raw.type } } : body !== undefined ? { payload: body as object } : {}),
  });
  return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : {}) as Json<T> };
}

async function waitIdle(projectId: string): Promise<void> {
  for (let i = 0; i < 300; i += 1) {
    const { json } = await call<AgentState>('GET', `/projects/${projectId}/agent-state`);
    if (!json.data.runningAgentId && json.data.activeTeamRun?.status !== 'running') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('agents did not finish');
}

const bundleOf = async (pid: string) => (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
const eventsOf = async (pid: string) => (await call<DesignEvent[]>('GET', `/projects/${pid}/events`)).json.data;
const upload = (pid: string, layerKind: string, fileName: string, data: Buffer) =>
  call<SourceImage>('POST', `/projects/${pid}/source-images?layerKind=${layerKind}&fileName=${fileName}`, undefined, { type: 'image/jpeg', data });

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('a graphic is kept whole: the cutout agent never cuts it', async () => {
  const project = (await call<Project>('POST', '/projects', { fileName: 'Graphics' })).json.data;
  const logo = await sharp(await images.thumbnailCard('#C8102E', 'LOGO')).resize(320, 180).jpeg().toBuffer();
  const added = await upload(project.id, 'graphic', 'logo.jpg', logo);
  assert.equal(added.status, 201, JSON.stringify(added.json.error));
  assert.equal(added.json.data.layerKind, 'graphic');
  assert.equal((await upload(project.id, 'character', 'thợ.jpg', await images.mechanicPhoto('#2F4A6B'))).status, 201);
  assert.equal((await upload(project.id, 'sticker', 'x.jpg', logo)).status, 400, 'an unknown zone is refused');

  const run = await call('POST', `/projects/${project.id}/agent-runs`, { agentId: 'cutout' });
  assert.equal(run.status, 202, JSON.stringify(run.json.error));
  await waitIdle(project.id);
  const { sourceImages } = await bundleOf(project.id);
  const graphic = sourceImages.find((s) => s.layerKind === 'graphic');
  assert.equal(graphic?.maskFileId, null, 'no mask is drawn for a graphic');
  assert.equal(graphic?.cutoutFileId, null);
  assert.ok(sourceImages.find((s) => s.layerKind === 'character')?.maskFileId, 'the character is still cut');
});

test('a picture moves to another zone; the original and its history stay', async () => {
  const project = (await call<Project>('POST', '/projects', { fileName: 'Moves' })).json.data;
  const truck = await images.truckPhoto('#C8102E');
  const prop = (await upload(project.id, 'prop', 'badge.jpg', truck)).json.data;

  const moved = await call<SourceImage>('PATCH', `/source-images/${prop.id}`, { layerKind: 'graphic' });
  assert.equal(moved.status, 200, JSON.stringify(moved.json.error));
  assert.equal(moved.json.data.layerKind, 'graphic');
  assert.equal(moved.json.data.fileId, prop.fileId, 'the same stored original');
  assert.equal(moved.json.data.sha256, prop.sha256);
  assert.equal(moved.json.data.uploadedAt, prop.uploadedAt);
  const stored = await app.inject({ method: 'GET', url: `/api/files/${prop.fileId}` });
  assert.ok(stored.rawPayload.equals(truck), 'the bytes are the ones uploaded');

  const events = await eventsOf(project.id);
  assert.ok(events.some((e) => e.action === 'source_image_moved' && e.summary === 'Moved photo badge.jpg from Props to Graphics'), JSON.stringify(events.map((e) => e.summary)));
  assert.ok(events.some((e) => e.action === 'source_image_added'), 'the upload is still on record');

  // The same zone again changes nothing and writes nothing.
  await call('PATCH', `/source-images/${prop.id}`, { layerKind: 'graphic' });
  assert.equal((await eventsOf(project.id)).filter((e) => e.action === 'source_image_moved').length, 1);

  assert.equal((await call('PATCH', `/source-images/${prop.id}`, { layerKind: 'sticker' })).status, 400);
  assert.equal((await call('PATCH', `/source-images/${shared.uuidv7()}`, { layerKind: 'prop' })).status, 404);

  // A full zone takes no more (the test runs with two pictures per zone).
  await upload(project.id, 'background', 'a.jpg', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' }));
  await upload(project.id, 'background', 'b.jpg', await images.barnPhoto({ sky: '#22507A', wall: '#5A3A1E', floor: '#3A2A1A' }));
  const full = await call('PATCH', `/source-images/${prop.id}`, { layerKind: 'background' });
  assert.equal(full.status, 409);
  assert.equal(full.json.error?.code, 'ZONE_FULL');
  assert.equal((await bundleOf(project.id)).sourceImages.find((s) => s.id === prop.id)?.layerKind, 'graphic');
});

test('small pictures are flagged per zone, never refused', () => {
  assert.equal(shared.lowResolutionNote('background', 1920, 1080), null);
  assert.match(shared.lowResolutionNote('background', 1024, 576) ?? '', /nhỏ hơn 1280×720/);
  assert.match(shared.lowResolutionNote('background', 1280, 600) ?? '', /1280×600/);
  assert.equal(shared.lowResolutionNote('character', 400, 500), null);
  assert.match(shared.lowResolutionNote('character', 900, 420) ?? '', /cao 420 px/);
  assert.equal(shared.lowResolutionNote('prop', 400, 120), null);
  assert.ok(shared.lowResolutionNote('prop', 300, 200));
  assert.equal(shared.lowResolutionNote('graphic', 128, 64), null);
  assert.ok(shared.lowResolutionNote('graphic', 64, 64));
  assert.equal(shared.isCutKind('graphic'), false);
  assert.equal(shared.isCutKind('background'), false);
  assert.equal(shared.isCutKind('prop'), true);
});

test('several pictures uploaded at once are all kept, and a zone never goes past its limit', async () => {
  const project = (await call<Project>('POST', '/projects', { fileName: 'Parallel uploads' })).json.data;
  const photo = (sky: string) => images.barnPhoto({ sky, wall: '#5A3A1E', floor: '#3A2A1A' });
  // The bug in docs/08 #1: four uploads at once deadlocked on the project row and three failed.
  const results = await Promise.all([
    upload(project.id, 'character', 'nico.jpg', await photo('#7A2A22')),
    upload(project.id, 'character', 'maeve.jpg', await photo('#22507A')),
    upload(project.id, 'background', 'bg.jpg', await photo('#2A7A22')),
    upload(project.id, 'graphic', 'terminal.jpg', await photo('#7A7A22')),
  ]);
  assert.deepEqual(results.map((r) => r.status), [201, 201, 201, 201]);
  assert.equal((await bundleOf(project.id)).sourceImages.length, 4);
  const added = (await eventsOf(project.id)).filter((e) => e.action === 'source_image_added');
  assert.equal(added.length, 4);

  // Three at once into a zone that takes two: two are kept, one is refused as full.
  const race = await Promise.all(['#111111', '#222222', '#333333'].map(async (sky, i) => upload(project.id, 'prop', `p${i}.jpg`, await photo(sky))));
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 201, 409]);
  assert.equal((await bundleOf(project.id)).sourceImages.filter((s) => s.layerKind === 'prop').length, 2);
});
