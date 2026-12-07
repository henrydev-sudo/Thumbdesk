/**
 * AI photo edits of the Image agent (docs/12 #1 and #11) through the HTTP API, on a stub
 * editor: no network, no keys. Each edit is a proposal; the picture is a new stored file and
 * the original never changes; Keep and Discard are logged; provenance says the AI made it;
 * without a fal.ai key the edits are refused before any credit is held; an organisation's own
 * fal.ai key pays only the software fee; face edits only on the user's photos, and the
 * ownership statement counts them. Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
// A real Claude agent makes the Image agent real, so its edits need a fal.ai key.
process.env.REAL_AGENTS = 'brief';
process.env.TEXT_PROVIDER = 'claude-api';
process.env.ANTHROPIC_API_KEY = 'stub-server-key';
process.env.CLAUDE_MODEL = 'stub-model';
process.env.FAL_KEY = '';
process.env.AUTH_MODE = 'accounts';
process.env.TOTP_ENCRYPTION_KEY = randomBytes(32).toString('base64');

const { configureFonts } = await import('../lib/render/fonts.js');
configureFonts();
const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const { and, asc, eq } = await import('drizzle-orm');
const schema = await import('../db/schema.js');
const shared = await import('@thumbdesk/shared');
const images = await import('../lib/placeholder-images.js');
const providers = await import('../modules/agents/providers/index.js');
const { recordModelUsage } = await import('../modules/agents/usage-meter.js');
const { env } = await import('../env.js');
const { createAccount } = await import('../modules/auth/auth.service.js');
const { base32Decode, totpCode, totpStep } = await import('../lib/totp.js');
const { areaMask, editProblem: editProblemWith, expressionPrompt, FACE_ONLY_ON_PEOPLE } = await import('../modules/agents/image/photo-edit.js');
const { simulatedPhotoEditor } = await import('../modules/agents/image/simulated-editor.js');
const { aiWorkCounts } = await import('../modules/exports/copyright.agent.js');
const { BLOCKED_EDIT_MESSAGE } = await import('../modules/agents/providers/fal.js');
const { NO_FAL_KEY_FOR_EDITS } = await import('../modules/agents/registry.js');

type AgentRun = import('@thumbdesk/shared').AgentRun;
type AgentState = import('@thumbdesk/shared').AgentState;
type CreditSummary = import('@thumbdesk/shared').CreditSummary;
type CreditPrices = import('@thumbdesk/shared').CreditPrices;
type DesignOption = import('@thumbdesk/shared').DesignOption;
type ImageLayer = import('@thumbdesk/shared').ImageLayer;
type Layer = import('@thumbdesk/shared').Layer;
type DesignDocument = import('@thumbdesk/shared').DesignDocument;
type PhotoEdit = import('@thumbdesk/shared').PhotoEdit;
type AgentsOverview = import('@thumbdesk/shared').AgentsOverview;
type Project = import('@thumbdesk/shared').Project;
type ProjectBundle = import('@thumbdesk/shared').ProjectBundle;
type CreateOrganizationResult = import('@thumbdesk/shared').CreateOrganizationResult;
type PhotoEditor = import('../modules/agents/providers/index.js').PhotoEditor;

const BRIEF = { emotion: 'surprised', maxWords: 2, mainColor: 'red', mustHave: [], summary: 'ngạc nhiên · tối đa 2 từ' };
const PASSWORD = 'correct horse battery 42';
const OWN_FAL_KEY = 'fal-test-key-0000000000000000wxyz';

/** What the stub editor was asked, newest last. */
const calls: Array<{ op: string; width: number; height: number; mask?: Buffer; prompt?: string; canvas?: { width: number; height: number }; place?: { x: number; y: number }; apiKey?: string }> = [];

const solid = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();

/** A stand-in for fal.ai: plain colours at the size a model would answer, one priced call each. */
function stubEditor(apiKey?: string): PhotoEditor {
  const used = (model: string) => recordModelUsage({ model });
  return {
    kind: 'model',
    async expand({ image, width, height, canvas, place }) {
      calls.push({ op: 'expand', width, height, canvas, place, ...(apiKey ? { apiKey } : {}) });
      assert.equal((await sharp(image).metadata()).width, width, 'the picture is sent at the size it says');
      used('fal-ai/bria/expand');
      return solid(canvas.width, canvas.height, '#2E8B57');
    },
    async erase({ mask, width, height }) {
      calls.push({ op: 'erase', width, height, mask });
      used('fal-ai/bria/eraser');
      return solid(width, height, '#FF0000');
    },
    async upscale({ width, height }) {
      calls.push({ op: 'upscale', width, height });
      used('fal-ai/clarity-upscaler');
      return solid(width * 2, height * 2, '#3060C0');
    },
    async instruct({ width, height, prompt }) {
      calls.push({ op: 'instruct', width, height, prompt });
      used('fal-ai/flux-pro/kontext');
      // A blocked answer comes back black, as some models send it.
      return prompt.includes('BLOCK ME') ? solid(width, height, '#000000') : solid(width, height, '#C08040');
    },
  };
}

