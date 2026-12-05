/**
 * Layers the user adds by hand on the Design screen, through the HTTP API: a text layer and
 * a photo layer. The server stamps who made them whatever the browser sends, takes only
 * the project's original photos, leaves the originals untouched, and the server renderer
 * draws the result. Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import type { AgentState, DesignEvent, DesignOption, Layer, ProjectBundle } from '@thumbdesk/shared';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
// This test runs on fake agents, whatever .env switches on.
process.env.REAL_AGENTS = '';
process.env.TEXT_PROVIDER = 'claude-api';

const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const shared = await import('@thumbdesk/shared');
const images = await import('../lib/placeholder-images.js');
const { renderDocumentPng } = await import('../lib/render/render-document.js');
const { readFileBytes } = await import('../modules/files/files.service.js');
const { storage } = await import('../deps.js');

let app: FastifyInstance;
let pid = '';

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
const bundleOf = async () => (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
const optionOf = async (id: string) => (await call<DesignOption>('GET', `/design-options/${id}`)).json.data;
const base = { isVisible: true, isLocked: false, opacity: 1 };
const at = (x: number, y: number, scale = 1) => ({ x, y, scaleX: scale, scaleY: scale, rotation: 0 });

function textLayer(id: string, fontFamily = 'Anton'): Layer {
  return {
    ...base,
    id,
    kind: 'text',
    name: 'Text · New text',
    transform: at(400, 288),
    // A browser that lies about who made the layer.
    provenance: { origin: 'agent', agentId: 'idea', approvedByUserId: 'someone' },
    text: 'New text',
    fontFamily,
    fontSize: 128,
    fill: '#FFD23F',
    strokeColor: '#000000',
    strokeWidth: 8,
  };
}

function photoLayer(id: string, fileId: string, extra: Partial<{ maskFileId: string }> = {}): Layer {
  return { ...base, id, kind: 'image', name: 'Props · late', transform: at(100, 100, 0.5), provenance: { origin: 'agent', agentId: 'idea' }, fileId, ...extra };
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, updated_by, name, style_notes) VALUES ('${shared.uuidv7()}', 'system', 'Garage Zero', '')`);
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });

  pid = (await call<{ id: string }>('POST', '/projects', { fileName: 'Hand-made layers' })).json.data.id;
  await call('PATCH', `/projects/${pid}`, { description: 'Mặt người thợ ngạc nhiên. Chữ tối đa 3 từ.', videoTitle: 'First start after 20 years' });
  for (const [kind, name, data] of [
    ['character', 'IMG_1.jpg', await images.mechanicPhoto('#2F4A6B')],
    ['background', 'IMG_2.jpg', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
  ] as const) {
    assert.equal((await call('POST', `/projects/${pid}/source-images?layerKind=${kind}&fileName=${name}`, undefined, { type: 'image/jpeg', data })).status, 201);
  }
  await call('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  await waitIdle(pid);
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('a text layer added by hand is stamped as the user\'s and logged as a manual edit', async () => {
  const bundle = await bundleOf();
  const option = bundle.options.find((o) => o.id === bundle.project.selectedOptionId);
  assert.ok(option);
  const id = shared.uuidv7();
  const res = await call<{ option: DesignOption; event: DesignEvent }>('POST', `/design-options/${option.id}/patches`, {
    baseVersion: option.documentVersion,
    patch: [{ op: 'addLayer', layer: textLayer(id), index: 0 }],
    summary: 'Added a text layer',
  });
  assert.equal(res.status, 200);
  const added = res.json.data.option.document.layers[0];
  assert.equal(added?.id, id);
  assert.deepEqual(added?.provenance, { origin: 'user' }, 'provenance sent by the browser is ignored');
  assert.equal(res.json.data.event.action, 'manual_edit');
  assert.equal(res.json.data.event.actorType, 'user');
  assert.equal(res.json.data.event.actorUserId, bundle.me.id);

  // Editing it keeps the provenance; the words and the style change like any text layer.
  const edited = await call<{ option: DesignOption }>('POST', `/design-options/${option.id}/patches`, {
    baseVersion: res.json.data.option.documentVersion,
    patch: [{ op: 'updateLayer', layerId: id, changes: { text: 'NỔ MÁY', name: 'Text · NỔ MÁY', fill: '#FFFFFF', fontSize: 96 } }],
    summary: 'Changed text to "NỔ MÁY"',
  });
  assert.equal(edited.status, 200);
  const after = edited.json.data.option.document.layers[0];
  assert.ok(after?.kind === 'text' && after.text === 'NỔ MÁY' && after.fontSize === 96);
  assert.equal(after.provenance.origin, 'user');

  const badFont = await call('POST', `/design-options/${option.id}/patches`, {
    baseVersion: edited.json.data.option.documentVersion,
    patch: [{ op: 'addLayer', layer: textLayer(shared.uuidv7(), 'Comic Sans MS'), index: 0 }],
    summary: 'Added a text layer',
  });
  assert.equal(badFont.json.error?.code, 'VALIDATION_FAILED', 'only the bundled fonts render the same everywhere');
  assert.equal((await optionOf(option.id)).documentVersion, edited.json.data.option.documentVersion, 'a refused patch changes nothing');
});

test('a photo uploaded after the options were made is placed as a user photo; the original is untouched', async () => {
  const late = await images.truckPhoto('#8A2B22');
  const upload = await call<{ id: string; fileId: string; sha256: string }>('POST', `/projects/${pid}/source-images?layerKind=prop&fileName=late.jpg`, undefined, { type: 'image/jpeg', data: late });
  assert.equal(upload.status, 201);
  const bundle = await bundleOf();
  const source = bundle.sourceImages.find((s) => s.originalFileName === 'late.jpg');
  assert.ok(source, 'the Design screen reads the same source image list as Resources');
  const option = bundle.options.find((o) => o.id === bundle.project.selectedOptionId);
  assert.ok(option);

  const id = shared.uuidv7();
  const res = await call<{ option: DesignOption; event: DesignEvent }>('POST', `/design-options/${option.id}/patches`, {
    baseVersion: option.documentVersion,
    patch: [{ op: 'addLayer', layer: photoLayer(id, source.fileId), index: 0 }],
    summary: 'Placed photo late.jpg as a new layer',
  });
  assert.equal(res.status, 200);
  const placed = res.json.data.option.document.layers[0];
  assert.ok(placed?.kind === 'image');
  assert.equal(placed.fileId, source.fileId, 'the layer points at the stored original, not a copy');
  assert.deepEqual(placed.provenance, { origin: 'user_photo', sourceImageId: source.id });
  assert.equal(res.json.data.event.actorType, 'user');

  // The original file is byte for byte what was uploaded.
  const stored = await readFileBytes(db, storage, source.fileId);
  assert.equal(sha(stored.data), sha(late));
  assert.equal((await bundleOf()).sourceImages.find((s) => s.id === source.id)?.sha256, sha(late));

  // Not an original of this project: refused.
  const stray = (await call<{ id: string }>('POST', '/files?kind=image', undefined, { type: 'image/jpeg', data: await images.thumbnailCard('#7A3FC4', 'Dead?') })).json.data;
  const version = res.json.data.option.documentVersion;
  const notOriginal = await call('POST', `/design-options/${option.id}/patches`, {
    baseVersion: version,
    patch: [{ op: 'addLayer', layer: photoLayer(shared.uuidv7(), stray.id), index: 0 }],
    summary: 'Placed a stray file',
  });
  assert.equal(notOriginal.json.error?.code, 'VALIDATION_FAILED');
  // A mask on a hand-placed photo would be an AI step labelled as the user's: refused.
  const masked = bundle.sourceImages.find((s) => s.maskFileId);
  assert.ok(masked?.maskFileId);
  const withMask = await call('POST', `/design-options/${option.id}/patches`, {
    baseVersion: version,
    patch: [{ op: 'addLayer', layer: photoLayer(shared.uuidv7(), masked.fileId, { maskFileId: masked.maskFileId }), index: 0 }],
    summary: 'Placed a photo with a mask',
  });
  assert.equal(withMask.json.error?.code, 'VALIDATION_FAILED');
  assert.equal((await optionOf(option.id)).documentVersion, version);

  // Undo takes the photo layer away again; redo brings it back with the same provenance.
  const undone = await call<{ option: DesignOption }>('POST', `/design-options/${option.id}/undo`);
  assert.ok(!undone.json.data.option.document.layers.some((l) => l.id === id));
  const redone = await call<{ option: DesignOption }>('POST', `/design-options/${option.id}/redo`);
  assert.deepEqual(redone.json.data.option.document.layers.find((l) => l.id === id)?.provenance, { origin: 'user_photo', sourceImageId: source.id });
});

test('the server renderer draws the hand-made text and photo layers', async () => {
  const bundle = await bundleOf();
  const option = bundle.options.find((o) => o.id === bundle.project.selectedOptionId);
  assert.ok(option);
  const doc = option.document;
  assert.ok(doc.layers.some((l) => l.kind === 'text' && l.provenance.origin === 'user'));
  assert.ok(doc.layers.some((l) => l.kind === 'image' && l.name === 'Props · late'));
  const load = async (fileId: string) => (await readFileBytes(db, storage, fileId)).data;
  const withLayers = await renderDocumentPng(doc, load);
  const meta = await sharp(withLayers).metadata();
  assert.equal(meta.width, 1280);
  assert.equal(meta.height, 720);
  const without = await renderDocumentPng({ ...doc, layers: doc.layers.filter((l) => !(l.kind === 'text' && l.provenance.origin === 'user') && l.name !== 'Props · late') }, load);
  assert.notEqual(sha(withLayers), sha(without), 'the added layers change the picture');
});

test('creating options again keeps the option the user worked on, hand-made layers included', async () => {
  const before = await bundleOf();
  const worked = before.options.find((o) => o.id === before.project.selectedOptionId);
  assert.ok(worked);
  await call('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  await waitIdle(pid);
  const bundle = await bundleOf();
  assert.deepEqual(bundle.options.map((o) => o.label), ['A', 'B', 'C', 'D', 'E', 'F']);
  assert.deepEqual(bundle.options.find((o) => o.id === worked.id), worked, 'the edited option is untouched');
  const words = (o: DesignOption) => o.document.layers.find((l) => l.kind === 'text' && l.provenance.origin === 'agent');
  const firstRound = before.options.map((o) => { const t = words(o); return t?.kind === 'text' ? t.text : ''; });
  for (const o of bundle.options.slice(3)) {
    const t = words(o);
    assert.ok(t?.kind === 'text' && !firstRound.includes(t.text), `option ${o.label} has new wording`);
  }
});
