/**
 * Uploaded fonts and channel text styles (docs/12 #3 and #8). A member uploads a font: only a
 * real TTF or OTF under 5 MB, once. Designs, channel identities and templates take bundled
 * fonts and the organisation's fonts, nothing else; another organisation can neither use nor
 * download the font. Only the owner removes a font, and designs that use it keep it. A channel
 * text style is saved, applied as one ordinary edit, and removed. Uses TEST_DATABASE_URL.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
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

const { configureFonts } = await import('../lib/render/fonts.js');
configureFonts();
const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const schema = await import('../db/schema.js');
const shared = await import('@thumbdesk/shared');
const { createAccount } = await import('../modules/auth/auth.service.js');
const { base32Decode, totpCode, totpStep } = await import('../lib/totp.js');
const { DIGINOVATE_ORG_ID } = await import('../plugins/current-user.js');
const { renderDocumentPng } = await import('../lib/render/render-document.js');
const { readFileBytes } = await import('../modules/files/files.service.js');
const { runAs } = await import('../lib/request-context.js');
const { storage } = await import('../deps.js');
const images = await import('../lib/placeholder-images.js');

type OrgFont = import('@thumbdesk/shared').OrgFont;
type ChannelTextStyle = import('@thumbdesk/shared').ChannelTextStyle;
type DesignOption = import('@thumbdesk/shared').DesignOption;
type DesignEvent = import('@thumbdesk/shared').DesignEvent;
type ProjectBundle = import('@thumbdesk/shared').ProjectBundle;
type TextLayer = import('@thumbdesk/shared').TextLayer;
type Res<T> = { status: number; body: { data: T; error?: { code: string; message: string } } };

const ORG_B = '01930000-0000-7000-8000-0000000000f2';
const PASSWORD = 'correct horse battery 42';
const FONT_DIR = new URL('../../assets/fonts/render/', import.meta.url);
const bangers = readFileSync(new URL('bangers.ttf', FONT_DIR));

let app: FastifyInstance;
let ownerA = '';
let memberA = '';
let memberB = '';
let ip = 0;

async function call<T = unknown>(cookie: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown, raw?: Buffer): Promise<Res<T>> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(raw ? { payload: raw } : body !== undefined ? { payload: body as object } : {}),
    headers: { cookie, ...(raw ? { 'content-type': 'application/octet-stream' } : {}) },
    remoteAddress: `10.3.0.${++ip % 250}`,
  });
  const isJson = String(res.headers['content-type'] ?? '').includes('json');
  return { status: res.statusCode, body: res.body && isJson ? JSON.parse(res.body) : {} };
}

/** Signs a new account in with a real password; an owner also turns on two-step sign-in. */
async function signedIn(organizationId: string, role: 'org_owner' | 'member'): Promise<string> {
  const email = `${role}-${randomBytes(4).toString('hex')}@example.com`;
  const made = await createAccount({ name: role === 'org_owner' ? 'Owner' : 'Member', email, role, organizationId }, null, { ip: null, userAgent: null });
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: made.temporaryPassword }, remoteAddress: '10.3.1.1' });
  const first = String(login.headers['set-cookie']).split(';')[0] ?? '';
  const changed = await app.inject({ method: 'POST', url: '/api/auth/password', payload: { currentPassword: made.temporaryPassword, newPassword: PASSWORD }, headers: { cookie: first }, remoteAddress: '10.3.1.1' });
  assert.equal(changed.statusCode, 200, changed.body);
  const cookie = String(changed.headers['set-cookie']).split(';')[0] ?? '';
  if (role !== 'org_owner') return cookie;
  const setup = await call<{ secret: string }>(cookie, 'POST', '/auth/totp/setup');
  const secret = base32Decode(setup.body.data.secret);
  const enabled = await app.inject({ method: 'POST', url: '/api/auth/totp/enable', payload: { code: totpCode(secret, totpStep(Date.now())) }, headers: { cookie }, remoteAddress: '10.3.1.1' });
  assert.equal(enabled.statusCode, 200, enabled.body);
  return String(enabled.headers['set-cookie']).split(';')[0] ?? '';
}