providers.setProvidersForTests({
  text: {
    async generate(request) {
      recordModelUsage({ model: 'stub-model', inputTokens: 100, outputTokens: 20, cacheReadTokens: 0 });
      if (request.purpose === 'image.prompt') return request.schema.parse({ pictureKind: 'object', prompt: 'A red toolbox', name: 'Red toolbox', note: 'Hộp đồ nghề đỏ.' });
      return request.schema.parse(BRIEF);
    },
  },
  generator: { kind: 'photo', generate: async ({ width, height }) => solid(width, height, '#E07A2E') },
  image: { subjectMask: async () => sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#FFFFFF' } }).png().toBuffer() },
  photoEditor: stubEditor(),
  ownPhotoEditor: (apiKey) => stubEditor(apiKey),
});

let app: FastifyInstance;
let ip = 0;
let adminCookie = '';
let ownerCookie = '';
let orgId = '';
let pid = '';
let optionId = '';
let barnId = '';
let mechanicId = '';

type Res<T> = { status: number; body: { data: T; error?: { code: string; message: string } }; cookie: string | null; raw: Buffer };

async function call<T = unknown>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, options: { body?: unknown; cookie?: string | null; file?: { type: string; data: Buffer } } = {}): Promise<Res<T>> {
  const cookie = options.cookie === undefined ? ownerCookie : options.cookie;
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(options.file ? { payload: options.file.data } : options.body !== undefined ? { payload: options.body as object } : {}),
    headers: { ...(cookie ? { cookie } : {}), ...(options.file ? { 'content-type': options.file.type } : {}) },
    remoteAddress: `10.6.0.${++ip % 250}`,
  });
  const header = res.headers['set-cookie'];
  const pair = (typeof header === 'string' ? header : Array.isArray(header) ? header[0] : undefined)?.split(';')[0] ?? null;
  const isJson = String(res.headers['content-type'] ?? '').includes('json');
  return { status: res.statusCode, body: isJson && res.body ? JSON.parse(res.body) : {}, cookie: pair && !pair.endsWith('=') ? pair : null, raw: res.rawPayload };
}

async function activate(email: string, temporaryPassword: string): Promise<string> {
  const login = await call('POST', '/auth/login', { body: { email, password: temporaryPassword }, cookie: null });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const changed = await call('POST', '/auth/password', { body: { currentPassword: temporaryPassword, newPassword: PASSWORD }, cookie: login.cookie });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  const setup = await call<{ secret: string }>('POST', '/auth/totp/setup', { cookie: changed.cookie });
  const enabled = await call('POST', '/auth/totp/enable', { body: { code: totpCode(base32Decode(setup.body.data.secret), totpStep(Date.now())) }, cookie: changed.cookie });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  return enabled.cookie ?? '';
}

