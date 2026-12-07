/**
 * The research agent reads a topic's standard thumbnails and proposes criteria and design
 * templates; nothing is in use until the user keeps it. Stub providers: no network, no keys.
 * Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentState, Project, ProjectBundle, Standard, StandardAnalysis, StandardReference, StandardTemplate } from '@thumbdesk/shared';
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
const { recordModelUsage } = await import('../modules/agents/usage-meter.js');
const { eq } = await import('drizzle-orm');
const schema = await import('../db/schema.js');
const { pointsTo100 } = shared;
const sharp = (await import('sharp')).default;

const requests: Array<TextRequest<unknown>> = [];
/** What the stub model answers as the research agent; tests set it. Null makes the model fail. */
let analysisAnswer: unknown = null;
providers.setProvidersForTests({
  text: {
    async generate<T>(request: TextRequest<T>): Promise<T> {
      requests.push(request as TextRequest<unknown>);
      if (request.purpose === 'research.analyze') {
        // As the Claude provider does: tokens are counted for the analysis the request belongs to.
        recordModelUsage({ model: 'stub-model-20261201', inputTokens: 4000, outputTokens: 900, cacheReadTokens: 0 });
        if (analysisAnswer === null) throw new Error('model unavailable');
        return request.schema.parse(analysisAnswer);
      }
      if (request.purpose === 'idea.create') {
        const idOf = (kind: string) => new RegExp(`- id (\\S+): ${kind}`).exec(request.prompt)?.[1] ?? null;
        const templateId = /- templateId (\S+):/.exec(request.prompt)?.[1] ?? null;
        const plan = (label: string, text: string) => ({ label, text, fill: '#FFD23F', strokeColor: '#101010', textCorner: 'top-left', italic: false, secondCharacterId: null, graphicId: null, arrow: false, backgroundId: idOf('background'), characterId: null, propId: null, why: 'Ngắn.', templateId });
        return request.schema.parse({ options: [plan('A', 'Nổ máy'), plan('B', 'Còn chạy'), plan('C', 'Ai ngờ')], recommended: 'A' });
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

async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<{ status: number; json: Json<T> }> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(raw ? { payload: raw.data, headers: { 'content-type': raw.type } } : body !== undefined ? { payload: body as object } : {}),
  });
  return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : {}) as Json<T> };
}

const standardOf = async (id: string) => (await call<Standard>('GET', `/standards/${id}`)).json.data;
const analysisOf = async (id: string) => (await call<StandardAnalysis | null>('GET', `/standards/${id}/analysis`)).json.data;

async function addReference(standardId: string, label: string, numbers: { channelTitle?: string; viewCount?: number; ctrBp?: number } = {}): Promise<StandardReference> {
  const file = (await call<{ id: string }>('POST', '/files?kind=image', undefined, { type: 'image/jpeg', data: await images.thumbnailCard('#7A3FC4', label) })).json.data;
  const added = await call<StandardReference>('POST', `/standards/${standardId}/references`, { fileId: file.id, label, ...numbers });
  assert.equal(added.status, 201, JSON.stringify(added.json.error));
  return added.json.data;
}

