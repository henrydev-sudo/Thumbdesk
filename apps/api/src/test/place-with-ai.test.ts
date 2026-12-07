/**
 * "Place with AI" (docs/12 #15): right after the user adds a photo, the layout agent places
 * only that layer, as an ordinary proposal the user keeps or discards. Simulated and real
 * agents (a stub model that also tries to move other layers) are both checked: the proposal
 * touches the new layer and nothing else. Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentRun, AgentState, DesignOption, ImageLayer, Layer, ProjectBundle } from '@thumbdesk/shared';
import type { TextRequest } from '../modules/agents/providers/index.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
// Fake agents make the options; one test switches the layout agent to the real one.
process.env.REAL_AGENTS = '';
process.env.TEXT_PROVIDER = 'claude-api';

const { configureFonts } = await import('../lib/render/fonts.js');
configureFonts();
const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const shared = await import('@thumbdesk/shared');
const images = await import('../lib/placeholder-images.js');
const providers = await import('../modules/agents/providers/index.js');
const registry = await import('../modules/agents/registry.js');

/** What the stub layout model answers; the test fills it with the layer ids. */
let layoutAnswer: Record<string, unknown> = {};
const layoutRequests: Array<TextRequest<unknown>> = [];
providers.setProvidersForTests({
  text: {
    async generate<T>(request: TextRequest<T>): Promise<T> {
      assert.equal(request.purpose, 'layout.place');
      layoutRequests.push(request as TextRequest<unknown>);
      return request.schema.parse(layoutAnswer);
    },
  },
});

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

let pid = '';
let option: DesignOption;
let bundle: ProjectBundle;

const optionNow = async () => (await call<DesignOption>('GET', `/design-options/${option.id}`)).json.data;

/** Adds the prop photo as a new layer at the top, as the Design screen's addPhoto does. */
async function addPhoto(isLocked = false): Promise<ImageLayer> {
  const source = bundle.sourceImages.find((s) => s.layerKind === 'prop');
  assert.ok(source);
  const layer: ImageLayer = {
    id: shared.uuidv7(),
    kind: 'image',
    name: 'Props · truck',
    isVisible: true,
    isLocked,
    opacity: 1,
    transform: { x: 500, y: 200, scaleX: 0.2, scaleY: 0.2, rotation: 0 },
    provenance: { origin: 'user_photo', sourceImageId: source.id },
    fileId: source.fileId,
  };
  const current = await optionNow();
  const res = await call('POST', `/design-options/${option.id}/patches`, { baseVersion: current.documentVersion, patch: [{ op: 'addLayer', layer, index: 0 }], summary: 'Placed photo truck.jpg as a new layer' });
  assert.equal(res.status, 200, JSON.stringify(res.json.error));
  return layer;
}