async function waitIdle(): Promise<void> {
  for (let i = 0; i < 500; i += 1) {
    const state = (await call<AgentState>('GET', `/projects/${pid}/agent-state`)).body.data;
    if (!state.runningAgentId && state.activeTeamRun?.status !== 'running') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('agents did not finish');
}

/** Starts an edit and waits for its run to finish. */
async function runEdit(edit: Record<string, unknown>): Promise<AgentRun> {
  const started = await call<AgentRun>('POST', `/projects/${pid}/agent-runs`, { body: { agentId: 'image', optionId, input: { edit } } });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let i = 0; i < 500; i += 1) {
    const now = (await call<AgentRun>('GET', `/agent-runs/${started.body.data.id}`)).body.data;
    if (now.status !== 'running') return now;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('run never finished');
}

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const optionNow = async () => (await call<DesignOption>('GET', `/design-options/${optionId}`)).body.data;
const layerIn = (option: DesignOption, id: string) => option.document.layers.find((l) => l.id === id);
const balance = async () => (await call<CreditSummary>('GET', '/credits/summary')).body.data.organizationBalanceMc;
const runRow = async (runId: string) => (await db.select().from(schema.agentRuns).where(eq(schema.agentRuns.id, runId)))[0];
const fileBytes = async (fileId: string) => (await call('GET', `/files/${fileId}`)).raw;
const eventsOf = async () => db.select().from(schema.designEvents).where(eq(schema.designEvents.optionId, optionId)).orderBy(asc(schema.designEvents.id));
/** editProblem with the project's photos, which say which layers are people. */
const editProblem = async (document: DesignDocument, edit: PhotoEdit) => editProblemWith(document, edit, (await call<ProjectBundle>('GET', `/projects/${pid}`)).body.data.sourceImages);
const setFalKey = (key: string) => {
  (env as { FAL_KEY?: string }).FAL_KEY = key;
};

/** The edit's two operations: the new picture just above the photo, and the photo hidden. */
function editOps(run: AgentRun, original: Layer) {
  const ops = run.proposal?.patch ?? [];
  assert.equal(ops.length, 2, JSON.stringify(ops));
  const [add, hide] = ops;
  assert.ok(add?.op === 'addLayer' && add.layer.kind === 'image');
  assert.deepEqual(hide, { op: 'updateLayer', layerId: original.id, changes: { isVisible: false } });
  return add.layer;
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
  const admin = await createAccount({ name: 'Ops', email: 'ops@example.com', role: 'platform_admin', organizationId: null }, null, { ip: null, userAgent: null });
  adminCookie = await activate('ops@example.com', admin.temporaryPassword);
  const made = await call<CreateOrganizationResult>('POST', '/admin/organizations', { body: { name: 'Studio P', ownerName: 'Phuong Owner', ownerEmail: 'phuong@example.com' }, cookie: adminCookie });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  orgId = made.body.data.organization.id;
  ownerCookie = await activate('phuong@example.com', made.body.data.owner.temporaryPassword);
  const prices = await call<CreditPrices>('PUT', '/admin/credit-prices', {
    body: {
      baseVersion: 0,
      prices: {},
      ownKeyPercent: 30,
      modelPrices: {
        'stub-model': { inputUsdPerMTok: 3, outputUsdPerMTok: 15, cacheReadUsdPerMTok: 0.3 },
        'fal-ai/bria/expand': { inputUsdPerMTok: 0, outputUsdPerMTok: 0, cacheReadUsdPerMTok: 0, usdPerCall: 0.04 },
      },
    },
    cookie: adminCookie,
  });
  assert.equal(prices.status, 200, JSON.stringify(prices.body));
  const granted = await call('POST', `/admin/organizations/${orgId}/credits`, { body: { kind: 'grant', amountMc: 5000, reference: 'UNC-12', idempotencyKey: randomUUID() }, cookie: adminCookie });
  assert.equal(granted.status, 201, JSON.stringify(granted.body));

  pid = (await call<Project>('POST', '/projects', { body: { fileName: 'photo edits' } })).body.data.id;
  await call('PATCH', `/projects/${pid}`, { body: { description: 'Người thợ ngạc nhiên trong nhà kho', videoTitle: 'Xe nằm kho 20 năm nổ máy lại' } });
  for (const [kind, name, data] of [
    ['character', 'IMG_1.jpg', await images.mechanicPhoto('#2F4A6B')],
    ['background', 'IMG_2.jpg', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
  ] as const) {
    const up = await call('POST', `/projects/${pid}/source-images?layerKind=${kind}&fileName=${name}`, { file: { type: 'image/jpeg', data } });
    assert.equal(up.status, 201, JSON.stringify(up.body));
  }
  assert.equal((await call('POST', `/projects/${pid}/team-runs`, { body: { team: 'create' } })).status, 202);
  await waitIdle();
  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).body.data;
  optionId = bundle.project.selectedOptionId ?? '';
  const option = await optionNow();
  const photos = option.document.layers.filter((l): l is ImageLayer => l.kind === 'image' && l.provenance.origin === 'user_photo');
  const sourceOf = (l: ImageLayer) => bundle.sourceImages.find((s) => s.id === l.provenance.sourceImageId);
  const barn = photos.find((l) => sourceOf(l)?.layerKind === 'background');
  const mechanic = photos.find((l) => sourceOf(l)?.layerKind === 'character');
  assert.ok(barn && mechanic, 'the create team placed both photos');
  barnId = barn.id;
  mechanicId = mechanic.id;
  // The background shrunk to the top-left quarter, so there is something to expand.
  const moved = await call('POST', `/design-options/${optionId}/patches`, {
    body: { baseVersion: option.documentVersion, patch: [{ op: 'updateLayer', layerId: barnId, changes: { transform: { x: 0, y: 0, scaleX: 0.5, scaleY: 0.5, rotation: 0 }, isLocked: false, isVisible: true } }], summary: 'Shrank the background' },
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
});

after(async () => {
  setFalKey('');
  await app?.close();
  await sqlClient.end();
});

test('without a fal.ai key the edits are refused with the reason, before any credit is held', async () => {
  const state = (await call<AgentState>('GET', `/projects/${pid}/agent-state`)).body.data;
  assert.deepEqual(state.photoEdits, { isAvailable: false, isSimulated: false, reason: NO_FAL_KEY_FOR_EDITS });
  const before = await balance();
  const runsBefore = (await db.select().from(schema.agentRuns)).length;
  const refused = await call('POST', `/projects/${pid}/agent-runs`, { body: { agentId: 'image', optionId, input: { edit: { kind: 'sharpen', layerId: barnId } } } });
  assert.equal(refused.status, 400, JSON.stringify(refused.body));
  assert.equal(refused.body.error?.message, NO_FAL_KEY_FOR_EDITS);
  assert.equal(await balance(), before, 'nothing held');
  assert.equal((await db.select().from(schema.agentRuns)).length, runsBefore, 'no run was created');
  assert.equal(calls.length, 0, 'the editor was not called');
});

test('expand: a proposal with a new stored file above the photo; the original is untouched; Keep is logged and the layer says the AI made it', async () => {
  setFalKey('stub-fal-key');
  assert.deepEqual((await call<AgentState>('GET', `/projects/${pid}/agent-state`)).body.data.photoEdits, { isAvailable: true, isSimulated: false, reason: null });
  const option = await optionNow();
  const barn = layerIn(option, barnId);
  assert.ok(barn?.kind === 'image');
  const originalBytes = await fileBytes(barn.fileId);
  const [originalRow] = await db.select().from(schema.files).where(eq(schema.files.id, barn.fileId));
  const before = await balance();

  const run = await runEdit({ kind: 'expand', layerId: barnId });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  // 1600 × 900 at half size covers 800 × 450: the picture grows to 2560 × 1440, sent at 0.8 to stay under 2048.
  assert.deepEqual(calls.at(-1), { op: 'expand', width: 1280, height: 720, canvas: { width: 2048, height: 1152 }, place: { x: 0, y: 0 } });
  const layer = editOps(run, barn);
  const add = run.proposal?.patch?.[0];
  assert.equal(add?.op === 'addLayer' ? add.index : -1, option.document.layers.findIndex((l) => l.id === barnId), 'just above the photo');
  assert.deepEqual(layer.provenance, { origin: 'agent', agentId: 'image', note: 'AI edit: expand', sourceImageId: barn.provenance.sourceImageId });
  assert.equal(layer.name, `${barn.name} · AI expanded`);
  assert.deepEqual(layer.transform, { x: 0, y: 0, scaleX: 0.625, scaleY: 0.625, rotation: 0 }, 'it covers the 1280 × 720 frame');
  assert.equal(run.proposal?.label, 'Image agent · AI edit: expand');
  assert.equal((await optionNow()).documentVersion, option.documentVersion, 'nothing changes before the user decides');

  // The result is a new file, stored once with its sha256; the original is the same bytes as before.
  assert.ok(layer.kind === 'image');
  const newBytes = await fileBytes(layer.fileId);
  const [newRow] = await db.select().from(schema.files).where(eq(schema.files.id, layer.fileId));
  assert.notEqual(layer.fileId, barn.fileId);
  assert.equal(newRow?.sha256, sha(newBytes));
  assert.deepEqual([(await sharp(newBytes).metadata()).width, (await sharp(newBytes).metadata()).height], [2048, 1152]);
  assert.equal(sha(await fileBytes(barn.fileId)), sha(originalBytes), 'the original file never changes');
  const [originalAfter] = await db.select().from(schema.files).where(eq(schema.files.id, barn.fileId));
  assert.equal(originalAfter?.sha256, originalRow?.sha256);

  // Credits: the photo edit price, and the fal.ai call priced on the Admin page.
  const row = await runRow(run.id);
  assert.equal(row?.creditMc, shared.DEFAULT_PRICES_MC.photo_edit);
  assert.equal(row?.usesOwnKey, false);
  assert.equal(row?.model, 'fal-ai/bria/expand');
  assert.equal(row?.costMicroUsd, 40_000, '0.04 USD per call');
  assert.equal(await balance(), before - shared.DEFAULT_PRICES_MC.photo_edit);
  const entries = await db.select().from(schema.creditEntries).where(eq(schema.creditEntries.agentRunId, run.id));
  const kinds = entries.map((e) => e.kind);
  assert.ok(kinds.includes('hold') && kinds.includes('spend'), `held, then charged: ${kinds.join(', ')}`);

  const eventsBefore = (await eventsOf()).length;
  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { body: { decision: 'kept' } })).status, 200);
  const kept = await optionNow();
  const keptLayer = layerIn(kept, layer.id);
  assert.equal(keptLayer?.provenance.origin, 'agent', 'never relabeled as the user');
  assert.equal(keptLayer?.provenance.agentId, 'image');
  assert.ok(keptLayer?.provenance.approvedByUserId, 'agent, approved by the user');
  assert.equal(keptLayer?.provenance.note, 'AI edit: expand');
  const hidden = layerIn(kept, barnId);
  assert.equal(hidden?.isVisible, false, 'the photo stays, hidden under the new layer');
  assert.equal(hidden?.provenance.origin, 'user_photo', 'the photo is still the user\'s photo');
  assert.equal(hidden?.kind === 'image' ? hidden.fileId : null, barn.fileId);
  const logged = (await eventsOf()).slice(eventsBefore);
  assert.deepEqual(
    logged.map((e) => [e.actorType, e.agentId, e.action, e.summary]),
    [
      ['user', 'image', 'decision', 'Kept: Image agent · AI edit: expand'],
      ['agent', 'image', logged[1]?.action, 'AI edit: expand'],
    ],
  );
  assert.equal(logged[1]?.prevHash, logged[0]?.hash, 'the history stays one chain');
});