/** Starts the research agent on the topic and waits until it is done or failed. */
async function analyze(standardId: string): Promise<StandardAnalysis> {
  requests.length = 0;
  const started = await call<StandardAnalysis>('POST', `/standards/${standardId}/analyses`);
  assert.equal(started.status, 201, JSON.stringify(started.json.error));
  for (let i = 0; i < 500; i += 1) {
    const now = await analysisOf(standardId);
    if (now && now.status !== 'running') return now;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('the analysis did not finish');
}

/** A full answer: every criterion with new wording, points that add up to 100, and the given templates. */
function answerWith(templates: unknown[], maxes?: number[]): unknown {
  return {
    summary: 'Cả hai ảnh đều dùng một khuôn mặt lớn và hai chữ vàng.',
    criteria: shared.RUBRIC_V1.map((c, i) => ({
      id: c.id,
      label: c.label,
      fixAgent: 'none',
      max: maxes?.[i] ?? c.max,
      guidance: `Xem ${c.id} theo chủ đề phục chế xe.`,
      high: `Đủ điểm khi ${c.id} rõ ngay ở cỡ điện thoại.`,
      low: `Điểm thấp khi ${c.id} lẫn vào nền.`,
      reason: `Ảnh 0 làm ${c.id} rất rõ.`,
    })),
    removed: [],
    templates,
  };
}

const bigFace = {
  picture: 0,
  name: 'Big face right, words left',
  useWhen: 'Dùng khi phản ứng của người thợ là điều đáng xem.',
  text: { x: 60, y: 120, width: 560, align: 'left', fontSize: 150 },
  character: { x: 640, y: 20, width: 640, height: 700 },
  prop: null,
  band: null,
  textStyle: { fontFamily: 'Anton', fill: '#FFD23F', strokeColor: '#000000' },
  guide: { text: 'Hai chữ in hoa màu vàng, nói kết quả.', character: 'Mặt người thợ ngạc nhiên, chiếm nửa khung.', prop: 'Không dùng.', background: 'Nhà kho tối, ít chi tiết.' },
};

let topic: Standard;
let best: StandardReference;
let proposed: StandardTemplate;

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

test('points always add up to 100 and keep the proportions', () => {
  assert.deepEqual(pointsTo100([20, 20, 15, 10, 10, 10, 10, 5]), [20, 20, 15, 10, 10, 10, 10, 5]);
  assert.equal(pointsTo100([40, 40, 30, 20, 20, 20, 20, 10]).reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(pointsTo100([1, 1, 1]), [34, 33, 33]);
  assert.equal(pointsTo100([0, 0, 0, 0, 0, 0, 0, 0]).reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(pointsTo100([-5, Number.NaN, 10, 10]), [1, 1, 49, 49], 'no criterion is left without points');
  assert.deepEqual(pointsTo100([97, 1, 1, 0.2]), [97, 1, 1, 1]);
});

test('a topic without thumbnails cannot be analyzed', async () => {
  topic = (await call<Standard>('POST', '/standards', { name: 'Car restoration', description: 'Xe cũ được phục chế' })).json.data;
  assert.equal(await analysisOf(topic.id), null);
  const refused = await call('POST', `/standards/${topic.id}/analyses`);
  assert.equal(refused.status, 400);
  assert.match(refused.json.error?.message ?? '', /thumbnail chuẩn/);
  assert.equal((await call('POST', `/standards/${shared.uuidv7()}/analyses`)).status, 404);
});

test('the agent sees the pictures with their numbers, best result first, and its proposal waits for the user', async () => {
  await addReference(topic.id, 'No numbers');
  best = await addReference(topic.id, 'Barn find', { channelTitle: 'Garage Zero', viewCount: 542000, ctrBp: 980 });
  await addReference(topic.id, 'Rust', { viewCount: 90000, ctrBp: 410 });
  // Points sum to 200 on purpose, an unknown picture index and a broken colour: code repairs or drops them.
  analysisAnswer = answerWith(
    [
      bigFace,
      { ...bigFace, picture: 9, name: 'From a picture that is not there' },
      { ...bigFace, picture: 1, name: 'Words on a band', character: { x: -300, y: 900, width: 5000, height: 10 }, band: { x: 0, y: 500, width: 1280, height: 220, fill: 'black', opacity: 3 }, textStyle: { fontFamily: 'Inter', fill: 'yellow', strokeColor: '#000000' } },
    ],
    [60, 40, 30, 20, 20, 10, 10, 10],
  );
  const done = await analyze(topic.id);
  assert.equal(done.status, 'done', done.errorMessage ?? '');
  assert.equal(done.isSimulated, false);
  assert.equal(done.basedOnVersion, 1);
  assert.equal(done.referenceIds[0], best.id, 'the picture with the best CTR comes first');
  const [row] = await db.select().from(schema.standardAnalyses).where(eq(schema.standardAnalyses.id, done.id));
  assert.deepEqual([row?.model, row?.inputTokens, row?.outputTokens], ['stub-model-20261201', 4000, 900], 'the analysis records its tokens');

  const request = requests.find((r) => r.purpose === 'research.analyze');
  assert.equal(request?.images?.length, 3);
  assert.match(request?.prompt ?? '', /Picture 0: "Barn find", channel Garage Zero, 542,000 views, CTR 9\.8%/);
  assert.match(request?.prompt ?? '', /"No numbers", no numbers given/);

  assert.equal(done.criteria?.length, 8);
  assert.equal(done.criteria?.reduce((sum, c) => sum + c.max, 0), 100);
  assert.deepEqual(done.criteria?.map((c) => c.max), [30, 20, 15, 10, 10, 5, 5, 5]);
  assert.match(done.criteria?.[0]?.reason ?? '', /Ảnh 0/);
  assert.equal(done.criteriaDecision, null);

  assert.deepEqual(done.proposedTemplates.map((t) => t.name), ['Big face right, words left', 'Words on a band']);
  [proposed] = done.proposedTemplates as [StandardTemplate];
  assert.equal(proposed.origin, 'agent');
  assert.equal(proposed.status, 'proposed');
  assert.equal(proposed.sourceReferenceId, best.id);
  assert.equal(proposed.sourceFileId, best.fileId);
  assert.equal(proposed.guide?.character, 'Mặt người thợ ngạc nhiên, chiếm nửa khung.');
  assert.deepEqual(proposed.layout.textStyle, { fontFamily: 'Anton', fill: '#ffd23f', strokeColor: '#000000' });
  const repaired = done.proposedTemplates[1]?.layout;
  assert.deepEqual(repaired?.character, { x: 0, y: 680, width: 1280, height: 40 }, 'a box is pulled back onto the canvas');
  assert.equal(repaired?.band, null, 'a band with a colour that is not hex is left out');
  assert.equal(repaired?.textStyle, null);

  // Nothing is in use yet: the topic still has version 1 and no template.
  const now = await standardOf(topic.id);
  assert.equal(now.version, 1);
  assert.equal(now.versionOrigin, 'user');
  assert.deepEqual(now.templates, []);
});

test('a proposed template cannot be chosen for a project, and the idea agent is not offered it', async () => {
  const project = (await call<Project>('POST', '/projects', { fileName: 'barn' })).json.data;
  await call('PATCH', `/projects/${project.id}`, { description: 'Xe nổ máy', videoTitle: 'Xe nằm kho 20 năm', standardId: topic.id });
  assert.equal((await call('PATCH', `/projects/${project.id}`, { templateId: proposed.id })).status, 404);
  const photo = await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' });
  assert.equal((await call('POST', `/projects/${project.id}/source-images?layerKind=background&fileName=bg.jpg`, undefined, { type: 'image/jpeg', data: photo })).status, 201);
  requests.length = 0;
  assert.equal((await call('POST', `/projects/${project.id}/agent-runs`, { agentId: 'idea' })).status, 202);
  for (let i = 0; i < 500; i += 1) {
    if (!(await call<AgentState>('GET', `/projects/${project.id}/agent-state`)).json.data.runningAgentId) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.doesNotMatch(requests.find((r) => r.purpose === 'idea.create')?.prompt ?? '', /templateId/);
});

test('keeping the criteria saves a version marked as the agent\'s, approved by the user; the decision is final', async () => {
  const analysis = (await analysisOf(topic.id)) as StandardAnalysis;
  const kept = await call<StandardAnalysis>('POST', `/standard-analyses/${analysis.id}/criteria-decision`, { decision: 'kept' });
  assert.equal(kept.status, 200, JSON.stringify(kept.json.error));
  assert.equal(kept.json.data.criteriaDecision, 'kept');
  const now = await standardOf(topic.id);
  assert.equal(now.version, 2);
  assert.equal(now.versionOrigin, 'agent');
  assert.equal(now.criteria[0]?.max, 30);
  assert.equal(now.criteria[0]?.high, 'Đủ điểm khi focal_point rõ ngay ở cỡ điện thoại.');
  const again = await call('POST', `/standard-analyses/${analysis.id}/criteria-decision`, { decision: 'discarded' });
  assert.equal(again.status, 409);
  assert.equal(again.json.error?.code, 'PROPOSAL_ALREADY_DECIDED');
  assert.equal((await standardOf(topic.id)).version, 2);
  // A version the user saves by hand afterwards is the user's own again.
  const criteria = now.criteria.map(({ id, max, guidance, high, low }) => ({ id, max, guidance: `${guidance} Sửa tay.`, high, low }));
  assert.equal((await call('POST', `/standards/${topic.id}/versions`, { criteria })).status, 201);
  assert.equal((await standardOf(topic.id)).versionOrigin, 'user');
});

test('keeping a template puts it in use with its guide; discarding removes it from the waiting list', async () => {
  const waiting = ((await analysisOf(topic.id)) as StandardAnalysis).proposedTemplates;
  const kept = await call<StandardTemplate>('POST', `/standard-templates/${proposed.id}/decision`, { decision: 'kept' });
  assert.equal(kept.status, 200, JSON.stringify(kept.json.error));
  assert.equal(kept.json.data.status, 'kept');
  assert.equal(kept.json.data.origin, 'agent', 'provenance does not change when the user keeps it');
  assert.equal((await call('POST', `/standard-templates/${waiting[1]?.id}/decision`, { decision: 'discarded' })).status, 200);
  assert.equal((await call('POST', `/standard-templates/${proposed.id}/decision`, { decision: 'discarded' })).json.error?.code, 'PROPOSAL_ALREADY_DECIDED');
  const now = await standardOf(topic.id);
  assert.deepEqual(now.templates.map((t) => t.name), ['Big face right, words left']);
  assert.deepEqual(((await analysisOf(topic.id)) as StandardAnalysis).proposedTemplates, []);
  // A template the user made is the user's own and is not a proposal.
  const starter = (await call<StandardTemplate>('POST', `/standards/${topic.id}/templates`, { from: 'starter', starter: 'classic' })).json.data;
  assert.equal(starter.origin, 'user');
  assert.equal(starter.status, 'kept');
  assert.equal((await call('POST', `/standard-templates/${starter.id}/decision`, { decision: 'kept' })).status, 409);
  // The guide can be corrected by hand.
  const edited = await call<StandardTemplate>('PATCH', `/standard-templates/${proposed.id}`, { guide: { ...kept.json.data.guide, prop: 'Chiếc xe ở xa phía sau.' } });
  assert.equal(edited.json.data.guide?.prop, 'Chiếc xe ở xa phía sau.');
});

test('the idea agent reads the kept template with what belongs in each part', async () => {
  const project = (await call<Project>('POST', '/projects', { fileName: 'barn-2' })).json.data;
  await call('PATCH', `/projects/${project.id}`, { description: 'Xe nổ máy', videoTitle: 'Xe nằm kho 20 năm', standardId: topic.id });
  const photo = await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' });
  assert.equal((await call('POST', `/projects/${project.id}/source-images?layerKind=background&fileName=bg.jpg`, undefined, { type: 'image/jpeg', data: photo })).status, 201);
  requests.length = 0;
  assert.equal((await call('POST', `/projects/${project.id}/agent-runs`, { agentId: 'idea' })).status, 202);
  for (let i = 0; i < 500; i += 1) {
    if (!(await call<AgentState>('GET', `/projects/${project.id}/agent-state`)).json.data.runningAgentId) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  const prompt = requests.find((r) => r.purpose === 'idea.create')?.prompt ?? '';
  assert.match(prompt, /"Big face right, words left"/);
  assert.match(prompt, /When to use: Dùng khi phản ứng của người thợ là điều đáng xem\./);
  assert.match(prompt, /Words: Hai chữ in hoa màu vàng, nói kết quả\. Person: Mặt người thợ ngạc nhiên, chiếm nửa khung\./);
  const bundle = (await call<ProjectBundle>('GET', `/projects/${project.id}`)).json.data;
  assert.equal(bundle.options.length, 3);
});

test('a second analysis is told the templates the topic has, and repeats none; a failing model leaves a clear error', async () => {
  analysisAnswer = answerWith([bigFace, { ...bigFace, name: 'Object in the middle', picture: 1 }]);
  const second = await analyze(topic.id);
  assert.equal(second.status, 'done');
  assert.match(requests.find((r) => r.purpose === 'research.analyze')?.prompt ?? '', /do not propose them again or reuse a name: "Big face right, words left"/);
  assert.deepEqual(second.proposedTemplates.map((t) => t.name), ['Object in the middle']);
  assert.equal(second.basedOnVersion, 3);
  assert.notEqual(second.criteria, null);

  analysisAnswer = null;
  const failed = await analyze(topic.id);
  assert.equal(failed.status, 'failed');
  assert.match(failed.errorMessage ?? '', /Research agent/);
  // The template proposed earlier still waits; nothing was lost.
  assert.deepEqual(failed.proposedTemplates.map((t) => t.name), ['Object in the middle']);
  assert.equal((await call<{ isBusy: boolean }>('GET', '/health')).json.data.isBusy, false);
});

test('criteria that match the current ones are not proposed again', async () => {
  const now = await standardOf(topic.id);
  analysisAnswer = { summary: 'Không có gì cần đổi.', criteria: now.criteria.map((c) => ({ id: c.id, label: c.label, fixAgent: 'none', max: c.max, guidance: c.guidance, high: c.high, low: c.low, reason: 'Giữ nguyên.' })), removed: [], templates: [] };
  const same = await analyze(topic.id);
  assert.equal(same.status, 'done');
  assert.equal(same.criteria, null);
  assert.equal((await call('POST', `/standard-analyses/${same.id}/criteria-decision`, { decision: 'kept' })).status, 400);
});

test('the agent may drop a criterion with a reason, add a ready-made one and write one of its own; keeping saves that list', async () => {
  const now = await standardOf(topic.id);
  const stays = now.criteria.filter((c) => c.id !== 'face_emotion');
  const line = (id: string, label: string, max: number, fixAgent: string) => ({ id, label, fixAgent, max, guidance: `Xem ${label}.`, high: `Đủ điểm: ${label}.`, low: `Điểm thấp: ${label}.`, reason: `Vì ${label}.` });
  analysisAnswer = {
    summary: 'Không ảnh nào có mặt người; cả hai đều khoe chiếc xe gỉ.',
    criteria: [
      ...stays.map((c) => ({ id: c.id, label: 'A new name the agent may not give', fixAgent: 'text', max: c.max, guidance: c.guidance, high: c.high, low: c.low, reason: 'Giữ.' })),
      line('object_clear', 'ignored for a ready-made criterion', 10, 'none'),
      line('new_1', 'Rust reads as real', 10, 'color'),
      line('new_2', 'technical', 5, 'none'),
      line('new_3', '', 5, 'none'),
    ],
    removed: [{ id: 'face_emotion', reason: 'Không ảnh nào có mặt người.' }],
    templates: [],
  };
  const done = await analyze(topic.id);
  assert.equal(done.status, 'done', done.errorMessage ?? '');
  assert.ok(requests[0]?.prompt.includes('- object_clear: Product or object is clear.'), 'the agent is offered the ready-made criteria the topic does not use');
  assert.ok(!requests[0]?.prompt.includes('- focal_point: One clear focal point.'), 'and not the ones it already has');
  const proposal = done.criteria ?? [];
  assert.deepEqual(proposal.slice(0, stays.length).map((c) => [c.id, c.label, c.fixAgent]), stays.map((c) => [c.id, c.label, c.fixAgent]), 'kept criteria keep their name and fix agent');
  const ready = proposal.find((c) => c.id === 'object_clear');
  assert.equal(ready?.label, 'Product or object is clear');
  assert.equal(ready?.fixAgent, 'layout');
  const own = proposal.find((c) => c.label === 'Rust reads as real');
  assert.ok(own?.id.startsWith('custom_'), 'a criterion of its own gets a custom id');
  assert.equal(own?.fixAgent, 'color');
  assert.equal(proposal.length, stays.length + 2, 'a duplicate name and an empty name are dropped');
  assert.equal(proposal.reduce((sum, c) => sum + c.max, 0), 100);
  assert.ok(proposal.every((c) => c.max >= 1));
  assert.deepEqual(done.removedCriteria, [{ id: 'face_emotion', label: 'Face and emotion', reason: 'Không ảnh nào có mặt người.' }]);
  assert.equal((await standardOf(topic.id)).version, now.version, 'nothing changes before the user decides');

  assert.equal((await call('POST', `/standard-analyses/${done.id}/criteria-decision`, { decision: 'kept' })).status, 200);
  const after = await standardOf(topic.id);
  assert.equal(after.version, now.version + 1);
  assert.equal(after.versionOrigin, 'agent');
  assert.deepEqual(after.criteria.map((c) => c.id), proposal.map((c) => c.id));
  assert.ok(!after.criteria.some((c) => c.id === 'face_emotion'));
  assert.equal(after.criteria.find((c) => c.id === own?.id)?.label, 'Rust reads as real');
});

test('a current criterion that is neither returned nor named as removed fails the analysis; too few criteria too', async () => {
  const now = await standardOf(topic.id);
  const all = now.criteria.map((c) => ({ id: c.id, label: c.label, fixAgent: 'none', max: c.max, guidance: c.guidance, high: c.high, low: c.low, reason: 'Giữ.' }));
  analysisAnswer = { summary: 'x', criteria: all.slice(1), removed: [], templates: [] };
  const silent = await analyze(topic.id);
  assert.equal(silent.status, 'failed');
  assert.match(silent.errorMessage ?? '', /thiếu tiêu chí/);
  analysisAnswer = { summary: 'x', criteria: all.slice(0, 2), removed: all.slice(2).map((c) => ({ id: c.id, reason: 'Bỏ.' })), templates: [] };
  const few = await analyze(topic.id);
  assert.equal(few.status, 'failed');
  assert.match(few.errorMessage ?? '', /ít hơn 3 tiêu chí/);
});
