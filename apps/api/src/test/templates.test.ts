/**
 * Design templates of a topic standard: starting one from a starter or from a design,
 * changing and removing it, a project choosing one, and the idea agent building options on
 * it (or picking one per option). Stub providers: no network, no keys.
 * Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentState, DesignEvent, ImageLayer, Project, ProjectBundle, ShapeLayer, Standard, StandardSummary, StandardTemplate, TextLayer } from '@thumbdesk/shared';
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
        // When the agent is asked to pick, it gives A the first template listed, B none, C one that does not exist.
        const listed = /- templateId (\S+):/.exec(request.prompt)?.[1];
        const picks = request.prompt.includes('Give each option a "templateId"') ? [listed ?? null, null, 'not-a-template'] : null;
        const plan = (label: string, text: string, i: number) => ({
          label, text, fill: '#FFD23F', strokeColor: '#101010', textCorner: 'top-left', italic: false, secondCharacterId: null, graphicId: null, arrow: false,
          backgroundId: idOf('background'), characterId: idOf('character'), propId: idOf('prop'), why: 'Ngắn.',
          ...(picks ? { templateId: picks[i] } : {}),
        });
        return request.schema.parse({ options: [plan('A', 'Nổ máy', 0), plan('B', 'Còn chạy', 1), plan('C', 'Ai ngờ', 2)], recommended: 'A' });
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
const standardOf = async (id: string) => (await call<Standard>('GET', `/standards/${id}`)).json.data;


let topic: Standard;
let bigFace: StandardTemplate;
let band: StandardTemplate;

/** A project on the topic with a background, a character and a prop photo. */
async function projectWithPhotos(fileName: string): Promise<Project> {
  const project = await newProject(fileName);
  await call('PATCH', `/projects/${project.id}`, { description: 'Người thợ ngạc nhiên khi xe nổ máy', videoTitle: 'Xe nằm kho 20 năm nổ máy lại', standardId: topic.id });
  const upload = async (layerKind: string, data: Buffer) =>
    assert.equal((await call('POST', `/projects/${project.id}/source-images?layerKind=${layerKind}&fileName=${layerKind}.png`, undefined, { type: 'image/png', data })).status, 201);
  await upload('background', await sharp(await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })).png().toBuffer());
  await upload('character', await sharp(await images.mechanicPhoto('#2E6FBF')).png().toBuffer());
  await upload('prop', await sharp(await images.truckPhoto('#C8102E')).png().toBuffer());
  return project;
}

async function createOptions(projectId: string): Promise<ProjectBundle> {
  requests.length = 0;
  const run = await call('POST', `/projects/${projectId}/agent-runs`, { agentId: 'idea' });
  assert.equal(run.status, 202, JSON.stringify(run.json.error));
  await waitIdle(projectId);
  return bundleOf(projectId);
}

const layersOf = (bundle: ProjectBundle, label: string) => bundle.options.filter((o) => o.label === label).at(-1)?.document.layers ?? [];
const textOf = (bundle: ProjectBundle, label: string) => layersOf(bundle, label).find((l): l is TextLayer => l.kind === 'text');
const photoOf = (bundle: ProjectBundle, label: string, kind: string) => {
  const source = bundle.sourceImages.find((s) => s.layerKind === kind);
  return { source, layer: layersOf(bundle, label).find((l): l is ImageLayer => l.kind === 'image' && l.fileId === source?.fileId) };
};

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

