/**
 * Roles (docs/09 sections 1 and 7, phase 3): the platform admin makes organisations and resets
 * owners, an owner makes, locks and resets staff, and a member reaches neither Team nor Admin,
 * not even by calling the API directly. Uses TEST_DATABASE_URL.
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
const { inArray } = await import('drizzle-orm');
const schema = await import('../db/schema.js');
const { createAccount } = await import('../modules/auth/auth.service.js');
const { base32Decode, totpCode, totpStep } = await import('../lib/totp.js');
const { DIGINOVATE_ORG_ID } = await import('../plugins/current-user.js');

type TeamMember = import('@thumbdesk/shared').TeamMember;
type TemporaryPassword = import('@thumbdesk/shared').TemporaryPassword;
type OrganizationSummary = import('@thumbdesk/shared').OrganizationSummary;
type CreateOrganizationResult = import('@thumbdesk/shared').CreateOrganizationResult;
type Res<T> = { status: number; body: { data: T; error?: { code: string; message: string } }; cookie: string | null };

const PASSWORD = 'correct horse battery 42';
let app: FastifyInstance;
let ip = 0;

async function call<T = unknown>(method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, options: { body?: unknown; cookie?: string | null } = {}): Promise<Res<T>> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(options.body !== undefined ? { payload: options.body as object } : {}),
    headers: options.cookie ? { cookie: options.cookie } : {},
    remoteAddress: `10.2.0.${++ip % 250}`,
  });
  const header = res.headers['set-cookie'];
  const pair = (typeof header === 'string' ? header : Array.isArray(header) ? header[0] : undefined)?.split(';')[0] ?? null;
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {}, cookie: pair && !pair.endsWith('=') ? pair : null };
}

/** Signs in with a temporary password, picks a real one and, for roles that need it, turns on two-step sign-in. */
async function activate(email: string, temporaryPassword: string, withTotp: boolean): Promise<{ cookie: string; secret: Buffer | null }> {
  const login = await call('POST', '/auth/login', { body: { email, password: temporaryPassword } });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const changed = await call('POST', '/auth/password', { body: { currentPassword: temporaryPassword, newPassword: PASSWORD }, cookie: login.cookie });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  if (!withTotp) return { cookie: changed.cookie ?? '', secret: null };
  const setup = await call<{ secret: string }>('POST', '/auth/totp/setup', { cookie: changed.cookie });
  const secret = base32Decode(setup.body.data.secret);
  const enabled = await call('POST', '/auth/totp/enable', { body: { code: totpCode(secret, totpStep(Date.now())) }, cookie: changed.cookie });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  return { cookie: enabled.cookie ?? '', secret };
}

const signIn = (email: string, password: string, code?: string) => call('POST', '/auth/login', { body: { email, password, ...(code ? { code } : {}) } });

let adminCookie = '';
let ownerCookie = '';
let ownerEmail = '';
let ownerSecret: Buffer | null = null;
let orgB: OrganizationSummary;
let member: TeamMember;
let memberCookie = '';

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
  const admin = await createAccount({ name: 'Ops', email: 'ops@example.com', role: 'platform_admin', organizationId: null }, null, { ip: null, userAgent: null });
  adminCookie = (await activate('ops@example.com', admin.temporaryPassword, true)).cookie;
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('the platform admin makes an organisation and its owner, and sees no design content', async () => {
  const made = await call<CreateOrganizationResult>('POST', '/admin/organizations', { body: { name: 'Studio B', ownerName: 'Bao Owner', ownerEmail: 'Bao@Example.com' }, cookie: adminCookie });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  orgB = made.body.data.organization;
  assert.equal(orgB.status, 'active');
  assert.equal(orgB.owner?.email, 'bao@example.com');
  ownerEmail = made.body.data.owner.email;
  const owner = await activate(ownerEmail, made.body.data.owner.temporaryPassword, true);
  ownerCookie = owner.cookie;
  ownerSecret = owner.secret;

  const again = await call('POST', '/admin/organizations', { body: { name: 'Studio C', ownerName: 'X', ownerEmail: 'bao@example.com' }, cookie: adminCookie });
  assert.equal(again.status, 409, 'a taken email is refused');
  const list = (await call<OrganizationSummary[]>('GET', '/admin/organizations', { cookie: adminCookie })).body.data;
  assert.deepEqual(list.map((o) => o.name).sort(), ['DIGINOVATE', 'Studio B'], 'no organisation without an owner was left behind');
  assert.equal(list.find((o) => o.name === 'Studio B')?.owner?.hasTotp, true);

  for (const url of ['/projects', '/channels', '/standards', '/agents', `/projects/${orgB.id}`, `/files/${orgB.id}`, '/team']) {
    assert.equal((await call('GET', url, { cookie: adminCookie })).status, 403, `platform admin on ${url}`);
  }
  assert.equal((await call('GET', '/auth/session', { cookie: adminCookie })).status, 200);
});

