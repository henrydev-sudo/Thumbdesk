/**
 * Cut-outs without a background-removal model. A photo uploaded with a transparent
 * background is used as it is (method "user"); any other photo gets the placeholder mask,
 * recorded and labelled as simulated. The uploaded files never change (trust rule 1).
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentRun, AgentState, ProjectBundle } from '@thumbdesk/shared';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
// No model at all: this is the case the test is about.
process.env.REAL_AGENTS = '';
process.env.TEXT_PROVIDER = 'claude-api';

const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const shared = await import('@thumbdesk/shared');
const images = await import('../lib/placeholder-images.js');
const { ownTransparency } = await import('../modules/agents/cutout/own-transparency.js');
const sharp = (await import('sharp')).default;

let app: FastifyInstance;
type Json<T> = { data: T; error?: { code: string; message: string } };

async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<{ status: number; json: Json<T> }> {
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

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const alphaOf = async (png: Buffer) => sharp(png).ensureAlpha().extractChannel('alpha').raw().toBuffer();

/** A person on a transparent background: what a designer exports from another tool. */
async function transparentPerson(format: 'png' | 'webp'): Promise<Buffer> {
  const photo = await sharp(await images.mechanicPhoto('#2F4A6B')).png().toBuffer();
  const { width = 1, height = 1 } = await sharp(photo).metadata();
  const cut = sharp(await images.applyMask(photo, await images.subjectMask(width, height, 'person')));
  return format === 'png' ? cut.png().toBuffer() : cut.webp({ lossless: true }).toBuffer();
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, organization_id, updated_by, name, style_notes) VALUES ('${shared.uuidv7()}', '01930000-0000-7000-8000-000000000001', 'system', 'Garage Zero', '')`);
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('only a real share of see-through pixels counts as the photo\'s own transparency', async () => {
  const truck = await images.truckPhoto('#8A2B22');
  assert.equal(await ownTransparency(truck), null, 'a JPG has no transparency');
  assert.equal(await ownTransparency(await sharp(truck).ensureAlpha().png().toBuffer()), null, 'an alpha channel that hides nothing does not count');
  // A PNG with one small see-through corner (about 1% of the picture), like rounded corners.
  const { width = 1, height = 1 } = await sharp(truck).metadata();
  const corner = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#fff"/></svg>`);
  const hole = await sharp({ create: { width: Math.round(width / 10), height: Math.round(height / 10), channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
  const mostlySolidMask = await sharp(corner).composite([{ input: hole, left: 0, top: 0, blend: 'dest-out' }]).png().toBuffer();
  assert.equal(await ownTransparency(await images.applyMask(await sharp(truck).png().toBuffer(), mostlySolidMask)), null, 'a see-through corner is not a cut-out');

  const person = await transparentPerson('png');
  const own = await ownTransparency(person);
  assert.ok(own, 'a person on a transparent background is a cut-out');
  const [photoAlpha, maskAlpha] = await Promise.all([alphaOf(person), alphaOf(own.mask)]);
  assert.equal(maskAlpha.length, photoAlpha.length);
  assert.ok(maskAlpha.every((a, i) => a === ((photoAlpha[i] ?? 0) > 0 ? 255 : 0)), 'the mask keeps every pixel the photo has, so the photo is drawn unchanged');
});

test('a transparent upload is used as it is; other photos get a mask labelled simulated; originals never change', async () => {
  const pid = (await call<{ id: string }>('POST', '/projects', { fileName: 'Cut-out check' })).json.data.id;
  await call('PATCH', `/projects/${pid}`, { description: 'Mặt người thợ ngạc nhiên. Chữ tối đa 3 từ.', videoTitle: 'First start after 20 years' });
  const uploads: Array<{ kind: string; name: string; type: string; data: Buffer }> = [
    { kind: 'character', name: 'mechanic-cut.png', type: 'image/png', data: await transparentPerson('png') },
    { kind: 'prop', name: 'badge-cut.webp', type: 'image/webp', data: await transparentPerson('webp') },
    { kind: 'prop', name: 'truck.jpg', type: 'image/jpeg', data: await images.truckPhoto('#8A2B22') },
    { kind: 'background', name: 'barn.jpg', type: 'image/jpeg', data: await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' }) },
  ];
  for (const u of uploads) {
    const res = await call('POST', `/projects/${pid}/source-images?layerKind=${u.kind}&fileName=${u.name}`, undefined, { type: u.type, data: u.data });
    assert.equal(res.status, 201, JSON.stringify(res.json.error));
  }

  const started = await call<AgentRun>('POST', `/projects/${pid}/agent-runs`, { agentId: 'cutout' });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(pid);
  const run = (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.deepEqual(run.output, { cutCount: 1, total: 4, providedCount: 2 });
  assert.match(run.resultNote ?? '', /Dùng nguyên 2 ảnh nền trong suốt/);
  assert.match(run.resultNote ?? '', /1 ảnh đang cắt nền giả lập/);
  assert.match(run.resultNote ?? '', /Bạn có thể tải ảnh PNG nền trong suốt/, 'the user is told how to get a real cut-out without a model');
  assert.doesNotMatch(run.resultNote ?? '', /!/);

  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const source = (name: string) => {
    const found = bundle.sourceImages.find((s) => s.originalFileName === name);
    assert.ok(found, name);
    return found;
  };
  for (const u of uploads) {
    const s = source(u.name);
    assert.equal(s.sha256, sha(u.data), `${u.name}: the stored original is the uploaded file`);
    const stored = await app.inject({ method: 'GET', url: `/api/files/${s.fileId}` });
    assert.equal(sha(stored.rawPayload), sha(u.data), `${u.name}: the original bytes are unchanged after the cut-out`);
  }
  for (const name of ['mechanic-cut.png', 'badge-cut.webp']) {
    const s = source(name);
    assert.equal(s.cutoutMethod, 'user', `${name} is recorded as the user's own cut-out`);
    assert.equal(s.cutoutFileId, s.fileId, `${name}: the uploaded file itself is the cut-out`);
    assert.ok(s.maskFileId && s.maskFileId !== s.fileId, `${name}: the silhouette is a new file`);
  }
  const truck = source('truck.jpg');
  assert.equal(truck.cutoutMethod, 'simulated');
  assert.ok(truck.maskFileId && truck.cutoutFileId && truck.cutoutFileId !== truck.fileId);
  const barn = source('barn.jpg');
  assert.equal(barn.cutoutMethod, null, 'backgrounds are never cut');
  assert.equal(barn.maskFileId, null);

  // A second run changes nothing: real cut-outs are kept, the placeholder is not drawn again.
  const again = await call<AgentRun>('POST', `/projects/${pid}/agent-runs`, { agentId: 'cutout' });
  await waitIdle(pid);
  assert.deepEqual((await call<AgentRun>('GET', `/agent-runs/${again.json.data.id}`)).json.data.output, { cutCount: 0, total: 4, providedCount: 0 });
  const afterSecond = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  assert.deepEqual(afterSecond.sourceImages.map((s) => [s.id, s.maskFileId, s.cutoutMethod]), bundle.sourceImages.map((s) => [s.id, s.maskFileId, s.cutoutMethod]));

  // The design layers say which cut-out is whose, so the Design and Export screens and the PSD names do too.
  await call('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  await waitIdle(pid);
  const withOptions = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  assert.ok(withOptions.options.length >= 3);
  const layers = withOptions.options.flatMap((o) => o.document.layers).filter((l) => l.kind === 'image' && l.maskFileId);
  const noteOf = (sourceImageId: string) => [...new Set(layers.filter((l) => l.provenance.sourceImageId === sourceImageId).map((l) => l.provenance.note))];
  assert.deepEqual(noteOf(source('mechanic-cut.png').id), ['Your cut-out']);
  const characterLayer = layers.find((l) => l.provenance.sourceImageId === source('mechanic-cut.png').id);
  assert.ok(characterLayer?.kind === 'image' && characterLayer.fileId === source('mechanic-cut.png').fileId, 'the layer draws the uploaded file');
  const propNotes = [source('badge-cut.webp'), truck].flatMap((s) => noteOf(s.id));
  assert.ok(propNotes.length > 0 && propNotes.every((n) => n === 'Your cut-out' || n === 'Simulated cut-out'), propNotes.join(', '));
  if (noteOf(truck.id).length > 0) assert.deepEqual(noteOf(truck.id), ['Simulated cut-out']);
});
