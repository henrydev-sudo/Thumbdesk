/**
 * The learning loop: the coach agent reads a thumbnail's record and proposes lessons, the
 * user keeps or discards each, and only kept lessons reach the design agents' prompts for
 * the same channel or topic. Stub providers: no network, no keys.
 * Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentRun, AgentState, DesignEvent, Lesson, Project, ProjectBundle, ProjectLessons, Standard, TextLayer } from '@thumbdesk/shared';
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
const sharp = (await import('sharp')).default;

const requests: Array<TextRequest<unknown>> = [];
/** What the stub model answers as the coach and as the text agent; tests set these. */
let coachAnswer: unknown = { lessons: [], summary: '' };
let nextTextFill = '#FF3B30';
providers.setProvidersForTests({
  text: {
    async generate<T>(request: TextRequest<T>): Promise<T> {
      requests.push(request as TextRequest<unknown>);
      if (request.purpose === 'brief') return request.schema.parse({ emotion: 'surprised', maxWords: 2, mainColor: 'red', mustHave: [], summary: 'ngạc nhiên · tối đa 2 từ' });
      if (request.purpose === 'idea.create') {
        const idOf = (kind: string) => new RegExp(`- id (\\S+): ${kind}`).exec(request.prompt)?.[1] ?? null;
        const plan = (label: string, text: string) => ({ label, text, fill: '#FFD23F', strokeColor: '#101010', textCorner: 'top-left', italic: false, secondCharacterId: null, graphicId: null, arrow: false, backgroundId: idOf('background'), characterId: null, propId: null, why: 'Ngắn.' });
        return request.schema.parse({ options: [plan('A', 'Nổ máy'), plan('B', 'Còn chạy'), plan('C', 'Ai ngờ')], recommended: 'A' });
      }
      if (request.purpose === 'text.design') {
        const layerId = /"id": "([^"]+)",\s*"kind": "text"/.exec(request.prompt)?.[1] ?? '';
        return request.schema.parse({ label: 'Bigger text', note: 'Chữ lớn hơn để đọc được trên điện thoại.', edits: [{ layerId, text: null, fontSize: 150, fill: nextTextFill, strokeColor: null, strokeWidth: null, italic: null, x: null, y: null, highlights: null, gradient: null, font: null, textStyle: null, extrude: null }] });
      }
      if (request.purpose === 'coach') return request.schema.parse(coachAnswer);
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

async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<{ status: number; json: Json<T> }> {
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
const lessonsOf = async (pid: string) => (await call<ProjectLessons>('GET', `/projects/${pid}/lessons`)).json.data;



let topic: Standard;
let first: Project;
let kept: Lesson;
let rejected: Lesson;

/** A project on the last channel, with a background photo and three options from the idea agent. */
async function projectWithOptions(fileName: string, standardId: string | null): Promise<Project> {
  const project = await newProject(fileName);
  await call('PATCH', `/projects/${project.id}`, { description: 'Người thợ ngạc nhiên khi xe nổ máy', videoTitle: 'Xe nằm kho 20 năm nổ máy lại', standardId });
  const photo = await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' });
  assert.equal((await call('POST', `/projects/${project.id}/source-images?layerKind=background&fileName=bg.jpg`, undefined, { type: 'image/jpeg', data: photo })).status, 201);
  await run(project.id, 'idea');
  return (await bundleOf(project.id)).project;
}

async function run(projectId: string, agentId: string): Promise<AgentRun> {
  const started = await call<AgentRun>('POST', `/projects/${projectId}/agent-runs`, { agentId });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(projectId);
  return (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
}

const promptOf = (purpose: string) => [...requests].reverse().find((r) => r.purpose === purpose)?.prompt ?? '';
const LESSONS_HEADING = 'Lessons from earlier thumbnails of this channel and topic, approved by the user.';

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

test('with nothing decided yet, the coach has nothing to learn from and says so', async () => {
  topic = (await call<Standard>('POST', '/standards', { name: 'Car restoration' })).json.data;
  first = await projectWithOptions('First', topic.id);
  const coach = await run(first.id, 'coach');
  assert.equal(coach.status, 'failed');
  assert.match(coach.errorMessage ?? '', /Chưa có gì để học/);
  assert.equal(requests.some((r) => r.purpose === 'coach'), false, 'no model call is made for an empty record');
  assert.deepEqual((await lessonsOf(first.id)).scopes, [{ scope: 'channel', name: (await bundleOf(first.id)).channel.name }, { scope: 'topic', name: 'Car restoration' }]);
});

test('the coach reads what the user kept and discarded, and its lessons wait for a decision', async () => {
  // Two text proposals: the user discards the red one and keeps the yellow one.
  nextTextFill = '#FF3B30';
  const red = await run(first.id, 'text');
  assert.equal((await call('POST', `/agent-runs/${red.id}/decision`, { decision: 'discarded' })).status, 200);
  nextTextFill = '#FFD23F';
  const yellow = await run(first.id, 'text');
  assert.equal((await call('POST', `/agent-runs/${yellow.id}/decision`, { decision: 'kept' })).status, 200);

  coachAnswer = {
    lessons: [
      { scope: 'channel', agentId: 'text', text: 'Chữ của kênh luôn màu vàng, không dùng chữ đỏ trên nền đỏ.', evidence: 'Bạn bỏ đề xuất chữ đỏ và giữ đề xuất chữ vàng.' },
      { scope: 'topic', agentId: 'all', text: 'Video phục chế xe: chữ nói về kết quả, không nhắc lại tên xe.', evidence: 'Phương án được giữ nói về việc xe nổ máy.' },
      { scope: 'channel', agentId: 'idea', text: 'Ngắn', evidence: 'x' },
      { scope: 'channel', agentId: 'text', text: 'chữ của kênh luôn màu vàng, không dùng chữ đỏ trên nền đỏ', evidence: 'Trùng với bài học đầu.' },
      { scope: 'channel', agentId: 'idea', text: 'Mỗi phương án dùng một cảm xúc khác nhau cho khuôn mặt.', evidence: 'Ba phương án đầu giống nhau về cảm xúc.' },
    ],
    summary: 'Bạn chọn chữ vàng.',
  };
  const coach = await run(first.id, 'coach');
  assert.equal(coach.status, 'done', coach.errorMessage ?? '');
  assert.equal(coach.resultNote, 'Đề xuất 3 bài học. Bạn giữ hoặc bỏ từng bài.');

  const record = promptOf('coach');
  assert.match(record, /Text agent: "[^"]*Bigger text"[^\n]*-> DISCARDED/, 'the discarded proposal is in the record');
  assert.match(record, /Text agent: "[^"]*Bigger text"[^\n]*-> KEPT/, 'and the kept one');
  assert.ok(record.includes('- A: text "Nổ máy"'), 'with the options that were made');
  assert.ok(!record.includes(LESSONS_HEADING), 'the coach judges the record, it does not follow lessons');

  const lessons = await lessonsOf(first.id);
  assert.deepEqual(lessons.inUse, [], 'nothing is in use before the user decides');
  assert.equal(lessons.proposed.length, 3, 'the too-short draft and the repeated one are dropped');
  assert.ok(lessons.proposed.every((l) => l.origin === 'agent' && l.status === 'proposed' && l.sourceProjectId === first.id));
  const byText = (start: string) => lessons.proposed.find((l) => l.text.startsWith(start));
  assert.equal(byText('Chữ của kênh')?.scope, 'channel');
  assert.equal(byText('Chữ của kênh')?.agentId, 'text');
  assert.equal(byText('Video phục chế xe')?.scope, 'topic');
  assert.equal(byText('Video phục chế xe')?.agentId, null, '"all" means every design agent');
  assert.equal(byText('Video phục chế xe')?.scopeName, 'Car restoration');
  assert.ok((await eventsOf(first.id)).some((e) => e.actorType === 'agent' && e.agentId === 'coach' && /Proposed 3 lessons/.test(e.summary)));

  // A proposed lesson does not reach any prompt.
  await run(first.id, 'text');
  assert.ok(!promptOf('text.design').includes(LESSONS_HEADING));
});

test('the user keeps or discards each lesson; both decisions are on record and final', async () => {
  const { proposed } = await lessonsOf(first.id);
  const pick = (start: string) => proposed.find((l) => l.text.startsWith(start)) as Lesson;
  const keep = await call<Lesson>('POST', `/lessons/${pick('Chữ của kênh').id}/decision`, { decision: 'kept' });
  assert.equal(keep.status, 200, JSON.stringify(keep.json.error));
  kept = keep.json.data;
  assert.equal(kept.status, 'kept');
  assert.equal(kept.origin, 'agent', 'a kept lesson is still the agent\'s, approved by the user');
  assert.ok(kept.decidedAt);
  assert.equal((await call('POST', `/lessons/${pick('Video phục chế xe').id}/decision`, { decision: 'kept' })).status, 200);
  rejected = (await call<Lesson>('POST', `/lessons/${pick('Mỗi phương án').id}/decision`, { decision: 'discarded' })).json.data;
  assert.equal(rejected.status, 'discarded');

  const again = await call('POST', `/lessons/${kept.id}/decision`, { decision: 'discarded' });
  assert.equal(again.status, 409);
  assert.equal(again.json.error?.code, 'PROPOSAL_ALREADY_DECIDED');
  assert.equal((await call('POST', `/lessons/${kept.id}/decision`, { decision: 'maybe' })).status, 400);
  assert.equal((await call('POST', `/lessons/${shared.uuidv7()}/decision`, { decision: 'kept' })).status, 404);

  const summaries = (await eventsOf(first.id)).filter((e) => e.action === 'lesson_decided').map((e) => e.summary);
  assert.ok(summaries.includes('Kept lesson: "Chữ của kênh luôn màu vàng, không dùng chữ đỏ trên nền đỏ."'), JSON.stringify(summaries));
  assert.ok(summaries.some((s) => s.startsWith('Discarded lesson: "Mỗi phương án')));
  const lessons = await lessonsOf(first.id);
  assert.equal(lessons.inUse.length, 2);
  assert.equal(lessons.proposed.length, 0);
});

test('kept lessons reach the design agents of the next thumbnail, each agent its own, and never the critic', async () => {
  requests.length = 0;
  const next = await projectWithOptions('Second', topic.id);
  const idea = promptOf('idea.create');
  assert.ok(idea.includes(LESSONS_HEADING), 'the idea agent reads lessons');
  assert.ok(idea.includes('- Video phục chế xe: chữ nói về kết quả, không nhắc lại tên xe.'), 'the topic lesson is for every agent');
  assert.ok(!idea.includes('Chữ của kênh luôn màu vàng'), 'the text agent\'s lesson is not given to the idea agent');
  assert.ok(!idea.includes('Mỗi phương án dùng một cảm xúc'), 'a discarded lesson is never used');

  const text = await run(next.id, 'text');
  const textPrompt = promptOf('text.design');
  assert.ok(textPrompt.includes('- Chữ của kênh luôn màu vàng, không dùng chữ đỏ trên nền đỏ.'));
  assert.ok(textPrompt.includes('- Video phục chế xe'));

  const option = (await bundleOf(next.id)).options.find((o) => o.id === (next.selectedOptionId ?? ''));
  assert.ok(option);
  const scored = await call<AgentRun>('POST', `/design-options/${option.id}/evaluations`);
  assert.equal(scored.status, 202, JSON.stringify(scored.json.error));
  await waitIdle(next.id);
  const critic = promptOf('critic.score');
  assert.ok(critic.length > 0, 'the critic was asked');
  assert.ok(!critic.includes(LESSONS_HEADING), 'scoring follows the topic standard only, so scores stay comparable');

  // The run records which lessons shaped it, and the lesson shows how its proposals fared.
  assert.equal((await call('POST', `/agent-runs/${text.id}/decision`, { decision: 'kept' })).status, 200);
  const lesson = (await lessonsOf(next.id)).inUse.find((l) => l.id === kept.id);
  assert.equal(lesson?.usedInRuns, 1);
  assert.equal(lesson?.keptProposals, 1);
  assert.equal(lesson?.discardedProposals, 0);
  const topicLesson = (await lessonsOf(next.id)).inUse.find((l) => l.scope === 'topic');
  assert.equal(topicLesson?.usedInRuns, 2, 'the idea run and the text run');
});

test('a lesson stays with its channel or its topic', async () => {
  // Another channel, same topic: the topic lesson applies, the channel lesson does not.
  const other = await projectWithOptions('Other channel', topic.id);
  await call('PATCH', `/projects/${other.id}`, { channelName: 'Bếp Nhà Lan' });
  await call('PATCH', `/projects/${other.id}`, { standardId: topic.id });
  requests.length = 0;
  await run(other.id, 'text');
  assert.ok(promptOf('text.design').includes('- Video phục chế xe'));
  assert.ok(!promptOf('text.design').includes('Chữ của kênh luôn màu vàng'));
  assert.deepEqual((await lessonsOf(other.id)).inUse.map((l) => l.scope), ['topic']);

  // Same channel as the first project, no topic: only the channel lesson.
  await call('PATCH', `/projects/${other.id}`, { channelId: first.channelId, standardId: null });
  requests.length = 0;
  await run(other.id, 'text');
  assert.ok(promptOf('text.design').includes('Chữ của kênh luôn màu vàng'));
  assert.ok(!promptOf('text.design').includes('Video phục chế xe'));
  assert.deepEqual((await lessonsOf(other.id)).scopes.map((s) => s.scope), ['channel']);
});

test('the user writes a lesson by hand, and retires one', async () => {
  const written = await call<Lesson>('POST', `/projects/${first.id}/lessons`, { scope: 'channel', agentId: 'layout', text: '  Mặt người luôn nằm bên trái, chữ bên phải. ' });
  assert.equal(written.status, 201, JSON.stringify(written.json.error));
  assert.equal(written.json.data.origin, 'user');
  assert.equal(written.json.data.status, 'kept', 'the user decides, so it is in use at once');
  assert.equal(written.json.data.text, 'Mặt người luôn nằm bên trái, chữ bên phải.');
  assert.equal(written.json.data.evidence, '');
  assert.ok((await eventsOf(first.id)).some((e) => e.action === 'lesson_added'));

  assert.equal((await call('POST', `/projects/${first.id}/lessons`, { scope: 'channel', text: 'Ngắn' })).status, 400);
  assert.equal((await call('POST', `/projects/${first.id}/lessons`, { scope: 'channel', agentId: 'critic', text: 'Chấm điểm dễ hơn cho kênh này.' })).status, 400, 'no lesson can be aimed at a scoring agent');
  const noTopic = await newProject('No topic');
  await call('PATCH', `/projects/${noTopic.id}`, { standardId: null });
  assert.equal((await call('POST', `/projects/${noTopic.id}/lessons`, { scope: 'topic', text: 'Bài học cho chủ đề chưa chọn.' })).status, 400);

  assert.equal((await call('DELETE', `/lessons/${kept.id}`)).status, 204);
  assert.equal((await call('DELETE', `/lessons/${kept.id}`)).status, 404);
  assert.ok(!(await lessonsOf(first.id)).inUse.some((l) => l.id === kept.id));
  requests.length = 0;
  await run(first.id, 'text');
  assert.ok(!promptOf('text.design').includes('Chữ của kênh luôn màu vàng'), 'a retired lesson leaves the prompts');
  assert.ok((await eventsOf(first.id)).some((e) => e.action === 'lesson_retired'));
});

test('the next coach run is told what is in use and what was rejected, and does not repeat them', async () => {
  coachAnswer = {
    lessons: [
      { scope: 'channel', agentId: 'idea', text: 'Mỗi phương án dùng một cảm xúc khác nhau cho khuôn mặt.', evidence: 'Lặp lại bài học đã bị bỏ.' },
      { scope: 'topic', agentId: 'color', text: 'Nền kho xe nên tối hơn để chiếc xe nổi lên.', evidence: 'Bạn giữ đề xuất làm tối nền.' },
    ],
    summary: '',
  };
  const coach = await run(first.id, 'coach');
  assert.equal(coach.status, 'done', coach.errorMessage ?? '');
  const record = promptOf('coach');
  assert.ok(record.includes('Lessons already in use (do not repeat them):'));
  assert.ok(record.includes('- [topic] Video phục chế xe'));
  assert.ok(record.includes('Lessons the user rejected (never propose these or the same idea in other words):\n- [channel] Mỗi phương án dùng một cảm xúc'));
  const { proposed } = await lessonsOf(first.id);
  assert.deepEqual(proposed.map((l) => l.text), ['Nền kho xe nên tối hơn để chiếc xe nổi lên.'], 'the rejected lesson is not proposed again');
  assert.equal(proposed[0]?.agentId, 'color');
});

test('several lessons are kept or discarded at once, each decision logged as if made one by one', async () => {
  coachAnswer = {
    lessons: [
      { scope: 'channel', agentId: 'layout', text: 'Xe luôn chiếm nửa phải khung, mũi xe hướng vào chữ.', evidence: 'Bạn kéo xe sang phải hai lần.' },
      { scope: 'channel', agentId: 'text', text: 'Chữ có viền đen dày để đọc được trên nền kho tối.', evidence: 'Bạn giữ đề xuất thêm viền chữ.' },
      { scope: 'channel', agentId: 'color', text: 'Giữ màu đỏ gỉ của xe, không làm xe tươi hơn ảnh gốc.', evidence: 'Bạn bỏ đề xuất làm tươi màu xe.' },
    ],
    summary: '',
  };
  assert.equal((await run(first.id, 'coach')).status, 'done');
  const proposed = (await lessonsOf(first.id)).proposed;
  assert.equal(proposed.length, 4, 'three new ones and the one still waiting');
  const pick = (start: string) => (proposed.find((l) => l.text.startsWith(start)) as Lesson).id;
  const [car, outline, rust, dark] = [pick('Xe luôn'), pick('Chữ có viền'), pick('Giữ màu đỏ'), pick('Nền kho xe')];
  const decidedEvents = async () => (await eventsOf(first.id)).filter((e) => e.action === 'lesson_decided');
  const before = (await decidedEvents()).length;

  // Checked at the route: at least one id, no id twice, a real decision.
  assert.equal((await call('POST', '/lessons/decisions', { ids: [], decision: 'kept' })).status, 400);
  assert.equal((await call('POST', '/lessons/decisions', { ids: [car, car], decision: 'kept' })).status, 400);
  assert.equal((await call('POST', '/lessons/decisions', { ids: [car], decision: 'maybe' })).status, 400);
  assert.equal((await call('POST', '/lessons/decisions', { ids: ['not-a-uuid'], decision: 'kept' })).status, 400);
  // All or nothing: with one unknown id, nothing is decided.
  assert.equal((await call('POST', '/lessons/decisions', { ids: [car, shared.uuidv7()], decision: 'kept' })).status, 404);
  assert.equal((await lessonsOf(first.id)).proposed.length, 4);

  // The two the user ticked.
  const kept = await call<Lesson[]>('POST', '/lessons/decisions', { ids: [car, outline], decision: 'kept' });
  assert.equal(kept.status, 200, JSON.stringify(kept.json.error));
  assert.deepEqual(kept.json.data.map((l) => [l.id, l.status, l.origin]), [[car, 'kept', 'agent'], [outline, 'kept', 'agent']], 'kept lessons stay the agent\'s, approved by the user');
  assert.ok(kept.json.data.every((l) => l.decidedAt));
  const afterKeep = await decidedEvents();
  assert.equal(afterKeep.length, before + 2, 'one history row per lesson');
  assert.deepEqual(afterKeep.slice(-2).map((e) => [e.summary, e.actorType, e.agentId]), [
    ['Kept lesson: "Xe luôn chiếm nửa phải khung, mũi xe hướng vào chữ."', 'user', 'coach'],
    ['Kept lesson: "Chữ có viền đen dày để đọc được trên nền kho tối."', 'user', 'coach'],
  ]);

  // A batch with a lesson that is already decided changes nothing.
  const again = await call('POST', '/lessons/decisions', { ids: [rust, car], decision: 'discarded' });
  assert.equal(again.status, 409);
  assert.equal(again.json.error?.code, 'PROPOSAL_ALREADY_DECIDED');
  assert.deepEqual((await lessonsOf(first.id)).proposed.map((l) => l.id).sort(), [rust, dark].sort(), 'the other lesson in that batch is still waiting');
  assert.equal((await decidedEvents()).length, before + 2);

  // Everything left, discarded at once: still one logged decision per lesson.
  const discarded = await call<Lesson[]>('POST', '/lessons/decisions', { ids: [rust, dark], decision: 'discarded' });
  assert.equal(discarded.status, 200, JSON.stringify(discarded.json.error));
  assert.ok(discarded.json.data.every((l) => l.status === 'discarded'));
  assert.deepEqual((await decidedEvents()).slice(-2).map((e) => e.summary), [
    'Discarded lesson: "Giữ màu đỏ gỉ của xe, không làm xe tươi hơn ảnh gốc."',
    'Discarded lesson: "Nền kho xe nên tối hơn để chiếc xe nổi lên."',
  ]);
  const lessons = await lessonsOf(first.id);
  assert.deepEqual(lessons.proposed, []);
  assert.ok([car, outline].every((id) => lessons.inUse.some((l) => l.id === id)));
  assert.ok(![rust, dark].some((id) => lessons.inUse.some((l) => l.id === id)), 'discarded lessons are never used');
});

test('keeping several lessons is refused as a whole when the channel has no room for all of them', async () => {
  const room = shared.MAX_LESSONS_PER_SCOPE - (await lessonsOf(first.id)).inUse.filter((l) => l.scope === 'channel').length;
  for (let i = 0; i < room - 1; i += 1) {
    assert.equal((await call('POST', `/projects/${first.id}/lessons`, { scope: 'channel', text: `Bài học viết tay số ${i + 1} cho kênh này.` })).status, 201);
  }
  coachAnswer = {
    lessons: [
      { scope: 'channel', agentId: 'idea', text: 'Phương án đầu luôn nói về kết quả cuối của video.', evidence: 'Bạn chọn phương án nói về kết quả.' },
      { scope: 'channel', agentId: 'idea', text: 'Không dùng dấu hỏi trong chữ trên thumbnail của kênh.', evidence: 'Bạn bỏ hai phương án có dấu hỏi.' },
    ],
    summary: '',
  };
  assert.equal((await run(first.id, 'coach')).status, 'done');
  const ids = (await lessonsOf(first.id)).proposed.map((l) => l.id);
  assert.equal(ids.length, 2);
  const full = await call('POST', '/lessons/decisions', { ids, decision: 'kept' });
  assert.equal(full.status, 409);
  assert.equal(full.json.error?.code, 'ZONE_FULL');
  assert.equal((await lessonsOf(first.id)).proposed.length, 2, 'not even the first one is kept');
  // Room for one: keeping one alone works.
  assert.equal((await call('POST', '/lessons/decisions', { ids: ids.slice(0, 1), decision: 'kept' })).status, 200);
});
