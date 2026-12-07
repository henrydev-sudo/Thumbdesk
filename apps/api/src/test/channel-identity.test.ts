/**
 * Channels and their saved design identity: adding a channel with or without one, the
 * identity reaching the agents and the options they build, and a channel remembering the
 * topic standard for its next project. Stub providers: no network, no keys.
 * Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentState, Channel, ChannelIdentity, DesignEvent, Project, ProjectBundle, Standard, TextLayer } from '@thumbdesk/shared';
import type { TextRequest } from '../modules/agents/providers/index.js';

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
const sharp = (await import('sharp')).default;

const requests: Array<TextRequest<unknown>> = [];
providers.setProvidersForTests({
  text: {
    async generate<T>(request: TextRequest<T>): Promise<T> {
      requests.push(request as TextRequest<unknown>);
      if (request.purpose === 'brief') return request.schema.parse({ emotion: 'surprised', maxWords: 2, mainColor: 'red', mustHave: [], summary: 'ngạc nhiên · tối đa 2 từ' });
      if (request.purpose === 'idea.create') {
        const idOf = (kind: string) => new RegExp(`- id (\\S+): ${kind}`).exec(request.prompt)?.[1] ?? null;
        const plan = (label: string, text: string, fill: string) => ({ label, text, fill, strokeColor: '#FF00FF', textCorner: 'top-left', italic: false, secondCharacterId: null, graphicId: null, arrow: false, backgroundId: idOf('background'), characterId: null, propId: null, why: 'Ngắn.' });
        // A asks for a colour outside the identity, B for the channel colour in lower case, C for the text colour.
        return request.schema.parse({ options: [plan('A', 'Nổ máy', '#123456'), plan('B', 'Còn chạy', '#e53935'), plan('C', 'Ai ngờ', '#FFD23F')], recommended: 'A' });
      }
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

async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<{ status: number; json: Json<T> }> {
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

const newProject = async (fileName: string) => (await call<Project>('POST', '/projects', { fileName })).json.data;
const bundleOf = async (pid: string) => (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
const eventsOf = async (pid: string) => (await call<DesignEvent[]>('GET', `/projects/${pid}/events`)).json.data;
const channels = async () => (await call<Channel[]>('GET', '/channels')).json.data;

const identity: ChannelIdentity = { fontFamily: 'Inter', textFill: '#FFD23F', textStroke: '#101010', accentColor: '#E53935', maxWords: 2, textCase: 'upper', notes: 'Mặt người luôn ở bên trái' };
let branded: Channel;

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

test('a channel is added with a saved identity or without one, and a project picks it', async () => {
  const project = await newProject('First');
  const made = await call<Channel>('POST', '/channels', { name: '  Xe Cũ Sài Gòn ', identity });
  assert.equal(made.status, 201, JSON.stringify(made.json.error));
  branded = made.json.data;
  assert.equal(branded.name, 'Xe Cũ Sài Gòn');
  assert.deepEqual(branded.identity, identity);

  const plain = await call<Channel>('POST', '/channels', { name: 'Bếp Nhà Lan' });
  assert.equal(plain.status, 201);
  assert.equal(plain.json.data.identity, null, 'the user chose not to save an identity');

  assert.equal((await call('POST', '/channels', { name: 'xe cũ sài gòn', identity: null })).status, 409, 'the same name in other letter case is the same channel');
  assert.equal((await call('POST', '/channels', { name: 'Bad colour', identity: { ...identity, textFill: 'yellow' } })).status, 400);
  assert.equal((await call('POST', '/channels', { name: 'Bad font', identity: { ...identity, fontFamily: 'Comic Sans' } })).status, 400);

  // A channel saved with an identity is offered before any project is on it; one without is not.
  const offered = (await channels()).map((c) => c.name);
  assert.ok(offered.includes('Xe Cũ Sài Gòn'));
  assert.ok(!offered.includes('Bếp Nhà Lan'));

  const picked = await call<Project>('PATCH', `/projects/${project.id}`, { channelId: branded.id });
  assert.equal(picked.status, 200, JSON.stringify(picked.json.error));
  const bundle = await bundleOf(project.id);
  assert.deepEqual(bundle.channel.identity, identity);
  assert.match((await eventsOf(project.id)).find((e) => e.action === 'channel_chosen')?.summary ?? '', /Set the channel to "Xe Cũ Sài Gòn"/);
  assert.equal((await call('PATCH', `/projects/${project.id}`, { channelId: shared.uuidv7() })).status, 404);
});

test('the identity reaches the agents, and the options are built in it', async () => {
  const project = await newProject('Branded');
  assert.equal((await bundleOf(project.id)).channel.id, branded.id, 'a new project continues on the channel used last');
  await call('PATCH', `/projects/${project.id}`, { description: 'Người thợ ngạc nhiên khi xe nổ máy', videoTitle: 'Xe nằm kho 20 năm nổ máy lại' });
  const photo = await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' });
  assert.equal((await call('POST', `/projects/${project.id}/source-images?layerKind=background&fileName=bg.jpg`, undefined, { type: 'image/jpeg', data: photo })).status, 201);
  const team = await call('POST', `/projects/${project.id}/team-runs`, { team: 'create' });
  assert.equal(team.status, 202, JSON.stringify(team.json.error));
  await waitIdle(project.id);

  const brief = requests.find((r) => r.purpose === 'brief');
  assert.ok(brief?.prompt.includes('Channel design identity, saved by the user'), 'the brief agent reads the identity');
  assert.ok(brief?.prompt.includes('font Inter; text colour #FFD23F with outline #101010; channel colour #E53935; at most 2 words, in capitals; notes from the user: Mặt người luôn ở bên trái'));
  const idea = requests.find((r) => r.purpose === 'idea.create');
  assert.ok(idea?.prompt.includes('the text fill must be #FFD23F or #E53935'));

  const bundle = await bundleOf(project.id);
  const text = (label: string) => bundle.options.find((o) => o.label === label)?.document.layers.find((l): l is TextLayer => l.kind === 'text');
  assert.equal(text('A')?.text, 'NỔ MÁY', 'capitals, as the identity says');
  assert.equal(text('A')?.fontFamily, 'Inter');
  assert.equal(text('A')?.strokeColor, '#101010', "the identity's outline, not the model's");
  assert.equal(text('A')?.fill, '#FFD23F', 'a colour outside the identity becomes its text colour');
  assert.equal(text('B')?.fill, '#E53935', 'the channel colour is allowed');
  assert.equal(text('C')?.fill, '#FFD23F');
});

test('a channel without an identity leaves the choice to the agents', async () => {
  const project = await newProject('Plain');
  const plain = await call<Project>('PATCH', `/projects/${project.id}`, { channelName: 'Bếp Nhà Lan' });
  assert.equal(plain.status, 200);
  await call('PATCH', `/projects/${project.id}`, { description: 'Bát phở bốc khói', videoTitle: 'Phở bò 3 giờ' });
  const photo = await images.barnPhoto({ sky: '#223344', wall: '#5A3A1E', floor: '#3A2A1A' });
  await call('POST', `/projects/${project.id}/source-images?layerKind=background&fileName=bg.jpg`, undefined, { type: 'image/jpeg', data: photo });
  requests.length = 0;
  await call('POST', `/projects/${project.id}/team-runs`, { team: 'create' });
  await waitIdle(project.id);
  assert.ok(requests.find((r) => r.purpose === 'brief')?.prompt.includes('Channel design identity: none saved.'));
  const bundle = await bundleOf(project.id);
  const text = bundle.options.find((o) => o.label === 'A')?.document.layers.find((l): l is TextLayer => l.kind === 'text');
  assert.equal(text?.text, 'Nổ máy');
  assert.equal(text?.fontFamily, 'Anton');
  assert.equal(text?.fill, '#123456', "the model's own colours are kept");
  assert.equal(text?.strokeColor, '#FF00FF');
});

test('the identity is changed, removed, and a channel is renamed', async () => {
  const changed = await call<Channel>('PATCH', `/channels/${branded.id}`, { identity: { ...identity, maxWords: 4, textCase: 'as_typed' } });
  assert.equal(changed.status, 200, JSON.stringify(changed.json.error));
  assert.equal(changed.json.data.identity?.maxWords, 4);
  const renamed = await call<Channel>('PATCH', `/channels/${branded.id}`, { name: 'Xe Cũ SG' });
  assert.equal(renamed.json.data.name, 'Xe Cũ SG');
  assert.equal(renamed.json.data.identity?.maxWords, 4, 'renaming keeps the identity');
  assert.equal((await call('PATCH', `/channels/${branded.id}`, { name: 'bếp nhà lan' })).status, 409, "another channel's name is refused");
  const removed = await call<Channel>('PATCH', `/channels/${branded.id}`, { identity: null });
  assert.equal(removed.json.data.identity, null);
  await call('PATCH', `/channels/${branded.id}`, { identity });
});

test('a channel remembers its topic standard for the next project', async () => {
  const topic = (await call<Standard>('POST', '/standards', { name: 'Car restoration' })).json.data;
  const first = await newProject('Sets the topic');
  await call('PATCH', `/projects/${first.id}`, { channelId: branded.id });
  assert.equal((await call<Project>('PATCH', `/projects/${first.id}`, { standardId: topic.id })).status, 200);
  assert.equal((await channels()).find((c) => c.id === branded.id)?.defaultStandardId, topic.id);

  // A new project continues on the channel and on its topic, and the history says why.
  const next = await newProject('Continues');
  assert.equal(next.channelId, branded.id);
  assert.equal(next.standardId, topic.id);
  assert.match((await eventsOf(next.id)).find((e) => e.action === 'standard_chosen')?.summary ?? '', /Started on topic standard "Car restoration" \(v1\), the one channel "Xe Cũ SG" used last/);

  // A project with no topic yet takes the topic of the channel it moves to; one that has a topic keeps it.
  const other = await newProject('Moves');
  await call('PATCH', `/projects/${other.id}`, { channelName: 'Kênh Mới', standardId: null });
  assert.equal((await bundleOf(other.id)).project.standardId, null);
  const moved = await call<Project>('PATCH', `/projects/${other.id}`, { channelId: branded.id });
  assert.equal(moved.json.data.standardId, topic.id);
  const cooking = (await call<Standard>('POST', '/standards', { name: 'Cooking' })).json.data;
  await call('PATCH', `/projects/${other.id}`, { channelName: 'Kênh Mới', standardId: cooking.id });
  assert.equal((await call<Project>('PATCH', `/projects/${other.id}`, { channelId: branded.id })).json.data.standardId, cooking.id);

  // A deleted topic is not carried into new projects.
  await app.inject({ method: 'DELETE', url: `/api/standards/${cooking.id}` });
  await call('PATCH', `/projects/${other.id}`, { channelName: 'Kênh Mới' });
  const afterDelete = await newProject('After the topic was deleted');
  assert.equal(afterDelete.standardId, null);
});
