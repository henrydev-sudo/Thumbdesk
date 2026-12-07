/**
 * Organisations never see each other's work (docs/09 section 4, phase 2). Organisation A makes a
 * channel, a project with photos, options, history, a topic with a template and a reference,
 * a lesson and agent settings. A member of organisation B then calls every route with A's ids
 * and gets "not found", and B's lists hold nothing of A's. Uses TEST_DATABASE_URL.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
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
process.env.REAL_AGENTS = '';
process.env.AUTH_MODE = 'accounts';
process.env.TOTP_ENCRYPTION_KEY = randomBytes(32).toString('base64');

const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const schema = await import('../db/schema.js');
const shared = await import('@thumbdesk/shared');
const images = await import('../lib/placeholder-images.js');
const { createAccount } = await import('../modules/auth/auth.service.js');
const { DIGINOVATE_ORG_ID } = await import('../plugins/current-user.js');
const { runAs } = await import('../lib/request-context.js');
const settingsService = await import('../modules/agent-settings/agent-settings.service.js');

type ProjectBundle = import('@thumbdesk/shared').ProjectBundle;
type Res<T> = { status: number; body: { data: T; error?: { code: string; message: string } } };

const ORG_B = '01930000-0000-7000-8000-0000000000b2';
const PASSWORD = 'correct horse battery 42';

let app: FastifyInstance;
let cookieA = '';
let cookieB = '';

async function call<T = unknown>(cookie: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<Res<T>> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(raw ? { payload: raw.data } : body !== undefined ? { payload: body as object } : {}),
    headers: { cookie, ...(raw ? { 'content-type': raw.type } : {}) },
    remoteAddress: '10.1.2.3',
  });
  const isJson = String(res.headers['content-type'] ?? '').includes('json');
  return { status: res.statusCode, body: res.body && isJson ? JSON.parse(res.body) : {} };
}

/** A member with a real password, signed in. Members need no two-step sign-in. */
async function signedInMember(organizationId: string): Promise<string> {
  const email = `member-${randomBytes(4).toString('hex')}@example.com`;
  const made = await createAccount({ name: 'Member', email, role: 'member', organizationId }, null, { ip: null, userAgent: null });
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: made.temporaryPassword }, remoteAddress: '10.1.2.3' });
  const first = String(login.headers['set-cookie']).split(';')[0] ?? '';
  const changed = await app.inject({ method: 'POST', url: '/api/auth/password', payload: { currentPassword: made.temporaryPassword, newPassword: PASSWORD }, headers: { cookie: first }, remoteAddress: '10.1.2.3' });
  assert.equal(changed.statusCode, 200, changed.body);
  return String(changed.headers['set-cookie']).split(';')[0] ?? '';
}

