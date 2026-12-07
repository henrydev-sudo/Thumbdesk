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
const files = await import('../modules/files/files.service.js');
const { runAs } = await import('../lib/request-context.js');
const { DIGINOVATE_ORG_ID } = await import('../plugins/current-user.js');
/** Reads a stored file the way a request of DIGINOVATE's owner would. */
const readFileBytes: typeof files.readFileBytes = (...args) => runAs({ userId: 'system', organizationId: DIGINOVATE_ORG_ID, role: 'org_owner' }, () => files.readFileBytes(...args));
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
  await sqlClient.unsafe(`INSERT INTO channels (id, organization_id, updated_by, name, style_notes) VALUES ('${shared.uuidv7()}', '01930000-0000-7000-8000-000000000001', 'system', 'Garage Zero', '')`);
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

test('a duplicate keeps the record of who made the layer; a copy that is not a copy is refused', async () => {
  const bundle = await bundleOf();
  const option = bundle.options.find((o) => o.id === bundle.project.selectedOptionId);
  assert.ok(option);
  const agentText = option.document.layers.find((l) => l.kind === 'text' && l.provenance.origin === 'agent');
  const cutOut = option.document.layers.find((l) => l.kind === 'image' && l.maskFileId !== undefined);
  assert.ok(agentText && cutOut, 'the option has text an agent wrote and a cut-out photo');
  const copyOf = (layer: Layer, id: string): Layer => ({ ...layer, id, name: `${layer.name} copy`, transform: { ...layer.transform, x: layer.transform.x + 24 }, provenance: { origin: 'user' } });

  const textCopyId = shared.uuidv7();
  const cutCopyId = shared.uuidv7();
  const copied = await call<{ option: DesignOption }>('POST', `/design-options/${option.id}/patches`, {
    baseVersion: option.documentVersion,
    patch: [
      { op: 'addLayer', layer: copyOf(agentText, textCopyId), index: 0, copyOf: agentText.id },
      // A cut-out carries a mask, which a hand-made layer may not; a checked copy may.
      { op: 'addLayer', layer: copyOf(cutOut, cutCopyId), index: 0, copyOf: cutOut.id },
    ],
    summary: 'Duplicated 2 layers',
  });
  assert.equal(copied.status, 200);
  const layers = copied.json.data.option.document.layers;
  const textCopy = layers.find((l) => l.id === textCopyId);
  const cutCopy = layers.find((l) => l.id === cutCopyId);
  assert.equal(textCopy?.provenance.origin, 'agent', 'an agent layer is never relabelled as the user\'s');
  assert.equal(textCopy?.provenance.agentId, agentText.provenance.agentId);
  assert.ok(textCopy?.provenance.editedBy?.includes('user'), 'the copying is noted as the user\'s edit');
  assert.equal(textCopy?.provenance.copyOf, agentText.id, 'the copy says which layer it copies');
  assert.equal(cutCopy?.provenance.origin, 'user_photo');
  assert.equal(cutCopy?.provenance.agentId, cutOut.provenance.agentId);
  assert.equal(cutCopy?.provenance.note, cutOut.provenance.note);
  assert.deepEqual(layers.find((l) => l.id === agentText.id)?.provenance, agentText.provenance, 'the copied layer is unchanged');

  const version = copied.json.data.option.documentVersion;
  const forged = await call('POST', `/design-options/${option.id}/patches`, {
    baseVersion: version,
    patch: [{ op: 'addLayer', layer: { ...copyOf(agentText, shared.uuidv7()), text: 'Not the same words' }, index: 0, copyOf: agentText.id }],
    summary: 'Duplicated',
  });
  assert.equal(forged.json.error?.code, 'VALIDATION_FAILED');
  const missing = await call('POST', `/design-options/${option.id}/patches`, {
    baseVersion: version,
    patch: [{ op: 'addLayer', layer: copyOf(agentText, shared.uuidv7()), index: 0, copyOf: 'no-such-layer' }],
    summary: 'Duplicated',
  });
  assert.equal(missing.json.error?.code, 'VALIDATION_FAILED');
  assert.equal((await optionOf(option.id)).documentVersion, version, 'refused patches change nothing');

  // Leave the option as the next tests expect it.
  await call('POST', `/design-options/${option.id}/undo`);
});