test('an owner makes, locks and resets staff; Admin stays closed to them', async () => {
  const added = await call<{ member: TeamMember; password: TemporaryPassword }>('POST', '/team/members', { body: { name: 'Minh Designer', email: 'minh@example.com' }, cookie: ownerCookie });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  member = added.body.data.member;
  assert.equal(member.role, 'member');
  assert.equal(member.mustChangePassword, true);
  assert.equal(added.body.data.password.temporaryPassword.length, 16);
  memberCookie = (await activate('minh@example.com', added.body.data.password.temporaryPassword, false)).cookie;

  const team = (await call<TeamMember[]>('GET', '/team', { cookie: ownerCookie })).body.data;
  assert.deepEqual(team.map((m) => [m.role, m.isYou]), [['org_owner', true], ['member', false]]);
  assert.equal(team[1]?.mustChangePassword, false, 'the member picked a real password');

  assert.equal((await call('GET', '/admin/organizations', { cookie: ownerCookie })).status, 403);
  const settings = { baseVersion: 0, mode: 'auto', textModel: '', imageModel: '', instructions: 'Chữ ngắn.', examples: [] };
  assert.equal((await call('PUT', '/agents/text/settings', { body: settings, cookie: ownerCookie })).status, 200, 'the owner sets how agents run');

  // Locking ends the member's sessions at once and blocks signing in.
  const locked = await call<TeamMember>('PATCH', `/team/members/${member.id}`, { body: { isDisabled: true }, cookie: ownerCookie });
  assert.equal(locked.body.data.isDisabled, true);
  assert.equal((await call('GET', '/projects', { cookie: memberCookie })).status, 401);
  assert.equal((await signIn('minh@example.com', PASSWORD)).body.error?.code, 'ACCOUNT_DISABLED');
  await call('PATCH', `/team/members/${member.id}`, { body: { isDisabled: false }, cookie: ownerCookie });
  const back = await signIn('minh@example.com', PASSWORD);
  assert.equal(back.status, 200);
  memberCookie = back.cookie ?? '';

  // A reset ends the sessions; the old password stops working; the new one must be changed.
  const reset = await call<TemporaryPassword>('POST', `/team/members/${member.id}/reset-password`, { body: {}, cookie: ownerCookie });
  assert.equal(reset.status, 200);
  assert.equal((await call('GET', '/projects', { cookie: memberCookie })).status, 401);
  assert.equal((await signIn('minh@example.com', PASSWORD)).status, 401);
  memberCookie = (await activate('minh@example.com', reset.body.data.temporaryPassword, false)).cookie;

  // Not their own account, not another owner, not someone of another organisation.
  const me = team[0];
  assert.ok(me);
  assert.equal((await call('PATCH', `/team/members/${me.id}`, { body: { isDisabled: true }, cookie: ownerCookie })).status, 403);
  const outsider = await createAccount({ name: 'Other', email: 'other@example.com', role: 'member', organizationId: DIGINOVATE_ORG_ID }, null, { ip: null, userAgent: null });
  assert.equal((await call('PATCH', `/team/members/${outsider.account.id}`, { body: { isDisabled: true }, cookie: ownerCookie })).status, 404);
  assert.equal((await call('POST', `/team/members/${outsider.account.id}/reset-password`, { body: {}, cookie: ownerCookie })).status, 404);
});