async function waitIdle(cookie: string, projectId: string): Promise<void> {
  for (let i = 0; i < 300; i += 1) {
    const { body } = await call<import('@thumbdesk/shared').AgentState>(cookie, 'GET', `/projects/${projectId}/agent-state`);
    if (!body.data.runningAgentId && body.data.activeTeamRun?.status !== 'running') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('agents did not finish');
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await db.insert(schema.organizations).values({ id: ORG_B, name: 'Other studio', updatedBy: 'system' });
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
  cookieA = await signedInMember(DIGINOVATE_ORG_ID);
  cookieB = await signedInMember(ORG_B);
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test("a member of another organisation reaches none of A's work, by id or in a list", async () => {
  // Organisation A works as usual.
  const channel = await call<{ id: string }>(cookieA, 'POST', '/channels', { name: 'Garage Zero' });
  assert.equal(channel.status, 201, JSON.stringify(channel.body));
  const project = (await call<{ id: string }>(cookieA, 'POST', '/projects', { fileName: 'Barn first start' })).body.data;
  const pid = project.id;
  assert.equal((await call(cookieA, 'PATCH', `/projects/${pid}`, { description: 'Mặt người thợ ngạc nhiên. Chữ tối đa 3 từ.', videoTitle: 'First start', channelId: channel.body.data.id })).status, 200);
  const mechanic = await images.mechanicPhoto('#2F4A6B');
  for (const [kind, name, data] of [
    ['character', 'IMG_1.jpg', mechanic],
    ['background', 'IMG_2.jpg', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
  ] as const) {
    assert.equal((await call(cookieA, 'POST', `/projects/${pid}/source-images?layerKind=${kind}&fileName=${name}`, undefined, { type: 'image/jpeg', data })).status, 201);
  }
  const refFile = (await call<{ id: string }>(cookieA, 'POST', '/files?kind=image', undefined, { type: 'image/jpeg', data: await images.thumbnailCard('#7A3FC4', 'Dead?') })).body.data;
  assert.equal((await call(cookieA, 'POST', `/projects/${pid}/idea-references`, { fileId: refFile.id, learnNote: 'Học bố cục: mặt trái, xe phải' })).status, 201);
  const topic = (await call<{ id: string }>(cookieA, 'POST', '/standards', { name: 'Xe cổ' })).body.data;
  const template = (await call<{ id: string }>(cookieA, 'POST', `/standards/${topic.id}/templates`, { from: 'starter', starter: 'big_face' })).body.data;
  const topicRef = await call<{ id: string }>(cookieA, 'POST', `/standards/${topic.id}/references`, { fileId: refFile.id, label: 'Ảnh mẫu' });
  assert.equal(topicRef.status, 201, JSON.stringify(topicRef.body));
  assert.equal((await call(cookieA, 'PATCH', `/projects/${pid}`, { standardId: topic.id })).status, 200);
  assert.equal((await call(cookieA, 'POST', `/projects/${pid}/team-runs`, { team: 'create' })).status < 300, true);
  await waitIdle(cookieA, pid);
  const bundle = (await call<ProjectBundle>(cookieA, 'GET', `/projects/${pid}`)).body.data;
  const option = bundle.options[0];
  const source = bundle.sourceImages[0];
  const ideaRef = bundle.ideaReferences[0];
  assert.ok(option && source && ideaRef);
  const evaluated = await call<{ id: string }>(cookieA, 'POST', `/design-options/${option.id}/evaluations`, {});
  assert.ok(evaluated.status < 300, JSON.stringify(evaluated.body));
  await waitIdle(cookieA, pid);
  const lesson = await call(cookieA, 'POST', `/projects/${pid}/lessons`, { scope: 'channel', text: 'Chữ luôn nằm bên trái khuôn mặt.' });
  assert.equal(lesson.status, 201, JSON.stringify(lesson.body));
  const lessonId = (await db.select({ id: schema.agentLessons.id }).from(schema.agentLessons).limit(1))[0]?.id;
  assert.ok(lessonId);
  // Agent settings are the owner's to change (roles.test.ts); A's owner tunes the Text agent.
  const memberA = (await call<{ account: { id: string } }>(cookieA, 'GET', '/auth/session')).body.data.account.id;
  await runAs({ userId: memberA, organizationId: DIGINOVATE_ORG_ID, role: 'org_owner' }, () =>
    settingsService.saveAgentSettings('text', memberA, { baseVersion: 0, mode: 'auto', textModel: '', imageModel: '', instructions: 'Viết chữ thật ngắn.', examples: [], promptOverrides: {} }),
  );
  const runId = (await db.select({ id: schema.agentRuns.id }).from(schema.agentRuns).limit(1))[0]?.id;
  const [version] = await db.select({ id: schema.standardVersions.id }).from(schema.standardVersions).limit(1);
  assert.ok(version);
  const [teamRun] = await db.select({ id: schema.teamRuns.id }).from(schema.teamRuns).limit(1);
  const [analysisRow] = await db
    .insert(schema.standardAnalyses)
    .values({ id: shared.uuidv7(), organizationId: DIGINOVATE_ORG_ID, standardId: topic.id, basedOnVersionId: version.id, status: 'done', updatedBy: 'system' })
    .returning({ id: schema.standardAnalyses.id });
  const [exportRow] = await db
    .insert(schema.exports)
    .values({ id: shared.uuidv7(), projectId: pid, optionId: option.id, psdOptions: { embedOriginals: true, keepTextEditable: true, keepMasks: true }, selectedFiles: ['png'], compositeFileId: refFile.id, status: 'active', updatedBy: 'system' })
    .returning({ id: schema.exports.id });
  const [abTest] = await db
    .insert(schema.abTests)
    .values({ id: shared.uuidv7(), organizationId: DIGINOVATE_ORG_ID, projectId: pid, method: 'take_turns', optionAId: option.id, optionBId: bundle.options[1]?.id ?? option.id, durationDays: 7, status: 'archived', isSimulated: true, startedAt: new Date(), updatedBy: 'system' } )
    .returning({ id: schema.abTests.id });
  assert.ok(runId && teamRun && analysisRow && exportRow && abTest);
  // A keeps a logo on the channel's asset shelf (docs/12 #5).
  const asset = await call<{ id: string }>(cookieA, 'POST', `/channels/${channel.body.data.id}/assets?kind=logo&name=Logo&fileName=logo.jpg`, undefined, { type: 'image/jpeg', data: mechanic });
  assert.equal(asset.status, 201, JSON.stringify(asset.body));
  // B has a project of its own with options, to paste into and to attach to.
  const projectB = (await call<{ id: string }>(cookieB, 'POST', '/projects', { fileName: 'B own' })).body.data;
  assert.equal((await call(cookieB, 'PATCH', `/projects/${projectB.id}`, { description: 'Mặt người ngạc nhiên.', videoTitle: 'B video' })).status, 200);
  assert.equal((await call(cookieB, 'POST', `/projects/${projectB.id}/source-images?layerKind=background&fileName=b.jpg`, undefined, { type: 'image/jpeg', data: mechanic })).status, 201);
  const createdB = await call(cookieB, 'POST', `/projects/${projectB.id}/team-runs`, { team: 'create' });
  assert.ok(createdB.status < 300, JSON.stringify(createdB.body));
  await waitIdle(cookieB, projectB.id);
  const optionB = (await call<ProjectBundle>(cookieB, 'GET', `/projects/${projectB.id}`)).body.data.options[0];
  assert.ok(optionB, 'B has an option of its own');

  // Organisation B tries every route with A's ids.
  const layerId = option.document.layers[0]?.id ?? 'x';
  const probes: Array<[string, 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', string, unknown?]> = [
    ['project', 'GET', `/projects/${pid}`],
    ['project rename', 'PATCH', `/projects/${pid}`, { fileName: 'Taken' }],
    ['project agent state', 'GET', `/projects/${pid}/agent-state`],
    ['project events', 'GET', `/projects/${pid}/events`],
    ['project evaluations', 'GET', `/projects/${pid}/evaluations`],
    ['project benchmarks', 'GET', `/projects/${pid}/benchmarks`],
    ['project lessons', 'GET', `/projects/${pid}/lessons`],
    ['project human work', 'GET', `/projects/${pid}/human-work`],
    ['project feed videos', 'GET', `/projects/${pid}/feed-videos`],
    ['project latest export', 'GET', `/projects/${pid}/exports/latest`],
    ['project latest A/B test', 'GET', `/projects/${pid}/ab-tests/latest`],
    ['add a lesson', 'POST', `/projects/${pid}/lessons`, { scope: 'channel', text: 'Một bài học của người khác.' }],
    ['select an option', 'POST', `/projects/${pid}/select-option`, { optionId: option.id }],
    ['approve', 'POST', `/projects/${pid}/approve`, { optionId: option.id }],
    ['run an agent', 'POST', `/projects/${pid}/agent-runs`, { agentId: 'critic' }],
    ['stop agents', 'POST', `/projects/${pid}/agent-runs/stop`, {}],
    ['run a team', 'POST', `/projects/${pid}/team-runs`, { team: 'create' }],
    ['chat', 'POST', `/projects/${pid}/chat`, { optionId: option.id, message: 'Làm chữ to hơn' }],
    ['add an idea reference', 'POST', `/projects/${pid}/idea-references`, { fileId: refFile.id, learnNote: 'Học bố cục' }],
    ['upload a photo', 'POST', `/projects/${pid}/source-images?layerKind=prop&fileName=x.jpg`, { raw: true }],
    ['remove feed videos', 'DELETE', `/projects/${pid}/feed-videos`],
    ['start an A/B test', 'POST', `/projects/${pid}/ab-tests`, { optionAId: option.id, optionBId: bundle.options[1]?.id, method: 'take_turns', durationDays: 7 }],
    ['export', 'POST', `/projects/${pid}/exports`, { selectedFiles: ['png'], psdOptions: { embedOriginals: true, keepTextEditable: true, keepMasks: true }, compositeFileId: refFile.id }],
    ['delete project', 'DELETE', `/projects/${pid}`],
    ['channel rename', 'PATCH', `/channels/${channel.body.data.id}`, { name: 'Taken' }],
    ['option', 'GET', `/design-options/${option.id}`],
    ['option events', 'GET', `/design-options/${option.id}/events`],
    ['option latest score', 'GET', `/design-options/${option.id}/evaluations/latest`],
    ['score an option', 'POST', `/design-options/${option.id}/evaluations`, {}],
    ['edit an option', 'POST', `/design-options/${option.id}/patches`, { baseVersion: option.documentVersion, patch: [{ op: 'removeLayer', layerId }], summary: 'x' }],
    ['undo', 'POST', `/design-options/${option.id}/undo`, { baseVersion: option.documentVersion }],
    ['redo', 'POST', `/design-options/${option.id}/redo`, { baseVersion: option.documentVersion }],
    ['merge edits', 'POST', `/design-options/${option.id}/layers/${layerId}/merge-edits`, { baseVersion: option.documentVersion }],
    ['file', 'GET', `/files/${source.fileId}`],
    ['reference file', 'GET', `/files/${refFile.id}`],
    ['photo change', 'PATCH', `/source-images/${source.id}`, { layerKind: 'prop' }],
    ['photo remove', 'DELETE', `/source-images/${source.id}`],
    ['idea reference remove', 'DELETE', `/idea-references/${ideaRef.id}`],
    ['agent run', 'GET', `/agent-runs/${runId}`],
    ['agent run decision', 'POST', `/agent-runs/${runId}/decision`, { decision: 'discarded' }],
    ['team run', 'GET', `/team-runs/${teamRun.id}`],
    ['team run decision', 'POST', `/team-runs/${teamRun.id}/decision`, { decision: 'discarded' }],
    ['lesson decision', 'POST', `/lessons/${lessonId}/decision`, { decision: 'kept' }],
    ['lesson remove', 'DELETE', `/lessons/${lessonId}`],
    ['topic', 'GET', `/standards/${topic.id}`],
    ['topic rename', 'PATCH', `/standards/${topic.id}`, { name: 'Taken' }],
    ['topic remove', 'DELETE', `/standards/${topic.id}`],
    ['topic analysis', 'GET', `/standards/${topic.id}/analysis`],
    ['topic analyse', 'POST', `/standards/${topic.id}/analyses`, {}],
    ['topic new version', 'POST', `/standards/${topic.id}/versions`, { criteria: shared.defaultStandardCriteria() }],
    ['topic add reference', 'POST', `/standards/${topic.id}/references`, { fileId: refFile.id, label: 'x' }],
    ['topic add template', 'POST', `/standards/${topic.id}/templates`, { from: 'starter', starter: 'classic' }],
    ['topic reference change', 'PATCH', `/standard-references/${topicRef.body.data.id}`, { label: 'Taken' }],
    ['topic reference remove', 'DELETE', `/standard-references/${topicRef.body.data.id}`],
    ['template change', 'PATCH', `/standard-templates/${template.id}`, { name: 'Taken' }],
    ['template decision', 'POST', `/standard-templates/${template.id}/decision`, { decision: 'kept' }],
    ['template remove', 'DELETE', `/standard-templates/${template.id}`],
    ['analysis criteria decision', 'POST', `/standard-analyses/${analysisRow.id}/criteria-decision`, { decision: 'kept' }],
    ['export', 'GET', `/exports/${exportRow.id}`],
    ['export download', 'GET', `/exports/${exportRow.id}/download`],
    ['export YouTube image', 'GET', `/exports/${exportRow.id}/youtube-images/thumbnail-1280x720.jpg`],
    ['A/B test', 'GET', `/ab-tests/${abTest.id}`],
    ['A/B test image', 'GET', `/ab-tests/${abTest.id}/images/${option.id}`],
    ['A/B test stop', 'POST', `/ab-tests/${abTest.id}/stop`, {}],
    ['channel assets', 'GET', `/channels/${channel.body.data.id}/assets`],
    ['add a channel asset', 'POST', `/channels/${channel.body.data.id}/assets?kind=logo&name=x&fileName=x.jpg`, { raw: true }],
    ['channel asset rename', 'PATCH', `/channel-assets/${asset.body.data.id}`, { name: 'Taken' }],
    ['channel asset remove', 'DELETE', `/channel-assets/${asset.body.data.id}`],
    ["attach A's asset to B's project", 'POST', `/projects/${projectB.id}/source-images/from-channel-asset`, { assetId: asset.body.data.id }],
    ["attach an asset to A's project", 'POST', `/projects/${pid}/source-images/from-channel-asset`, { assetId: asset.body.data.id }],
    ['start a new thumbnail from the design', 'POST', `/projects/${pid}/copy`, {}],
    ["paste A's layers into B's option", 'POST', `/design-options/${optionB.id}/paste-layers`, { baseVersion: optionB.documentVersion, fromOptionId: option.id, layerIds: [layerId] }],
    ["paste into A's option", 'POST', `/design-options/${option.id}/paste-layers`, { baseVersion: option.documentVersion, fromOptionId: option.id, layerIds: [layerId] }],
    ['A/B test results', 'POST', `/ab-tests/${abTest.id}/results`, { results: [{ optionId: option.id, watchTimeShareBp: 5000 }, { optionId: bundle.options[1]?.id ?? option.id, watchTimeShareBp: 5000 }], winnerOptionId: null }],
  ];
  const leaks: string[] = [];
  for (const [name, method, url, body] of probes) {
    const res =
      body && typeof body === 'object' && 'raw' in body
        ? await call(cookieB, method, url, undefined, { type: 'image/jpeg', data: mechanic })
        : await call(cookieB, method, url, body);
    // 404 or 403 means refused for being another organisation's; 400 means the body was checked
    // first, which is still no access, but here every body is valid so the id decides.
    if (res.status !== 404 && res.status !== 403) leaks.push(`${name}: ${method} ${url} → ${res.status} ${JSON.stringify(res.body).slice(0, 160)}`);
  }
  assert.deepEqual(leaks, [], `organisation B reached A's work:\n${leaks.join('\n')}`);

  // B's lists hold nothing of A's.
  const projectsB = (await call<Array<{ id: string }>>(cookieB, 'GET', '/projects')).body.data;
  assert.deepEqual(projectsB.map((p) => p.id), [projectB.id]);
  const channelsB = (await call<Array<{ id: string }>>(cookieB, 'GET', '/channels')).body.data;
  assert.ok(!channelsB.some((c) => c.id === channel.body.data.id));
  const bundleB = (await call<ProjectBundle>(cookieB, 'GET', `/projects/${projectB.id}`)).body.data;
  assert.equal(bundleB.sourceImages.length, 1, "nothing of A's was attached to B's project");
  assert.equal(bundleB.options[0]?.documentVersion, optionB.documentVersion, "nothing of A's was pasted into B's option");
  const standardsB = (await call<Array<{ id: string }>>(cookieB, 'GET', '/standards')).body.data;
  assert.ok(!standardsB.some((s) => s.id === topic.id));
  const agentsB = (await call<import('@thumbdesk/shared').AgentsOverview>(cookieB, 'GET', '/agents')).body.data;
  const textB = agentsB.agents.find((a) => a.agentId === 'text');
  assert.equal(textB?.settings.version, 0, "A's agent settings do not reach B");
  assert.equal(
    agentsB.agents.reduce((n, a) => n + a.stats.runs, 0),
    (await sqlClient`SELECT count(*)::int AS n FROM agent_runs WHERE project_id = ${projectB.id}`)[0]?.n,
    "A's runs are not counted on B's Agents page, only B's own",
  );
  assert.equal((await call<unknown[]>(cookieB, 'GET', '/agents/critic/activity')).status, 200);

  // The same picture uploaded by B is B's own file, not a pointer to A's.
  const sameBytes = await call<{ id: string }>(cookieB, 'POST', '/files?kind=image', undefined, { type: 'image/jpeg', data: await images.thumbnailCard('#7A3FC4', 'Dead?') });
  assert.equal(sameBytes.status, 200);
  assert.notEqual(sameBytes.body.data.id, refFile.id);
  // And B's channel may share a name with A's.
  assert.equal((await call(cookieB, 'POST', '/channels', { name: 'Garage Zero' })).status, 201);

  // A still has all of it.
  assert.equal((await call(cookieA, 'GET', `/projects/${pid}`)).status, 200);
  assert.equal((await call(cookieA, 'GET', `/files/${source.fileId}`)).status, 200);
  assert.equal((await call<Array<{ id: string }>>(cookieA, 'GET', '/projects')).body.data.length, 1);
  assert.equal((await call<unknown[]>(cookieA, 'GET', `/channels/${channel.body.data.id}/assets`)).body.data.length, 1);
});
