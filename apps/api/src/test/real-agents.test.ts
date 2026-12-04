/**
 * The real agents, with stub providers in place of Claude, fal.ai, TubeIQ and YouTube's image
 * host: no network, no keys.
 * Checks what code must guarantee whatever a model answers: answers are validated and
 * clamped, locked and unknown layers are never touched, idea references reach models as
 * notes only, originals stay untouched, and a run fails if the design changed meanwhile.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentRun, DesignOption, ProjectBundle, TextLayer } from '@thumbdesk/shared';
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

type Answer = (request: TextRequest<unknown>) => unknown | Promise<unknown>;
const answers = new Map<string, Answer>();
const requests: Array<TextRequest<unknown>> = [];

const stubText = {
  async generate<T>(request: TextRequest<T>): Promise<T> {
    requests.push(request as TextRequest<unknown>);
    const answer = answers.get(request.purpose);
    if (!answer) throw new Error(`no stub answer for ${request.purpose}`);
    // Parse like the real provider does, so stub answers must match the schema.
    return request.schema.parse(await answer(request as TextRequest<unknown>));
  },
};
const fetchedVideoIds: string[] = [];
let maskCalls = 0;
const OWN_CHANNEL = 'UCgarageZero0000000000aa';

providers.setProvidersForTests({
  text: stubText,
  // TubeIQ is read through the bridge; here the same stub answers it.
  research: stubText,
  // YouTube's image host: every id gets a picture except "noThumbnail".
  async thumbnails(videoId) {
    fetchedVideoIds.push(videoId);
    return videoId === 'noThumbnail' ? null : images.thumbnailCard('#3A4552', videoId.slice(0, 4));
  },
  image: {
    // Grey mask: the left half of the photo is the subject.
    async subjectMask(image) {
      maskCalls += 1;
      const { width = 1, height = 1 } = await sharp(image).metadata();
      const half = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}"/><rect width="${Math.round(width / 2)}" height="${height}" fill="#fff"/></svg>`);
      return sharp(half).greyscale().png().toBuffer();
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

async function waitIdle(projectId: string): Promise<void> {
  for (let i = 0; i < 500; i += 1) {
    const { json } = await call<import('@thumbdesk/shared').AgentState>('GET', `/projects/${projectId}/agent-state`);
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

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const ideaRefBytes = await images.thumbnailCard('#7A3FC4', 'Dead?');
let pid = '';
let optionA: DesignOption;

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, updated_by, name, youtube_channel_id, style_notes) VALUES ('${shared.uuidv7()}', 'system', 'Garage Zero', '${OWN_CHANNEL}', '')`);
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('create team: brief, cutout and three options from model answers', async () => {
  pid = (await call<{ id: string }>('POST', '/projects', { fileName: 'Barn first start' })).json.data.id;
  await call('PATCH', `/projects/${pid}`, { description: 'Mặt người thợ ngạc nhiên. Chữ tối đa 2 từ, màu đỏ.', videoTitle: 'First start after 20 years' });
  const originals = new Map<string, string>();
  for (const [kind, name, data] of [
    ['character', 'IMG_2041.jpg', await images.mechanicPhoto('#2F4A6B')],
    ['background', 'IMG_2033.jpg', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
    ['prop', 'IMG_2038.jpg', await images.truckPhoto('#8A2B22')],
  ] as const) {
    const res = await call<{ id: string }>('POST', `/projects/${pid}/source-images?layerKind=${kind}&fileName=${name}`, undefined, { type: 'image/jpeg', data });
    assert.equal(res.status, 201);
    originals.set(res.json.data.id, sha(data));
  }
  const ref = (await call<{ id: string }>('POST', '/files?kind=image', undefined, { type: 'image/jpeg', data: ideaRefBytes })).json.data;
  await call('POST', `/projects/${pid}/idea-references`, { fileId: ref.id, learnNote: 'Học bố cục: mặt trái, xe phải' });

  // A model can answer out of range; the brief is clamped and validated by code.
  answers.set('brief', () => ({ emotion: 'surprised', maxWords: 2, mainColor: 'red', mustHave: ['mặt người thợ'], summary: 'ngạc nhiên · tối đa 2 từ · màu đỏ' }));
  answers.set('idea.create', (request) => {
    const idOf = (kind: string) => new RegExp(`- id (\\S+): ${kind}`).exec(request.prompt)?.[1] ?? null;
    const plan = (label: string, text: string, fill: string) => ({
      label, text, fill, strokeColor: '#000000', textOnRight: label === 'B',
      backgroundId: idOf('background'), characterId: label === 'C' ? 'not-a-real-id' : idOf('character'), propId: idOf('prop'), why: 'Mặt to, chữ ngắn.',
    });
    return { options: [plan('A', 'Nổ máy rồi sao', 'red'), plan('B', 'AI NGỜ ĐƯỢC', '#FFD400'), plan('C', 'Còn chạy', '#FFFFFF')], recommended: 'B' };
  });

  // TubeIQ answer: numbers are checked and the multiple is computed by code.
  const video = (videoId: string, viewCount: number, recent: number[], channelId = 'UCcompetitor000000000000') => ({
    videoId, title: `Video ${videoId}`, channelId, channelTitle: channelId === OWN_CHANNEL ? 'Garage Zero' : 'TorqueLab', viewCount, publishedAt: '2026-10-01T00:00:00Z', channelRecentViewCounts: recent,
  });
  answers.set('research.tubeiq', () => ({
    status: 'ok',
    note: 'Topic Cars, last 12 months',
    topicName: 'Cars',
    videos: [
      video('aaaaaaaaaaa', 420000, [100000, 90000, 110000]), // 4.2× the median 100000
      video('bbbbbbbbbbb', 300000, [50000, 200000, 100000, 100000]), // median 100000 → 3×
      video('aaaaaaaaaaa', 1, [1, 1, 1]), // duplicate: dropped
      video('not an id', 900000, [1000, 1000, 1000]), // not a YouTube id: never fetched
      video('ccccccccccc', 900000, [1000, 1000]), // too few recent videos to judge
      video('noThumbnail', 500000, [100000, 100000, 100000]), // no picture on YouTube: skipped
      video('ownChannel1', 25000, [10000, 10000, 10000], OWN_CHANNEL), // 2.5×, our channel
    ],
  }));
  answers.set('research.score', (request) => ({
    // Thumbnail 0 is scored over the max on every criterion; thumbnail 2 misses a criterion.
    thumbnails: (request.images ?? []).map((_, index) => ({
      index,
      criteria: shared.RUBRIC_V1.filter((c, i) => index !== 2 || i > 0).map((c) => ({ id: c.id, score: index === 0 ? 99 : 5 })),
    })),
  }));

  const team = await call<{ id: string }>('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  assert.equal(team.status, 202, JSON.stringify(team.json.error));
  await waitIdle(pid);
  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  assert.equal(bundle.project.brief?.maxWords, 2);
  assert.equal(bundle.options.length, 3);

  // Cutout: a mask and a cut-out per character and prop; originals untouched.
  for (const image of bundle.sourceImages) {
    assert.equal(image.sha256, originals.get(image.id), 'original keeps its hash');
    if (image.layerKind === 'background') assert.equal(image.maskFileId, null);
    else {
      assert.ok(image.maskFileId && image.cutoutFileId, `${image.originalFileName} was cut out`);
      assert.equal(image.cutoutMethod, 'model', 'a model made this mask');
    }
  }
  const cutLayers = bundle.options[0]?.document.layers.filter((l) => l.kind === 'image' && l.provenance.note) ?? [];
  assert.ok(cutLayers.length > 0 && cutLayers.every((l) => l.provenance.note === 'AI cut-out'));

  // Options: word limit, colour check, unknown photo ids ignored.
  const textOf = (label: string) => {
    const option = bundle.options.find((o) => o.label === label);
    assert.ok(option);
    const layer = option.document.layers.find((l): l is TextLayer => l.kind === 'text');
    assert.ok(layer);
    return { option, layer };
  };
  const a = textOf('A');
  optionA = a.option;
  assert.equal(a.layer.text.split(/\s+/).length, 2, 'text cut to the brief word limit');
  assert.match(a.layer.fill, /^#[0-9A-F]{6}$/i, 'a colour name is replaced by a hex colour');
  const b = textOf('B');
  assert.equal(b.layer.fill.toUpperCase(), '#FFD400');
  // Found in the first run with a real model: text on the right ran off the canvas.
  const { textWidth } = await import('../modules/agents/shared/design-helpers.js');
  assert.ok(b.layer.transform.x + textWidth(b.layer) <= 1280, 'text on the right stays inside the canvas');
  assert.ok(bundle.options.every((o) => o.document.layers.every((l) => l.provenance.origin !== 'user')), 'agent layers are never labelled as the user');

  // Idea references reach the model as notes, never as pictures.
  const ideaRequest = requests.find((r) => r.purpose === 'idea.create');
  assert.ok(ideaRequest?.prompt.includes('Học bố cục: mặt trái, xe phải'));
  for (const r of requests) for (const image of r.images ?? []) assert.notEqual(sha(image.data), sha(ideaRefBytes), `${r.purpose} saw an idea reference picture`);
});

test('research: TubeIQ numbers are checked, the multiple is computed, a failed read keeps the old benchmarks', async () => {
  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const byVideo = new Map(bundle.benchmarks.map((b) => [b.youtubeVideoId, b]));
  assert.deepEqual([...byVideo.keys()], ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ownChannel1'], 'sorted by multiple; bad id, duplicate, thin channel and missing picture left out');
  assert.ok(!fetchedVideoIds.includes('not an id') && !fetchedVideoIds.includes('ccccccccccc'), 'only checked candidates are fetched');
  const top = byVideo.get('aaaaaaaaaaa');
  assert.equal(top?.metricKind, 'views_multiple');
  assert.equal(top?.metricValueBp, 42000, '420000 views over a median of 100000');
  assert.equal(top?.viewCount, 420000);
  assert.equal(top?.channelTitle, 'TorqueLab');
  assert.equal(top?.scoreTotal, 100, 'scores over the max are clamped');
  assert.equal(top?.isSimulated, false);
  assert.equal(byVideo.get('bbbbbbbbbbb')?.metricValueBp, 30000);
  assert.equal(byVideo.get('bbbbbbbbbbb')?.scoreTotal, 40);
  const own = byVideo.get('ownChannel1');
  assert.equal(own?.source, 'own_channel');
  assert.equal(own?.metricValueBp, 25000);
  assert.equal(own?.scoreTotal, null, 'a thumbnail missing a criterion gets no total');
  // Scoring sees pictures only: no titles or view counts that could sway it.
  const scoring = requests.find((r) => r.purpose === 'research.score');
  assert.ok(scoring && !scoring.prompt.includes('420000') && !scoring.prompt.includes('Video aaaa'));
  assert.ok((scoring.images ?? []).every((i) => /^Thumbnail \d+:$/.test(i.caption)));

  answers.set('research.tubeiq', () => ({ status: 'unavailable', note: 'No TubeIQ tools in this session', topicName: null, videos: [] }));
  const failed = await runAgent(pid, { agentId: 'research' });
  assert.equal(failed.status, 'failed');
  assert.match(failed.errorMessage ?? '', /TubeIQ chưa trả dữ liệu/);
  const kept = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  assert.deepEqual(kept.benchmarks.map((b) => b.id), bundle.benchmarks.map((b) => b.id), 'old benchmarks kept');
});

test('critic: scores are clamped, the total is their sum, a missing reason fails', async () => {
  answers.set('critic.score', () => ({
    criteria: shared.RUBRIC_V1.map((c, i) => ({ id: c.id, score: i === 0 ? 999 : c.max - 1, reason: `Lý do ${c.id}` })),
  }));
  const scored = await call<AgentRun>('POST', `/design-options/${optionA.id}/evaluations`);
  assert.ok(scored.status < 300, JSON.stringify(scored.json.error));
  await waitIdle(pid);
  const latest = (await call<{ evaluation: import('@thumbdesk/shared').Evaluation }>('GET', `/design-options/${optionA.id}/evaluations/latest`)).json.data.evaluation;
  const first = latest.criteria[0];
  assert.ok(first);
  assert.equal(first.score, first.max, 'a score above the maximum is clamped');
  assert.equal(latest.total, latest.criteria.reduce((sum, c) => sum + c.score, 0));
  assert.ok(latest.total <= 100);

  answers.set('critic.score', () => ({ criteria: shared.RUBRIC_V1.slice(1).map((c) => ({ id: c.id, score: 1, reason: 'x' })) }));
  const failed = await runAgent(pid, { agentId: 'critic', optionId: optionA.id, input: { mode: 'score' } });
  assert.equal(failed.status, 'failed');
  assert.match(failed.errorMessage ?? '', /thiếu tiêu chí/);
});

test('chat: the model picks the agent; answers about unknown or locked layers are dropped', async () => {
  const option = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  const text = option.document.layers.find((l): l is TextLayer => l.kind === 'text');
  const locked = option.document.layers.find((l) => l.isLocked);
  assert.ok(text && locked);
  answers.set('chat.route', () => ({ agentId: 'text' }));
  answers.set('text.design', (request) => {
    assert.match(request.prompt, /chữ to hơn/, 'the chat message reaches the agent');
    return {
      label: 'Bigger text',
      note: 'Chữ to hơn.',
      edits: [
        { layerId: 'no-such-layer', text: 'X', fontSize: 100, fill: null, strokeColor: null, strokeWidth: null, x: null, y: null },
        { layerId: locked.id, text: 'Y', fontSize: 100, fill: null, strokeColor: null, strokeWidth: null, x: null, y: null },
        { layerId: text.id, text: 'Một hai ba bốn', fontSize: 9999, fill: 'blue', strokeColor: '#101010', strokeWidth: null, x: -5000, y: null },
      ],
    };
  });
  const started = await call<AgentRun>('POST', `/projects/${pid}/chat`, { optionId: optionA.id, message: 'Làm chữ to hơn' });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  assert.equal(started.json.data.agentId, 'text');
  await waitIdle(pid);
  const run = (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  const patch = run.proposal?.patch ?? [];
  assert.equal(patch.length, 1, 'only the unlocked, existing text layer is changed');
  const op = patch[0];
  assert.ok(op?.op === 'updateLayer' && op.layerId === text.id);
  assert.equal(op.changes.text?.split(/\s+/).length, 2);
  assert.equal(op.changes.fontSize, 300, 'font size clamped');
  assert.equal(op.changes.fill, undefined, 'a colour name is dropped');
  assert.equal(op.changes.strokeColor, '#101010');
  assert.ok((op.changes.transform?.x ?? 0) > -1280, 'position clamped');
  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'discarded' })).status, 200);
});

test('color: a background-only adjustment sits right above the background photo', async () => {
  answers.set('color.design', () => ({
    label: 'Darker background',
    note: 'Nền tối hơn để người nổi lên.',
    adjustment: { appliesTo: 'background', brightness: -25, contrast: 10, saturation: 0, hue: 0 },
    textColors: [],
  }));
  const run = await runAgent(pid, { agentId: 'color', optionId: optionA.id });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  const option = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  assert.ok(run.proposal?.patch);
  const after = shared.applyPatch(option.document, run.proposal.patch);
  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const backgroundFiles = new Set(bundle.sourceImages.filter((s) => s.layerKind === 'background').map((s) => s.fileId));
  const bgIndex = after.layers.findIndex((l) => l.kind === 'image' && backgroundFiles.has(l.fileId));
  const adjIndex = after.layers.findIndex((l) => l.kind === 'adjustment');
  assert.ok(bgIndex > 0 && adjIndex === bgIndex - 1, `adjustment at ${adjIndex}, background at ${bgIndex}`);
  assert.ok(after.layers.slice(0, adjIndex).some((l) => l.kind === 'image'), 'the person stays above the adjustment');
  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'discarded' })).status, 200);
});

test('a run fails when the design changed while the model was thinking', async () => {
  const option = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  const text = option.document.layers.find((l): l is TextLayer => l.kind === 'text');
  assert.ok(text);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let isAsked = false;
  answers.set('text.design', async () => {
    isAsked = true;
    await gate;
    return { label: 'New words', note: 'Chữ mới.', edits: [{ layerId: text.id, text: 'Chữ mới', fontSize: null, fill: null, strokeColor: null, strokeWidth: null, x: null, y: null }] };
  });
  const started = await call<AgentRun>('POST', `/projects/${pid}/agent-runs`, { agentId: 'text', optionId: optionA.id });
  assert.equal(started.status, 202);
  for (let i = 0; i < 500 && !isAsked; i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.ok(isAsked, 'the model was asked');
  const edit = await call('POST', `/design-options/${optionA.id}/patches`, {
    baseVersion: option.documentVersion,
    patch: [{ op: 'updateLayer', layerId: text.id, changes: { transform: { ...text.transform, x: text.transform.x + 10 } } }],
    summary: 'Moved the text',
  });
  assert.equal(edit.status, 200, JSON.stringify(edit.json.error));
  release();
  await waitIdle(pid);
  const run = (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
  assert.equal(run.status, 'failed');
  assert.match(run.errorMessage ?? '', /Thiết kế đã đổi/);
});

test('create team goes on without benchmarks when research fails', async () => {
  answers.set('research.tubeiq', () => ({ status: 'unavailable', note: 'TubeIQ is down', topicName: null, videos: [] }));
  const before = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const team = await call<{ id: string }>('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  assert.equal(team.status, 202, JSON.stringify(team.json.error));
  await waitIdle(pid);
  const finished = (await call<import('@thumbdesk/shared').TeamRun>('GET', `/team-runs/${team.json.data.id}`)).json.data;
  assert.equal(finished.status, 'done', 'the team finished');
  const research = (await call<AgentRun>('GET', `/agent-runs/${finished.runIds[2]}`)).json.data;
  assert.equal(research.agentId, 'research');
  assert.equal(research.status, 'failed', 'the research card shows the failure');
  const after = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  assert.equal(after.options.length, 3, 'options were still made');
  assert.deepEqual(after.benchmarks.map((b) => b.id), before.benchmarks.map((b) => b.id), 'old benchmarks kept');
});

test('cutout: a simulated mask is replaced by the model, a model mask is not cut again', async () => {
  const before = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const cut = before.sourceImages.filter((i) => i.layerKind !== 'background');
  const [simulated, kept] = cut;
  assert.ok(simulated && kept);
  await sqlClient.unsafe(`UPDATE source_images SET cutout_method = 'simulated' WHERE id = '${simulated.id}'`);
  maskCalls = 0;
  const run = await runAgent(pid, { agentId: 'cutout' });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.equal(maskCalls, 1, 'only the simulated cut-out went to the model');
  const after = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const recut = after.sourceImages.find((i) => i.id === simulated.id);
  assert.equal(recut?.cutoutMethod, 'model');
  assert.equal(recut?.sha256, simulated.sha256, 'the original is untouched');
  assert.equal(after.sourceImages.find((i) => i.id === kept.id)?.maskFileId, kept.maskFileId);
});