test('a topic gets templates from starters, and they are changed, mirrored and removed', async () => {
  topic = (await call<Standard>('POST', '/standards', { name: 'Car restoration' })).json.data;
  assert.deepEqual(topic.templates, [], 'a new topic has no template: options use the default layout');

  const added = await call<StandardTemplate>('POST', `/standards/${topic.id}/templates`, { from: 'starter', starter: 'big_face' });
  assert.equal(added.status, 201, JSON.stringify(added.json.error));
  bigFace = added.json.data;
  assert.equal(bigFace.name, shared.TEMPLATE_STARTERS.big_face.name);
  assert.deepEqual(bigFace.layout, shared.TEMPLATE_STARTERS.big_face.layout);
  band = (await call<StandardTemplate>('POST', `/standards/${topic.id}/templates`, { from: 'starter', starter: 'text_band' })).json.data;

  assert.equal((await call('POST', `/standards/${topic.id}/templates`, { from: 'starter', starter: 'no_such' })).status, 400);
  assert.equal((await call('POST', `/standards/${shared.uuidv7()}/templates`, { from: 'starter', starter: 'classic' })).status, 404);

  const renamed = await call<StandardTemplate>('PATCH', `/standard-templates/${bigFace.id}`, { name: ' Mặt lớn bên phải ', note: 'Dùng khi nét mặt là điều đáng xem' });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.json.error));
  assert.equal(renamed.json.data.name, 'Mặt lớn bên phải');
  assert.deepEqual(renamed.json.data.layout, bigFace.layout, 'a rename leaves the layout alone');
  assert.equal((await call('PATCH', `/standard-templates/${bigFace.id}`, { name: '   ' })).status, 400);
  assert.equal((await call('PATCH', `/standard-templates/${bigFace.id}`, { layout: { ...bigFace.layout, text: { ...bigFace.layout.text, fontSize: 900 } } })).status, 400);

  // Mirroring swaps left and right; twice gives the layout back.
  const mirrored = shared.mirrorLayout(bigFace.layout);
  assert.equal(mirrored.character?.x, 1280 - 620 - 660);
  assert.deepEqual(shared.mirrorLayout(mirrored), bigFace.layout);
  const flipped = await call<StandardTemplate>('PATCH', `/standard-templates/${bigFace.id}`, { layout: mirrored });
  assert.deepEqual(flipped.json.data.layout, mirrored);
  bigFace = (await call<StandardTemplate>('PATCH', `/standard-templates/${bigFace.id}`, { layout: shared.mirrorLayout(mirrored) })).json.data;

  const loaded = await standardOf(topic.id);
  assert.deepEqual(loaded.templates.map((t) => t.name), ['Mặt lớn bên phải', shared.TEMPLATE_STARTERS.text_band.name]);
  assert.equal(loaded.version, 1, 'templates do not make a new version of the standard: scores stay valid');
  assert.equal((await call<StandardSummary[]>('GET', '/standards')).json.data.find((s) => s.id === topic.id)?.templateCount, 2);

  const extra = (await call<StandardTemplate>('POST', `/standards/${topic.id}/templates`, { from: 'starter', starter: 'split' })).json.data;
  assert.equal((await call('DELETE', `/standard-templates/${extra.id}`)).status, 204);
  assert.equal((await standardOf(topic.id)).templates.length, 2);
  assert.equal((await call('DELETE', `/standard-templates/${shared.uuidv7()}`)).status, 404);
});

test('a topic holds at most 12 templates', async () => {
  const full = (await call<Standard>('POST', '/standards', { name: 'Full topic' })).json.data;
  for (let i = 0; i < shared.MAX_TEMPLATES_PER_STANDARD; i += 1) {
    assert.equal((await call('POST', `/standards/${full.id}/templates`, { from: 'starter', starter: 'classic' })).status, 201);
  }
  const over = await call('POST', `/standards/${full.id}/templates`, { from: 'starter', starter: 'classic' });
  assert.equal(over.status, 409);
  assert.equal(over.json.error?.code, 'ZONE_FULL');
});

test('a project chooses a template of its topic, and the history says so', async () => {
  const project = await projectWithPhotos('Chooses');
  assert.equal((await bundleOf(project.id)).project.templateId, null, 'nothing chosen: the idea agent picks');

  const chosen = await call<Project>('PATCH', `/projects/${project.id}`, { templateId: band.id });
  assert.equal(chosen.status, 200, JSON.stringify(chosen.json.error));
  assert.equal(chosen.json.data.templateId, band.id);
  assert.match((await eventsOf(project.id)).find((e) => e.action === 'template_chosen')?.summary ?? '', /Chose design template "Text on a bottom band" for new options/);

  // A template of another topic, or one that does not exist, is refused.
  const other = (await call<Standard>('POST', '/standards', { name: 'Cooking' })).json.data;
  const foreign = (await call<StandardTemplate>('POST', `/standards/${other.id}/templates`, { from: 'starter', starter: 'classic' })).json.data;
  assert.equal((await call('PATCH', `/projects/${project.id}`, { templateId: foreign.id })).status, 404);
  assert.equal((await call('PATCH', `/projects/${project.id}`, { templateId: shared.uuidv7() })).status, 404);

  // Another topic has other templates, so the choice is cleared with the topic.
  const moved = await call<Project>('PATCH', `/projects/${project.id}`, { standardId: other.id });
  assert.equal(moved.json.data.templateId, null);
  const both = await call<Project>('PATCH', `/projects/${project.id}`, { standardId: topic.id, templateId: band.id });
  assert.equal(both.json.data.templateId, band.id, 'a topic and one of its templates can be set together');
  const open = await call<Project>('PATCH', `/projects/${project.id}`, { templateId: null });
  assert.equal(open.json.data.templateId, null);
  assert.equal((await eventsOf(project.id)).filter((e) => e.action === 'template_chosen').at(-1)?.summary, 'Left the design template to the idea agent');
});

