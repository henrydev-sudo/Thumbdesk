/**
 * The brief follows the request (docs/02 §1): it records the title and description it was
 * written from, the project reports it out of date once either changes, and the next agent
 * that reads it (a score, the design team) has the brief agent write it again first.
 * Fake agents; uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentRun, AgentState, Evaluation, Project, ProjectBundle, TeamRun } from '@thumbdesk/shared';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
process.env.REAL_AGENTS = '';

const { configureFonts } = await import('../lib/render/fonts.js');
configureFonts();
const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const images = await import('../lib/placeholder-images.js');
const { findRecentRuns } = await import('../modules/agents/agents.queries.js');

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

/**
 * Waits until nothing runs. Returns every agent seen running on the way, and the first agent
 * state that read idle: what the runs looked like at that very moment.
 */
async function waitIdle(pid: string, seen: string[] = []): Promise<{ seen: string[]; idle: AgentState }> {
  for (let i = 0; i < 500; i += 1) {
    const { json } = await call<AgentState>('GET', `/projects/${pid}/agent-state`);
    const running = json.data.runningAgentId;
    if (running && seen.at(-1) !== running) seen.push(running);
    if (!running && json.data.activeTeamRun?.status !== 'running') return { seen, idle: json.data };
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('agents did not finish');
}

const projectOf = async (pid: string) => (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data.project;
/** The agents a team ran, in order. */
async function teamAgents(teamId: string): Promise<string[]> {
  const team = (await call<TeamRun>('GET', `/team-runs/${teamId}`)).json.data;
  return Promise.all(team.runIds.map(async (id) => (await call<AgentRun>('GET', `/agent-runs/${id}`)).json.data.agentId));
}
const runsOf = async (pid: string) => (await call<AgentState>('GET', `/projects/${pid}/agent-state`)).json.data.latest;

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

test('a changed request makes the brief out of date, and a score writes it again first', async () => {
  const project = (await call<Project>('POST', '/projects', { fileName: 'Brief' })).json.data;
  assert.equal(project.briefState, 'none');
  await call('PATCH', `/projects/${project.id}`, { description: 'Người thợ ngạc nhiên khi xe nổ máy', videoTitle: 'Xe nằm kho 20 năm nổ máy lại' });
  const photo = await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' });
  assert.equal((await call('POST', `/projects/${project.id}/source-images?layerKind=background&fileName=bg.jpg`, undefined, { type: 'image/jpeg', data: photo })).status, 201);
  assert.equal((await call('POST', `/projects/${project.id}/team-runs`, { team: 'create' })).status, 202);
  await waitIdle(project.id);

  const written = await projectOf(project.id);
  assert.equal(written.briefState, 'current');
  assert.match(written.brief?.requestHash ?? '', /^[0-9a-f]{64}$/);
  const firstBrief = (await runsOf(project.id)).find((r) => r.agentId === 'brief');
  assert.ok(written.selectedOptionId);

  // Saving the same words again leaves it current; new words make it out of date.
  await call('PATCH', `/projects/${project.id}`, { description: '  Người thợ ngạc nhiên khi xe nổ máy ' });
  assert.equal((await projectOf(project.id)).briefState, 'current', 'spaces around the words are not a change');
  await call('PATCH', `/projects/${project.id}`, { description: 'Người thợ bình thản khi xe nổ máy' });
  assert.equal((await projectOf(project.id)).briefState, 'stale');

  const started = await call<AgentRun>('POST', `/design-options/${written.selectedOptionId}/evaluations`);
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  assert.equal(started.json.data.agentId, 'brief', 'the brief is written again before the critic reads it');
  // Another agent cannot start between the brief and the score.
  assert.equal((await call('POST', `/projects/${project.id}/agent-runs`, { agentId: 'color' })).status, 409);
  const { seen, idle } = await waitIdle(project.id, ['brief']);
  // The first reading that says idle must already hold the finished score. Polling alone cannot
  // show this: the fake critic can start and finish between two readings, so whether it is
  // "seen" running depends on timing. The idle reading itself does not.
  const brief = idle.latest.find((r) => r.agentId === 'brief');
  const critic = idle.latest.find((r) => r.agentId === 'critic');
  assert.equal(brief?.id, started.json.data.id);
  assert.notEqual(brief?.id, firstBrief?.id);
  assert.equal(brief?.status, 'done');
  assert.equal(critic?.status, 'done', 'the agent state never reads idle between the brief and the score');
  assert.deepEqual(seen, ['brief', 'critic'].slice(0, seen.length), 'only the brief, then the critic, ever run');
  assert.ok(brief?.startedAt && brief.finishedAt && critic?.startedAt && critic.startedAt >= brief.finishedAt, 'the critic starts after the new brief');
  // From the stored runs: from the new brief's start to the critic's start nothing else started.
  const from = Date.parse(brief.startedAt);
  const to = Date.parse(critic.startedAt);
  const startedBetween = (await findRecentRuns(db, project.id)).filter((r) => r.startedAt && r.startedAt.getTime() >= from && r.startedAt.getTime() <= to);
  assert.deepEqual(startedBetween.map((r) => r.id).sort(), [brief.id, critic.id].sort(), 'no other agent run starts between the brief and the score');

  const after = await projectOf(project.id);
  assert.equal(after.briefState, 'current');
  assert.notEqual(after.brief?.requestHash, written.brief?.requestHash);
  const latest = await call<{ evaluation: Evaluation; isCurrent: boolean }>('GET', `/design-options/${written.selectedOptionId}/evaluations/latest`);
  assert.equal(latest.json.data.isCurrent, true);

  // A brief that is current is not written again.
  assert.equal((await call<AgentRun>('POST', `/design-options/${written.selectedOptionId}/evaluations`)).json.data.agentId, 'critic');
  await waitIdle(project.id);
});

test('the design team starts with the brief when the title changed', async () => {
  const project = (await call<Project>('POST', '/projects', { fileName: 'Brief team' })).json.data;
  await call('PATCH', `/projects/${project.id}`, { description: 'Cô gái hét lên khi thấy ma', videoTitle: 'Nhà hoang có ma' });
  const photo = await images.barnPhoto({ sky: '#22304A', wall: '#2A2A2A', floor: '#1A1A1A' });
  await call('POST', `/projects/${project.id}/source-images?layerKind=background&fileName=bg.jpg`, undefined, { type: 'image/jpeg', data: photo });
  await call('POST', `/projects/${project.id}/team-runs`, { team: 'create' });
  await waitIdle(project.id);
  const optionId = (await projectOf(project.id)).selectedOptionId;

  // Current brief: the team is as it always was.
  const plain = await call<TeamRun>('POST', `/projects/${project.id}/team-runs`, { team: 'design', optionId });
  assert.equal(plain.status, 202, JSON.stringify(plain.json.error));
  await waitIdle(project.id);
  // The team can stop early on this face-less photo; what matters is the agent it starts with.
  assert.equal((await teamAgents(plain.json.data.id))[0], 'text');
  await call('POST', `/team-runs/${plain.json.data.id}/decision`, { decision: 'discarded' });

  await call('PATCH', `/projects/${project.id}`, { videoTitle: 'Đêm đầu ở nhà hoang' });
  const team = await call<TeamRun>('POST', `/projects/${project.id}/team-runs`, { team: 'design', optionId });
  assert.equal(team.status, 202, JSON.stringify(team.json.error));
  await waitIdle(project.id);
  assert.deepEqual((await teamAgents(team.json.data.id)).slice(0, 2), ['brief', 'text']);
  assert.equal((await projectOf(project.id)).briefState, 'current');
});