async function waitIdle(cookie: string, projectId: string): Promise<void> {
  for (let i = 0; i < 300; i += 1) {
    const { body } = await call<import('@thumbdesk/shared').AgentState>(cookie, 'GET', `/projects/${projectId}/agent-state`);
    if (!body.data.runningAgentId && body.data.activeTeamRun?.status !== 'running') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('agents did not finish');
}

/** A project of organisation A with options made by the (fake) team, on a new channel. */
async function projectWithOption(cookie: string): Promise<{ channelId: string; option: DesignOption; text: TextLayer }> {
  const channel = await call<{ id: string }>(cookie, 'POST', '/channels', { name: `Kênh ${randomBytes(3).toString('hex')}` });
  assert.equal(channel.status, 201, JSON.stringify(channel.body));
  const project = (await call<{ id: string }>(cookie, 'POST', '/projects', { fileName: 'Font test' })).body.data;
  assert.equal((await call(cookie, 'PATCH', `/projects/${project.id}`, { description: 'Chữ to, tối đa 3 từ.', videoTitle: 'Font test', channelId: channel.body.data.id })).status, 200);
  for (const [kind, name, data] of [
    ['character', 'IMG_1.jpg', await images.mechanicPhoto('#2F4A6B')],
    ['background', 'IMG_2.jpg', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
  ] as const) {
    const added = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/source-images?layerKind=${kind}&fileName=${name}`, payload: data, headers: { cookie, 'content-type': 'image/jpeg' } });
    assert.equal(added.statusCode, 201, added.body);
  }
  const run = await call(cookie, 'POST', `/projects/${project.id}/team-runs`, { team: 'create' });
  assert.ok(run.status < 300, JSON.stringify(run.body));
  await waitIdle(cookie, project.id);
  const bundle = (await call<ProjectBundle>(cookie, 'GET', `/projects/${project.id}`)).body.data;
  const option = bundle.options[0];
  assert.ok(option);
  const text = option.document.layers.find((l): l is TextLayer => l.kind === 'text');
  assert.ok(text, 'the option has a text layer');
  return { channelId: channel.body.data.id, option, text };
}

type Patched = { option: DesignOption; event: DesignEvent };

async function setFont(cookie: string, option: DesignOption, layerId: string, fontFamily: string): Promise<Res<DesignOption>> {
  const res = await call<Patched>(cookie, 'POST', `/design-options/${option.id}/patches`, { baseVersion: option.documentVersion, patch: [{ op: 'updateLayer', layerId, changes: { fontFamily } }], summary: `Font ${fontFamily}` });
  return { status: res.status, body: { ...res.body, data: res.body.data?.option } };
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await db.insert(schema.organizations).values({ id: ORG_B, name: 'Other studio', updatedBy: 'system' });
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
  ownerA = await signedIn(DIGINOVATE_ORG_ID, 'org_owner');
  memberA = await signedIn(DIGINOVATE_ORG_ID, 'member');
  memberB = await signedIn(ORG_B, 'member');
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

let font: OrgFont;

test('a member uploads a TTF once; other files, big files and a second copy are refused', async () => {
  const png = await call(memberA, 'POST', '/org-fonts', undefined, Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
  assert.equal(png.status, 415);
  assert.equal(png.body.error?.code, 'UNSUPPORTED_FILE');
  const woff2 = await call(memberA, 'POST', '/org-fonts', undefined, Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(64)]));
  assert.equal(woff2.status, 415);
  assert.match(woff2.body.error?.message ?? '', /WOFF/);
  // A TrueType header with its tables cut off.
  const broken = await call(memberA, 'POST', '/org-fonts', undefined, bangers.subarray(0, 400));
  assert.equal(broken.status, 415);
  const tooBig = await call(memberA, 'POST', '/org-fonts', undefined, Buffer.concat([bangers, Buffer.alloc(shared.MAX_FONT_BYTES)]));
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.body.error?.code, 'FILE_TOO_LARGE');
  assert.equal((await db.select().from(schema.orgFonts)).length, 0, 'nothing was stored');

  const uploaded = await call<OrgFont>(memberA, 'POST', '/org-fonts', undefined, bangers);
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
  font = uploaded.body.data;
  assert.equal(font.family, 'Bangers');
  assert.equal(font.postscriptName, 'Bangers-Regular');
  assert.equal(font.format, 'ttf');
  assert.equal(font.ref, shared.orgFontRef(font.fileId));
  assert.deepEqual(font.missingVietnamese, []);
  // Measured like the bundled copy of the same font.
  assert.ok(Math.abs(font.shape.capTwoMarks - shared.BUILT_IN_FONTS.Bangers.shape.capTwoMarks) <= 0.015, JSON.stringify(font.shape));
  assert.ok(Math.abs(font.ascent - shared.BUILT_IN_FONTS.Bangers.ascent) < 0.002);
  const [file] = await db.select().from(schema.files).where((await import('drizzle-orm')).eq(schema.files.id, font.fileId));
  assert.equal(file?.sha256.length, 64);
  assert.equal(file?.mimeType, 'font/ttf');

  const again = await call(memberA, 'POST', '/org-fonts', undefined, bangers);
  assert.equal(again.status, 409);
  assert.equal(again.body.error?.code, 'CONFLICT');
  const list = await call<OrgFont[]>(memberA, 'GET', '/org-fonts');
  assert.deepEqual(list.body.data.map((f) => f.ref), [font.ref]);
  // The browser loads it from the same authenticated file route as photos.
  assert.equal((await app.inject({ method: 'GET', url: `/api/files/${font.fileId}`, headers: { cookie: memberA } })).statusCode, 200);
});

test('designs take bundled and uploaded fonts, nothing else, and draw the uploaded one', async () => {
  const { option, text } = await projectWithOption(memberA);
  const builtIn = await setFont(memberA, option, text.id, 'Kanit Black');
  assert.equal(builtIn.status, 200, JSON.stringify(builtIn.body));
  const uploaded = await setFont(memberA, builtIn.body.data, text.id, font.ref);
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
  const stored = uploaded.body.data.document.layers.find((l) => l.id === text.id);
  assert.ok(stored?.kind === 'text' && stored.fontFamily === font.ref);
  for (const bad of ['Comic Sans MS', shared.orgFontRef('01930000-0000-7000-8000-00000000dead')]) {
    const refused = await setFont(memberA, uploaded.body.data, text.id, bad);
    assert.equal(refused.status, 400, bad);
    assert.equal(refused.body.error?.code, 'VALIDATION_FAILED');
  }
  // The server renderer (what the agents look at) draws the uploaded font, read through the organisation's own files.
  const doc = uploaded.body.data.document;
  const load = (id: string) => runAs({ userId: 'system', organizationId: DIGINOVATE_ORG_ID, role: 'member' }, async () => (await readFileBytes(db, storage, id)).data);
  const asUploaded = await renderDocumentPng(doc, load);
  const asBundled = await renderDocumentPng({ ...doc, layers: doc.layers.map((l) => (l.id === text.id && l.kind === 'text' ? { ...l, fontFamily: 'Bangers' } : l)) }, load);
  const asFallback = await renderDocumentPng({ ...doc, layers: doc.layers.map((l) => (l.id === text.id && l.kind === 'text' ? { ...l, fontFamily: 'Anton' } : l)) }, load);
  assert.ok(asUploaded.equals(asBundled), 'the uploaded copy draws exactly like the bundled Bangers');
  assert.ok(!asUploaded.equals(asFallback));
});

test('channel identities and templates take uploaded fonts and refuse unknown ones', async () => {
  const channel = (await call<{ id: string }>(memberA, 'POST', '/channels', { name: 'Kênh font', identity: { ...shared.DEFAULT_CHANNEL_IDENTITY, fontFamily: font.ref } })).body.data;
  assert.ok(channel.id);
  const bad = await call(memberA, 'PATCH', `/channels/${channel.id}`, { identity: { ...shared.DEFAULT_CHANNEL_IDENTITY, fontFamily: shared.orgFontRef('01930000-0000-7000-8000-00000000beef') } });
  assert.equal(bad.status, 400);
  const notAFont = await call(memberA, 'PATCH', `/channels/${channel.id}`, { identity: { ...shared.DEFAULT_CHANNEL_IDENTITY, fontFamily: 'Papyrus' } });
  assert.equal(notAFont.status, 400);
  const topic = (await call<{ id: string }>(memberA, 'POST', '/standards', { name: 'Font topic' })).body.data;
  const template = (await call<import('@thumbdesk/shared').StandardTemplate>(memberA, 'POST', `/standards/${topic.id}/templates`, { from: 'starter', starter: 'big_face' })).body.data;
  const layout = { ...template.layout, textStyle: { fontFamily: font.ref, fill: '#FFFFFF', strokeColor: '#000000' } };
  const saved = await call<import('@thumbdesk/shared').StandardTemplate>(memberA, 'PATCH', `/standard-templates/${template.id}`, { layout });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.data.layout.textStyle?.fontFamily, font.ref);
  const refused = await call(memberA, 'PATCH', `/standard-templates/${template.id}`, { layout: { ...layout, textStyle: { ...layout.textStyle, fontFamily: shared.orgFontRef('01930000-0000-7000-8000-00000000beef') } } });
  assert.equal(refused.status, 400);
});

test('another organisation can neither download nor use the font', async () => {
  assert.equal((await app.inject({ method: 'GET', url: `/api/files/${font.fileId}`, headers: { cookie: memberB } })).statusCode, 404);
  assert.deepEqual((await call<OrgFont[]>(memberB, 'GET', '/org-fonts')).body.data, []);
  const channel = await call(memberB, 'POST', '/channels', { name: 'B channel', identity: { ...shared.DEFAULT_CHANNEL_IDENTITY, fontFamily: font.ref } });
  assert.equal(channel.status, 400);
  const { option, text } = await projectWithOption(memberB);
  assert.equal((await setFont(memberB, option, text.id, font.ref)).status, 400);
  assert.equal((await call(memberB, 'DELETE', `/org-fonts/${font.id}`)).status, 403, 'a member of B cannot remove it either');
  // B uploading the same file gets a font of its own, separate from A's.
  const own = await call<OrgFont>(memberB, 'POST', '/org-fonts', undefined, bangers);
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.notEqual(own.body.data.fileId, font.fileId);
  // Even with A's font prepared in this process, B's render of A's reference draws the fallback font.
  const doc: import('@thumbdesk/shared').DesignDocument = { width: 1280, height: 720, layers: [{ ...text, fontFamily: font.ref }] };
  const loadB = (id: string) => runAs({ userId: 'system', organizationId: ORG_B, role: 'member' }, async () => (await readFileBytes(db, storage, id)).data);
  const drawn = await renderDocumentPng(doc, loadB);
  const fallback = await renderDocumentPng({ ...doc, layers: [{ ...text, fontFamily: 'Anton' }] }, loadB);
  assert.ok(drawn.equals(fallback));
});

test('only the owner removes a font; designs that use it keep it', async () => {
  const { option, text } = await projectWithOption(memberA);
  const using = await setFont(memberA, option, text.id, font.ref);
  assert.equal(using.status, 200);
  assert.equal((await call(memberA, 'DELETE', `/org-fonts/${font.id}`)).status, 403);
  assert.equal((await call(ownerA, 'DELETE', `/org-fonts/${font.id}`)).status, 204);
  assert.deepEqual((await call<OrgFont[]>(memberA, 'GET', '/org-fonts')).body.data, []);
  const [row] = await db.select().from(schema.orgFonts).where((await import('drizzle-orm')).eq(schema.orgFonts.id, font.id));
  assert.ok(row?.deletedAt, 'removed by setting deleted_at; the file stays');
  // The design keeps its font: other edits still go through, and the text can be duplicated.
  const moved = await call<Patched>(memberA, 'POST', `/design-options/${option.id}/patches`, { baseVersion: using.body.data.documentVersion, patch: [{ op: 'updateLayer', layerId: text.id, changes: { fill: '#00FF00' } }], summary: 'Green' });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  const layer = moved.body.data.option.document.layers.find((l) => l.id === text.id);
  assert.ok(layer?.kind === 'text' && layer.fontFamily === font.ref);
  // A design that does not use it yet cannot pick it.
  const other = await projectWithOption(memberA);
  assert.equal((await setFont(memberA, other.option, other.text.id, font.ref)).status, 400);
  // Uploading it again puts it back in the list.
  assert.equal((await call(memberA, 'POST', '/org-fonts', undefined, bangers)).status, 200);
});

test('a channel text style is saved, applied as one edit with the provenance kept, and removed', async () => {
  const { channelId, option, text } = await projectWithOption(memberA);
  const style: import('@thumbdesk/shared').SavedTextStyle = {
    fontFamily: 'Bungee',
    fill: '#FFE14D',
    fillGradient: null,
    strokeColor: '#101010',
    strokeWidth: 9,
    shadow: { color: '#000000', blur: 12, x: 0, y: 6 },
    effects: [{ id: 'fx-1', isVisible: true, kind: 'extrude', color: '#7A1F00', angle: 45, depth: 14, opacity: 1 }],
    letterSpacing: 4,
    italic: true,
    textCase: 'upper',
  };
  const saved = await call<ChannelTextStyle>(memberA, 'POST', `/channels/${channelId}/text-styles`, { name: 'Tiêu đề vàng', style });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  assert.equal((await call(memberA, 'POST', `/channels/${channelId}/text-styles`, { name: 'tiêu đề VÀNG', style })).status, 409, 'names are unique per channel');
  assert.equal((await call(memberA, 'POST', `/channels/${channelId}/text-styles`, { name: 'Lạ', style: { ...style, fontFamily: 'Wingdings' } })).status, 400);
  assert.equal((await call(memberB, 'GET', `/channels/${channelId}/text-styles`)).status, 404, 'another organisation does not see the channel');
  const list = await call<ChannelTextStyle[]>(memberA, 'GET', `/channels/${channelId}/text-styles`);
  assert.deepEqual(list.body.data.map((s) => s.name), ['Tiêu đề vàng']);

  // Applying is one ordinary edit of the person who applies it.
  const changes = shared.textStyleChanges(list.body.data[0]?.style ?? style, text);
  assert.ok(changes);
  const edits = async () => (await call<DesignEvent[]>(memberA, 'GET', `/design-options/${option.id}/events`)).body.data.filter((e) => e.action === 'manual_edit');
  const before = (await edits()).length;
  const applied = await call<Patched>(memberA, 'POST', `/design-options/${option.id}/patches`, { baseVersion: option.documentVersion, patch: [{ op: 'updateLayer', layerId: text.id, changes }], summary: `Applied text style Tiêu đề vàng to ${text.name}` });
  assert.equal(applied.status, 200, JSON.stringify(applied.body));
  assert.equal((await edits()).length, before + 1, 'one history event');
  const layer = applied.body.data.option.document.layers.find((l) => l.id === text.id);
  assert.ok(layer?.kind === 'text');
  assert.equal(layer.fontFamily, 'Bungee');
  assert.equal(layer.text, text.text.toLocaleUpperCase('vi'));
  assert.equal(layer.effects?.[0]?.kind, 'extrude');
  assert.notEqual(layer.effects?.[0]?.id, 'fx-1', 'effects get ids of their own');
  // Who made the layer stays; the style is recorded as the person's edit.
  assert.equal(layer.provenance.origin, text.provenance.origin);
  assert.equal(layer.provenance.agentId, text.provenance.agentId);
  assert.ok(layer.provenance.editedBy?.includes('user'));
  const again = shared.textStyleChanges(style, layer);
  assert.equal(again, null, `applying it again changes nothing: ${JSON.stringify(again)}`);

  assert.equal((await call(memberA, 'DELETE', `/text-styles/${saved.body.data.id}`)).status, 204);
  assert.deepEqual((await call<ChannelTextStyle[]>(memberA, 'GET', `/channels/${channelId}/text-styles`)).body.data, []);
  assert.equal((await call(memberA, 'DELETE', `/text-styles/${saved.body.data.id}`)).status, 404);
});