test('remove with AI: the mask is the outline drawn on the canvas, only that area changes, Discard is logged and changes nothing', async () => {
  // The outline in canvas units, and the same area in the picture's own pixels.
  const mask = await areaMask({ x: 100, y: 50, scaleX: 0.5, scaleY: 0.5, rotation: 0 }, [150, 100, 250, 100, 250, 200, 150, 200], 800, 600);
  const { data, info } = await sharp(mask).greyscale().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => data[y * info.width + x];
  assert.deepEqual([info.width, info.height], [800, 600]);
  assert.equal(at(200, 200), 255, 'inside the outline');
  assert.equal(at(110, 110), 255, 'near the inside edge');
  assert.equal(at(50, 50), 0, 'outside');
  assert.equal(at(400, 400), 0, 'outside');
  assert.equal(at(330, 200), 0, 'past the few pixels the outline grows by');

  // Through the API, on the expanded picture: an outline in the middle of the frame.
  const option = await optionNow();
  const expanded = option.document.layers.find((l) => l.kind === 'image' && l.provenance.note === 'AI edit: expand');
  assert.ok(expanded?.kind === 'image');
  const run = await runEdit({ kind: 'remove', layerId: expanded.id, area: [600, 300, 700, 300, 700, 400, 600, 400] });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  const sent = calls.at(-1);
  assert.equal(sent?.op, 'erase');
  assert.ok(sent.mask);
  const m = await sharp(sent.mask).greyscale().raw().toBuffer({ resolveWithObject: true });
  const mAt = (x: number, y: number) => m.data[y * m.info.width + x];
  // Canvas 650,350 is picture pixel 650 / 0.625 = 1040, 560.
  assert.equal(mAt(1040, 560), 255);
  assert.equal(mAt(100, 100), 0);
  const layer = editOps(run, expanded);
  assert.equal(layer.provenance.note, 'AI edit: expand · AI edit: remove', 'the earlier edit is still named');
  assert.equal(layer.provenance.sourceImageId, expanded.provenance.sourceImageId);
  assert.ok(layer.kind === 'image');
  const picture = await sharp(await fileBytes(layer.fileId)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = (x: number, y: number) => Array.from(picture.data.subarray((y * picture.info.width + x) * 3, (y * picture.info.width + x) * 3 + 3));
  assert.deepEqual(px(1040, 560), [255, 0, 0], 'the outlined area is repainted');
  assert.deepEqual(px(100, 100), [0x2e, 0x8b, 0x57], 'the rest keeps its own pixels');

  const version = (await optionNow()).documentVersion;
  const eventsBefore = (await eventsOf()).length;
  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { body: { decision: 'discarded' } })).status, 200);
  const after = await optionNow();
  assert.equal(after.documentVersion, version, 'Discard leaves the design as it was');
  assert.ok(!layerIn(after, layer.id));
  const logged = (await eventsOf()).slice(eventsBefore);
  assert.deepEqual(logged.map((e) => [e.actorType, e.action, e.summary]), [['user', 'decision', 'Discarded: Image agent · AI edit: remove']]);

  const outside = await call('POST', `/projects/${pid}/agent-runs`, { body: { agentId: 'image', optionId, input: { edit: { kind: 'remove', layerId: expanded.id } } } });
  assert.equal(outside.status, 400, 'remove needs an outline');
});

