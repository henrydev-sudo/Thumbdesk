/**
 * "More like this" (docs/12 #10), with stub providers in place of the models: the idea agent
 * makes two variants of the open option, each changing a different thing, as new options; the
 * option in use stays selected and unchanged; the run is charged at the idea price; with one
 * label left it makes one variant, with none it says the project is full.
 * Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentRun, AgentState, CreateOrganizationResult, DesignEvent, DesignOption, OrganizationSummary, ProjectBundle, TextLayer } from '@thumbdesk/shared';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
process.env.REAL_AGENTS = 'all';
process.env.TEXT_PROVIDER = 'claude-api';
// Placeholders that satisfy env.ts; the stub providers below never send them anywhere.
process.env.ANTHROPIC_API_KEY = 'stub-not-a-key';
process.env.CLAUDE_MODEL = 'stub-model';
process.env.FAL_KEY = 'stub-not-a-key';
process.env.AUTH_MODE = 'accounts';
process.env.TOTP_ENCRYPTION_KEY = randomBytes(32).toString('base64');

const { configureFonts } = await import('../lib/render/fonts.js');
configureFonts();
const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const { eq } = await import('drizzle-orm');
const schema = await import('../db/schema.js');
const shared = await import('@thumbdesk/shared');
const images = await import('../lib/placeholder-images.js');
const providers = await import('../modules/agents/providers/index.js');
const { createAccount } = await import('../modules/auth/auth.service.js');
const { base32Decode, totpCode, totpStep } = await import('../lib/totp.js');
const sharp = (await import('sharp')).default;

let variantPrompt = '';
providers.setProvidersForTests({
  text: {
    async generate(request) {
      if (request.purpose === 'brief') {
        return request.schema.parse({ emotion: 'surprised', maxWords: 3, mainColor: 'red', mustHave: [], summary: 'ngạc nhiên · tối đa 3 từ' });
      }
      if (request.purpose === 'idea.create') {
        const idOf = (kind: string) => new RegExp(`- id (\\S+): ${kind}`).exec(request.prompt)?.[1] ?? null;
        const plan = (label: string, text: string) => ({
          label, text, fill: '#FFD400', strokeColor: '#000000', textCorner: 'top-left', italic: false, secondCharacterId: null, graphicId: null, arrow: false, backgroundId: idOf('background'), characterId: idOf('character'), propId: null, why: 'Chữ ngắn, dễ đọc.',
        });
        return request.schema.parse({ options: [plan('A', 'Nổ máy rồi'), plan('B', 'Sống lại'), plan('C', 'Không tin nổi')], recommended: 'B' });
      }
      if (request.purpose === 'idea.variants') {
        variantPrompt = request.prompt;
        // Two answers change words: only the first is kept, so the second variant is the colours.
        return request.schema.parse({
          variants: [
            { change: 'words', text: 'Hồi sinh', fill: null, strokeColor: null, why: 'Chữ mạnh hơn.' },
            { change: 'words', text: 'Lại chạy', fill: null, strokeColor: null, why: 'Thêm một cách nói.' },
            { change: 'colour', text: null, fill: '#FFFFFF', strokeColor: '#C0122C', why: 'Chữ trắng viền đỏ.' },
          ],
        });
      }
      throw new Error(`no stub answer for ${request.purpose}`);
    },
  },
  image: {
    async subjectMask(image) {
      const { width = 1, height = 1 } = await sharp(image).metadata();
      return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#fff"/></svg>`)).greyscale().png().toBuffer();
    },
  },
});

const PASSWORD = 'correct horse battery 42';
type Json<T> = { data: T; error?: { code: string; message: string } };
let app: FastifyInstance;
let ip = 0;
let adminCookie = '';
let ownerCookie = '';
let org: OrganizationSummary;
let pid = '';

async function call<T = Record<string, unknown>>(
  method: 'GET' | 'POST' | 'PATCH',
  url: string,
  body?: unknown,
  options: { cookie?: string; raw?: { type: string; data: Buffer } } = {},
): Promise<{ status: number; json: Json<T>; cookie: string | null }> {
  const cookie = options.cookie ?? ownerCookie;
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(options.raw ? { payload: options.raw.data } : body !== undefined ? { payload: body as object } : {}),
    headers: { ...(cookie ? { cookie } : {}), ...(options.raw ? { 'content-type': options.raw.type } : {}) },
    remoteAddress: `10.4.0.${++ip % 250}`,
  });
  const header = res.headers['set-cookie'];
  const pair = (typeof header === 'string' ? header : Array.isArray(header) ? header[0] : undefined)?.split(';')[0] ?? null;
  return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : {}) as Json<T>, cookie: pair && !pair.endsWith('=') ? pair : null };
}

async function activate(email: string, temporaryPassword: string): Promise<string> {
  const login = await call('POST', '/auth/login', { email, password: temporaryPassword }, { cookie: '' });
  assert.equal(login.status, 200, JSON.stringify(login.json));
  const changed = await call('POST', '/auth/password', { currentPassword: temporaryPassword, newPassword: PASSWORD }, { cookie: login.cookie ?? '' });
  assert.equal(changed.status, 200, JSON.stringify(changed.json));
  const setup = await call<{ secret: string }>('POST', '/auth/totp/setup', undefined, { cookie: changed.cookie ?? '' });
  const enabled = await call('POST', '/auth/totp/enable', { code: totpCode(base32Decode(setup.json.data.secret), totpStep(Date.now())) }, { cookie: changed.cookie ?? '' });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.json));
  return enabled.cookie ?? '';
}

async function waitIdle(): Promise<void> {
  for (let i = 0; i < 500; i += 1) {
    const { json } = await call<AgentState>('GET', `/projects/${pid}/agent-state`);
    if (!json.data.runningAgentId && json.data.activeTeamRun?.status !== 'running') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('agents did not finish');
}

async function moreLikeThis(optionId: string): Promise<AgentRun> {
  const started = await call<AgentRun>('POST', `/projects/${pid}/agent-runs`, { agentId: 'idea', optionId, input: { mode: 'variants' } });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle();
  return (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
}

const bundleOf = async () => (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
const eventsOf = async () => (await call<DesignEvent[]>('GET', `/projects/${pid}/events`)).json.data;
const optionOf = async (id: string) => (await call<DesignOption>('GET', `/design-options/${id}`)).json.data;
const mainTextOf = (option: DesignOption) => option.document.layers.find((l): l is TextLayer => l.kind === 'text');
const ledgerOf = (runId: string) => db.select().from(schema.creditEntries).where(eq(schema.creditEntries.agentRunId, runId)).orderBy(schema.creditEntries.seq);

/** Fills the project with copies of an option up to (and including) the given label. */
async function fillUpTo(source: DesignOption, last: string): Promise<void> {
  const taken = new Set((await db.select().from(schema.designOptions).where(eq(schema.designOptions.projectId, pid))).map((o) => o.label));
  const labels = shared.OPTION_LABELS.slice(0, shared.OPTION_LABELS.indexOf(last as never) + 1).filter((l) => !taken.has(l));
  if (labels.length === 0) return;
  await db.insert(schema.designOptions).values(labels.map((label) => ({ id: shared.uuidv7(), projectId: pid, label, document: source.document, documentVersion: 1, updatedBy: 'system' })));
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
  const admin = await createAccount({ name: 'Ops', email: 'ops@example.com', role: 'platform_admin', organizationId: null }, null, { ip: null, userAgent: null });
  adminCookie = await activate('ops@example.com', admin.temporaryPassword);
  const made = await call<CreateOrganizationResult>('POST', '/admin/organizations', { name: 'Studio V', ownerName: 'Vy Owner', ownerEmail: 'vy@example.com' }, { cookie: adminCookie });
  org = made.json.data.organization;
  ownerCookie = await activate('vy@example.com', made.json.data.owner.temporaryPassword);
  const granted = await call('POST', `/admin/organizations/${org.id}/credits`, { kind: 'grant', amountMc: 100_000, reference: 'UNC-0002', idempotencyKey: randomUUID() }, { cookie: adminCookie });
  assert.equal(granted.status, 201, JSON.stringify(granted.json));

  pid = (await call<{ id: string }>('POST', '/projects', { fileName: 'More like this' })).json.data.id;
  await call('PATCH', `/projects/${pid}`, { description: 'Người thợ ngạc nhiên khi xe nổ máy. Chữ tối đa 3 từ.', videoTitle: 'Xe nằm kho 20 năm nổ máy lại' });
  for (const [kind, name, data] of [
    ['character', 'IMG_1.jpg', await images.mechanicPhoto('#2F4A6B')],
    ['background', 'IMG_2.jpg', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
  ] as const) {
    assert.equal((await call('POST', `/projects/${pid}/source-images?layerKind=${kind}&fileName=${name}`, undefined, { raw: { type: 'image/jpeg', data } })).status, 201);
  }
  const team = await call('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  assert.equal(team.status, 202, JSON.stringify(team.json.error));
  await waitIdle();
  assert.equal((await bundleOf()).options.map((o) => o.label).join(''), 'ABC');
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('more like this adds two variants that differ from the option and from each other, charged at the idea price', async () => {
  const before = await bundleOf();
  const source = before.options.find((o) => o.label === 'B');
  assert.ok(source);
  assert.equal(before.project.selectedOptionId, source.id);
  const eventsBefore = await eventsOf();

  const run = await moreLikeThis(source.id);
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.ok(variantPrompt.includes('option B') && variantPrompt.includes('2 variants'), 'the model is told which option and how many');

  const bundle = await bundleOf();
  assert.equal(bundle.options.map((o) => o.label).join(''), 'ABCDE');
  assert.equal(bundle.project.selectedOptionId, source.id, 'the option in use stays selected');
  const kept = await optionOf(source.id);
  assert.deepEqual([kept.document, kept.documentVersion], [source.document, source.documentVersion], 'the option in use is not changed');

  const [d, e] = [bundle.options[3], bundle.options[4]];
  assert.ok(d && e);
  assert.equal(mainTextOf(d)?.text, 'Hồi sinh', 'D has other words');
  assert.equal(mainTextOf(d)?.fill, mainTextOf(source)?.fill);
  assert.equal(mainTextOf(e)?.text, mainTextOf(source)?.text, 'E keeps the words');
  assert.deepEqual([mainTextOf(e)?.fill, mainTextOf(e)?.strokeColor], ['#FFFFFF', '#C0122C'], 'E has other colours');
  assert.notDeepEqual(d.document, e.document);
  assert.notDeepEqual(d.document, source.document);
  assert.notDeepEqual(e.document, source.document);
  // Trust rule 3: the changed layer keeps who made it and notes the idea agent changed it.
  const changed = mainTextOf(d);
  assert.equal(changed?.provenance.origin, mainTextOf(source)?.provenance.origin);
  assert.ok(changed?.provenance.editedBy?.includes('idea'));

  const added = (await eventsOf()).slice(eventsBefore.length);
  const created = added.filter((ev) => ev.action === 'options_created');
  assert.deepEqual(
    created.map((ev) => ev.summary),
    ['Proposed option D, a variant of option B with different words: "Hồi sinh"', `Proposed option E, a variant of option B with different colours: "${mainTextOf(source)?.text ?? ''}"`],
  );
  assert.ok(created.every((ev) => ev.actorType === 'agent' && ev.agentId === 'idea'));

  const ledger = await ledgerOf(run.id);
  assert.deepEqual(ledger.map((r) => [r.kind, r.priceKey]), [['hold', 'idea'], ['release', 'idea'], ['spend', 'idea']]);
  assert.equal(-(ledger[2]?.amountMc ?? 0), shared.DEFAULT_PRICES_MC.idea, 'the idea price, as the button shows');
});

test('with one label left it makes one variant; with none it says the project is full and charges nothing', async () => {
  const source = (await bundleOf()).options.find((o) => o.label === 'B');
  assert.ok(source);
  await fillUpTo(source, 'W');
  const one = await moreLikeThis(source.id);
  assert.equal(one.status, 'done', one.errorMessage ?? '');
  const labels = (await db.select().from(schema.designOptions).where(eq(schema.designOptions.projectId, pid))).map((o) => o.label).sort();
  assert.equal(labels.length, 24);
  assert.ok(labels.includes('X'));
  assert.match(one.resultNote ?? '', /chỉ thêm được chừng này/);

  const full = await moreLikeThis(source.id);
  assert.equal(full.status, 'failed');
  assert.match(full.errorMessage ?? '', /Dự án đã có 24 phương án, là mức tối đa/);
  assert.deepEqual((await ledgerOf(full.id)).map((r) => r.kind), ['hold', 'release'], 'a full project is not charged');
});
