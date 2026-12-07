/**
 * Draft scores (docs/12 #13) through the HTTP API: a draft looks at a smaller picture without
 * the references, uses the critic's draft model when one is set, is stored and shown as a
 * draft, and never opens the approval gate (CLAUDE.md trust rule 5), whatever its total; the
 * gate needs a full score of the current version from 75. The real critic gets its answers
 * from a stub provider. Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentConfig, AgentState, DesignOption, LatestEvaluation, ProjectBundle } from '@thumbdesk/shared';
import type { TextRequest } from '../modules/agents/providers/index.js';
import { stubMustHaves } from './critic-stub.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
// Fake agents make the options; the test switches the critic to the real one.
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
const sharp = (await import('sharp')).default;

/** The points the stub model gives, by kind of score. */
const totals = { draft: 0, full: 0 };
const requests: Array<TextRequest<unknown>> = [];
providers.setProvidersForTests({
  text: {
    async generate<T>(request: TextRequest<T>): Promise<T> {
      assert.ok(request.purpose === 'critic.score' || request.purpose === 'critic.draft', request.purpose);
      requests.push(request as TextRequest<unknown>);
      let left = request.purpose === 'critic.draft' ? totals.draft : totals.full;
      const criteria = shared.RUBRIC_V1.map((c) => {
        const score = Math.min(c.max, left);
        left -= score;
        return { id: c.id, score, reason: `Lý do ${c.id}` };
      });
      return request.schema.parse({ criteria, mustHaves: stubMustHaves(request.prompt) });
    },
  },
});

let app: FastifyInstance;
type Json<T> = { data: T; error?: { code: string; message: string } };

