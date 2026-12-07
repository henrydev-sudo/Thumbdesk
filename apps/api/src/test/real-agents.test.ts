/**
 * The real agents, with stub providers in place of Claude and fal.ai: no network, no keys.
 * Checks what code must guarantee whatever a model answers: answers are validated and
 * clamped, locked and unknown layers are never touched, idea references reach models as
 * notes only, originals stay untouched, and a run fails if the design changed meanwhile.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentRun, DesignOption, ProjectBundle, Standard, TextLayer } from '@thumbdesk/shared';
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

type Answer = (request: TextRequest<unknown>) => unknown | Promise<unknown>;
const answers = new Map<string, Answer>();
const requests: Array<TextRequest<unknown>> = [];

const stubText = {
  async generate<T>(request: TextRequest<T>): Promise<T> {
    requests.push(request as TextRequest<unknown>);
    const answer = answers.get(request.purpose);
    if (!answer) throw new Error(`no stub answer for ${request.purpose}`);
    // Parse like the real provider does, so stub answers must match the schema.
    return request.schema.parse(withMustHaves(request, (await answer(request as TextRequest<unknown>)) as object));
  },
};
let maskCalls = 0;
const drawPrompts: string[] = [];
/** When set, the stub model finds no subject in any photo. */
let findsNoSubject = false;
const { NoSubjectError } = await import('../modules/agents/providers/image-provider.js');

