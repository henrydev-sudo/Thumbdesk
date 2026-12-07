/**
 * Projects through the HTTP API: the channel a project is on, renaming and removing a
 * project, what "Create with AI" needs, and removing idea references.
 * Uses TEST_DATABASE_URL (wiped and migrated here) and a temporary storage folder.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
// These tests never reach a model, whatever .env switches on.
process.env.REAL_AGENTS = '';

const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');

let app: FastifyInstance;

type Json<T> = { data: T; error?: { code: string; message: string } };
type Bundle = import('@thumbdesk/shared').ProjectBundle;
type Project = import('@thumbdesk/shared').Project;
type Channel = import('@thumbdesk/shared').Channel;
type Summary = import('@thumbdesk/shared').ProjectSummary;
type HistoryEvent = import('@thumbdesk/shared').DesignEvent;

// Response bodies are parsed JSON; each call site names the shape it expects.
async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<{ status: number; json: Json<T> }> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(raw ? { payload: raw.data, headers: { 'content-type': raw.type } } : body !== undefined ? { payload: body as object } : {}),
  });
  return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : {}) as Json<T> };
}

async function newProject(fileName?: string): Promise<Project> {
  const res = await call<Project>('POST', '/projects', fileName ? { fileName } : {});
  assert.equal(res.status, 201);
  return res.json.data;
}

const bundleOf = async (projectId: string) => (await call<Bundle>('GET', `/projects/${projectId}`)).json.data;
const eventsOf = async (projectId: string) => (await call<HistoryEvent[]>('GET', `/projects/${projectId}/events`)).json.data;
const channelNames = async () => (await call<Channel[]>('GET', '/channels')).json.data.map((c) => c.name);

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

test('the first project works without any channel set up', async () => {
  const project = await newProject('First');
  const bundle = await bundleOf(project.id);
  assert.equal(bundle.channel.id, project.channelId);
  assert.ok(bundle.channel.name.length > 0, 'a placeholder channel the user can replace');
});

test('the user sets the channel of a project by name', async () => {
  const project = await newProject('Channel choice');
  const before = await bundleOf(project.id);

  const set = await call<Project>('PATCH', `/projects/${project.id}`, { channelName: '  Xe Cũ Sài Gòn ' });
  assert.equal(set.status, 200);
  assert.notEqual(set.json.data.channelId, before.channel.id, 'a name not used before makes a new channel');
  const bundle = await bundleOf(project.id);
  assert.equal(bundle.channel.name, 'Xe Cũ Sài Gòn', 'stored trimmed');
  assert.equal(bundle.channel.styleNotes, '');

  const events = await eventsOf(project.id);
  const chosen = events.filter((e) => e.action === 'channel_chosen');
  assert.equal(chosen.length, 1, 'the change is in the history');
  assert.equal(chosen[0]?.actorType, 'user');
  assert.match(chosen[0]?.summary ?? '', /Xe Cũ Sài Gòn/);

  // The same name in other letter case, with spaces, is the same channel.
  const other = await newProject('Second on the channel');
  await call('PATCH', `/projects/${other.id}`, { channelName: 'Other channel' });
  const again = await call<Project>('PATCH', `/projects/${other.id}`, { channelName: ' xe cũ sài gòn' });
  assert.equal(again.json.data.channelId, set.json.data.channelId, 'matched without making a duplicate');
  assert.equal((await bundleOf(other.id)).channel.name, 'Xe Cũ Sài Gòn');

  // Saving the name the project already has changes nothing and logs nothing.
  await call('PATCH', `/projects/${project.id}`, { channelName: 'XE CŨ SÀI GÒN' });
  assert.equal((await eventsOf(project.id)).filter((e) => e.action === 'channel_chosen').length, 1);

  const empty = await call('PATCH', `/projects/${project.id}`, { channelName: '   ' });
  assert.equal(empty.status, 400, 'a channel needs a name');
  assert.equal(empty.json.error?.code, 'VALIDATION_FAILED');

  // Other fields still save together with the channel.
  const both = await call<Project>('PATCH', `/projects/${project.id}`, { channelName: 'Bếp Nhà Lan', videoTitle: 'Phở bò 3 giờ' });
  assert.equal(both.json.data.videoTitle, 'Phở bò 3 giờ');
  assert.equal((await bundleOf(project.id)).channel.name, 'Bếp Nhà Lan');
});

test('a new project starts on the channel of the project worked on last', async () => {
  const a = await newProject('On channel A');
  await call('PATCH', `/projects/${a.id}`, { channelName: 'Channel A' });
  const b = await newProject('On channel B');
  await call('PATCH', `/projects/${b.id}`, { channelName: 'Channel B' });

  const afterB = await newProject();
  assert.equal((await bundleOf(afterB.id)).channel.name, 'Channel B');

  // Working on the older project makes its channel the one to continue on.
  await call('PATCH', `/projects/${a.id}`, { description: 'Mặt người thợ ngạc nhiên' });
  const afterA = await newProject();
  assert.equal((await bundleOf(afterA.id)).channel.name, 'Channel A');
});

test('the channel suggestions are the channels projects are on', async () => {
  const project = await newProject('Suggestions');
  await call('PATCH', `/projects/${project.id}`, { channelName: 'Only here' });
  assert.ok((await channelNames()).includes('Only here'));
  const names = await channelNames();
  assert.deepEqual(names, [...names].sort((x, y) => x.localeCompare(y)), 'sorted by name');
  assert.equal(new Set(names).size, names.length, 'each channel once');

  // A channel no project is on any more is not suggested.
  await call('PATCH', `/projects/${project.id}`, { channelName: 'Channel A' });
  assert.ok(!(await channelNames()).includes('Only here'));
});

test('a project is renamed and removed; removing keeps what was stored', async () => {
  const project = await newProject('Old name');
  const renamed = await call<Project>('PATCH', `/projects/${project.id}`, { fileName: '  Barn first start  ' });
  assert.equal(renamed.json.data.fileName, 'Barn first start');
  assert.equal((await call('PATCH', `/projects/${project.id}`, { fileName: '   ' })).status, 400, 'a project needs a name');
  const recent = async () => (await call<Summary[]>('GET', '/projects')).json.data;
  assert.equal((await recent()).find((p) => p.id === project.id)?.fileName, 'Barn first start');

  await call('PATCH', `/projects/${project.id}`, { channelName: 'Removed with its project' });
  const removed = await call('DELETE', `/projects/${project.id}`);
  assert.equal(removed.status, 204);
  assert.ok(!(await recent()).some((p) => p.id === project.id), 'gone from the recent list');
  const opened = await call('GET', `/projects/${project.id}`);
  assert.equal(opened.status, 404);
  assert.equal(opened.json.error?.code, 'NOT_FOUND');
  assert.equal((await call('PATCH', `/projects/${project.id}`, { fileName: 'Back' })).status, 404);
  assert.equal((await call('DELETE', `/projects/${project.id}`)).status, 404, 'already removed');
  assert.ok(!(await channelNames()).includes('Removed with its project'), 'its channel is no longer suggested');

  // Soft delete: the row stays with deleted_at and who removed it, and so does the history.
  const [row] = await sqlClient.unsafe(`SELECT deleted_at IS NOT NULL AS is_removed, updated_by FROM projects WHERE id = '${project.id}'`);
  assert.equal(row?.is_removed, true);
  assert.notEqual(row?.updated_by, 'system');
  const kept = await sqlClient.unsafe(`SELECT action FROM design_events WHERE project_id = '${project.id}' ORDER BY seq`);
  assert.equal(kept.at(-1)?.action, 'project_removed');

  // A new project does not continue on the channel of a removed one.
  const next = await newProject();
  assert.notEqual((await bundleOf(next.id)).channel.name, 'Removed with its project');
});

test('Create with AI is refused until there is a description and a Background photo', async () => {
  const images = await import('../lib/placeholder-images.js');
  const project = await newProject('Create rule');
  const start = () => call('POST', `/projects/${project.id}/team-runs`, { team: 'create' });
  const upload = async (kind: 'character' | 'background' | 'prop', data: Buffer) =>
    call<{ id: string }>('POST', `/projects/${project.id}/source-images?layerKind=${kind}&fileName=${kind}.jpg`, undefined, { type: 'image/jpeg', data });

  assert.equal((await start()).status, 400, 'nothing yet');
  await call('PATCH', `/projects/${project.id}`, { description: 'Mặt người thợ ngạc nhiên. Chữ tối đa 3 từ.' });
  assert.equal((await start()).status, 400, 'a description alone is not enough');

  // A Character or Props photo alone used to start the team, which then failed at the idea agent.
  assert.equal((await upload('character', await images.mechanicPhoto('#2F4A6B'))).status, 201);
  assert.equal((await upload('prop', await images.truckPhoto('#8A2B22'))).status, 201);
  const noBackground = await start();
  assert.equal(noBackground.status, 400);
  assert.equal(noBackground.json.error?.code, 'VALIDATION_FAILED');
  assert.match(noBackground.json.error?.message ?? '', /Background/, 'the message names what is missing');

  // A Background photo without a description is still refused.
  const background = await upload('background', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' }));
  assert.equal(background.status, 201);
  await call('PATCH', `/projects/${project.id}`, { description: '  ' });
  assert.equal((await start()).status, 400);

  // Nothing was started by the refused requests.
  const state = (await call<import('@thumbdesk/shared').AgentState>('GET', `/projects/${project.id}/agent-state`)).json.data;
  assert.equal(state.activeTeamRun, null);
  assert.equal(state.runningAgentId, null);
});

test('an idea reference is removed from the project; the stored picture stays', async () => {
  const images = await import('../lib/placeholder-images.js');
  const project = await newProject('References');
  const picture = await images.thumbnailCard('#7A3FC4', 'Dead?');
  const file = (await call<{ id: string }>('POST', '/files?kind=image', undefined, { type: 'image/jpeg', data: picture })).json.data;
  const add = (learnNote: string) => call<{ id: string }>('POST', `/projects/${project.id}/idea-references`, { fileId: file.id, learnNote });
  const layout = (await add('Học bố cục: mặt trái, xe phải')).json.data;
  const wording = (await add('Học kiểu chữ: 2 từ, viền dày')).json.data;
  assert.equal((await bundleOf(project.id)).ideaReferences.length, 2);

  const removed = await call('DELETE', `/idea-references/${layout.id}`);
  assert.equal(removed.status, 204);
  assert.deepEqual((await bundleOf(project.id)).ideaReferences.map((r) => r.id), [wording.id], 'only the other reference is left');
  assert.equal((await call('DELETE', `/idea-references/${layout.id}`)).status, 404, 'already removed');
  assert.equal((await call('DELETE', '/idea-references/not-an-id')).status, 400);

  // Trust rule 1: the stored file is untouched, byte for byte.
  const stored = await app.inject({ method: 'GET', url: `/api/files/${file.id}` });
  assert.equal(stored.statusCode, 200);
  assert.ok(stored.rawPayload.equals(picture));

  // Soft delete with who did it, and both the adding and the removing are in the history.
  const [row] = await sqlClient.unsafe(`SELECT deleted_at IS NOT NULL AS is_removed, updated_by FROM idea_references WHERE id = '${layout.id}'`);
  assert.equal(row?.is_removed, true);
  assert.notEqual(row?.updated_by, 'system');
  const actions = (await eventsOf(project.id)).map((e) => e.action);
  assert.deepEqual(actions, ['idea_reference_added', 'idea_reference_added', 'idea_reference_removed']);
});

test('a project takes its name from the video title until the person names it (docs/08 #16)', async () => {
  const project = await newProject();
  assert.equal(project.fileName, 'New thumbnail');
  const titled = await call<Project>('PATCH', `/projects/${project.id}`, { videoTitle: '  Tỷ phú   bị từ chối thẻ ' });
  assert.equal(titled.json.data.fileName, 'Tỷ phú bị từ chối thẻ');
  const retitled = await call<Project>('PATCH', `/projects/${project.id}`, { videoTitle: 'Tỷ phú giả nghèo' });
  assert.equal(retitled.json.data.fileName, 'Tỷ phú giả nghèo', 'a name taken from the old title follows the new one');
  assert.equal((await call<Project>('PATCH', `/projects/${project.id}`, { videoTitle: '' })).json.data.fileName, 'Tỷ phú giả nghèo', 'an empty title keeps the name');

  await call('PATCH', `/projects/${project.id}`, { fileName: 'Barn find ep 3' });
  const typed = await call<Project>('PATCH', `/projects/${project.id}`, { videoTitle: 'Another title' });
  assert.equal(typed.json.data.fileName, 'Barn find ep 3', 'a name the person typed is kept');
  const both = await call<Project>('PATCH', `/projects/${project.id}`, { videoTitle: 'Title three', fileName: 'Chosen name' });
  assert.equal(both.json.data.fileName, 'Chosen name');
});