test('the idea agent builds all three options on the chosen template', async () => {
  const project = await projectWithPhotos('On the band');
  await call('PATCH', `/projects/${project.id}`, { templateId: band.id });
  const bundle = await createOptions(project.id);

  const idea = requests.find((r) => r.purpose === 'idea.create');
  assert.ok(idea?.prompt.includes('"Text on a bottom band"'), 'the agent is told which template the user chose');
  assert.ok(!idea?.prompt.includes('Give each option a "templateId"'), 'and is not asked to pick one');

  const slot = band.layout.character;
  assert.ok(slot && band.layout.band);
  for (const label of ['A', 'B', 'C']) {
    const text = textOf(bundle, label);
    assert.equal(text?.transform.y, band.layout.text.y, `${label}: the text sits on the band`);
    assert.ok((text?.fontSize ?? 999) <= band.layout.text.fontSize);
    const strip = layersOf(bundle, label).find((l): l is ShapeLayer => l.kind === 'shape');
    assert.equal(strip?.fill, '#000000');
    assert.equal(strip?.opacity, 0.78);
    assert.deepEqual(strip?.provenance, { origin: 'agent', agentId: 'idea', note: 'From the topic template' }, 'the band is the agent\'s layer, never the user\'s');
    const { source, layer } = photoOf(bundle, label, 'character');
    assert.ok(source && layer, `${label}: the character photo is placed`);
    const width = source.width * layer.transform.scaleX;
    const height = source.height * layer.transform.scaleY;
    assert.ok(width <= slot.width + 1 && height <= slot.height + 1, 'the photo fits its slot');
    assert.ok(layer.transform.x >= slot.x - 1 && Math.abs(layer.transform.y + height - (slot.y + slot.height)) <= 1, 'and stands on the slot\'s bottom edge');
    assert.equal(photoOf(bundle, label, 'prop').layer, undefined, 'the template has no prop slot, so no prop is placed');
    // Text is drawn above the band, the band above the photos.
    const order = layersOf(bundle, label).map((l) => l.kind);
    assert.ok(order.indexOf('text') < order.indexOf('shape') && order.indexOf('shape') < order.lastIndexOf('image'));
  }
  const proposed = (await eventsOf(project.id)).filter((e) => e.action === 'options_created');
  assert.ok(proposed.every((e) => e.summary.endsWith('on design template "Text on a bottom band"')), JSON.stringify(proposed.map((e) => e.summary)));
});

test('a template with its own text style overrides the plan', async () => {
  const styled = (await call<StandardTemplate>('POST', `/standards/${topic.id}/templates`, { from: 'starter', starter: 'object_hero' })).json.data;
  await call('PATCH', `/standard-templates/${styled.id}`, { layout: { ...styled.layout, textStyle: { fontFamily: 'Inter', fill: '#00E5FF', strokeColor: '#001018' } } });
  const project = await projectWithPhotos('Styled');
  await call('PATCH', `/projects/${project.id}`, { templateId: styled.id });
  const bundle = await createOptions(project.id);
  const text = textOf(bundle, 'A');
  assert.equal(text?.fontFamily, 'Inter');
  assert.equal(text?.fill, '#00E5FF');
  assert.equal(text?.strokeColor, '#001018');
  assert.equal(photoOf(bundle, 'A', 'character').layer, undefined, 'no character slot');
  assert.ok(photoOf(bundle, 'A', 'prop').layer);
  await call('DELETE', `/standard-templates/${styled.id}`);
});