test('hand tools save layer data: a brush drawing, erased and softened parts of a photo, text layout; the photo file stays as uploaded', async () => {
  const bundle = await bundleOf();
  const option = bundle.options.find((o) => o.id === bundle.project.selectedOptionId);
  assert.ok(option);
  const photo = option.document.layers.find((l) => l.kind === 'image' && l.maskFileId !== undefined);
  const text = option.document.layers.find((l) => l.kind === 'text');
  assert.ok(photo && photo.kind === 'image' && text);
  const load = async (fileId: string) => (await readFileBytes(db, storage, fileId)).data;
  const fileBefore = sha(await load(photo.fileId));
  const pictureBefore = sha(await renderDocumentPng(option.document, load));

  const drawingId = shared.uuidv7();
  const drawing: Layer = { ...base, id: drawingId, kind: 'paint', name: 'Drawing', transform: at(200, 200), provenance: { origin: 'agent', agentId: 'idea' }, width: 300, height: 40, strokes: [{ points: [20, 20, 280, 20], width: 40, color: '#ff2d2d', isEraser: false }] };
  const saved = await call<{ option: DesignOption; event: DesignEvent }>('POST', `/design-options/${option.id}/patches`, {
    baseVersion: option.documentVersion,
    patch: [
      { op: 'addLayer', layer: drawing, index: 0 },
      { op: 'updateLayer', layerId: photo.id, changes: { cuts: [{ type: 'stroke', points: [0, 300, 4000, 300], width: 200 }, { type: 'area', points: [0, 0, 300, 0, 300, 300, 0, 300], isKept: false }], smooths: [{ points: [100, 500, 600, 500], width: 120, blur: 12 }], clones: [{ points: [200, 200, 260, 220], width: 40, dx: -30, dy: 12 }] } },
      { op: 'updateLayer', layerId: text.id, changes: { align: 'center', letterSpacing: 6, lineHeight: 1 } },
    ],
    summary: 'Drew, erased and set the text layout',
  });
  assert.equal(saved.status, 200);
  const doc = saved.json.data.option.document;
  assert.deepEqual(doc.layers.find((l) => l.id === drawingId)?.provenance, { origin: 'user' }, 'a drawing made by hand is the user\'s');
  const edited = doc.layers.find((l) => l.id === photo.id);
  assert.ok(edited?.kind === 'image' && edited.cuts?.length === 2 && edited.smooths?.length === 1 && edited.clones?.length === 1);
  assert.equal(edited.fileId, photo.fileId, 'the layer still points at the same stored photo');
  assert.equal(edited.provenance.origin, 'user_photo');
  assert.ok(edited.provenance.editedBy?.includes('user'));
  assert.equal(sha(await load(photo.fileId)), fileBefore, 'the stored photo is not changed by erasing');
  assert.notEqual(sha(await renderDocumentPng(doc, load)), pictureBefore, 'the server renderer draws the hand edits');

  // A text field does not go on a photo, and marks have limits.
  const wrongKind = await call('POST', `/design-options/${option.id}/patches`, { baseVersion: saved.json.data.option.documentVersion, patch: [{ op: 'updateLayer', layerId: photo.id, changes: { align: 'center' } }], summary: 'x' });
  assert.equal(wrongKind.json.error?.code, 'VALIDATION_FAILED');
  const tooMany = await call('POST', `/design-options/${option.id}/patches`, {
    baseVersion: saved.json.data.option.documentVersion,
    patch: [{ op: 'updateLayer', layerId: photo.id, changes: { cuts: Array.from({ length: shared.MAX_MARKS_PER_LAYER + 1 }, () => ({ type: 'stroke', points: [0, 0, 5, 5], width: 3 })) } }],
    summary: 'x',
  });
  assert.equal(tooMany.json.error?.code, 'VALIDATION_FAILED');
  const halfPixel = await call('POST', `/design-options/${option.id}/patches`, {
    baseVersion: saved.json.data.option.documentVersion,
    patch: [{ op: 'updateLayer', layerId: photo.id, changes: { clones: [{ points: [0, 0, 5, 5], width: 3, dx: 0.5, dy: 0 }] } }],
    summary: 'x',
  });
  assert.equal(halfPixel.json.error?.code, 'VALIDATION_FAILED', 'clone offsets are whole photo pixels');

  // Undo takes all of it back in one step.
  const undone = await call<{ option: DesignOption }>('POST', `/design-options/${option.id}/undo`);
  const back = undone.json.data.option.document.layers.find((l) => l.id === photo.id);
  assert.ok(back?.kind === 'image' && back.cuts === undefined && back.smooths === undefined && back.clones === undefined);
  assert.ok(!undone.json.data.option.document.layers.some((l) => l.id === drawingId));
});