test('sharpen doubles the picture at half the scale, so it stays the same size on the canvas', async () => {
  const option = await optionNow();
  const mechanic = layerIn(option, mechanicId);
  assert.ok(mechanic?.kind === 'image');
  const run = await runEdit({ kind: 'sharpen', layerId: mechanicId });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  const layer = editOps(run, mechanic);
  assert.equal(layer.transform.scaleX, Math.round((mechanic.transform.scaleX / 2) * 10000) / 10000);
  assert.ok(layer.kind === 'image');
  const meta = await sharp(await fileBytes(layer.fileId)).metadata();
  assert.deepEqual([meta.width, meta.height], [2000, 2600]);
  assert.equal(layer.maskFileId, undefined, 'the cut-out is baked into the new picture, not carried as a mask');
  assert.ok(mechanic.maskFileId, 'the create team cut the person out');
  const alpha = await sharp(await fileBytes(layer.fileId)).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  assert.equal(alpha.info.channels, 1);
  assert.ok(alpha.data.filter((v) => v < 128).length > alpha.data.length * 0.2, 'the see-through part of the cut-out is kept');
  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { body: { decision: 'discarded' } })).status, 200);
});

test('face edits: only on photos of a person, priced as face edits, blocked results fail, and the ownership statement counts and warns', async () => {
  // A picture the Image agent drew is not a person's photo.
  const drawn = await call<AgentRun>('POST', `/projects/${pid}/agent-runs`, { body: { agentId: 'image', optionId, input: { request: 'vẽ hộp đồ nghề' } } });
  assert.equal(drawn.status, 202, JSON.stringify(drawn.body));
  await waitIdle();
  const drawnRun = (await call<AgentRun>('GET', `/agent-runs/${drawn.body.data.id}`)).body.data;
  assert.equal(drawnRun.status, 'done', drawnRun.errorMessage ?? '');
  assert.equal((await call('POST', `/agent-runs/${drawnRun.id}/decision`, { body: { decision: 'kept' } })).status, 200);
  const option = await optionNow();
  const picture = option.document.layers.find((l) => l.kind === 'image' && l.provenance.note === 'AI picture');
  assert.ok(picture);
  const refused = await call('POST', `/projects/${pid}/agent-runs`, { body: { agentId: 'image', optionId, input: { edit: { kind: 'expression', layerId: picture.id, expression: 'happy' } } } });
  assert.equal(refused.status, 400);
  assert.equal(refused.body.error?.message, FACE_ONLY_ON_PEOPLE);
  assert.equal(await editProblem(option.document, { kind: 'relight', layerId: picture.id }), FACE_ONLY_ON_PEOPLE);
  assert.equal(await editProblem(option.document, { kind: 'sharpen', layerId: picture.id }), null, 'other edits work on any picture');
  // The user's own background photo (and an AI edit of it) is not a person either.
  const background = option.document.layers.find((l) => l.kind === 'image' && l.isVisible && l.provenance.note === 'AI edit: expand');
  assert.ok(background);
  const notPerson = await call('POST', `/projects/${pid}/agent-runs`, { body: { agentId: 'image', optionId, input: { edit: { kind: 'relight', layerId: background.id } } } });
  assert.equal(notPerson.status, 400);
  assert.equal(notPerson.body.error?.message, FACE_ONLY_ON_PEOPLE);
  assert.equal(shared.isPersonPhoto(background, (await call<ProjectBundle>('GET', `/projects/${pid}`)).body.data.sourceImages), false);

  const mechanic = layerIn(option, mechanicId);
  assert.ok(mechanic?.kind === 'image');
  const before = await balance();
  const run = await runEdit({ kind: 'expression', layerId: mechanicId, expression: 'surprised', request: 'tay ôm má' });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.equal(calls.at(-1)?.prompt, expressionPrompt('surprised', 'tay ôm má'));
  assert.match(calls.at(-1)?.prompt ?? '', /Keep the same person and identity/);
  const layer = editOps(run, mechanic);
  assert.equal(layer.provenance.note, 'AI edited face: expression');
  assert.equal(run.proposal?.label, 'Image agent · AI edited face: expression (more surprised)');
  assert.match(run.proposal?.note ?? '', /Khuôn mặt đã bị AI sửa/);
  assert.equal((await runRow(run.id))?.creditMc, shared.DEFAULT_PRICES_MC.face_edit);
  assert.equal(await balance(), before - shared.DEFAULT_PRICES_MC.face_edit);
  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { body: { decision: 'kept' } })).status, 200);

  // A face edit of an edited photo is still a face edit of the user's photo.
  const relit = await runEdit({ kind: 'relight', layerId: layer.id });
  assert.equal(relit.status, 'done', relit.errorMessage ?? '');
  assert.match(calls.at(-1)?.prompt ?? '', /^Relight the person so the light on them matches the scene: .+ light .+#[0-9a-f]{6}/);
  const relitLayer = editOps(relit, layer);
  assert.equal(relitLayer.provenance.note, 'AI edited face: expression · AI edited face: relight');
  assert.equal(relitLayer.provenance.sourceImageId, mechanic.provenance.sourceImageId);
  assert.equal((await call('POST', `/agent-runs/${relit.id}/decision`, { body: { decision: 'kept' } })).status, 200);

  // The safety checker's answer fails the run; the picture does not change and nothing is charged.
  const balanceBefore = await balance();
  const blocked = await runEdit({ kind: 'expression', layerId: relitLayer.id, request: 'BLOCK ME' });
  assert.equal(blocked.status, 'failed');
  assert.equal(blocked.errorMessage, BLOCKED_EDIT_MESSAGE);
  assert.deepEqual(blocked.photoEdit, { kind: 'expression', layerId: relitLayer.id, request: 'BLOCK ME' }, 'the failed run says which edit, so Try again runs the same one');
  assert.equal(await balance(), balanceBefore);

  // The ownership statement: the drawn picture, the expanded background, two face edits (one hidden).
  const final = await optionNow();
  assert.deepEqual(aiWorkCounts(final.document.layers), { aiPictures: 1, aiEdited: 3, aiFaces: 2 });
  assert.deepEqual(shared.photoEditCounts(final.document.layers), { edited: 3, faces: 2 });
});