test('left open, the idea agent picks a template per option', async () => {
  const project = await projectWithPhotos('AI picks');
  const bundle = await createOptions(project.id);
  const idea = requests.find((r) => r.purpose === 'idea.create');
  assert.ok(idea?.prompt.includes('Give each option a "templateId"'));
  assert.ok(idea?.prompt.includes(`- templateId ${bigFace.id}: "Mặt lớn bên phải"`));
  assert.ok(idea?.prompt.includes('When to use: Dùng khi nét mặt là điều đáng xem'), 'the user\'s note helps the agent choose');

  // A took the first template, B none, C an id that is not a template of the topic.
  assert.equal(textOf(bundle, 'A')?.transform.y, bigFace.layout.text.y);
  assert.equal(textOf(bundle, 'B')?.transform.y, shared.CLASSIC_LAYOUT.text.y, 'null means the default layout');
  assert.equal(textOf(bundle, 'C')?.transform.y, shared.CLASSIC_LAYOUT.text.y, 'an unknown id means the default layout too');
  const summaries = (await eventsOf(project.id)).filter((e) => e.action === 'options_created').map((e) => e.summary);
  assert.ok(summaries.some((s) => s.includes('option A') && s.endsWith('on design template "Mặt lớn bên phải"')), JSON.stringify(summaries));
  assert.ok(summaries.some((s) => s.includes('option B') && !s.includes('design template')));

  // A project that chose a template that was later removed goes back to the agent's pick.
  await call('PATCH', `/projects/${project.id}`, { templateId: band.id });
  const first = bundle.options.find((o) => o.label === 'A');
  assert.ok(first);
  assert.equal((await call('DELETE', `/standard-templates/${band.id}`)).status, 204);
  const again = await createOptions(project.id);
  assert.ok(requests.find((r) => r.purpose === 'idea.create')?.prompt.includes('Give each option a "templateId"'));
  assert.ok(again.options.length > bundle.options.length, 'a second round was added');
  assert.deepEqual(again.options.find((o) => o.id === first.id)?.document, first.document, 'designs already built are not changed');
});

test('a design is saved as a template: positions and text style, no photo and no wording', async () => {
  const project = await projectWithPhotos('Becomes a template');
  const bundle = await createOptions(project.id);
  const option = bundle.options.find((o) => o.label === 'A');
  assert.ok(option);
  const saved = await call<StandardTemplate>('POST', `/standards/${topic.id}/templates`, { from: 'design', optionId: option.id, name: 'Kiểu của kênh' });
  assert.equal(saved.status, 201, JSON.stringify(saved.json.error));
  const layout = saved.json.data.layout;
  const text = textOf(bundle, 'A');
  assert.equal(layout.text.y, text?.transform.y);
  assert.deepEqual(layout.textStyle, { fontFamily: text?.fontFamily, fill: text?.fill.toUpperCase(), strokeColor: text?.strokeColor?.toUpperCase() });
  const { source, layer } = photoOf(bundle, 'A', 'character');
  assert.ok(source && layer && layout.character);
  assert.equal(layout.character.x, Math.round(layer.transform.x));
  assert.equal(layout.character.width, Math.round(source.width * layer.transform.scaleX));
  assert.ok(!JSON.stringify(saved.json.data).includes(source.fileId), 'no photo goes into the template');
  assert.ok(!JSON.stringify(saved.json.data).includes(text?.text ?? 'x'.repeat(40)), 'nor the wording');

  assert.equal((await call('POST', `/standards/${topic.id}/templates`, { from: 'design', optionId: shared.uuidv7(), name: 'x' })).status, 404);
  assert.equal((await call('POST', `/standards/${topic.id}/templates`, { from: 'design', optionId: option.id, name: '' })).status, 400);

  // The next project built on it puts the character where this design had it.
  const next = await projectWithPhotos('Uses the saved one');
  await call('PATCH', `/projects/${next.id}`, { templateId: saved.json.data.id });
  const built = await createOptions(next.id);
  const placed = photoOf(built, 'B', 'character');
  assert.ok(placed.source && placed.layer);
  assert.ok(Math.abs(placed.layer.transform.x - layout.character.x) <= 2);
  assert.equal(textOf(built, 'B')?.fill, layout.textStyle?.fill);
});
