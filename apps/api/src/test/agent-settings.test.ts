/**
 * The Agents page: each agent's mode, model, instructions and examples are saved as new
 * versions, and the next run uses them. Stub providers: no network, no keys.
 * Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentActivity, AgentConfig, AgentRun, AgentsOverview, AgentState, Project } from '@thumbdesk/shared';
import type { TextRequest } from '../modules/agents/providers/index.js';
import { withMustHaves } from './critic-stub.js';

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

const { configureFonts } = await import('../lib/render/fonts.js');
configureFonts();
const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const shared = await import('@thumbdesk/shared');
const images = await import('../lib/placeholder-images.js');
const providers = await import('../modules/agents/providers/index.js');
const settingsCache = await import('../modules/agents/settings-cache.js');
const settingsService = await import('../modules/agent-settings/agent-settings.service.js');
const { DIGINOVATE_ORG_ID } = await import('../plugins/current-user.js');
const sharp = (await import('sharp')).default;

const requests: Array<TextRequest<unknown>> = [];
providers.setProvidersForTests({
  text: {
    async generate<T>(request: TextRequest<T>): Promise<T> {
      requests.push(request as TextRequest<unknown>);
      if (request.purpose === 'idea.create') {
        const idOf = (kind: string) => new RegExp(`- id (\\S+): ${kind}`).exec(request.prompt)?.[1] ?? null;
        const plan = (label: string, text: string) => ({ label, text, fill: '#FFD23F', strokeColor: '#101010', textCorner: 'top-left', italic: false, secondCharacterId: null, graphicId: null, arrow: false, backgroundId: idOf('background'), characterId: null, propId: null, why: 'Ngắn.' });
        return request.schema.parse({ options: [plan('A', 'Nổ máy'), plan('B', 'Còn chạy'), plan('C', 'Ai ngờ')], recommended: 'A' });
      }
      if (request.purpose === 'text.design') {
        const layerId = /"id": "([^"]+)",\s*"kind": "text"/.exec(request.prompt)?.[1] ?? '';
        return request.schema.parse({ label: 'Bigger text', note: 'Chữ lớn hơn.', edits: [{ layerId, text: null, fontSize: 150, fill: null, strokeColor: null, strokeWidth: null, italic: null, x: null, y: null, highlights: null, gradient: null, font: null, textStyle: null, extrude: null }] });
      }
      if (request.purpose === 'critic.score') return request.schema.parse(withMustHaves(request, { criteria: shared.RUBRIC_V1.map((c) => ({ id: c.id, score: 1, reason: 'x' })) }));
      throw new Error(`no stub answer for ${request.purpose}`);
    },
  },
  image: {
    async subjectMask(image) {
      const { width = 1, height = 1 } = await sharp(image).metadata();
      return sharp({ create: { width, height, channels: 3, background: '#fff' } }).greyscale().png().toBuffer();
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

async function waitIdle(pid: string): Promise<void> {
  for (let i = 0; i < 500; i += 1) {
    const { json } = await call<AgentState>('GET', `/projects/${pid}/agent-state`);
    if (!json.data.runningAgentId && json.data.activeTeamRun?.status !== 'running') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('agents did not finish');
}

async function run(projectId: string, agentId: string, input?: Record<string, unknown>): Promise<AgentRun> {
  const started = await call<AgentRun>('POST', `/projects/${projectId}/agent-runs`, { agentId, ...(input ? { input } : {}) });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(projectId);
  return (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
}

const agentOf = async (agentId: string) => (await call<AgentsOverview>('GET', '/agents')).json.data.agents.find((a) => a.agentId === agentId) as AgentConfig;
const save = (agentId: string, body: Record<string, unknown>) =>
  call<AgentConfig>('PUT', `/agents/${agentId}/settings`, { mode: 'auto', textModel: '', imageModel: '', instructions: '', examples: [], ...body });
const lastRequest = (purpose: string) => [...requests].reverse().find((r) => r.purpose === purpose);

let project: Project;

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  settingsCache.clearSettingsCache();
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
  project = (await call<Project>('POST', '/projects', { fileName: 'Agents page' })).json.data;
  await call('PATCH', `/projects/${project.id}`, { description: 'Xe nằm kho nổ máy', videoTitle: 'Xe nằm kho 20 năm nổ máy lại' });
  const photo = await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' });
  assert.equal((await call('POST', `/projects/${project.id}/source-images?layerKind=background&fileName=bg.jpg`, undefined, { type: 'image/jpeg', data: photo })).status, 201);
  assert.equal((await run(project.id, 'idea')).status, 'done');
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('every agent is listed with the built-in settings, what it is now and why', async () => {
  const { json, status } = await call<AgentsOverview>('GET', '/agents');
  assert.equal(status, 200);
  assert.deepEqual(json.data.agents.map((a) => a.agentId), [...shared.ACTIVE_AGENT_IDS]);
  const critic = json.data.agents.find((a) => a.agentId === 'critic') as AgentConfig;
  assert.equal(critic.settings.version, 0);
  assert.equal(critic.settings.mode, 'auto');
  assert.equal(critic.isReal, true);
  assert.match(critic.reason, /cài đặt máy chủ/);
  assert.equal(critic.defaults.textModel, 'stub-model');
  const exportAgent = json.data.agents.find((a) => a.agentId === 'export') as AgentConfig;
  assert.equal(exportAgent.kind, 'code');
  assert.equal(json.data.agents.find((a) => a.agentId === 'test')?.isReal, false);
  const idea = json.data.agents.find((a) => a.agentId === 'idea') as AgentConfig;
  assert.equal(idea.stats.runs, 1);
  const create = idea.prompts.find((p) => p.id === 'idea.create');
  assert.match(create?.builtIn ?? '', /You are the idea agent/, 'the built-in system prompts are listed before any run');
  assert.equal(create?.override, null);
  assert.deepEqual(idea.prompts.map((p) => p.id), ['idea.create', 'idea.direction', 'idea.variants', 'idea.learn']);
});

test('Simulated on the page makes the next run simulated; Auto gives it back to the server', async () => {
  const saved = await save('critic', { baseVersion: 0, mode: 'simulated' });
  assert.equal(saved.status, 200, JSON.stringify(saved.json.error));
  assert.equal(saved.json.data.settings.version, 1);
  assert.equal(saved.json.data.isReal, false);
  assert.match(saved.json.data.reason, /giả lập/);

  const before = requests.length;
  const simulated = await run(project.id, 'critic', { mode: 'score' });
  assert.equal(simulated.status, 'done');
  assert.deepEqual((simulated.output as { isSimulated?: boolean }).isSimulated, true);
  assert.equal(requests.slice(before).some((r) => r.purpose === 'critic.score'), false, 'no model call');

  // A save from the old version is refused, so two people cannot overwrite each other.
  const stale = await save('critic', { baseVersion: 0, mode: 'real' });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.error?.code, 'CONFLICT');

  assert.equal((await save('critic', { baseVersion: 1, mode: 'auto' })).json.data.isReal, true);
  const real = await run(project.id, 'critic', { mode: 'score' });
  assert.notEqual((real.output as { isSimulated?: boolean }).isSimulated, true);
  assert.ok(lastRequest('critic.score'));
});

test('the model, instructions and examples reach the agent, and the run records the version', async () => {
  const saved = await save('text', {
    baseVersion: 0,
    textModel: 'team-model-1',
    instructions: 'Luôn viết chữ in hoa, tối đa ba từ.',
    examples: [{ situation: 'Video xe cũ nổ máy', goodAnswer: 'NỔ MÁY RỒI' }],
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json.error));
  const textRun = await run(project.id, 'text');
  assert.equal(textRun.status, 'done', textRun.errorMessage ?? '');
  const request = lastRequest('text.design');
  assert.ok(request);
  assert.equal(request.model, 'team-model-1');
  assert.match(request.system, /^.*You are the text agent/s, 'the built-in prompt comes first');
  assert.ok(request.system.includes('Luôn viết chữ in hoa, tối đa ba từ.'));
  assert.ok(request.system.includes('Situation: Video xe cũ nổ máy\nWanted answer: NỔ MÁY RỒI'));
  // Other agents are not affected.
  await run(project.id, 'critic', { mode: 'score' });
  assert.equal(lastRequest('critic.score')?.model, undefined);
  assert.ok(!lastRequest('critic.score')?.system.includes('Luôn viết chữ in hoa'));

  const activity = (await call<AgentActivity>('GET', '/agents/text/activity')).json.data;
  assert.equal(activity.recentRuns[0]?.id, textRun.id);
  assert.equal(activity.recentRuns[0]?.settingsVersion, 1);
  assert.match(activity.recentRuns[0]?.proposalLabel ?? '', /Bigger text/);
  assert.deepEqual(activity.versions.map((v) => v.version), [1]);

  const text = await agentOf('text');
  assert.equal(text.settings.textModel, 'team-model-1');
  assert.equal(text.stats.runs, 1);
});

test('settings survive a restart: they are read back from the database', async () => {
  const org = DIGINOVATE_ORG_ID;
  settingsCache.clearSettingsCache();
  assert.equal(settingsCache.currentSettings('text', org).version, 0);
  await settingsService.loadAgentSettings();
  assert.equal(settingsCache.currentSettings('text', org).version, 1);
  assert.equal(settingsCache.currentSettings('text', org).textModel, 'team-model-1');
  assert.equal(settingsCache.currentSettings('critic', org).version, 2);
  // Another organisation keeps the built-in settings: one team's tuning never reaches another.
  assert.equal(settingsCache.currentSettings('text', '01930000-0000-7000-8000-0000000000ff').version, 0);
});

test('bad input is refused at the boundary, and code agents have nothing to set', async () => {
  assert.equal((await save('text', { baseVersion: 1, textModel: 'model with spaces' })).status, 400);
  assert.equal((await save('text', { baseVersion: 1, examples: Array.from({ length: 9 }, () => ({ situation: 'abcd', goodAnswer: 'abcd' })) })).status, 400);
  assert.equal((await save('nobody', { baseVersion: 0 })).status, 400);
  const exportSave = await save('export', { baseVersion: 0 });
  assert.equal(exportSave.status, 400);
  assert.match(exportSave.json.error?.message ?? '', /code/);
  // The rows are append-only: version 1 of the text agent is still there after more saves.
  await save('text', { baseVersion: 1, textModel: 'team-model-2' });
  const versions = (await call<AgentActivity>('GET', '/agents/text/activity')).json.data.versions;
  assert.deepEqual(versions.map((v) => v.version), [2, 1]);
});

test('the team can replace a system prompt; the request uses it, and a reset brings the built-in one back', async () => {
  const builtIn = (await agentOf('text')).prompts.find((p) => p.id === 'text')?.builtIn ?? '';
  const edited = 'Bạn là biên tập viên chữ thumbnail khó tính. You change only text layers. Answer in Vietnamese without exclamation marks.';
  const wrongAgent = await save('text', { baseVersion: 2, textModel: 'team-model-2', promptOverrides: { 'critic.score': edited } });
  assert.equal(wrongAgent.status, 400, 'a prompt of another agent is refused');
  assert.equal((await save('text', { baseVersion: 2, textModel: 'team-model-2', promptOverrides: { text: 'short' } })).status, 400);

  const saved = await save('text', { baseVersion: 2, textModel: 'team-model-2', instructions: 'Tối đa ba từ.', promptOverrides: { text: edited } });
  assert.equal(saved.status, 200, JSON.stringify(saved.json.error));
  assert.equal(saved.json.data.prompts.find((p) => p.id === 'text')?.override, edited);
  await run(project.id, 'text');
  const request = lastRequest('text.design');
  assert.ok(request?.system.startsWith(edited), 'the edited prompt replaces the built-in one');
  assert.ok(!request?.system.includes('You are one agent in ThumbDesk'));
  assert.ok(request?.system.includes('Tối đa ba từ.'), 'instructions still follow it');

  // Saving the built-in text again stores no override.
  const reset = await save('text', { baseVersion: 3, textModel: 'team-model-2', instructions: 'Tối đa ba từ.', promptOverrides: { text: builtIn } });
  assert.equal(reset.status, 200, JSON.stringify(reset.json.error));
  assert.deepEqual(reset.json.data.settings.promptOverrides, {});
  assert.equal(reset.json.data.prompts.find((p) => p.id === 'text')?.override, null);
  await run(project.id, 'text');
  assert.ok(lastRequest('text.design')?.system.startsWith(builtIn));
});