/** Largest and average difference of two same-size PNGs, per channel value. */
async function pictureDiff(a: Buffer, b: Buffer): Promise<{ max: number; mean: number }> {
  const [x, y] = await Promise.all([sharp(a).raw().toBuffer(), sharp(b).raw().toBuffer()]);
  let max = 0;
  let sum = 0;
  for (let i = 0; i < x.length; i += 1) {
    const d = Math.abs((x[i] ?? 0) - (y[i] ?? 0));
    sum += d;
    if (d > max) max = d;
  }
  return { max, mean: sum / x.length };
}

test('layer effects are saved on the layer, drawn by the server, wrong values refused, and the photo file untouched', async () => {
  const bundle = await bundleOf();
  const option = await optionOf(bundle.project.selectedOptionId as string);
  const photo = option.document.layers.find((l) => l.kind === 'image');
  assert.ok(photo && photo.kind === 'image');
  const load = async (fileId: string) => (await readFileBytes(db, storage, fileId)).data;
  const fileBefore = sha(await load(photo.fileId));
  const before = sha(await renderDocumentPng(option.document, load));

  const bad = await call('POST', `/design-options/${option.id}/patches`, {
    baseVersion: option.documentVersion,
    patch: [{ op: 'updateLayer', layerId: photo.id, changes: { effects: [{ id: 'x', kind: 'stroke', isVisible: true, color: 'white', size: 10, opacity: 1 }] } }],
    summary: 'Bad outline',
  });
  assert.equal(bad.status, 400, 'colours are checked at the API');

  const effects = [
    { id: 'fx-1', kind: 'stroke', isVisible: true, color: '#FFFFFF', size: 12, opacity: 1 },
    { id: 'fx-2', kind: 'light', isVisible: true, brightness: 20, contrast: 0, saturation: 0, hue: 0 },
  ];
  const saved = await call<{ option: DesignOption; event: DesignEvent }>('POST', `/design-options/${option.id}/patches`, {
    baseVersion: option.documentVersion,
    patch: [{ op: 'updateLayer', layerId: photo.id, changes: { effects } }],
    summary: `Added outline to ${photo.name}`,
  });
  assert.equal(saved.status, 200);
  const edited = saved.json.data.option.document.layers.find((l) => l.id === photo.id);
  assert.ok(edited?.kind === 'image');
  assert.deepEqual(edited.effects, effects);
  assert.equal(saved.json.data.event.summary, `Added outline to ${photo.name}`);
  assert.notEqual(sha(await renderDocumentPng(saved.json.data.option.document, load)), before, 'the server draws the effects');
  assert.equal(sha(await load(photo.fileId)), fileBefore, 'effects never change the stored photo');

  const off = await call<{ option: DesignOption }>('POST', `/design-options/${option.id}/patches`, {
    baseVersion: saved.json.data.option.documentVersion,
    patch: [{ op: 'updateLayer', layerId: photo.id, changes: { effects: effects.map((e) => ({ ...e, isVisible: false })) } }],
    summary: `Hid the effects of ${photo.name}`,
  });
  assert.equal(sha(await renderDocumentPng(off.json.data.option.document, load)), before, 'hidden effects draw nothing');
});