async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<{ status: number; json: Json<T> }> {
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

async function score(isDraft: boolean): Promise<LatestEvaluation> {
  const started = await call('POST', `/design-options/${option.id}/evaluations`, isDraft ? { isDraft: true } : {});
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(pid);
  return (await call<LatestEvaluation>('GET', `/design-options/${option.id}/evaluations/latest`)).json.data;
}

const approve = () => call('POST', `/projects/${pid}/approve`, {});

/** Moves the main text a little: a new design version, which needs a new score. */
async function editDesign(): Promise<void> {
  const layer = option.document.layers.find((l) => l.kind === 'text');
  assert.ok(layer);
  const res = await call<{ option: DesignOption }>('POST', `/design-options/${option.id}/patches`, {
    baseVersion: option.documentVersion,
    patch: [{ op: 'updateLayer', layerId: layer.id, changes: { opacity: layer.opacity === 1 ? 0.95 : 1 } }],
    summary: 'Changed opacity',
  });
  assert.equal(res.status, 200, JSON.stringify(res.json.error));
  option = res.json.data.option;
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, organization_id, updated_by, name, style_notes) VALUES ('${shared.uuidv7()}', '01930000-0000-7000-8000-000000000001', 'system', 'Garage Zero', '')`);
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });

  pid = (await call<{ id: string }>('POST', '/projects', { fileName: 'Draft score' })).json.data.id;
  await call('PATCH', `/projects/${pid}`, { description: 'Mặt người thợ ngạc nhiên. Chữ tối đa 3 từ, màu đỏ.', videoTitle: 'First start after 20 years' });
  for (const [kind, data] of [
    ['character', await images.mechanicPhoto('#2F4A6B')],
    ['background', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
  ] as const) {
    assert.equal((await call('POST', `/projects/${pid}/source-images?layerKind=${kind}&fileName=${kind}.jpg`, undefined, { type: 'image/jpeg', data })).status, 201);
  }
  await call('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  await waitIdle(pid);
  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const selected = bundle.options.find((o) => o.id === bundle.project.selectedOptionId);
  assert.ok(selected);
  option = selected;
  registry.AGENTS.critic = registry.pickAgents(['critic']).critic;
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('a draft of 90 is stored and shown as a draft, made on a smaller picture, and never opens the gate', async () => {
  totals.draft = 90;
  const latest = await score(true);
  assert.equal(latest.evaluation?.total, 90);
  assert.equal(latest.evaluation?.isDraft, true);
  assert.equal(latest.isCurrent, true);
  assert.equal(latest.isKept, false, 'a draft is never the kept score');

  const request = requests.at(-1);
  assert.equal(request?.purpose, 'critic.draft');
  assert.equal(request?.effort, 'low');
  assert.equal(request?.isDraft, true);
  assert.equal(request?.images?.length, 2, 'the smaller design and the phone-size picture, no references');
  const width = (await sharp(request?.images?.[0]?.data).metadata()).width;
  assert.equal(width, 640);

  const refused = await approve();
  assert.equal(refused.status, 422);
  assert.equal(refused.json.error?.code, 'SCORE_DRAFT');
});

test('a full score of the current version from 75 opens the gate; a draft cannot replace a kept full score', async () => {
  totals.full = 80;
  const latest = await score(false);
  assert.equal(latest.evaluation?.isDraft, false);
  assert.equal(latest.isKept, true);
  assert.equal(requests.at(-1)?.purpose, 'critic.score');
  assert.ok(!requests.at(-1)?.isDraft);

  // The kept full score stays: a draft of it is refused before the model is asked.
  const calls = requests.length;
  const draft = await call('POST', `/design-options/${option.id}/evaluations`, { isDraft: true });
  assert.equal(draft.json.error?.code, 'ALREADY_SCORED');
  assert.equal(requests.length, calls);

  const approved = await approve();
  assert.equal(approved.status, 200, JSON.stringify(approved.json.error));
});

test('after an edit, a high draft never counts: the gate reads the full score of the current version', async () => {
  await editDesign();
  totals.draft = 95;
  await score(true);
  assert.equal((await approve()).json.error?.code, 'SCORE_DRAFT', 'only a draft for this version');

  totals.full = 70;
  const full = await score(false);
  assert.equal(full.evaluation?.total, 70);
  const below = await approve();
  assert.equal(below.json.error?.code, 'SCORE_BELOW_THRESHOLD', 'the draft of 95 does not lift a full 70');

  // A draft made after the full score does not hide it on the screens either.
  await editDesign();
  totals.full = 76;
  await score(false);
  totals.draft = 40;
  const shown = (await call<LatestEvaluation>('GET', `/design-options/${option.id}/evaluations/latest`)).json.data;
  assert.equal(shown.evaluation?.isDraft, false);
  assert.equal((await approve()).status, 200);
});

test('a draft model set for the critic answers draft scores only; a draft is priced as a draft score', async () => {
  const saved = await call<AgentConfig>('PUT', '/agents/critic/settings', { baseVersion: 0, mode: 'auto', textModel: 'full-model-x', imageModel: '', draftModel: 'draft-model-y', instructions: '', examples: [] });
  assert.equal(saved.status, 200, JSON.stringify(saved.json.error));
  assert.equal(saved.json.data.settings.draftModel, 'draft-model-y');
  assert.equal(saved.json.data.usesDraftModel, true);
  const layout = (await call<{ agents: AgentConfig[] }>('GET', '/agents')).json.data.agents.find((a) => a.agentId === 'layout');
  assert.equal(layout?.usesDraftModel, false);

  await editDesign();
  totals.draft = 60;
  await score(true);
  assert.equal(requests.at(-1)?.model, 'draft-model-y');
  totals.full = 77;
  await score(false);
  assert.equal(requests.at(-1)?.model, 'full-model-x');

  assert.equal(shared.priceKeyOfRun('critic', { mode: 'score', isDraft: true }), 'critic_draft');
  assert.equal(shared.priceKeyOfRun('critic', { mode: 'score' }), 'critic');
  assert.ok(shared.DEFAULT_PRICES_MC.critic_draft < shared.DEFAULT_PRICES_MC.critic);
  assert.equal(shared.PRICE_LABELS.critic_draft, 'Draft score');
});
