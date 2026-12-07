/**
 * Idea references: a thumbnail fetched from a YouTube link or uploaded, the idea the Idea
 * agent reads from it (table 1), and its standard scored by the Research agent (table 2).
 * Stub providers and a stub YouTube: no network, no keys.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentRun, AgentState, IdeaReference, ProjectBundle, TeamRun } from '@thumbdesk/shared';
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
const youtube = await import('../lib/youtube-thumbnail.js');
const sharp = (await import('sharp')).default;

type Answer = (request: TextRequest<unknown>) => unknown;
const answers = new Map<string, Answer>();
const requests: Array<TextRequest<unknown>> = [];
providers.setProvidersForTests({
  text: {
    async generate<T>(request: TextRequest<T>): Promise<T> {
      requests.push(request as TextRequest<unknown>);
      const answer = answers.get(request.purpose);
      if (!answer) throw new Error(`no stub answer for ${request.purpose}`);
      return request.schema.parse(withMustHaves(request, answer(request as TextRequest<unknown>) as object));
    },
  },
  image: {
    async subjectMask(image) {
      const { width = 1, height = 1 } = await sharp(image).metadata();
      return sharp({ create: { width, height, channels: 3, background: '#fff' } }).greyscale().png().toBuffer();
    },
  },
});

/** A stand-in YouTube: which files exist, and what the video is called. */
const tube = { files: new Map<string, Buffer>(), title: 'Will it start after 30 years?', channel: 'Barn Finds', isDown: false, calls: [] as string[] };
youtube.setYoutubeFetcherForTests(async (url) => {
  tube.calls.push(url);
  if (tube.isDown) throw new Error('network down');
  const host = new URL(url).hostname;
  if (host === 'i.ytimg.com') {
    const data = tube.files.get(url.split('/').slice(-2).join('/'));
    return { ok: Boolean(data), arrayBuffer: async () => (data ? new Uint8Array(data).buffer : new ArrayBuffer(0)), json: async () => ({}) };
  }
  return { ok: true, arrayBuffer: async () => new ArrayBuffer(0), json: async () => ({ title: tube.title, author_name: tube.channel }) };
});

let app: FastifyInstance;
type Json<T> = { data: T; error?: { code: string; message: string } };
async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<{ status: number; json: Json<T> }> {
  const res = await app.inject({ method, url: `/api${url}`, ...(raw ? { payload: raw.data, headers: { 'content-type': raw.type } } : body === undefined ? {} : { payload: body as object }) });
  return { status: res.statusCode, json: res.body ? (JSON.parse(res.body) as Json<T>) : ({ data: {} } as Json<T>) };
}
async function waitIdle(projectId: string): Promise<void> {
  for (let i = 0; i < 500; i += 1) {
    const { json } = await call<AgentState>('GET', `/projects/${projectId}/agent-state`);
    if (!json.data.runningAgentId && json.data.activeTeamRun?.status !== 'running') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('agents did not finish');
}
async function runAgent(projectId: string, body: Record<string, unknown>): Promise<AgentRun> {
  const started = await call<AgentRun>('POST', `/projects/${projectId}/agent-runs`, body);
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(projectId);
  return (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
}
const bundleOf = async (projectId: string) => (await call<ProjectBundle>('GET', `/projects/${projectId}`)).json.data;
const widePicture = (colour: string) => sharp({ create: { width: 1280, height: 720, channels: 3, background: colour } }).jpeg().toBuffer();

const VIDEO = 'dQw4w9WgXcQ';
let pid = '';
let fromLink: IdeaReference;

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, organization_id, updated_by, name, youtube_channel_id, style_notes) VALUES ('${shared.uuidv7()}', '01930000-0000-7000-8000-000000000001', 'system', 'Garage Zero', NULL, '')`);
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
  pid = (await call<{ id: string }>('POST', '/projects', { fileName: 'Barn first start' })).json.data.id;
  await call('PATCH', `/projects/${pid}`, { description: 'Mặt người thợ ngạc nhiên, xe bên phải.', videoTitle: 'First start after 20 years' });
});

after(async () => {
  youtube.setYoutubeFetcherForTests(null);
  await app?.close();
  await sqlClient.end();
});

test('a YouTube link in any usual form gives the video id; anything else gives none', () => {
  for (const link of [
    `https://www.youtube.com/watch?v=${VIDEO}&t=42s`,
    `https://youtu.be/${VIDEO}?si=abc`,
    `youtube.com/shorts/${VIDEO}`,
    `https://m.youtube.com/live/${VIDEO}`,
    `https://www.youtube.com/embed/${VIDEO}`,
    VIDEO,
  ]) {
    assert.equal(shared.parseYoutubeVideoId(link), VIDEO, link);
  }
  for (const link of ['https://vimeo.com/123456789', `https://evil.example/watch?v=${VIDEO}`, 'https://www.youtube.com/@channel', 'https://www.youtube.com/watch?v=short', '']) {
    assert.equal(shared.parseYoutubeVideoId(link), null, link);
  }
});