test('a member reaches neither Team nor Admin, even by calling the API', async () => {
  for (const [method, url, body] of [
    ['GET', '/team', undefined],
    ['POST', '/team/members', { name: 'Sneaky', email: 'sneaky@example.com' }],
    ['PATCH', `/team/members/${member.id}`, { isDisabled: false }],
    ['POST', `/team/members/${member.id}/reset-password`, {}],
    ['GET', '/admin/organizations', undefined],
    ['POST', '/admin/organizations', { name: 'Mine', ownerName: 'Me', ownerEmail: 'me@example.com' }],
    ['PATCH', `/admin/organizations/${orgB.id}`, { status: 'suspended' }],
    ['POST', `/admin/organizations/${orgB.id}/reset-owner-password`, {}],
    ['PUT', '/agents/text/settings', { baseVersion: 1, mode: 'auto', textModel: '', imageModel: '', instructions: '', examples: [] }],
  ] as const) {
    const res = await call(method, url, { body, cookie: memberCookie });
    assert.equal(res.status, 403, `member on ${method} ${url}: ${JSON.stringify(res.body)}`);
  }
  assert.equal((await call('GET', '/agents', { cookie: memberCookie })).status, 200, 'a member still sees the Agents page');
  assert.equal((await call('GET', '/projects', { cookie: memberCookie })).status, 200, 'and works on thumbnails');
});

test('suspending an organisation signs its people out; reopening lets them back; the admin resets a lost owner phone', async () => {
  const suspended = await call<OrganizationSummary>('PATCH', `/admin/organizations/${orgB.id}`, { body: { status: 'suspended' }, cookie: adminCookie });
  assert.equal(suspended.body.data.status, 'suspended');
  assert.equal((await call('GET', '/projects', { cookie: memberCookie })).status, 401);
  assert.equal((await call('GET', '/team', { cookie: ownerCookie })).status, 401);
  assert.equal((await signIn('minh@example.com', PASSWORD)).body.error?.code, 'ACCOUNT_DISABLED');
  await call('PATCH', `/admin/organizations/${orgB.id}`, { body: { status: 'active' }, cookie: adminCookie });
  assert.equal((await signIn('minh@example.com', PASSWORD)).status, 200);

  const reset = await call<TemporaryPassword>('POST', `/admin/organizations/${orgB.id}/reset-owner-password`, { body: { resetTotp: true }, cookie: adminCookie });
  assert.equal(reset.status, 200);
  assert.equal(reset.body.data.email, ownerEmail);
  assert.ok(ownerSecret);
  const old = await signIn(ownerEmail, PASSWORD, totpCode(ownerSecret, totpStep(Date.now()) + 1));
  assert.equal(old.status, 401, 'the old password no longer works');
  const fresh = await activate(ownerEmail, reset.body.data.temporaryPassword, true);
  assert.equal((await call('GET', '/team', { cookie: fresh.cookie })).status, 200, 'the owner is back with a new phone');

  const kinds = (await db.select({ kind: schema.accountEvents.kind }).from(schema.accountEvents).where(inArray(schema.accountEvents.kind, ['organization_created', 'organization_suspended', 'organization_reopened', 'account_disabled', 'account_enabled', 'password_reset', 'totp_reset']))).map((r) => r.kind);
  for (const kind of ['organization_created', 'organization_suspended', 'organization_reopened', 'account_disabled', 'account_enabled', 'password_reset', 'totp_reset']) {
    assert.ok(kinds.includes(kind), `account log has ${kind}`);
  }
});