test("an organisation's own fal.ai key does the edits and is charged only the software fee", async () => {
  setFalKey('');
  const saved = await call('PUT', '/team/ai-keys/fal', { body: { key: OWN_FAL_KEY } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const summary = (await call<CreditSummary>('GET', '/credits/summary')).body.data;
  assert.ok(summary.ownKeyKeys.includes('photo_edit') && summary.ownKeyKeys.includes('face_edit'));
  assert.ok(!summary.ownKeyKeys.includes('brief'), 'a fal.ai key does not make Claude work own-key');
  assert.equal(summary.prices.photo_edit, Math.round((shared.DEFAULT_PRICES_MC.photo_edit * 30) / 100));
  assert.deepEqual((await call<AgentState>('GET', `/projects/${pid}/agent-state`)).body.data.photoEdits, { isAvailable: true, isSimulated: false, reason: null });

  const option = await optionNow();
  const visibleBarn = option.document.layers.find((l) => l.kind === 'image' && l.isVisible && l.provenance.note === 'AI edit: expand');
  assert.ok(visibleBarn);
  // Moved off the frame's corner so it needs expanding again.
  const moved = await call('POST', `/design-options/${optionId}/patches`, {
    body: { baseVersion: option.documentVersion, patch: [{ op: 'updateLayer', layerId: visibleBarn.id, changes: { transform: { x: 200, y: 100, scaleX: 0.3, scaleY: 0.3, rotation: 0 } } }], summary: 'Shrank the picture' },
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  const before = await balance();
  const run = await runEdit({ kind: 'expand', layerId: visibleBarn.id });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.equal(calls.at(-1)?.apiKey, OWN_FAL_KEY, "the organisation's key was used");
  const row = await runRow(run.id);
  assert.equal(row?.usesOwnKey, true);
  assert.equal(row?.creditMc, 18, '30 percent of 0.06 credit');
  assert.equal(await balance(), before - 18);
  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { body: { decision: 'discarded' } })).status, 200);
  assert.equal((await call('DELETE', '/team/ai-keys/fal')).status, 200);
});

test('edits use fal.ai only: real with a fal.ai key even when the Image agent is simulated, stand-ins only without a key', async () => {
  const imageVersion = async () => (await call<AgentsOverview>('GET', '/agents')).body.data.agents.find((a) => a.agentId === 'image')?.settings.version ?? 0;
  const setImageMode = async (mode: 'simulated' | 'auto') => {
    const saved = await call('PUT', '/agents/image/settings', { body: { baseVersion: await imageVersion(), mode, textModel: '', imageModel: '', instructions: '', examples: [] } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
  };
  setFalKey('');
  await setImageMode('simulated');
  try {
    const option = await optionNow();
    const person = option.document.layers.find((l) => l.kind === 'image' && l.isVisible && l.provenance.note === 'AI edited face: expression · AI edited face: relight');
    assert.ok(person);
    const stateOf = async () => (await call<AgentState>('GET', `/projects/${pid}/agent-state`)).body.data.photoEdits;

    // No fal.ai key and a simulated Image agent: a labelled stand-in, free.
    assert.deepEqual(await stateOf(), { isAvailable: true, isSimulated: true, reason: null });
    const callsBefore = calls.length;
    const balanceBefore = await balance();
    const simulated = await runEdit({ kind: 'sharpen', layerId: person.id });
    assert.equal(simulated.status, 'done', simulated.errorMessage ?? '');
    assert.equal(calls.length, callsBefore, 'no model was called');
    assert.match(editOps(simulated, person).provenance.note ?? '', /Simulated AI edit: sharpen$/);
    assert.equal((await runRow(simulated.id))?.creditMc ?? null, null);
    assert.equal(await balance(), balanceBefore);
    assert.equal((await call('POST', `/agent-runs/${simulated.id}/decision`, { body: { decision: 'discarded' } })).status, 200);

    // The server's fal.ai key: real and charged, whatever the Image agent's mode.
    setFalKey('stub-fal-key');
    assert.deepEqual(await stateOf(), { isAvailable: true, isSimulated: false, reason: null });
    const real = await runEdit({ kind: 'sharpen', layerId: person.id });
    assert.equal(real.status, 'done', real.errorMessage ?? '');
    assert.equal(calls.at(-1)?.op, 'upscale');
    assert.match(editOps(real, person).provenance.note ?? '', / · AI edit: sharpen$/);
    assert.equal((await runRow(real.id))?.creditMc, shared.DEFAULT_PRICES_MC.photo_edit);
    assert.equal((await call('POST', `/agent-runs/${real.id}/decision`, { body: { decision: 'discarded' } })).status, 200);

    // The organisation's own fal.ai key, with no Claude key of its own: real, only the fee.
    setFalKey('');
    assert.equal((await call('PUT', '/team/ai-keys/fal', { body: { key: OWN_FAL_KEY } })).status, 200);
    const own = await runEdit({ kind: 'relight', layerId: person.id });
    assert.equal(own.status, 'done', own.errorMessage ?? '');
    assert.equal(calls.at(-1)?.op, 'instruct');
    const row = await runRow(own.id);
    assert.deepEqual([row?.usesOwnKey, row?.creditMc], [true, Math.round((shared.DEFAULT_PRICES_MC.face_edit * 30) / 100)]);
    assert.equal((await call('POST', `/agent-runs/${own.id}/decision`, { body: { decision: 'discarded' } })).status, 200);
    assert.equal((await call('DELETE', '/team/ai-keys/fal')).status, 200);
  } finally {
    setFalKey('');
    await setImageMode('auto');
  }
  // Back to a real Image agent with no key: refused again.
  assert.equal((await call<AgentState>('GET', `/projects/${pid}/agent-state`)).body.data.photoEdits?.isAvailable, false);
});

test('edits refuse locked, hidden and missing layers; the simulated editor labels its stand-ins', async () => {
  const option = await optionNow();
  const hidden = option.document.layers.find((l) => l.id === barnId);
  assert.ok(hidden);
  assert.match((await editProblem(option.document, { kind: 'sharpen', layerId: barnId })) ?? '', /Layer đang ẩn/);
  assert.match((await editProblem(option.document, { kind: 'sharpen', layerId: 'nope' })) ?? '', /Không thấy layer/);
  const locked = { ...option.document, layers: option.document.layers.map((l) => (l.id === mechanicId ? { ...l, isLocked: true, isVisible: true } : l)) };
  assert.match((await editProblem(locked, { kind: 'sharpen', layerId: mechanicId })) ?? '', /Layer đang khoá/);
  const text = option.document.layers.find((l) => l.kind === 'text');
  if (text) assert.match((await editProblem(option.document, { kind: 'sharpen', layerId: text.id })) ?? '', /chỉ dùng cho layer ảnh/);
  assert.equal(shared.photoEditSchema.safeParse({ kind: 'expression', layerId: 'x' }).success, false, 'an expression needs a choice or words');
  assert.equal(shared.photoEditSchema.safeParse({ kind: 'remove', layerId: 'x', area: [1, 2, 3, 4, 5] }).success, false, 'an outline is x,y pairs');

  const image = await solid(400, 300, '#808080');
  const out = await simulatedPhotoEditor.expand({ image, width: 400, height: 300, canvas: { width: 800, height: 450 }, place: { x: 0, y: 0 } });
  assert.deepEqual([(await sharp(out).metadata()).width, (await sharp(out).metadata()).height], [800, 450]);
  assert.equal(shared.photoEditNote({ note: undefined }, 'sharpen', true), 'Simulated AI edit: sharpen');
  assert.equal(shared.isPhotoEditLayer({ ...hidden, provenance: { origin: 'agent', agentId: 'image', note: 'Simulated AI edit: sharpen' } } as Layer), true);
  const rows = await db.select().from(schema.agentRuns).where(and(eq(schema.agentRuns.agentId, 'image'), eq(schema.agentRuns.status, 'running')));
  assert.equal(rows.length, 0);
});
