/**
 * "Create with AI" more than once, with stub providers in place of the models: every run
 * adds a round of options with the next labels, earlier options and their history stay
 * exactly as they were, the screens get the newest options plus the one in use, and an
 * option the idea agent plans without a character gets no character layer.
 * Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { AgentRun, AgentState, DesignEvent, DesignOption, ProjectBundle, TextLayer } from '@thumbdesk/shared';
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

const ideaRequests: Array<TextRequest<unknown>> = [];
/** Words of round n, in plan order A, B, C. */
const wordsOf = (round: number) => [`Vòng ${round} một`, `Vòng ${round} hai`, `Vòng ${round} ba`];

providers.setProvidersForTests({
  text: {
    async generate<T>(request: TextRequest<T>): Promise<T> {
      if (request.purpose === 'brief') {
        return request.schema.parse({ emotion: 'surprised', maxWords: 3, mainColor: 'red', mustHave: [], summary: 'ngạc nhiên · tối đa 3 từ' });
      }
      if (request.purpose === 'idea.create') {
        ideaRequests.push(request as TextRequest<unknown>);
        const idOf = (kind: string) => new RegExp(`- id (\\S+): ${kind}`).exec(request.prompt)?.[1] ?? null;
        const words = wordsOf(ideaRequests.length);
        const plan = (label: string, text: string, characterId: string | null) => ({
          label, text, fill: '#FFD400', strokeColor: '#000000', textCorner: 'top-left', italic: false, secondCharacterId: null, graphicId: null, arrow: false, backgroundId: idOf('background'), characterId, propId: null, why: 'Chữ ngắn, dễ đọc.',
        });
        // A names its character, B names a photo that does not exist, C wants no character.
        return request.schema.parse({ options: [plan('A', words[0] ?? '', idOf('character')), plan('B', words[1] ?? '', 'not-a-real-id'), plan('C', words[2] ?? '', null)], recommended: 'B' });
      }
      throw new Error(`no stub answer for ${request.purpose}`);
    },
  },
  image: {
    async subjectMask(image) {
      const { width = 1, height = 1 } = await sharp(image).metadata();
      return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#fff"/></svg>`)).greyscale().png().toBuffer();
    },
  },
});

let app: FastifyInstance;
let pid = '';
type Json<T> = { data: T; error?: { code: string; message: string } };

async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<{ status: number; json: Json<T> }> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(raw ? { payload: raw.data, headers: { 'content-type': raw.type } } : body !== undefined ? { payload: body as object } : {}),
  });
  return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : {}) as Json<T> };
}

