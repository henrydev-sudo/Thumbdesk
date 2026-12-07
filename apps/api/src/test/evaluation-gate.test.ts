/**
 * The approval gate and simulated scores (CLAUDE.md trust rule 5), through the HTTP API.
 * A score from the simulated critic is returned as simulated and never opens the gate,
 * whatever its total; a real score opens it from 75. The same holds for the YouTube test
 * and for the records of an export. The real critic gets its answers from a stub provider.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentState, DesignOption, Evaluation, ProjectBundle } from '@thumbdesk/shared';
import type { TextRequest } from '../modules/agents/providers/index.js';
import { stubMustHaves } from './critic-stub.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
// Start on fake agents, whatever .env switches on; the test swaps the critic itself.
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

/** The points the stub model gives on the built-in rubric; set per step. */
let realTotal = 0;
/** Must-haves the stub critic says it does not see; how many times the model was asked. */
let missingNow: string[] = [];
let modelCalls = 0;
providers.setProvidersForTests({
  text: {
    async generate<T>(request: TextRequest<T>): Promise<T> {
      assert.equal(request.purpose, 'critic.score');
      modelCalls += 1;
      let left = realTotal;
      const criteria = shared.RUBRIC_V1.map((c) => {
        const score = Math.min(c.max, left);
        left -= score;
        return { id: c.id, score, reason: `Lý do ${c.id}` };
      });
      return request.schema.parse({ criteria, mustHaves: stubMustHaves(request.prompt, missingNow) });
    },
  },
});

function useCritic(kind: 'simulated' | 'real'): void {
  registry.AGENTS.critic = registry.pickAgents(kind === 'real' ? ['critic'] : []).critic;
}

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
const option: Partial<Record<DesignOption['label'], DesignOption>> = {};

async function score(label: 'A' | 'B' | 'C'): Promise<Evaluation> {
  const id = option[label]?.id;
  assert.ok(id);
  const started = await call('POST', `/design-options/${id}/evaluations`);
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(pid);
  const latest = (await call<{ evaluation: Evaluation; isCurrent: boolean }>('GET', `/design-options/${id}/evaluations/latest`)).json.data;
  assert.equal(latest.isCurrent, true);
  return latest.evaluation;
}