providers.setProvidersForTests({
  text: stubText,
  image: {
    // Grey mask: the left half of the photo is the subject.
    async subjectMask(image) {
      maskCalls += 1;
      if (findsNoSubject) throw new NoSubjectError();
      const { width = 1, height = 1 } = await sharp(image).metadata();
      const half = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}"/><rect width="${Math.round(width / 2)}" height="${height}" fill="#fff"/></svg>`);
      return sharp(half).greyscale().png().toBuffer();
    },
  },
  generator: {
    kind: 'photo',
    // A flat orange picture of the asked size; the prompts are kept for the checks.
    async generate({ prompt, width, height }) {
      drawPrompts.push(prompt);
      return sharp({ create: { width, height, channels: 3, background: '#E07A2E' } }).png().toBuffer();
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
let standard: Standard;
const refPictures = [await images.thumbnailCard('#3A4552', 'Ref 0'), await images.thumbnailCard('#C77A0A', 'Ref 1'), await images.thumbnailCard('#0E7C66', 'Ref 2')];

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, organization_id, updated_by, name, youtube_channel_id, style_notes) VALUES ('${shared.uuidv7()}', '01930000-0000-7000-8000-000000000001', 'system', 'Garage Zero', NULL, '')`);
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
      label, text, fill, strokeColor: '#000000', textCorner: label === 'B' ? 'top-right' : 'top-left', italic: label === 'C', secondCharacterId: null, graphicId: null, arrow: false,
      backgroundId: idOf('background'), characterId: label === 'C' ? 'not-a-real-id' : idOf('character'), propId: idOf('prop'), why: 'Mặt to, chữ ngắn.',
    });
    return { options: [plan('A', 'Nổ máy rồi sao', 'red'), plan('B', 'AI NGỜ ĐƯỢC', '#FFD400'), plan('C', 'Còn chạy', '#FFFFFF')], recommended: 'B' };
  });
  // Text over the limit goes back to the model to be rewritten whole (docs/08 #3).
  answers.set('idea.create.shorten', (request) => {
    assert.match(request.prompt, /"Nổ máy rồi sao"/);
    assert.doesNotMatch(request.prompt, /"Còn chạy"/, 'text within the limit is not sent back');
    return { texts: ['Máy nổ', 'AI NGỜ'] };
  });

  // A topic standard with its own points and guidance, and three reference pictures.
  standard = (await call<Standard>('POST', '/standards', { name: 'Car restoration', description: 'Xe cũ nổ máy lại' })).json.data;
  assert.equal(standard.version, 1);
  assert.ok(standard.criteria.every((c) => c.high === shared.findReadyMadeCriterion(c.id)?.high && c.low === shared.findReadyMadeCriterion(c.id)?.low), 'a new topic starts with both ends of every scale written');
  const criteria = standard.criteria.map((c) => ({
    id: c.id,
    max: c.id === 'focal_point' ? 30 : c.id === 'phone_readable' ? 10 : c.max,
    guidance: c.id === 'focal_point' ? 'Khói từ ống xả là điểm nhìn' : c.guidance,
    high: c.high,
    low: c.id === 'focal_point' ? 'Khói nhỏ, lẫn vào nền' : c.low,
  }));
  standard = (await call<Standard>('POST', `/standards/${standard.id}/versions`, { criteria })).json.data;
  assert.equal(standard.version, 2);
  const metrics = [
    { channelTitle: 'TorqueLab', viewCount: 542000, ctrBp: 980 },
    { channelTitle: null, viewCount: null, ctrBp: null },
    { channelTitle: 'Apex Archive', viewCount: 31000, ctrBp: null },
  ];
  for (const [i, data] of refPictures.entries()) {
    const file = (await call<{ id: string }>('POST', '/files?kind=image', undefined, { type: 'image/jpeg', data })).json.data;
    const added = await call('POST', `/standards/${standard.id}/references`, { fileId: file.id, label: `Ref ${i}`, ...metrics[i] });
    assert.equal(added.status, 201, JSON.stringify(added.json.error));
  }
  const chosen = await call('PATCH', `/projects/${pid}`, { standardId: standard.id });
  assert.equal(chosen.status, 200, JSON.stringify(chosen.json.error));
  answers.set('research.score', (request) => ({
    // Picture 0 is scored over the max on every criterion; picture 2 misses a criterion.
    pictures: (request.images ?? []).map((_, index) => ({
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
  assert.equal(a.layer.text, 'Máy nổ', 'text over the limit is the model\'s whole rewrite, never cut');
  assert.equal(requests.filter((r) => r.purpose === 'idea.create.shorten').length, 1);
  // The person stands on the side away from the text (docs/08 #4).
  const sideOf = (label: string) => {
    const option = bundle.options.find((o) => o.label === label);
    const person = option?.document.layers.find((l) => l.kind === 'image' && l.name.startsWith('Character'));
    assert.ok(person);
    return person.transform.x < 640 ? 'left' : 'right';
  };
  assert.equal(sideOf('A'), 'right', 'text top left, person on the right');
  assert.equal(sideOf('B'), 'left', 'text top right, person on the left');
  assert.equal(textOf('C').layer.italic, true, 'the plan asked for slanted letters');
  assert.equal(a.layer.italic, undefined);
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
  // Only the reading step looks at the picture; a failed reading (no stub answer here) did not stop the team.
  for (const r of requests) for (const image of r.images ?? []) if (r.purpose !== 'idea.learn') assert.notEqual(sha(image.data), sha(ideaRefBytes), `${r.purpose} saw an idea reference picture`);
  assert.equal(requests.filter((r) => r.purpose === 'idea.learn').length, 1, 'the create team tried to read the unread reference');
});

test('research: the topic reference pictures are scored on its criteria, a failed run keeps the old scores', async () => {
  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  assert.equal(bundle.standard?.id, standard.id);
  assert.equal(bundle.benchmarks.length, 3);
  const byLabel = (label: string) => bundle.benchmarks.find((b) => b.label === label);
  const [first, second, third] = [byLabel('Ref 0'), byLabel('Ref 1'), byLabel('Ref 2')];
  assert.ok(first && second && third);
  assert.equal(first.source, 'standard');
  assert.equal(first.thumbnailFileId, bundle.standard?.references[0]?.fileId, 'the reference picture itself, not a copy');
  assert.equal(first.standardVersionId, standard.versionId);
  assert.equal(first.scoreTotal, 100, 'scores over the max are clamped to the topic max');
  assert.equal(first.criteria?.find((c) => c.id === 'focal_point')?.score, 30, 'the topic gives focal point 30 points');
  assert.equal(first.metricKind, 'ctr');
  assert.equal(first.metricValueBp, 980);
  assert.equal(first.viewCount, 542000);
  assert.equal(first.channelTitle, 'TorqueLab');
  assert.equal(first.isSimulated, false);
  assert.equal(second.metricKind, null, 'no real result entered, none shown');
  assert.equal(second.scoreTotal, 40);
  assert.equal(third.scoreTotal, null, 'a picture missing a criterion gets no total');
  assert.equal(third.criteria, null);
  // Scoring sees pictures and the topic's guidance only: no names or numbers that could sway it.
  const scoring = requests.find((r) => r.purpose === 'research.score');
  assert.ok(scoring);
  assert.ok(scoring.prompt.includes('focal_point (max 30)') && scoring.prompt.includes('Khói từ ống xả là điểm nhìn'));
  assert.ok(!scoring.prompt.includes('542000') && !scoring.prompt.includes('TorqueLab') && !scoring.prompt.includes('Ref 0'));
  assert.ok((scoring.images ?? []).every((i) => /^Picture \d+:$/.test(i.caption)));

  answers.set('research.score', () => {
    throw new Error('model down');
  });
  const failed = await runAgent(pid, { agentId: 'research' });
  assert.equal(failed.status, 'failed');
  const kept = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  assert.deepEqual(kept.benchmarks.map((b) => b.id), bundle.benchmarks.map((b) => b.id), 'old scores kept');
});

/** Changes the design a little, so the version moves and a new score is due (a kept score is not redone). */
async function touchDesign(optionId: string): Promise<void> {
  const o = (await call<DesignOption>('GET', `/design-options/${optionId}`)).json.data;
  const layer = o.document.layers[o.document.layers.length - 1];
  assert.ok(layer);
  const saved = await call('POST', `/design-options/${optionId}/patches`, { baseVersion: o.documentVersion, patch: [{ op: 'updateLayer', layerId: layer.id, changes: { opacity: layer.opacity === 1 ? 0.99 : 1 } }], summary: 'Changed opacity' });
  assert.equal(saved.status, 200, JSON.stringify(saved.json.error));
}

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
  assert.equal(first.max, 30, 'the topic standard sets the max');
  assert.equal(latest.total, latest.criteria.reduce((sum, c) => sum + c.score, 0));
  assert.ok(latest.total <= 100);
  assert.equal(latest.standardVersionId, standard.versionId, 'the score names the standard version it used');
  const scoring = [...requests].reverse().find((r) => r.purpose === 'critic.score');
  assert.ok(scoring?.prompt.includes('Khói từ ống xả là điểm nhìn'), 'the critic reads the topic guidance');
  assert.ok(scoring?.prompt.includes(`Near 30 points when: ${shared.DEFAULT_LEVELS.focal_point.high}`), 'the critic reads what earns the points');
  assert.ok(scoring?.prompt.includes('Near 0 points when: Khói nhỏ, lẫn vào nền'), 'the critic reads what loses them');

  answers.set('critic.score', () => ({ criteria: shared.RUBRIC_V1.slice(1).map((c) => ({ id: c.id, score: 1, reason: 'x' })) }));
  await touchDesign(optionA.id);
  const failed = await runAgent(pid, { agentId: 'critic', optionId: optionA.id, input: { mode: 'score' } });
  assert.equal(failed.status, 'failed');
  assert.match(failed.errorMessage ?? '', /thiếu tiêu chí/);
});

test('standards: criteria add up to 100, versions never change, new criteria or a new topic make scores out of date', async () => {
  const bad = await call('POST', `/standards/${standard.id}/versions`, { criteria: standard.criteria.map((c) => ({ id: c.id, max: c.max + 1, guidance: c.guidance })) });
  assert.equal(bad.status, 400, 'a total other than 100 is refused');
  await assert.rejects(sqlClient.unsafe(`UPDATE standard_versions SET version = 9 WHERE id = '${standard.versionId}'`), /immutable/);

  // Approve option A on the current topic.
  answers.set('critic.score', () => ({ criteria: shared.RUBRIC_V1.map((c) => ({ id: c.id, score: 99, reason: 'Tốt' })) }));
  await runAgent(pid, { agentId: 'critic', optionId: optionA.id, input: { mode: 'score' } });
  await call('POST', `/projects/${pid}/select-option`, { optionId: optionA.id });
  const approved = await call<import('@thumbdesk/shared').Project>('POST', `/projects/${pid}/approve`);
  assert.equal(approved.status, 200, JSON.stringify(approved.json.error));

  // New criteria: a new version, and the score on the old one is out of date.
  const v3 = await call<Standard>('POST', `/standards/${standard.id}/versions`, {
    criteria: standard.criteria.map((c) => ({ id: c.id, max: c.max, guidance: c.id === 'technical' ? 'Không đặt chữ ở góc phải dưới' : c.guidance })),
  });
  assert.equal(v3.json.data.version, 3);
  const latest = (await call<{ isCurrent: boolean }>('GET', `/design-options/${optionA.id}/evaluations/latest`)).json.data;
  assert.equal(latest.isCurrent, false);
  standard = v3.json.data;

  // Another topic: approval cleared, old scores gone, the choice is in the history.
  const other = (await call<Standard>('POST', '/standards', { name: 'Cooking' })).json.data;
  const changed = await call<import('@thumbdesk/shared').Project>('PATCH', `/projects/${pid}`, { standardId: other.id });
  assert.equal(changed.status, 200, JSON.stringify(changed.json.error));
  assert.equal(changed.json.data.approvedAt, null, 'an approval made on another topic no longer counts');
  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  assert.equal(bundle.benchmarks.length, 0, 'the old topic scores are gone');
  const history = await sqlClient.unsafe(`SELECT summary FROM design_events WHERE project_id = '${pid}' AND action = 'standard_chosen' ORDER BY seq`);
  assert.match(String(history.at(-1)?.summary), /Chose topic standard "Cooking" \(v1\); approval cleared/);
  const again = await call('POST', `/projects/${pid}/approve`);
  assert.equal(again.status, 422);
  assert.match(again.json.error?.message ?? '', /bộ tiêu chuẩn cũ/);

  // A removed standard leaves the list; a project that chose it still reads it, no one can pick it again.
  assert.equal((await call('DELETE', `/standards/${other.id}`)).status, 204);
  const list = (await call<Array<{ id: string }>>('GET', '/standards')).json.data;
  assert.ok(!list.some((x) => x.id === other.id));
  assert.equal((await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data.standard?.isDeleted, true);
  await call('PATCH', `/projects/${pid}`, { standardId: standard.id });
  assert.equal((await call('PATCH', `/projects/${pid}`, { standardId: other.id })).status, 404);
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
        { layerId: 'no-such-layer', text: 'X', fontSize: 100, fill: null, strokeColor: null, strokeWidth: null, italic: null, x: null, y: null, highlights: null, gradient: null, font: null, textStyle: null, extrude: null },
        { layerId: locked.id, text: 'Y', fontSize: 100, fill: null, strokeColor: null, strokeWidth: null, italic: null, x: null, y: null, highlights: null, gradient: null, font: null, textStyle: null, extrude: null },
        { layerId: text.id, text: 'Một hai ba bốn', fontSize: 9999, fill: 'blue', strokeColor: '#101010', strokeWidth: null, italic: true, x: -5000, y: null, highlights: null, gradient: null, font: null, textStyle: null, extrude: null },
      ],
    };
  });
  answers.set('text.design.shorten', () => ({ texts: ['Hai từ'] }));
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
  assert.equal(op.changes.text, 'Hai từ', 'the whole rewrite, not the first two words');
  assert.equal(op.changes.italic, true, 'the Text agent can slant the letters (docs/08 #7)');
  assert.equal(op.changes.fontSize, 300, 'font size clamped');
  assert.equal(op.changes.fill, undefined, 'a colour name is dropped');
  assert.equal(op.changes.strokeColor, '#101010');
  assert.ok((op.changes.transform?.x ?? 0) > -1280, 'position clamped');
  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'discarded' })).status, 200);
});

test('text: fonts and channel text styles are checked by name, 3D depth is clamped (docs/12 #3, #8)', async () => {
  const { renameFont } = await import('../lib/font-file.js');
  const bangers = readFileSync(new URL('../../assets/fonts/render/bangers.ttf', import.meta.url));
  const uploaded = await call<import('@thumbdesk/shared').OrgFont>('POST', '/org-fonts', undefined, { type: 'application/octet-stream', data: renameFont(bangers, 'Agent Test Display') });
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.json.error));
  // Option C, which later tests do not read: the kept font stays on it.
  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const option = bundle.options.find((o) => o.label === 'C');
  assert.ok(option);
  const text = option.document.layers.find((l): l is TextLayer => l.kind === 'text' && !l.isLocked);
  assert.ok(text);
  const channelId = bundle.project.channelId;
  const look = { ...text, fontFamily: 'Kanit Black', fill: '#FFD400', strokeColor: '#101010', strokeWidth: 10, italic: true };
  const style = await call('POST', `/channels/${channelId}/text-styles`, { name: 'Vàng đậm', style: shared.textStyleOf(look, 'upper') });
  assert.equal(style.status, 201, JSON.stringify(style.json.error));
  const edit = { layerId: text.id, text: null, fontSize: null, fill: null, strokeColor: null, strokeWidth: null, italic: null, x: null, y: null, highlights: null, gradient: null };

  // An uploaded font by its family name, a deep block in the default colour.
  answers.set('text.design', (request) => {
    assert.match(request.prompt, /"Agent Test Display" \(uploaded by the team/, 'the uploaded font is offered');
    assert.match(request.prompt, /"Vàng đậm"/, "the channel's styles are offered");
    return { label: 'Uploaded font', note: 'Font của kênh.', edits: [{ ...edit, fill: '#3366FF', font: 'agent test display', textStyle: null, extrude: { depth: 500, angle: 225, color: 'brown', farColor: '#000000' } }] };
  });
  const first = await runAgent(pid, { agentId: 'text', optionId: option.id });
  assert.equal(first.status, 'done', first.errorMessage ?? '');
  const firstOp = first.proposal?.patch?.[0];
  assert.ok(firstOp?.op === 'updateLayer');
  assert.equal(firstOp.changes.fontFamily, uploaded.json.data.ref, 'the family name becomes the font reference');
  const extrude = firstOp.changes.effects?.find((e) => e.kind === 'extrude');
  assert.ok(extrude?.kind === 'extrude');
  assert.equal(extrude.depth, 40, 'depth clamped to what the agent may use');
  assert.equal(extrude.angle, -135, 'angle brought into -180..180');
  assert.equal(extrude.color, shared.darkerShade('#3366FF'), 'a colour name falls back to a darker shade of the new fill');
  assert.equal(extrude.farColor, '#000000');
  // Kept: the API checks the font again and writes the proposal as the agent's.
  const kept = await call('POST', `/agent-runs/${first.id}/decision`, { decision: 'kept' });
  assert.equal(kept.status, 200, JSON.stringify(kept.json.error));
  const after = (await call<DesignOption>('GET', `/design-options/${option.id}`)).json.data.document.layers.find((l) => l.id === text.id);
  assert.ok(after?.kind === 'text');
  assert.equal(after.fontFamily, uploaded.json.data.ref);
  assert.equal(after.provenance.origin, 'agent');

  // A channel style by name (any case) wins over the edit's own colours; unknown names are dropped.
  answers.set('text.design', () => ({
    label: 'Channel style',
    note: 'Kiểu của kênh.',
    edits: [{ ...edit, fill: '#00FF00', font: 'Bangers', textStyle: 'VÀNG ĐẬM', extrude: { depth: 0, angle: 0, color: null, farColor: null } }],
  }));
  const second = await runAgent(pid, { agentId: 'text', optionId: option.id });
  assert.equal(second.status, 'done', second.errorMessage ?? '');
  const secondOp = second.proposal?.patch?.[0];
  assert.ok(secondOp?.op === 'updateLayer');
  assert.equal(secondOp.changes.fontFamily, 'Kanit Black', 'the style sets the font, not the font field');
  assert.equal(secondOp.changes.fill, '#FFD400', "the style's fill, not the edit's");
  assert.equal(secondOp.changes.italic ?? after.italic, true, 'slanted, as the style is');
  assert.equal(secondOp.changes.text, after.text.toLocaleUpperCase('vi'), "the style's letter case");
  assert.ok(!(secondOp.changes.effects ?? []).some((e) => e.kind === 'extrude'), 'depth 0 removes the 3D block');
  assert.equal((await call('POST', `/agent-runs/${second.id}/decision`, { decision: 'discarded' })).status, 200);

  answers.set('text.design', () => ({ label: 'Unknown', note: 'Thử.', edits: [{ ...edit, font: 'Comic Sans MS', textStyle: 'Không có', extrude: null }] }));
  const third = await runAgent(pid, { agentId: 'text', optionId: option.id });
  assert.equal(third.status, 'done', third.errorMessage ?? '');
  assert.equal(third.proposal?.patch ?? null, null, 'nothing allowed was asked for');
  assert.match(third.resultNote ?? '', /Bỏ qua text style "Không có", font "Comic Sans MS"/);
});

test('chat: text the model cannot fit in the word limit fails the run instead of being cut', async () => {
  const option = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  const text = option.document.layers.find((l): l is TextLayer => l.kind === 'text');
  assert.ok(text);
  answers.set('chat.route', () => ({ agentId: 'text' }));
  answers.set('text.design', () => ({ label: 'Longer text', note: 'Chữ dài.', edits: [{ layerId: text.id, text: 'Một hai ba bốn', fontSize: null, fill: null, strokeColor: null, strokeWidth: null, italic: null, x: null, y: null, highlights: null, gradient: null, font: null, textStyle: null, extrude: null }] }));
  answers.set('text.design.shorten', () => ({ texts: ['Vẫn còn ba từ'] }));
  const started = await call<AgentRun>('POST', `/projects/${pid}/chat`, { optionId: optionA.id, message: 'Viết chữ dài hơn' });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(pid);
  const run = (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
  assert.equal(run.status, 'failed');
  assert.match(run.errorMessage ?? '', /dài hơn 2 từ/);
  assert.equal(run.proposal, null, 'nothing half-cut is proposed');
});

test('chat: the selected layer is named to the router and to the agent; an id that is not in the design is ignored', async () => {
  const option = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  const text = option.document.layers.find((l): l is TextLayer => l.kind === 'text');
  assert.ok(text);
  let routed = '';
  answers.set('chat.route', (request) => {
    routed = request.prompt;
    return { agentId: 'text' };
  });
  let asked = '';
  answers.set('text.design', (request) => {
    asked = request.prompt;
    return { label: 'Same', note: 'Không đổi.', edits: [] };
  });
  const started = await call<AgentRun>('POST', `/projects/${pid}/chat`, { optionId: optionA.id, message: 'To hơn', layerId: text.id });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(pid);
  assert.ok(routed.includes(`about the selected text layer "${text.name}"`), 'the router knows what is selected');
  assert.ok(asked.includes(`The user has the text layer "${text.name}" selected, id ${text.id}.`), 'the agent is told which layer the request is about');
  const events = (await call<Array<{ summary: string }>>('GET', `/projects/${pid}/events`)).json.data;
  assert.ok(events.some((e) => e.summary === `Asked: To hơn · about ${text.name}`), 'the history row names the layer');
  const first = (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
  if (first.proposal) await call('POST', `/agent-runs/${first.id}/decision`, { decision: 'discarded' });

  const other = await call<AgentRun>('POST', `/projects/${pid}/chat`, { optionId: optionA.id, message: 'To hơn nữa', layerId: 'not-a-layer' });
  assert.equal(other.status, 202, JSON.stringify(other.json.error));
  await waitIdle(pid);
  assert.ok(!asked.includes('selected, id'), 'an unknown layer id adds nothing to the request');
  const second = (await call<AgentRun>('GET', `/agent-runs/${other.json.data.id}`)).json.data;
  if (second.proposal) await call('POST', `/agent-runs/${second.id}/decision`, { decision: 'discarded' });
});

test('color: a background-only adjustment sits right above the background photo', async () => {
  answers.set('color.design', () => ({
    label: 'Darker background',
    note: 'Nền tối hơn để người nổi lên.',
    adjustment: { appliesTo: 'background', brightness: -25, contrast: 10, saturation: 0, hue: 0, exposure: null, vibrance: null, temperature: null, shadows: null, highlights: null, vignette: null, sharpen: null, curves: null },
    textColors: [],
    backgroundBlur: null,
    blends: [],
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

test('docs/11 tools: text colours key words and fills with a gradient, color blurs the background and blends, layout fades, groups and clips; all kept through the API', async () => {
  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const backgroundFiles = new Set(bundle.sourceImages.filter((s) => s.layerKind === 'background').map((s) => s.fileId));
  const keep = async (run: AgentRun) => {
    assert.equal(run.status, 'done', run.errorMessage ?? '');
    assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'kept' })).status, 200);
    return (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data.document;
  };
  let doc = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data.document;
  const text = doc.layers.find((l): l is TextLayer => l.kind === 'text' && !l.isLocked);
  assert.ok(text);

  answers.set('text.design', (request) => {
    assert.match(request.prompt, /highlights/, 'the text agent is told about coloured words');
    return {
      label: 'Key word yellow',
      note: 'Tô vàng từ khoá.',
      edits: [{ layerId: text.id, text: 'GỈ sét', fontSize: null, fill: null, strokeColor: null, strokeWidth: null, italic: null, x: null, y: null, highlights: [{ words: 'gỉ', fill: '#ffd400', strokeColor: null, size: null }, { words: 'not in the text', fill: '#ff0000', strokeColor: null, size: null }], gradient: { from: '#ffffff', to: '#ff8800', angle: 90 }, font: null, textStyle: null, extrude: null }],
    };
  });
  answers.set('text.design.shorten', () => ({ texts: ['GỈ sét'] }));
  doc = await keep(await runAgent(pid, { agentId: 'text', optionId: optionA.id }));
  const styled = doc.layers.find((l): l is TextLayer => l.id === text.id);
  assert.equal(styled?.text, 'GỈ sét');
  assert.deepEqual(styled?.styles, [{ start: 0, end: 2, fill: '#FFD400' }], 'only the words that are in the text are coloured');
  assert.deepEqual(styled?.fillGradient, { from: '#FFFFFF', to: '#FF8800', angle: 90 });

  const photo = doc.layers.find((l) => l.kind === 'image' && !l.isLocked && !backgroundFiles.has(l.fileId));
  assert.ok(photo);
  answers.set('color.design', () => ({
    label: 'Soft background',
    note: 'Nền mờ, người nổi.',
    adjustment: { appliesTo: 'background', brightness: 0, contrast: 5, saturation: 0, hue: 0, exposure: 10, vibrance: 20, temperature: 999, shadows: null, highlights: null, vignette: 30, sharpen: null, curves: null },
    backgroundBlur: 10,
    blends: [{ layerId: photo.id, blendMode: 'screen' }, { layerId: photo.id, blendMode: 'not-a-mode' }],
    textColors: [],
  }));
  doc = await keep(await runAgent(pid, { agentId: 'color', optionId: optionA.id }));
  const bgIndex = doc.layers.findIndex((l) => l.kind === 'image' && backgroundFiles.has(l.fileId));
  const blur = doc.layers[bgIndex - 1];
  assert.ok(blur?.kind === 'adjustment' && blur.blur === 10, 'the blur sits right above the background photo');
  const light = doc.layers.find((l) => l.kind === 'adjustment' && l.id !== blur.id);
  assert.ok(light?.kind === 'adjustment');
  assert.equal(light.temperature, 100, 'clamped');
  assert.equal(light.vibrance, 20);
  assert.equal(light.shadows, undefined, 'null leaves it alone');
  const blended = doc.layers.find((l) => l.id === photo.id);
  assert.equal(blended?.kind === 'image' ? blended.blendMode : null, 'screen', 'a made-up mode is ignored');

  const above = doc.layers[doc.layers.findIndex((l) => l.id === text.id) - 1];
  answers.set('layout', () => ({
    label: 'Melt and group',
    note: 'Hoà ảnh vào nền.',
    moves: [],
    addPhotos: [],
    fades: [{ layerId: photo.id, side: 'bottom', size: 0.25 }, { layerId: 'no-such-layer', side: 'top', size: 0.3 }],
    groups: [{ name: 'Title', layerIds: [text.id, photo.id] }],
    clips: [{ layerId: above?.id ?? 'none', isClipped: true }, { layerId: photo.id, isClipped: true }],
  }));
  const layoutRun = await runAgent(pid, { agentId: 'layout', optionId: optionA.id });
  doc = await keep(layoutRun);
  const faded = doc.layers.find((l) => l.id === photo.id);
  assert.deepEqual(faded && 'fades' in faded ? faded.fades : null, [shared.fadePreset('bottom', 0.25)]);
  assert.equal(doc.groups?.[0]?.name, 'Title');
  const members = doc.layers.filter((l) => l.groupId === doc.groups?.[0]?.id).map((l) => l.id);
  assert.deepEqual(new Set(members), new Set([text.id, photo.id]));
  const at = doc.layers.findIndex((l) => l.id === members[0]);
  assert.equal(doc.layers[at + 1]?.id, members[1], 'the layers of the group sit together');
  // Undo is a plain user patch: the group comes off again with the layers.
  const ungroup = shared.ungroupPatch(doc, doc.groups?.[0]?.id ?? '');
  const version = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data.documentVersion;
  const res = await call('POST', `/design-options/${optionA.id}/patches`, { baseVersion: version, patch: ungroup, summary: 'Ungrouped Title' });
  assert.ok(res.status < 300, JSON.stringify(res.json.error));
  const final = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data.document;
  assert.equal(final.groups, undefined);
  assert.ok(final.layers.every((l) => !l.groupId));
});

test('color: curves from the model are cleaned before they become a proposal, kept through the API, and removed with all channels null', async () => {
  const keep = async (run: AgentRun) => {
    assert.equal(run.status, 'done', run.errorMessage ?? '');
    assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'kept' })).status, 200);
    return (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data.document;
  };
  const answer = (curves: unknown) => () => ({
    label: 'Punchy curve',
    note: 'Tăng tương phản bằng đường cong.',
    adjustment: { appliesTo: 'background', brightness: 0, contrast: 5, saturation: 0, hue: 0, exposure: null, vibrance: null, temperature: null, shadows: null, highlights: null, vignette: null, sharpen: null, curves },
    backgroundBlur: null,
    blends: [],
    textColors: [],
  });
  answers.set('color.design', (request) => {
    assert.match(request.prompt, /curves/, 'the color agent is told about curves');
    return answer({
      // Out of order, out of range, a repeated level, and too many points.
      rgb: [{ x: 300, y: 270 }, { x: 64, y: 50 }, { x: -9, y: -3 }, { x: 64, y: 52 }, { x: 100, y: 96 }, { x: 128, y: 128 }, { x: 150, y: 160 }, { x: 170, y: 182 }, { x: 192, y: 206 }, { x: 220, y: 230 }],
      red: [{ x: 0, y: 0 }, { x: 255, y: 255 }],
      green: null,
      blue: [{ x: 0, y: 10 }, { x: 255, y: 240 }],
    })();
  });
  let doc = await keep(await runAgent(pid, { agentId: 'color', optionId: optionA.id }));
  const light = doc.layers.find((l) => l.kind === 'adjustment' && !l.region && !(l.blur ?? 0));
  assert.ok(light?.kind === 'adjustment' && light.curves, 'the curves are on the light layer');
  const rgb = light.curves.rgb ?? [];
  assert.ok(rgb.length <= shared.MAX_CURVE_POINTS && rgb.length >= 2);
  assert.deepEqual(rgb[0], { x: 0, y: 0 });
  assert.deepEqual(rgb.at(-1), { x: 255, y: 255 });
  assert.ok(rgb.every((p, i) => i === 0 || p.x > (rgb[i - 1]?.x ?? 255)), 'left to right, one point per level');
  assert.equal(light.curves.red, undefined, 'a straight channel is dropped');
  assert.deepEqual(light.curves.blue, [{ x: 0, y: 10 }, { x: 255, y: 240 }]);
  assert.equal(light.provenance.origin, 'agent', 'the layer stays the agent\'s');

  answers.set('color.design', answer({ rgb: null, red: null, green: null, blue: null }));
  doc = await keep(await runAgent(pid, { agentId: 'color', optionId: optionA.id }));
  const after = doc.layers.find((l) => l.id === light.id);
  assert.ok(after?.kind === 'adjustment');
  assert.equal(after.curves, undefined, 'all channels null removes the curves');
});

test('text: a key word in its own size is clamped to 0.5 to 2, and the line height clears the accents it pushes up', async () => {
  const doc = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data.document;
  const text = doc.layers.find((l): l is TextLayer => l.kind === 'text' && !l.isLocked);
  assert.ok(text);
  answers.set('text.design', (request) => {
    assert.match(request.prompt, /"size" is a multiple of the layer's font size/, 'the text agent is told about word sizes');
    return {
      label: 'Bigger key word',
      note: 'Từ khoá to hơn.',
      edits: [{ layerId: text.id, text: 'TO\nẢNH', fontSize: null, fill: null, strokeColor: null, strokeWidth: null, italic: null, x: null, y: null, highlights: [{ words: 'to', fill: '#FFD400', strokeColor: null, size: 9 }, { words: 'ảnh', fill: null, strokeColor: null, size: null }], gradient: null, font: null, textStyle: null, extrude: null }],
    };
  });
  answers.set('text.design.shorten', () => ({ texts: ['TO\nẢNH'] }));
  const run = await runAgent(pid, { agentId: 'text', optionId: optionA.id });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'kept' })).status, 200);
  const kept = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data.document;
  const sized = kept.layers.find((l): l is TextLayer => l.id === text.id);
  assert.ok(sized);
  assert.deepEqual(sized.styles, [{ start: 0, end: 2, fill: '#FFD400', size: 2 }], 'the size is clamped; a highlight with no colour and no size is ignored');
  assert.deepEqual(shared.diacriticClashes(sized, shared.fontFacts(sized.fontFamily)), [], 'the accents on the line under the big word clear it, measured on the font');
  assert.ok((sized.lineHeight ?? 0) > shared.DEFAULT_TEXT_LINE_HEIGHT);
  assert.equal(sized.provenance.origin, text.provenance.origin, 'who made the layer does not change');
});

test('image: draws a new picture as one image layer; an object is cut out; keeping it records the agent and the approver', async () => {
  answers.set('image.prompt', (request) => {
    assert.match(request.prompt, /máy kéo cũ/, 'the user request reaches the model');
    return { pictureKind: 'object', prompt: 'An old rusty red tractor, three-quarter view, golden hour light', name: 'Rusty tractor', note: 'Máy kéo cũ hợp với nhà kho.' };
  });
  const before = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  const run = await runAgent(pid, { agentId: 'image', optionId: optionA.id, input: { request: 'vẽ một chiếc máy kéo cũ' } });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.match(drawPrompts.at(-1) ?? '', /rusty red tractor.*plain light grey studio background/s, 'an object is drawn on a plain background so it can be cut out');
  const ops = run.proposal?.patch ?? [];
  assert.equal(ops.length, 1);
  const op = ops[0];
  assert.ok(op && op.op === 'addLayer' && op.layer.kind === 'image');
  const firstPhoto = before.document.layers.findIndex((l) => l.kind === 'image');
  assert.equal(op.index, firstPhoto, 'an object goes above the photos and below the text');
  assert.equal(op.layer.name, 'AI picture · Rusty tractor');
  const drawnFileId = op.layer.fileId;
  const file = await app.inject({ method: 'GET', url: `/api/files/${drawnFileId}` });
  const pixels = await sharp(file.rawPayload).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alphaAt = (x: number, y: number) => pixels.data[(y * pixels.info.width + x) * 4 + 3];
  assert.equal(pixels.info.width, 1024);
  assert.equal(alphaAt(100, 500), 255, 'the subject half stays');
  assert.equal(alphaAt(900, 500), 0, 'the background half is cut away');
  const bundle = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  assert.ok(!bundle.sourceImages.some((s) => s.fileId === drawnFileId), 'a drawn picture is not filed as an uploaded photo');

  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'kept' })).status, 200);
  const kept = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  const layer = kept.document.layers.find((l) => l.id === op.layer.id);
  assert.equal(layer?.provenance.origin, 'agent');
  assert.equal(layer?.provenance.agentId, 'image');
  assert.equal(layer?.provenance.note, 'AI picture');
  assert.ok(layer?.provenance.approvedByUserId, 'the user who kept it is recorded');

  // The next agent sees the drawn picture at its real size, not a guess.
  answers.set('image.prompt', () => ({ pictureKind: 'object', prompt: 'ignored: the user chose background', name: 'Barn at dusk', note: 'Nền nhà kho lúc chiều.' }));
  const background = await runAgent(pid, { agentId: 'image', optionId: optionA.id, input: { request: 'nhà kho lúc hoàng hôn', pictureKind: 'background' } });
  assert.equal(background.status, 'done', background.errorMessage ?? '');
  const bgOp = background.proposal?.patch?.[0];
  assert.ok(bgOp && bgOp.op === 'addLayer' && bgOp.layer.kind === 'image');
  assert.equal(bgOp.index, kept.document.layers.length - 1, 'a background goes right above the bottom layer');
  assert.deepEqual([bgOp.layer.transform.x, bgOp.layer.transform.y, bgOp.layer.transform.scaleX], [0, 0, 1], 'it covers the canvas');
  assert.ok(!/plain light grey/.test(drawPrompts.at(-1) ?? ''), 'a background is drawn as a scene');
  assert.equal((await call('POST', `/agent-runs/${background.id}/decision`, { decision: 'discarded' })).status, 200);

  const empty = await runAgent(pid, { agentId: 'image', optionId: optionA.id, input: {} });
  assert.equal(empty.status, 'failed');
  assert.match(empty.errorMessage ?? '', /mô tả ảnh/);

  // Put the design back as it was for the tests after this one.
  const now = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  const removed = await call('POST', `/design-options/${optionA.id}/patches`, { baseVersion: now.documentVersion, patch: [{ op: 'removeLayer', layerId: op.layer.id }], summary: 'Removed the AI picture' });
  assert.equal(removed.status, 200);
});

test('image without fal.ai: Claude draws an illustration on transparency, nothing is cut out, the layer says so', async () => {
  const { createClaudeSvgGenerator } = await import('../modules/agents/providers/claude-svg.js');
  answers.set('image.prompt', () => ({ pictureKind: 'object', prompt: 'A cartoon wrench', name: 'Big wrench', note: 'Cờ lê lớn.' }));
  answers.set('image.draw', () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><rect x="400" y="100" width="200" height="800" fill="#888"/></svg>' }));
  providers.setProvidersForTests({ generator: createClaudeSvgGenerator(() => stubText) });
  const masksBefore = maskCalls;
  try {
    const run = await runAgent(pid, { agentId: 'image', optionId: optionA.id, input: { request: 'vẽ cờ lê' } });
    assert.equal(run.status, 'done', run.errorMessage ?? '');
    const op = run.proposal?.patch?.[0];
    assert.ok(op && op.op === 'addLayer' && op.layer.kind === 'image');
    assert.equal(op.layer.name, 'AI illustration · Big wrench');
    assert.equal(op.layer.provenance.note, 'AI illustration');
    assert.equal(maskCalls, masksBefore, 'an illustration is not sent to the cut-out model');
    const file = await app.inject({ method: 'GET', url: `/api/files/${op.layer.fileId}` });
    const { data, info } = await sharp(file.rawPayload).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(data[(500 * info.width + 10) * 4 + 3], 0, 'transparent around the drawing');
    assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'discarded' })).status, 200);
  } finally {
    providers.setProvidersForTests({ generator: { kind: 'photo', generate: async ({ width, height }) => sharp({ create: { width, height, channels: 3, background: '#E07A2E' } }).png().toBuffer() } });
  }
});

test('the Image agent turns real with the Claude agents, without being listed', async () => {
  const { effectiveRealAgents } = await import('../modules/agents/registry.js');
  assert.ok(effectiveRealAgents({ realAgents: ['brief', 'text'], hasLocalCutout: false }).includes('image'));
  assert.ok(!effectiveRealAgents({ realAgents: [], hasLocalCutout: false }).includes('image'), 'no Claude agent: simulated');
  assert.ok(!effectiveRealAgents({ realAgents: ['cutout'], hasLocalCutout: false }).includes('image'), 'cut-outs alone do not make it real');
  assert.ok(effectiveRealAgents({ realAgents: [], hasLocalCutout: true }).includes('cutout'));
});

test('chat: asking to draw something goes to the Image agent', async () => {
  const router = await import('../modules/agents/chat-router.js');
  assert.equal(await router.keywordRouter('vẽ thêm một con chó'), 'image');
  assert.equal(await router.keywordRouter('chữ to hơn'), 'text');
});

test('chat: asking for something one of the user\'s photos shows places that photo instead of drawing it', async () => {
  const router = await import('../modules/agents/chat-router.js');
  const context = { unusedPhotos: [{ fileName: 'card-terminal.png', layerKind: 'graphic' }] };
  assert.equal(await router.keywordRouter('vẽ thêm máy quẹt thẻ terminal báo lỗi', context), 'layout', 'the photo is named, so it is placed');
  assert.equal(await router.keywordRouter('vẽ thêm một con chó', context), 'image', 'nothing like it among the photos');

  const graphic = await call<{ id: string; fileId: string; width: number }>('POST', `/projects/${pid}/source-images?layerKind=graphic&fileName=card-terminal.png`, undefined, { type: 'image/jpeg', data: await images.truckPhoto('#222222') });
  assert.equal(graphic.status, 201, JSON.stringify(graphic.json.error));
  // The model router picks the Image agent; the request names the unused photo, so it is placed instead.
  answers.set('chat.route', (request) => {
    assert.match(request.prompt, /"card-terminal\.png" \(graphic\)/, 'the router is told about the unused photo');
    return { agentId: 'image' };
  });
  answers.set('layout', (request) => {
    assert.match(request.prompt, new RegExp(`photoId ${graphic.json.data.id}: graphic`));
    return { label: 'Add card terminal', note: 'Đặt ảnh máy quẹt thẻ của bạn.', moves: [], addPhotos: [{ photoId: graphic.json.data.id, x: 60, y: 330, width: 300 }, { photoId: 'not-a-photo', x: 0, y: 0, width: 100 }], fades: [], groups: [], clips: [] };
  });
  const started = await call<AgentRun>('POST', `/projects/${pid}/chat`, { optionId: optionA.id, message: 'Thêm máy quẹt thẻ terminal ở góc trái' });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  assert.equal(started.json.data.agentId, 'layout');
  await waitIdle(pid);
  const run = (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  const ops = run.proposal?.patch ?? [];
  assert.equal(ops.length, 1, 'only the real photo is added');
  const op = ops[0];
  assert.ok(op?.op === 'addLayer' && op.layer.kind === 'image');
  assert.equal(op.layer.name, 'Graphic · card-terminal');
  assert.equal(Math.round(op.layer.transform.scaleX * 1000) / 1000, Math.round((300 / graphic.json.data.width) * 1000) / 1000, 'as wide as the agent asked');
  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'kept' })).status, 200);
  const kept = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  const layer = kept.document.layers.find((l) => l.id === op.layer.id);
  assert.equal(layer?.provenance.origin, 'user_photo', 'the user\'s photo stays the user\'s photo');
  assert.equal(layer?.provenance.sourceImageId, graphic.json.data.id);
  assert.equal(layer?.provenance.agentId, 'layout', 'placed by the layout agent');
  assert.ok(layer?.provenance.approvedByUserId);
  const now = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  assert.equal((await call('POST', `/design-options/${optionA.id}/patches`, { baseVersion: now.documentVersion, patch: [{ op: 'removeLayer', layerId: op.layer.id }], summary: 'Removed the graphic' })).status, 200);
});

test('retouch: a face size the user names is followed, and a run that changes nothing says why', async () => {
  const option = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  const person = option.document.layers.find((l) => l.kind === 'image' && l.name.startsWith('Character'));
  assert.ok(person && person.kind === 'image');
  const source = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data.sourceImages.find((s) => s.fileId === person.fileId);
  assert.ok(source);
  // The face is a fifth of the photo's height.
  answers.set('retouch', (request) => {
    assert.match(request.prompt, /45% chiều cao/);
    return { hasFace: true, face: { left: 0.3, top: 0.1, width: 0.3, height: 0.2 }, askedFaceShare: 0.45, note: 'Mặt ngạc nhiên.' };
  });
  const run = await runAgent(pid, { agentId: 'retouch', optionId: optionA.id, input: { request: 'Mặt to hơn, chiếm khoảng 45% chiều cao khung' } });
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  const op = run.proposal?.patch?.[0];
  assert.ok(op?.op === 'updateLayer' && op.changes.transform);
  const faceHeight = 0.2 * source.height * Math.abs(op.changes.transform.scaleY);
  assert.ok(Math.abs(faceHeight - 0.45 * 720) < 4, `the face is 45% of the frame (${Math.round(faceHeight)} of 720)`);
  assert.match(run.proposal?.note ?? '', /45% chiều cao khung/);
  assert.equal((await call('POST', `/agent-runs/${run.id}/decision`, { decision: 'discarded' })).status, 200);

  // Already that size: no change, and the note says so.
  const already = (0.45 * 720) / (0.2 * source.height * Math.abs(person.transform.scaleY));
  answers.set('retouch', () => ({ hasFace: true, face: { left: 0.3, top: 0.1, width: 0.3, height: 0.2 * already }, askedFaceShare: 0.45, note: '' }));
  const same = await runAgent(pid, { agentId: 'retouch', optionId: optionA.id, input: { request: 'mặt 45% chiều cao' } });
  assert.equal(same.status, 'done');
  assert.equal(same.proposal?.patch, null);
  assert.match(same.proposal?.note ?? '', /đúng cỡ bạn yêu cầu/);
  assert.match(same.resultNote ?? '', /đúng cỡ bạn yêu cầu/, 'the reason is the run\'s result too');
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
    return { label: 'New words', note: 'Chữ mới.', edits: [{ layerId: text.id, text: 'Chữ mới', fontSize: null, fill: null, strokeColor: null, strokeWidth: null, italic: null, x: null, y: null, highlights: null, gradient: null, font: null, textStyle: null, extrude: null }] };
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

test('create team goes on without new scores when research fails', async () => {
  answers.set('research.score', () => {
    throw new Error('model down');
  });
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
  assert.equal(after.options.length, before.options.length + 3, 'a new round of options was still made');
  assert.deepEqual(after.benchmarks.map((b) => b.id), before.benchmarks.map((b) => b.id), 'old benchmarks kept');
});

test('cutout: a photo with no subject keeps its simulated mask and the run still finishes', async () => {
  const before = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const target = before.sourceImages.find((i) => i.layerKind !== 'background');
  assert.ok(target);
  await sqlClient.unsafe(`UPDATE source_images SET cutout_method = 'simulated' WHERE id = '${target.id}'`);
  findsNoSubject = true;
  try {
    const run = await runAgent(pid, { agentId: 'cutout' });
    assert.equal(run.status, 'done', run.errorMessage ?? '');
  } finally {
    findsNoSubject = false;
  }
  const after = (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  const same = after.sourceImages.find((i) => i.id === target.id);
  assert.equal(same?.cutoutMethod, 'simulated', 'never labelled as a model cut-out');
  assert.equal(same?.maskFileId, target.maskFileId);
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

test('fix team: each weak criterion goes to the agent that can fix it, with what the critic said', async () => {
  const weak = new Set(['focal_point', 'contrast', 'face_emotion']);
  answers.set('critic.score', () => ({
    criteria: shared.RUBRIC_V1.map((c) => ({ id: c.id, score: weak.has(c.id) ? 1 : c.max, reason: `Nhận xét ${c.id}` })),
  }));
  const scored = await call<AgentRun>('POST', `/design-options/${optionA.id}/evaluations`);
  assert.ok(scored.status < 300, JSON.stringify(scored.json.error));
  await waitIdle(pid);

  const option = (await call<DesignOption>('GET', `/design-options/${optionA.id}`)).json.data;
  const text = option.document.layers.find((l): l is TextLayer => l.kind === 'text');
  assert.ok(text);
  answers.set('layout', () => ({ label: 'Text off the face', note: 'Đưa chữ ra khỏi mặt.', moves: [{ layerId: text.id, x: 40, y: 40, scaleFactor: 1 }], addPhotos: [], fades: [], groups: [], clips: [] }));
  answers.set('retouch', () => ({ hasFace: false, face: { left: 0, top: 0, width: 0.1, height: 0.1 }, askedFaceShare: null, note: '' }));
  answers.set('color.fix', () => ({ label: 'Subject pops', note: 'Nền tối hơn.', adjustment: { appliesTo: 'background', brightness: -20, contrast: 0, saturation: 0, hue: 0, exposure: null, vibrance: null, temperature: null, shadows: null, highlights: null, vignette: null, sharpen: null, curves: null }, textColors: [], backgroundBlur: null, blends: [] }));
  answers.delete('text.fix');
  requests.length = 0;

  const started = await call<import('@thumbdesk/shared').TeamRun>('POST', `/projects/${pid}/team-runs`, { team: 'fix', optionId: optionA.id });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(pid);
  const team = (await call<import('@thumbdesk/shared').TeamRun>('GET', `/team-runs/${started.json.data.id}`)).json.data;
  assert.equal(team.status, 'done', team.errorMessage ?? '');
  const agents = [];
  for (const id of team.runIds) agents.push((await call<AgentRun>('GET', `/agent-runs/${id}`)).json.data.agentId);
  assert.deepEqual(agents, ['layout', 'retouch', 'color'], 'text had nothing weak, so it did not run');
  const layout = requests.find((r) => r.purpose === 'layout');
  assert.ok(layout?.prompt.includes('Nhận xét focal_point'), 'the layout agent reads the critic on its criterion');
  assert.ok(!layout?.prompt.includes('Nhận xét contrast'), 'and not the criteria of other agents');
  assert.ok(requests.find((r) => r.purpose === 'color.fix')?.prompt.includes('Nhận xét contrast'));
  assert.ok(team.proposal?.patch && team.proposal.patch.length >= 2, 'one proposal carries the changes of all agents');
  assert.equal((await call('POST', `/team-runs/${team.id}/decision`, { decision: 'discarded' })).status, 200);
});

test('flexible criteria: a topic drops, adds and writes its own criteria; the critic scores that list and weak ones go to their fix agent', async () => {
  const now = (await call<Standard>('GET', `/standards/${standard.id}`)).json.data;
  const base = now.criteria.filter((c) => c.id !== 'face_emotion' && c.id !== 'different').map((c) => ({ id: c.id, max: c.max, guidance: c.guidance, high: c.high, low: c.low }));
  const freed = 100 - base.reduce((sum, c) => sum + c.max, 0);
  const own = { id: 'custom_rust_detail', label: 'Rust and patina read as real', max: freed - 10, guidance: 'Lớp gỉ và bụi phải thấy rõ.', high: 'Thấy rõ gỉ ở cỡ nhỏ.', low: 'Xe trông như mới.', fixAgent: 'color' };
  const flexible = [...base, { id: 'object_clear', max: 10, guidance: 'Chiếc xe được nhận ra ngay.', high: '', low: '' }, own];
  const post = (criteria: unknown) => call<Standard>('POST', `/standards/${standard.id}/versions`, { criteria });

  // What cannot be saved.
  assert.equal((await post(flexible.slice(0, 2).map((c, i) => ({ ...c, max: i === 0 ? 60 : 40 })))).status, 400, 'fewer than 3 criteria');
  assert.equal((await post(flexible.map((c) => (c.id === own.id ? { ...c, label: undefined } : c)))).status, 400, 'a custom criterion needs a name');
  assert.equal((await post(flexible.map((c) => (c.id === own.id ? { ...c, id: 'made_up_id' } : c)))).status, 400, 'an id that is neither ready-made nor custom');
  assert.equal((await post(flexible.map((c) => (c.id === own.id ? { ...c, label: 'technical' } : c)))).status, 400, 'two criteria with one name');
  assert.equal((await post(flexible.map((c) => (c.id === own.id ? { ...c, max: 0 } : c.id === 'object_clear' ? { ...c, max: freed } : c)))).status, 400, 'a criterion with no points');
  assert.equal((await post([...flexible, flexible[0]])).status, 400, 'a criterion twice');

  const saved = await post(flexible);
  assert.equal(saved.status, 201, JSON.stringify(saved.json.error));
  standard = saved.json.data;
  assert.deepEqual(standard.criteria.map((c) => c.id), flexible.map((c) => c.id), "the topic's own list, in its order");
  const added = standard.criteria.find((c) => c.id === 'object_clear');
  assert.equal(added?.label, 'Product or object is clear', 'a ready-made criterion brings its name');
  assert.equal(added?.fixAgent, 'layout', 'and its fix agent');
  assert.equal(standard.criteria.find((c) => c.id === own.id)?.label, own.label);
  assert.equal(standard.criteria.find((c) => c.id === own.id)?.fixAgent, 'color');
  assert.equal(standard.criteria.reduce((sum, c) => sum + c.max, 0), 100);

  // The critic is asked for exactly this list and the evaluation holds it.
  const ownScore: Answer = (request) => {
    assert.ok(request.prompt.includes(`- ${own.id} (max ${own.max}): ${own.label}.`), 'the critic reads the custom criterion');
    assert.ok(!request.prompt.includes('- face_emotion'), 'and not the criterion the topic dropped');
    return { criteria: standard.criteria.map((c) => ({ id: c.id, score: c.id === own.id || c.id === 'object_clear' ? 1 : c.max, reason: `Nhận xét ${c.id}` })) };
  };
  answers.set('critic.score', ownScore);
  const scored = await runAgent(pid, { agentId: 'critic', optionId: optionA.id, input: { mode: 'score' } });
  assert.equal(scored.status, 'done', scored.errorMessage ?? '');
  const latest = (await call<{ evaluation: import('@thumbdesk/shared').Evaluation }>('GET', `/design-options/${optionA.id}/evaluations/latest`)).json.data.evaluation;
  assert.deepEqual(latest.criteria.map((c) => c.id), standard.criteria.map((c) => c.id));
  assert.equal(latest.criteria.find((c) => c.id === own.id)?.label, own.label);
  assert.equal(latest.total, 100 - (own.max - 1) - 9);
  assert.equal(latest.standardVersionId, standard.versionId);

  // A score that leaves the custom criterion out is not accepted.
  answers.set('critic.score', () => ({ criteria: standard.criteria.filter((c) => c.id !== own.id).map((c) => ({ id: c.id, score: 1, reason: 'x' })) }));
  await touchDesign(optionA.id);
  const failed = await runAgent(pid, { agentId: 'critic', optionId: optionA.id, input: { mode: 'score' } });
  assert.equal(failed.status, 'failed');
  assert.match(failed.errorMessage ?? '', /thiếu tiêu chí/);
  // The changed version gets its own score again before the fix team.
  answers.set('critic.score', ownScore);
  assert.equal((await runAgent(pid, { agentId: 'critic', optionId: optionA.id, input: { mode: 'score' } })).status, 'done');

  // Fix team: the custom criterion goes to color, the added ready-made one to layout.
  answers.set('layout', () => ({ label: 'Car bigger', note: 'Xe to hơn.', moves: [], addPhotos: [], fades: [], groups: [], clips: [] }));
  answers.set('color.fix', () => ({ label: 'Rust pops', note: 'Gỉ rõ hơn.', adjustment: { appliesTo: 'background', brightness: 0, contrast: 15, saturation: 10, hue: 0, exposure: null, vibrance: null, temperature: null, shadows: null, highlights: null, vignette: null, sharpen: null, curves: null }, textColors: [], backgroundBlur: null, blends: [] }));
  requests.length = 0;
  const started = await call<import('@thumbdesk/shared').TeamRun>('POST', `/projects/${pid}/team-runs`, { team: 'fix', optionId: optionA.id });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(pid);
  const team = (await call<import('@thumbdesk/shared').TeamRun>('GET', `/team-runs/${started.json.data.id}`)).json.data;
  const agents = [];
  for (const id of team.runIds) agents.push((await call<AgentRun>('GET', `/agent-runs/${id}`)).json.data.agentId);
  assert.deepEqual(agents, ['layout', 'color']);
  assert.ok(requests.find((r) => r.purpose === 'color.fix')?.prompt.includes(`Nhận xét ${own.id}`), 'the color agent reads the critic on the custom criterion');
  assert.ok(requests.find((r) => r.purpose === 'layout')?.prompt.includes('Nhận xét object_clear'));
});