async function waitIdle(): Promise<void> {
  for (let i = 0; i < 500; i += 1) {
    const { json } = await call<AgentState>('GET', `/projects/${pid}/agent-state`);
    if (!json.data.runningAgentId && json.data.activeTeamRun?.status !== 'running') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('agents did not finish');
}

async function runIdea(): Promise<AgentRun> {
  const started = await call<AgentRun>('POST', `/projects/${pid}/agent-runs`, { agentId: 'idea' });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle();
  return (await call<AgentRun>('GET', `/agent-runs/${started.json.data.id}`)).json.data;
}

const bundleOf = async () => (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
const eventsOf = async () => (await call<DesignEvent[]>('GET', `/projects/${pid}/events`)).json.data;
const labelsOf = (bundle: ProjectBundle) => bundle.options.map((o) => o.label).join('');
const textOf = (option: DesignOption | undefined) => option?.document.layers.find((l): l is TextLayer => l.kind === 'text')?.text;
const hasCharacter = (option: DesignOption | undefined, bundle: ProjectBundle) =>
  Boolean(option?.document.layers.some((l) => l.kind === 'image' && bundle.sourceImages.some((s) => s.layerKind === 'character' && s.fileId === l.fileId)));

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, organization_id, updated_by, name, youtube_channel_id, style_notes) VALUES ('${shared.uuidv7()}', '01930000-0000-7000-8000-000000000001', 'system', 'Garage Zero', NULL, '')`);
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });

  pid = (await call<{ id: string }>('POST', '/projects', { fileName: 'Options again' })).json.data.id;
  await call('PATCH', `/projects/${pid}`, { description: 'Người thợ ngạc nhiên khi xe nổ máy. Chữ tối đa 3 từ.', videoTitle: 'Xe nằm kho 20 năm nổ máy lại' });
  for (const [kind, name, data] of [
    ['character', 'IMG_1.jpg', await images.mechanicPhoto('#2F4A6B')],
    ['background', 'IMG_2.jpg', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
  ] as const) {
    assert.equal((await call('POST', `/projects/${pid}/source-images?layerKind=${kind}&fileName=${name}`, undefined, { type: 'image/jpeg', data })).status, 201);
  }
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('an option planned without a character gets no character layer', async () => {
  const team = await call('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  assert.equal(team.status, 202, JSON.stringify(team.json.error));
  await waitIdle();
  const bundle = await bundleOf();
  assert.equal(labelsOf(bundle), 'ABC');
  const option = (label: string) => bundle.options.find((o) => o.label === label);
  assert.ok(hasCharacter(option('A'), bundle), 'A named its character photo');
  assert.ok(hasCharacter(option('B'), bundle), 'an id that is not a photo of the project falls back to the first character');
  assert.ok(!hasCharacter(option('C'), bundle), 'characterId null means no character layer');
  assert.ok(bundle.options.every((o) => o.document.layers.some((l) => l.kind === 'image' && l.name.startsWith('Background'))), 'every option has a background');
  assert.equal(bundle.project.selectedOptionId, option('B')?.id, 'the recommended option is selected');
});

test('creating again adds options D, E, F and leaves A, B, C and their history as they were', async () => {
  const before = await bundleOf();
  const optionA = before.options.find((o) => o.label === 'A');
  assert.ok(optionA);
  // The user works on A first, so A is no longer the document the agent made.
  const edited = await call<{ option: DesignOption }>('POST', `/design-options/${optionA.id}/patches`, {
    baseVersion: optionA.documentVersion,
    patch: [{ op: 'updateLayer', layerId: optionA.document.layers[0]?.id, changes: { opacity: 0.9 } }],
    summary: 'Set opacity to 90%',
  });
  assert.equal(edited.status, 200, JSON.stringify(edited.json.error));
  const eventsBefore = await eventsOf();
  const kept = (await bundleOf()).options;

  const team = await call('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  assert.equal(team.status, 202, JSON.stringify(team.json.error));
  await waitIdle();
  const bundle = await bundleOf();
  assert.equal(labelsOf(bundle), 'ABCDEF');
  assert.equal(bundle.olderOptionCount, 0);
  for (const old of kept) {
    assert.deepEqual(bundle.options.find((o) => o.id === old.id), old, `option ${old.label} is exactly as it was`);
  }
  assert.deepEqual([textOf(bundle.options[3]), textOf(bundle.options[4]), textOf(bundle.options[5])], wordsOf(2), 'the new options carry the new plan, in order');
  assert.equal(bundle.project.selectedOptionId, bundle.options.find((o) => o.label === 'E')?.id, 'the recommended new option is selected');
  assert.ok(bundle.options.slice(3).every((o) => o.documentVersion === 1 && o.document.layers.every((l) => l.provenance.origin !== 'user')));

  // The second request tells the model what exists, so the new round differs.
  const second = ideaRequests[1];
  assert.ok(second?.prompt.includes(`"${wordsOf(1)[0]}"`) && second.prompt.includes('clearly different'));

  // History only grew: the old rows are the same rows, and the new round is logged.
  const events = await eventsOf();
  assert.deepEqual(events.slice(0, eventsBefore.length), eventsBefore, 'earlier history rows are untouched');
  const added = events.slice(eventsBefore.length);
  const created = added.filter((e) => e.action === 'options_created');
  assert.deepEqual(created.map((e) => e.summary.slice(0, 17)), ['Proposed option D', 'Proposed option E', 'Proposed option F']);
  assert.ok(created.every((e) => e.actorType === 'agent' && e.agentId === 'idea'));
  assert.ok(added.some((e) => e.summary.includes('3 more options (D, E, F)') && e.summary.includes('earlier options A, B, C are kept')), added.map((e) => e.summary).join(' | '));
  for (const [i, e] of events.entries()) {
    if (i > 0) assert.equal(e.prevHash, events[i - 1]?.hash, 'the hash chain is unbroken');
  }

  // Undo on A still works on A's own history.
  const undone = await call<{ option: DesignOption }>('POST', `/design-options/${optionA.id}/undo`);
  assert.equal(undone.status, 200);
  assert.deepEqual(undone.json.data.option.document, optionA.document);
});

test('the screens get the newest six options plus the one in use; the rest stay stored', async () => {
  const run = await runIdea();
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  let bundle = await bundleOf();
  assert.equal(labelsOf(bundle), 'DEFGHI');
  assert.equal(bundle.olderOptionCount, 3);
  assert.equal(bundle.project.selectedOptionId, bundle.options.find((o) => o.label === 'H')?.id);

  // An older option is still there: it can be read and picked, and then it is listed again.
  const events = await eventsOf();
  const optionAId = events.find((e) => e.summary.startsWith('Proposed option A'))?.optionId;
  assert.ok(optionAId);
  assert.equal((await call<DesignOption>('GET', `/design-options/${optionAId}`)).json.data.label, 'A');
  assert.equal((await call('POST', `/projects/${pid}/select-option`, { optionId: optionAId })).status, 204);
  bundle = await bundleOf();
  assert.equal(labelsOf(bundle), 'ADEFGHI');
  assert.equal(bundle.olderOptionCount, 2);
});

test('a project takes at most 24 options; the next run fails and changes nothing', async () => {
  for (let made = 9; made < shared.OPTION_LABELS.length; made += shared.OPTIONS_PER_ROUND) {
    const run = await runIdea();
    assert.equal(run.status, 'done', run.errorMessage ?? '');
  }
  const full = await bundleOf();
  assert.equal(full.options.length + full.olderOptionCount, 24);
  assert.equal(full.options.at(-1)?.label, 'X');
  const asked = ideaRequests.length;
  const eventsBefore = (await eventsOf()).filter((e) => e.action === 'options_created').length;
  const run = await runIdea();
  assert.equal(run.status, 'failed');
  assert.match(run.errorMessage ?? '', /24 phương án/);
  assert.equal(ideaRequests.length, asked, 'the model is not asked when no option can be added');
  const after = await bundleOf();
  assert.equal(after.options.length + after.olderOptionCount, 24);
  assert.equal((await eventsOf()).filter((e) => e.action === 'options_created').length, eventsBefore);
});