async function select(label: 'A' | 'B' | 'C'): Promise<void> {
  assert.ok((await call('POST', `/projects/${pid}/select-option`, { optionId: option[label]?.id })).status < 300);
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, organization_id, updated_by, name, style_notes) VALUES ('${shared.uuidv7()}', '01930000-0000-7000-8000-000000000001', 'system', 'Garage Zero', '')`);
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });

  pid = (await call<{ id: string }>('POST', '/projects', { fileName: 'Gate check' })).json.data.id;
  await call('PATCH', `/projects/${pid}`, { description: 'Mặt người thợ ngạc nhiên. Chữ tối đa 3 từ, màu đỏ.', videoTitle: 'First start after 20 years' });
  const uploads: Array<[string, Buffer]> = [
    ['character', await images.mechanicPhoto('#2F4A6B')],
    ['background', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
    ['prop', await images.truckPhoto('#8A2B22')],
  ];
  for (const [kind, data] of uploads) {
    assert.equal((await call('POST', `/projects/${pid}/source-images?layerKind=${kind}&fileName=${kind}.jpg`, undefined, { type: 'image/jpeg', data })).status, 201);
  }
  await call('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  await waitIdle(pid);
  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  for (const o of bundle.options) option[o.label] = o;
  assert.ok(option.A && option.B && option.C);
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('a simulated score of 75 or more is marked simulated and cannot be approved', async () => {
  useCritic('simulated');
  await select('B');
  const evaluation = await score('B');
  assert.ok(evaluation.total >= shared.APPROVAL_THRESHOLD, `simulated total ${evaluation.total}`);
  assert.equal(evaluation.isSimulated, true);
  const listed = (await call<Array<{ optionId: string; evaluation: Evaluation | null }>>('GET', `/projects/${pid}/evaluations`)).json.data;
  assert.equal(listed.find((e) => e.optionId === option.B?.id)?.evaluation?.isSimulated, true);

  const refused = await call('POST', `/projects/${pid}/approve`);
  assert.equal(refused.status, 422);
  assert.equal(refused.json.error?.code, 'SCORE_SIMULATED');
  assert.match(refused.json.error?.message ?? '', /điểm giả lập/);
  assert.doesNotMatch(refused.json.error?.message ?? '', /REAL_AGENTS|\.env/, 'the message is for the user, not the installer');
  assert.equal((await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data.project.approvedAt, null);

  // The history says the score was simulated, so no record shows it as a real one.
  const { listProjectEvents } = await import('../modules/history/history.service.js');
  const scored = (await listProjectEvents(db, pid)).filter((e) => e.summary.startsWith('Scored option B'));
  assert.ok(scored.length === 1 && /simulated score/.test(scored[0]?.summary ?? ''), scored[0]?.summary);
});

test('a real score under 75 cannot be approved', async () => {
  useCritic('real');
  realTotal = 74;
  await select('C');
  const evaluation = await score('C');
  assert.equal(evaluation.total, 74);
  assert.equal(evaluation.isSimulated, false);
  assert.equal((await call('POST', `/projects/${pid}/approve`)).json.error?.code, 'SCORE_BELOW_THRESHOLD');
});

test('a real score of 75 or more can be approved; a simulated score never reaches the YouTube test or the records', async () => {
  useCritic('real');
  realTotal = 75;
  await select('B');
  const evaluation = await score('B');
  assert.equal(evaluation.total, 75);
  assert.equal(evaluation.isSimulated, false, 'a real score replaces the simulated one for the same version');
  const approved = await call<{ approvedOptionId: string | null }>('POST', `/projects/${pid}/approve`);
  assert.equal(approved.status, 200, JSON.stringify(approved.json.error));
  assert.equal(approved.json.data.approvedOptionId, option.B?.id);

  // YouTube test: option A has only a simulated score, so it cannot go on the live video.
  useCritic('simulated');
  const simulatedA = await score('A');
  assert.ok(simulatedA.isSimulated && simulatedA.total >= shared.APPROVAL_THRESHOLD);
  const png = await sharp(await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })).resize(1280, 720, { fit: 'fill' }).png().toBuffer();
  const composite = (await call<{ id: string }>('POST', '/files?kind=png', undefined, { type: 'image/png', data: png })).json.data;
  const compositeFileIds = { [option.A?.id ?? '']: composite.id, [option.B?.id ?? '']: composite.id };
  const testRefused = await call('POST', `/projects/${pid}/ab-tests`, { method: 'youtube_test', optionAId: option.A?.id, optionBId: option.B?.id, compositeFileIds });
  assert.equal(testRefused.json.error?.code, 'SCORE_SIMULATED');
  assert.match(testRefused.json.error?.message ?? '', /phương án A là điểm giả lập/);

  // The approved version keeps its real score: scoring it again, with any critic, is refused.
  const again = await call('POST', `/design-options/${option.B?.id}/evaluations`);
  assert.equal(again.status, 409);
  assert.equal(again.json.error?.code, 'ALREADY_SCORED');
});

test('docs/08 #9–#12: one paid score per version, a brief change shows in the score and the history, missing must-haves need a decision', async () => {
  useCritic('real');
  const C = option.C?.id ?? '';
  // #9, #10: C has a real score for this version, brief and criteria; no second model call.
  const before = modelCalls;
  const kept = await call<{ evaluation: Evaluation; isKept: boolean }>('GET', `/design-options/${C}/evaluations/latest`);
  assert.equal(kept.json.data.isKept, true);
  assert.deepEqual(kept.json.data.evaluation.mustHaves?.map((m) => m.isShown), [true], 'the brief\'s must-have (the face) is checked and seen');
  const refused = await call('POST', `/design-options/${C}/evaluations`);
  assert.equal(refused.json.error?.code, 'ALREADY_SCORED');
  assert.match(refused.json.error?.message ?? '', /không chấm lại/);
  const viaAgent = await call<{ id: string }>('POST', `/projects/${pid}/agent-runs`, { agentId: 'critic', optionId: C, input: { mode: 'score' } });
  assert.equal(viaAgent.status, 202);
  await waitIdle(pid);
  assert.equal(modelCalls, before, 'a critic run on a kept score returns it without asking the model');
  assert.equal((await call<Array<{ optionId: string; evaluation: Evaluation | null }>>('GET', `/projects/${pid}/evaluations`)).json.data.find((e) => e.optionId === C)?.evaluation?.id, kept.json.data.evaluation.id);

  // #12: the request changes, so the brief does; the old score is out of date and cannot approve.
  await call('PATCH', `/projects/${pid}`, { description: 'Mặt người thợ ngạc nhiên, khói ống xả đen. Chữ tối đa 3 từ, màu đỏ.' });
  const stale = (await call<{ isCurrent: boolean; isKept: boolean }>('GET', `/design-options/${C}/evaluations/latest`)).json.data;
  assert.deepEqual([stale.isCurrent, stale.isKept], [false, false]);
  await select('C');
  realTotal = 80;
  assert.equal((await call('POST', `/projects/${pid}/approve`)).json.error?.code, 'EVALUATION_MISSING');

  // Scoring again rewrites the brief first; the design is the same, so the score says the brief moved it.
  missingNow = ['khói ống xả'];
  const rescored = await score('C');
  assert.equal(modelCalls, before + 1);
  assert.equal(rescored.total, 80);
  assert.deepEqual(rescored.change, { previousTotal: 74, cause: 'brief' });
  assert.deepEqual(shared.missingMustHaves(rescored).map((m) => m.item), ['khói ống xả']);
  const { listProjectEvents } = await import('../modules/history/history.service.js');
  const line = (await listProjectEvents(db, pid)).filter((e) => e.summary.startsWith('Scored option C')).pop()?.summary ?? '';
  assert.match(line, /must-haves not seen: khói ống xả; was 74 on the same design before the brief changed/);

  // #11: 80 points, but the smoke is missing. Approving needs the user to say so.
  const missing = await call('POST', `/projects/${pid}/approve`);
  assert.equal(missing.status, 422);
  assert.equal(missing.json.error?.code, 'MUST_HAVE_MISSING');
  assert.match(missing.json.error?.message ?? '', /khói ống xả/);
  const accepted = await call<{ approvedOptionId: string }>('POST', `/projects/${pid}/approve`, { acceptMissingMustHaves: true });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json.error));
  const approvedLine = (await listProjectEvents(db, pid)).filter((e) => e.summary.startsWith('Approved option C')).pop()?.summary ?? '';
  assert.match(approvedLine, /approved without must-haves: khói ống xả/);
});