test('a link adds the video thumbnail as a stored file, with the title and channel, and no note is needed', async () => {
  // The largest file does not exist for this video; the 4:3 one has black bars to cut off.
  tube.files.set(`${VIDEO}/sddefault.jpg`, await sharp({ create: { width: 640, height: 480, channels: 3, background: '#C77A0A' } }).jpeg().toBuffer());
  const added = await call<IdeaReference>('POST', `/projects/${pid}/idea-references`, { url: `https://youtu.be/${VIDEO}` });
  assert.equal(added.status, 201, JSON.stringify(added.json.error));
  fromLink = added.json.data;
  assert.equal(fromLink.youtubeVideoId, VIDEO);
  assert.equal(fromLink.title, tube.title);
  assert.equal(fromLink.channelTitle, tube.channel);
  assert.equal(fromLink.learnNote, '');
  assert.equal(fromLink.idea, null);
  const file = await app.inject({ method: 'GET', url: `/api/files/${fromLink.fileId}` });
  assert.equal(file.statusCode, 200);
  const size = await sharp(file.rawPayload).metadata();
  assert.deepEqual([size.width, size.height], [640, 360], 'the black bars of the 4:3 file are cut off');
  assert.ok(tube.calls.every((u) => ['i.ytimg.com', 'www.youtube.com'].includes(new URL(u).hostname)), 'only YouTube is called');

  const history = await sqlClient.unsafe(`SELECT summary, actor_type FROM design_events WHERE project_id = '${pid}' AND action = 'idea_reference_added'`);
  assert.equal(history.length, 1);
  assert.equal(history[0]?.actor_type, 'user');
  assert.match(String(history[0]?.summary), /from YouTube .*watch\?v=dQw4w9WgXcQ.*Barn Finds/);
});

test('the same video twice, a link that is not YouTube, a video without a thumbnail and no network are refused with a reason', async () => {
  const again = await call('POST', `/projects/${pid}/idea-references`, { url: `https://www.youtube.com/watch?v=${VIDEO}` });
  assert.equal(again.status, 409);
  const other = await call('POST', `/projects/${pid}/idea-references`, { url: 'https://vimeo.com/123456789' });
  assert.equal(other.status, 400);
  assert.match(other.json.error?.message ?? '', /không phải link video YouTube/);
  const missing = await call('POST', `/projects/${pid}/idea-references`, { url: 'https://youtu.be/AAAAAAAAAAA' });
  assert.equal(missing.status, 404);
  assert.match(missing.json.error?.message ?? '', /Không tìm thấy thumbnail/);
  tube.isDown = true;
  const down = await call('POST', `/projects/${pid}/idea-references`, { url: 'https://youtu.be/BBBBBBBBBBB' });
  tube.isDown = false;
  assert.equal(down.status, 500);
  assert.match(down.json.error?.message ?? '', /Không kết nối được tới YouTube/);
  const both = await call('POST', `/projects/${pid}/idea-references`, { url: `https://youtu.be/${VIDEO}`, fileId: fromLink.fileId });
  assert.equal(both.status, 400, 'a picture or a link, not both');
  assert.equal((await bundleOf(pid)).ideaReferences.length, 1);
});