test('merging hand edits makes a new picture: the photo keeps its original, text becomes a picture, undo brings it back', async () => {
  const bundle = await bundleOf();
  const option = bundle.options.find((o) => o.id === bundle.project.selectedOptionId);
  assert.ok(option);
  const photo = option.document.layers.find((l) => l.kind === 'image' && l.maskFileId !== undefined);
  const text = option.document.layers.find((l) => l.kind === 'text');
  assert.ok(photo?.kind === 'image' && text?.kind === 'text');
  const load = async (fileId: string) => (await readFileBytes(db, storage, fileId)).data;
  const originalBefore = sha(await load(photo.fileId));
  const post = <T>(url: string, body: unknown) => call<T>('POST', `/design-options/${option.id}${url}`, body);
  type Saved = { option: DesignOption; event: DesignEvent };

  const nothing = await post('/layers/' + photo.id + '/merge-edits', { baseVersion: option.documentVersion });
  assert.equal(nothing.json.error?.code, 'VALIDATION_FAILED', 'a photo without marks has nothing to merge');

  const marked = await post<Saved>('/patches', {
    baseVersion: option.documentVersion,
    patch: [
      { op: 'updateLayer', layerId: photo.id, changes: { cuts: [{ type: 'stroke', points: [0, 300, 4000, 300], width: 200 }], smooths: [{ points: [100, 500, 600, 500], width: 120, blur: 12 }], clones: [{ points: [200, 200, 260, 220], width: 40, dx: -30, dy: 12 }] } },
      { op: 'updateLayer', layerId: text.id, changes: { cuts: [{ type: 'stroke', points: [0, 0.5, 20, 0.5], width: 0.2 }] } },
    ],
    summary: 'Erased, softened and cloned',
  });
  assert.equal(marked.status, 200);
  const looked = await renderDocumentPng(marked.json.data.option.document, load);

  const stale = await post('/layers/' + photo.id + '/merge-edits', { baseVersion: option.documentVersion });
  assert.equal(stale.json.error?.code, 'DOCUMENT_VERSION_CONFLICT');
  const merged = await post<Saved>('/layers/' + photo.id + '/merge-edits', { baseVersion: marked.json.data.option.documentVersion });
  assert.equal(merged.status, 200, JSON.stringify(merged.json.error));
  assert.equal(merged.json.data.event.summary, `Merged 3 hand edits on ${photo.name} into a new picture`);
  const after = merged.json.data.option.document.layers.find((l) => l.id === photo.id);
  assert.ok(after?.kind === 'image' && after.editedFileId);
  assert.equal(after.fileId, photo.fileId, 'the layer still names its original photo');
  assert.equal(after.maskFileId, photo.maskFileId);
  assert.deepEqual([after.cuts, after.smooths, after.clones], [[], [], []], 'the merged marks are cleared');
  assert.equal(after.provenance.origin, 'user_photo');
  assert.equal(after.provenance.sourceImageId, photo.provenance.sourceImageId);
  assert.equal(sha(await load(photo.fileId)), originalBefore, 'the original photo is not changed');
  assert.notEqual(after.editedFileId, photo.fileId);
  const same = await pictureDiff(looked, await renderDocumentPng(merged.json.data.option.document, load));
  assert.ok(same.max <= 2, `the design looks the same after merging (largest difference ${same.max})`);

  // The merged file is the server's: it cannot be set or placed by hand.
  const version = merged.json.data.option.documentVersion;
  const byHand = await post('/patches', { baseVersion: version, patch: [{ op: 'updateLayer', layerId: photo.id, changes: { editedFileId: after.editedFileId } }], summary: 'x' });
  assert.equal(byHand.json.error?.code, 'VALIDATION_FAILED');
  const placed = await post('/patches', { baseVersion: version, patch: [{ op: 'addLayer', layer: { ...photo, id: shared.uuidv7(), fileId: after.editedFileId, maskFileId: undefined, cuts: undefined, smooths: undefined, clones: undefined }, index: 0 }], summary: 'x' });
  assert.equal(placed.json.error?.code, 'VALIDATION_FAILED');

  // A text layer becomes a picture in its place, keeping who made it.
  const index = merged.json.data.option.document.layers.findIndex((l) => l.id === text.id);
  const turned = await post<Saved>('/layers/' + text.id + '/merge-edits', { baseVersion: version });
  assert.equal(turned.status, 200, JSON.stringify(turned.json.error));
  const picture = turned.json.data.option.document.layers[index];
  assert.ok(picture?.kind === 'image' && picture.id === text.id && picture.name === text.name);
  assert.deepEqual(picture.provenance, text.provenance, 'provenance is never relabelled');
  const close = await pictureDiff(looked, await renderDocumentPng(turned.json.data.option.document, load));
  assert.ok(close.mean < 0.5, `the text looks the same as a picture (average difference ${close.mean.toFixed(3)})`);
  const rows = await sqlClient`SELECT layer_kind, marks_merged, from_file_id FROM merged_pictures WHERE option_id = ${option.id} ORDER BY created_at`;
  assert.deepEqual(rows.map((r) => [r.layer_kind, r.marks_merged, r.from_file_id]), [['image', 3, photo.fileId], ['text', 1, null]]);

  // Another photo drops the merged picture, which belongs to the first one.
  const swapped = shared.applyPatch(turned.json.data.option.document, [{ op: 'updateLayer', layerId: photo.id, changes: { fileId: 'another' } }]).layers.find((l) => l.id === photo.id);
  assert.ok(swapped?.kind === 'image' && swapped.editedFileId === undefined);

  // Undo brings the text back, then the marks.
  const undone = await call<Saved>('POST', `/design-options/${option.id}/undo`);
  assert.equal(undone.json.data.option.document.layers.find((l) => l.id === text.id)?.kind, 'text');
  const again = await call<Saved>('POST', `/design-options/${option.id}/undo`);
  const back = again.json.data.option.document.layers.find((l) => l.id === photo.id);
  assert.ok(back?.kind === 'image' && back.editedFileId === undefined && back.cuts?.length === 1);
  await call('POST', `/design-options/${option.id}/undo`);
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

test('looking at options writes no history; the first change on a picked option records the pick once (docs/08 #15)', async () => {
  const bundle = await bundleOf();
  const startId = bundle.project.selectedOptionId;
  const others = bundle.options.filter((o) => o.id !== startId);
  assert.ok(others.length >= 2, 'the create team made three options');
  const picks = async () => (await call<DesignEvent[]>('GET', `/projects/${pid}/events`)).json.data.filter((e) => e.action === 'option_selected');
  const before = (await picks()).length;

  for (const o of [...others, ...others]) assert.equal((await call('POST', `/projects/${pid}/select-option`, { optionId: o.id })).status, 204);
  assert.equal((await picks()).length, before, 'clicking through the options adds nothing');

  const target = others.at(-1)!;
  const option = await optionOf(target.id);
  const layer = option.document.layers[0]!;
  const first = await call<{ option: DesignOption }>('POST', `/design-options/${target.id}/patches`, { baseVersion: option.documentVersion, patch: [{ op: 'updateLayer', layerId: layer.id, changes: { opacity: 0.9 } }], summary: 'Set opacity to 90%' });
  assert.equal(first.status, 200);
  await call('POST', `/design-options/${target.id}/patches`, { baseVersion: first.json.data.option.documentVersion, patch: [{ op: 'updateLayer', layerId: layer.id, changes: { opacity: 0.8 } }], summary: 'Set opacity to 80%' });
  const after = await picks();
  assert.equal(after.length, before + 1, 'one pick for two edits');
  assert.equal(after.at(-1)?.optionId, target.id);
  assert.equal(after.at(-1)?.summary, `Picked option ${target.label}`);
  const events = (await call<DesignEvent[]>('GET', `/projects/${pid}/events`)).json.data;
  const pickIndex = events.findIndex((e) => e.id === after.at(-1)?.id);
  assert.equal(events[pickIndex + 1]?.summary, 'Set opacity to 90%', 'the pick sits just before the change it came with');

  // Another option: its first change records that pick; back on the target, undo records it again.
  assert.equal((await call('POST', `/projects/${pid}/select-option`, { optionId: startId })).status, 204);
  const start = await optionOf(startId!);
  const startLayer = start.document.layers[0]!;
  assert.equal((await call('POST', `/design-options/${startId}/patches`, { baseVersion: start.documentVersion, patch: [{ op: 'updateLayer', layerId: startLayer.id, changes: { opacity: 0.7 } }], summary: 'Set opacity to 70%' })).status, 200);
  assert.equal((await picks()).length, before + 2);
  assert.equal((await call('POST', `/projects/${pid}/select-option`, { optionId: target.id })).status, 204);
  assert.equal((await call('POST', `/design-options/${target.id}/undo`)).status, 200);
  const last = await picks();
  assert.equal(last.length, before + 3);
  assert.equal(last.at(-1)?.optionId, target.id);
});