async function placeWithAi(layerId: string): Promise<AgentRun> {
  const started = await call<AgentRun>('POST', `/projects/${pid}/agent-runs`, { agentId: 'layout', optionId: option.id, input: { focusLayerId: layerId } });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(pid);
  return (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
}

/** The layers that differ between two documents, by id. */
function changedIds(before: Layer[], after: Layer[]): string[] {
  const ids = new Set([...before, ...after].map((l) => l.id));
  return [...ids].filter((id) => JSON.stringify(before.find((l) => l.id === id)) !== JSON.stringify(after.find((l) => l.id === id)));
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, organization_id, updated_by, name, style_notes) VALUES ('${shared.uuidv7()}', '01930000-0000-7000-8000-000000000001', 'system', 'Garage Zero', '')`);
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });

  pid = (await call<{ id: string }>('POST', '/projects', { fileName: 'Place with AI' })).json.data.id;
  await call('PATCH', `/projects/${pid}`, { description: 'Mặt người thợ ngạc nhiên. Chữ tối đa 3 từ.', videoTitle: 'First start after 20 years' });
  for (const [kind, data] of [
    ['character', await images.mechanicPhoto('#2F4A6B')],
    ['background', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
  ] as const) {
    assert.equal((await call('POST', `/projects/${pid}/source-images?layerKind=${kind}&fileName=${kind}.jpg`, undefined, { type: 'image/jpeg', data })).status, 201);
  }
  await call('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  await waitIdle(pid);
  // The prop photo arrives after the options, as one the user adds while designing.
  assert.equal((await call('POST', `/projects/${pid}/source-images?layerKind=prop&fileName=truck.jpg`, undefined, { type: 'image/jpeg', data: await images.truckPhoto('#8A2B22') })).status, 201);
  await waitIdle(pid);
  bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const selected = bundle.options.find((o) => o.id === bundle.project.selectedOptionId);
  assert.ok(selected);
  option = selected;
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('simulated: the proposal places only the new photo, and nothing changes until it is kept', async () => {
  const layer = await addPhoto();
  const before = await optionNow();
  const run = await placeWithAi(layer.id);
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  const patch = run.proposal?.patch ?? [];
  assert.ok(patch.length > 0);
  assert.ok(patch.every((op) => op.op === 'updateLayer' && op.layerId === layer.id), JSON.stringify(patch));
  assert.deepEqual((await optionNow()).document, before.document, 'an agent never writes to the design directly');

  const kept = await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'kept' });
  assert.equal(kept.status, 200, JSON.stringify(kept.json.error));
  const after = await optionNow();
  assert.deepEqual(changedIds(before.document.layers, after.document.layers), [layer.id]);
  const placed = after.document.layers.find((l) => l.id === layer.id);
  assert.equal(placed?.provenance.origin, 'user_photo', 'the photo stays the user\'s photo');
  assert.ok(placed?.provenance.editedBy?.includes('layout'));
});

test('real: whatever the model answers, only the new photo is moved, faded or clipped', async () => {
  registry.AGENTS.layout = registry.pickAgents(['layout']).layout;
  const layer = await addPhoto();
  const before = await optionNow();
  const others = before.document.layers.filter((l) => l.id !== layer.id && !l.isLocked);
  const other = others[0];
  assert.ok(other);
  layoutAnswer = {
    label: 'Truck on the right',
    note: 'Đặt xe bên phải.',
    moves: [
      { layerId: layer.id, x: 820, y: 360, scaleFactor: 3 },
      { layerId: other.id, x: 10, y: 10, scaleFactor: 0.5 },
    ],
    addPhotos: [{ photoId: bundle.sourceImages[0]?.id ?? '', x: 0, y: 0, width: 400 }],
    fades: [
      { layerId: layer.id, side: 'bottom', size: 0.25 },
      { layerId: other.id, side: 'left', size: 0.3 },
    ],
    groups: [{ name: 'Everything', layerIds: before.document.layers.map((l) => l.id) }],
    clips: [{ layerId: other.id, isClipped: true }],
  };
  const run = await placeWithAi(layer.id);
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.ok(layoutRequests.at(-1)?.prompt.includes(`photo layer ${layer.id}`), 'the model is told which layer to place');
  const patch = run.proposal?.patch ?? [];
  assert.ok(patch.every((op) => op.op === 'updateLayer' && op.layerId === layer.id), JSON.stringify(patch));
  const after = shared.applyPatch(before.document, patch);
  assert.deepEqual(changedIds(before.document.layers, after.layers), [layer.id]);
  const placed = after.layers.find((l) => l.id === layer.id);
  assert.equal(placed?.transform.x, 820);
  assert.ok(Math.abs((placed?.transform.scaleX ?? 0) - 0.6) < 1e-9, 'scale factor 3 is allowed when placing one photo');
  const fade = placed?.kind === 'image' ? placed.fades?.[0] : undefined;
  assert.deepEqual(fade && shared.fadePresetOf(fade), { preset: 'bottom', size: 0.25 });
  await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'discarded' });
});

test('a layer that is gone or locked is refused with the reason', async () => {
  const gone = await placeWithAi(shared.uuidv7());
  assert.equal(gone.status, 'failed');
  assert.match(gone.errorMessage ?? '', /Không thấy ảnh vừa thêm/);
  const locked = await addPhoto(true);
  const run = await placeWithAi(locked.id);
  assert.equal(run.status, 'failed');
  assert.match(run.errorMessage ?? '', /đang khoá/);
});