test('Idea agent reads a reference: the idea is stored as words, logged as the agent, and reaches the options step as words only', async () => {
  answers.set('idea.learn', () => ({
    hook: 'Câu hỏi lớn và khói đen sau xe.',
    composition: 'Mặt người chiếm nửa trái, xe nhỏ bên phải.',
    text: 'Ba từ, chữ vàng viền đen.',
    color: 'Nền tối, chủ thể sáng.',
    emotion: 'Ngạc nhiên, miệng mở.',
    takeaways: ['Đặt mặt to bên trái.', 'Dùng một câu hỏi ngắn.', 'x', 'y', 'z'],
  }));
  const run = await runAgent(pid, { agentId: 'idea', input: { mode: 'learn', ideaReferenceId: fromLink.id } });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.equal(run.ideaReferenceId, fromLink.id, 'the run names the reference it read');
  assert.equal(run.proposal, null, 'reading a reference proposes no design change');
  const reading = requests.find((r) => r.purpose === 'idea.learn');
  assert.equal(reading?.images?.length, 1);
  assert.ok(reading?.prompt.includes(tube.title));

  const reference = (await bundleOf(pid)).ideaReferences[0];
  assert.equal(reference?.idea?.hook, 'Câu hỏi lớn và khói đen sau xe.');
  assert.equal(reference?.idea?.isSimulated, false);
  assert.equal(reference?.idea?.takeaways.length, 4, 'at most four takeaways are kept');
  const history = await sqlClient.unsafe(`SELECT actor_type, agent_id, summary FROM design_events WHERE project_id = '${pid}' ORDER BY seq DESC LIMIT 1`);
  assert.equal(history[0]?.actor_type, 'agent');
  assert.equal(history[0]?.agent_id, 'idea');
  assert.match(String(history[0]?.summary), /Read the idea of reference/);

  // Create with AI: the idea agent that makes the options gets the reading as words, and no reference picture.
  const background = await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' });
  assert.equal((await call('POST', `/projects/${pid}/source-images?layerKind=background&fileName=barn.jpg`, undefined, { type: 'image/jpeg', data: background })).status, 201);
  answers.set('brief', () => ({ emotion: 'surprised', maxWords: 3, mainColor: 'yellow', mustHave: [], summary: 'ngạc nhiên' }));
  answers.set('idea.create', (request) => {
    const backgroundId = /- id (\S+): background/.exec(request.prompt)?.[1] ?? null;
    const plan = (label: string) => ({ label, text: `Chữ ${label}`, fill: '#FFD400', strokeColor: '#000000', textCorner: 'top-left', italic: false, secondCharacterId: null, graphicId: null, arrow: false, backgroundId, characterId: null, propId: null, why: 'ok' });
    return { options: [plan('A'), plan('B'), plan('C')], recommended: 'A' };
  });
  requests.length = 0;
  const team = await call<TeamRun>('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  assert.equal(team.status, 202, JSON.stringify(team.json.error));
  await waitIdle(pid);
  const create = requests.find((r) => r.purpose === 'idea.create');
  assert.ok(create?.prompt.includes('Câu hỏi lớn và khói đen sau xe.'), 'the options step reads the idea');
  assert.ok(create?.prompt.includes('never copy'));
  assert.equal(create?.images?.length ?? 0, 0, 'and sees no picture of the reference');
  assert.equal(requests.filter((r) => r.purpose === 'idea.learn').length, 0, 'a reference already read is not read again');
  assert.equal((await bundleOf(pid)).options.length, 3);
});

test('Research agent scores the standard of a reference: 8 criteria with a note each; the critic uses it as the bar', async () => {
  answers.set('research.standard', () => ({
    criteria: shared.RUBRIC_V1.map((c, i) => ({ id: c.id, score: i === 0 ? 999 : c.max - 2, note: `Mẫu làm tốt ${c.id}` })),
  }));
  const run = await runAgent(pid, { agentId: 'research', input: { mode: 'idea_reference', ideaReferenceId: fromLink.id } });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.equal(run.ideaReferenceId, fromLink.id);
  const bundle = await bundleOf(pid);
  const score = bundle.benchmarks.find((b) => b.ideaReferenceId === fromLink.id);
  assert.ok(score);
  assert.equal(score.source, 'idea');
  assert.equal(score.label, tube.title);
  assert.equal(score.youtubeVideoId, VIDEO);
  assert.equal(score.isSimulated, false);
  assert.equal(score.criteria?.length, 8);
  assert.equal(score.criteria?.[0]?.score, shared.RUBRIC_V1[0].max, 'a score above the maximum is clamped');
  assert.equal(score.criteria?.[1]?.note, 'Mẫu làm tốt phone_readable');
  assert.equal(score.scoreTotal, score.criteria?.reduce((sum, c) => sum + c.score, 0));
  assert.equal(score.standardVersionId, null, 'no topic: the built-in rubric');

  // Scoring it again replaces the row instead of adding one.
  await runAgent(pid, { agentId: 'research', input: { mode: 'idea_reference', ideaReferenceId: fromLink.id } });
  assert.equal((await bundleOf(pid)).benchmarks.filter((b) => b.ideaReferenceId === fromLink.id).length, 1);

  // A missing note fails the run and keeps the earlier score.
  answers.set('research.standard', () => ({ criteria: shared.RUBRIC_V1.map((c) => ({ id: c.id, score: 1, note: c.id === 'contrast' ? ' ' : 'x' })) }));
  const failed = await runAgent(pid, { agentId: 'research', input: { mode: 'idea_reference', ideaReferenceId: fromLink.id } });
  assert.equal(failed.status, 'failed');
  assert.match(failed.errorMessage ?? '', /thiếu tiêu chí hoặc thiếu nhận xét/);
  assert.equal((await bundleOf(pid)).benchmarks.find((b) => b.ideaReferenceId === fromLink.id)?.scoreTotal, score.scoreTotal);

  // The critic looks at the reference and reads its standard as the bar; the agents that design do not see the picture.
  const optionId = (await bundleOf(pid)).options[0]?.id;
  answers.set('critic.score', () => ({ criteria: shared.RUBRIC_V1.map((c) => ({ id: c.id, score: c.max - 1, reason: 'ổn' })) }));
  requests.length = 0;
  assert.ok((await call('POST', `/design-options/${optionId}/evaluations`)).status < 300);
  await waitIdle(pid);
  const scoring = requests.find((r) => r.purpose === 'critic.score');
  assert.ok(scoring?.prompt.includes('Mẫu làm tốt phone_readable'), 'the critic reads the standard of the reference');
  assert.ok(scoring?.images?.some((i) => i.caption.includes('the bar to reach')), 'and looks at the reference');
  answers.set('color.design', () => ({ label: 'x', note: 'x', adjustment: null, textColors: [], backgroundBlur: null, blends: [] }));
  requests.length = 0;
  await runAgent(pid, { agentId: 'color', optionId });
  assert.ok(!requests.find((r) => r.purpose === 'color.design')?.images?.some((i) => i.caption.includes('the bar to reach')), 'the color agent does not see it');
});

test('an uploaded thumbnail works the same way; removing a reference takes its score off the comparison', async () => {
  const file = (await call<{ id: string }>('POST', '/files?kind=image', undefined, { type: 'image/jpeg', data: await widePicture('#0E7C66') })).json.data;
  const added = await call<IdeaReference>('POST', `/projects/${pid}/idea-references`, { fileId: file.id, learnNote: 'Học cách đặt chữ' });
  assert.equal(added.status, 201, JSON.stringify(added.json.error));
  const uploaded = added.json.data;
  assert.equal(uploaded.youtubeVideoId, null);
  assert.equal(shared.ideaReferenceLabel(uploaded), 'Học cách đặt chữ');
  answers.set('research.standard', () => ({ criteria: shared.RUBRIC_V1.map((c) => ({ id: c.id, score: 3, note: 'ghi chú' })) }));
  const run = await runAgent(pid, { agentId: 'research', input: { mode: 'idea_reference', ideaReferenceId: uploaded.id } });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.equal((await bundleOf(pid)).benchmarks.filter((b) => b.source === 'idea').length, 2);

  assert.equal((await call('DELETE', `/idea-references/${uploaded.id}`)).status, 204);
  const after = await bundleOf(pid);
  assert.deepEqual(after.ideaReferences.map((r) => r.id), [fromLink.id]);
  assert.deepEqual(after.benchmarks.filter((b) => b.source === 'idea').map((b) => b.ideaReferenceId), [fromLink.id]);
  const gone = await runAgent(pid, { agentId: 'idea', input: { mode: 'learn', ideaReferenceId: uploaded.id } });
  assert.equal(gone.status, 'failed');
  assert.match(gone.errorMessage ?? '', /không còn trong danh sách/);
});

test('a new topic makes the reference standard out of date; scoring the topic pictures keeps the reference score', async () => {
  const standard = (await call<{ id: string; versionId: string }>('POST', '/standards', { name: 'Car restoration', description: '' })).json.data;
  const picture = (await call<{ id: string }>('POST', '/files?kind=image', undefined, { type: 'image/jpeg', data: await widePicture('#3A4552') })).json.data;
  assert.equal((await call('POST', `/standards/${standard.id}/references`, { fileId: picture.id, label: 'Topic picture' })).status, 201);
  assert.equal((await call('PATCH', `/projects/${pid}`, { standardId: standard.id })).status, 200);
  assert.equal((await bundleOf(pid)).benchmarks.length, 0, 'scores on the old criteria leave the comparison');

  answers.set('research.standard', () => ({ criteria: shared.RUBRIC_V1.map((c) => ({ id: c.id, score: 4, note: 'ghi chú' })) }));
  await runAgent(pid, { agentId: 'research', input: { mode: 'idea_reference', ideaReferenceId: fromLink.id } });
  answers.set('research.score', (request) => ({ pictures: (request.images ?? []).map((_, index) => ({ index, criteria: shared.RUBRIC_V1.map((c) => ({ id: c.id, score: 5 })) })) }));
  const topic = await runAgent(pid, { agentId: 'research' });
  assert.equal(topic.status, 'done', topic.errorMessage ?? '');
  assert.equal(topic.ideaReferenceId, null);
  const benchmarks = (await bundleOf(pid)).benchmarks;
  assert.deepEqual(benchmarks.map((b) => b.source).sort(), ['idea', 'standard']);
  assert.ok(benchmarks.every((b) => b.standardVersionId === standard.versionId), 'both are scored on the topic version');
});
