/**
 * Sign-in in accounts mode (docs/09 section 3 and the level 1 checklist in section 9):
 * temporary passwords, session cookies, two-step sign-in, recovery codes, attempt limits,
 * session fixation and idle expiry. Uses TEST_DATABASE_URL (wiped and migrated here).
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
const { eq, sql } = await import('drizzle-orm');
const schema = await import('../db/schema.js');
const { createAccount } = await import('../modules/auth/auth.service.js');
const { base32Decode, totpCode, totpStep } = await import('../lib/totp.js');
const { DIGINOVATE_ORG_ID } = await import('../plugins/current-user.js');

type Account = import('@thumbdesk/shared').Account;
type SessionInfo = import('@thumbdesk/shared').SessionInfo;
type Res<T> = { status: number; body: { data: T; error?: { code: string; message: string } }; cookie: string | null; setCookie: string | null };

let app: FastifyInstance;
let ipCounter = 0;
/** Each test signs in from its own address, so the per-address limit of one test does not reach another. */
const freshIp = () => `10.0.0.${++ipCounter}`;

async function call<T>(method: 'GET' | 'POST', url: string, options: { body?: unknown; cookie?: string | null; ip?: string } = {}): Promise<Res<T>> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(options.body !== undefined ? { payload: options.body as object } : {}),
    headers: options.cookie ? { cookie: options.cookie } : {},
    remoteAddress: options.ip ?? '10.9.9.9',
  });
  const header = res.headers['set-cookie'];
  const setCookie = typeof header === 'string' ? header : Array.isArray(header) ? (header[0] ?? null) : null;
  const pair = setCookie?.split(';')[0] ?? null;
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {}, cookie: pair && !pair.endsWith('=') ? pair : null, setCookie };
}

async function newOwner(): Promise<{ email: string; temporaryPassword: string; account: Account }> {
  const email = `owner-${randomBytes(4).toString('hex')}@example.com`;
  const made = await createAccount({ name: 'Test Owner', email, role: 'org_owner', organizationId: DIGINOVATE_ORG_ID }, null, { ip: null, userAgent: null });
  return { email, ...made };
}

async function newMember(): Promise<{ email: string; temporaryPassword: string; account: Account }> {
  const email = `member-${randomBytes(4).toString('hex')}@example.com`;
  const made = await createAccount({ name: 'Test Member', email, role: 'member', organizationId: DIGINOVATE_ORG_ID }, null, { ip: null, userAgent: null });
  return { email, ...made };
}

const NEW_PASSWORD = 'correct horse battery 42';

/** Signs in with the temporary password and picks a real one. Returns the new cookie. */
async function activate(email: string, temporaryPassword: string, ip = freshIp()): Promise<string> {
  const login = await call<{ status: string }>('POST', '/auth/login', { body: { email, password: temporaryPassword }, ip });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const changed = await call<Account>('POST', '/auth/password', { body: { currentPassword: temporaryPassword, newPassword: NEW_PASSWORD }, cookie: login.cookie, ip });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.ok(changed.cookie);
  return changed.cookie;
}

/** Turns on two-step sign-in; returns the secret and the recovery codes. */
async function enrol(cookie: string): Promise<{ secret: Buffer; recoveryCodes: string[]; cookie: string }> {
  const setup = await call<{ secret: string; uri: string; qrSvg: string }>('POST', '/auth/totp/setup', { cookie });
  assert.equal(setup.status, 200);
  const secret = base32Decode(setup.body.data.secret);
  const enabled = await call<{ recoveryCodes: string[] }>('POST', '/auth/totp/enable', { body: { code: totpCode(secret, totpStep(Date.now())) }, cookie });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  assert.ok(enabled.cookie);
  return { secret, recoveryCodes: enabled.body.data.recoveryCodes, cookie: enabled.cookie };
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
});

after(async () => {
  await app.close();
  await sqlClient.end();
});

test('signed out, only the public routes answer', async () => {
  assert.equal((await call('GET', '/projects')).status, 401);
  assert.equal((await call('GET', '/health')).status, 200);
  const info = await call<SessionInfo>('GET', '/auth/session');
  assert.equal(info.status, 200);
  assert.equal(info.body.data.mode, 'accounts');
  assert.equal(info.body.data.account, null);
});

test('passwords are stored as Argon2id m=64MB t=3 p=1, never as text', async () => {
  const { email, temporaryPassword } = await newOwner();
  const [row] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  assert.match(row?.passwordHash ?? '', /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  const dump = await sqlClient.unsafe(`SELECT row_to_json(u)::text AS j FROM users u`);
  for (const r of dump) assert.ok(!String(r.j).includes(temporaryPassword));
  // A wrong sign-in logs the attempt, not what was typed.
  await call('POST', '/auth/login', { body: { email, password: 'wrong-but-secret-123' }, ip: freshIp() });
  const events = await sqlClient.unsafe(`SELECT row_to_json(e)::text AS j FROM account_events e`);
  for (const e of events) assert.ok(!String(e.j).includes('wrong-but-secret-123') && !String(e.j).includes(temporaryPassword));
});

test('a temporary password only opens the change-password step, then stops working', async () => {
  const { email, temporaryPassword } = await newMember();
  const ip = freshIp();
  const login = await call<{ status: string; account: Account }>('POST', '/auth/login', { body: { email, password: temporaryPassword }, ip });
  assert.equal(login.status, 200);
  assert.equal(login.body.data.account.mustChangePassword, true);
  assert.match(login.setCookie ?? '', /HttpOnly/);
  assert.match(login.setCookie ?? '', /SameSite=Lax/);
  const blocked = await call('GET', '/projects', { cookie: login.cookie });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error?.code, 'ACCOUNT_SETUP_REQUIRED');

  const weak = await call('POST', '/auth/password', { body: { currentPassword: temporaryPassword, newPassword: 'short' }, cookie: login.cookie, ip });
  assert.equal(weak.status, 400);
  const changed = await call<Account>('POST', '/auth/password', { body: { currentPassword: temporaryPassword, newPassword: NEW_PASSWORD }, cookie: login.cookie, ip });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.cookie, login.cookie, 'a new session id after the change');
  assert.equal((await call('GET', '/projects', { cookie: login.cookie })).status, 401, 'the old session ended');
  assert.equal((await call('GET', '/projects', { cookie: changed.cookie })).status, 200);

  const again = await call('POST', '/auth/login', { body: { email, password: temporaryPassword }, ip });
  assert.equal(again.status, 401, 'the temporary password no longer works');
  assert.equal((await call('POST', '/auth/login', { body: { email, password: NEW_PASSWORD }, ip })).status, 200);
});

test('a temporary password expires after three days', async () => {
  const { email, temporaryPassword } = await newMember();
  await db.update(schema.users).set({ tempPasswordExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.users.email, email));
  const login = await call('POST', '/auth/login', { body: { email, password: temporaryPassword }, ip: freshIp() });
  assert.equal(login.status, 401);
});

test('an owner must set up two-step sign-in; the code then works once', async () => {
  const { email, temporaryPassword } = await newOwner();
  const cookie = await activate(email, temporaryPassword);
  const blocked = await call('GET', '/projects', { cookie });
  assert.equal(blocked.status, 403);
  assert.match(blocked.body.error?.message ?? '', /2 bước/);

  const setup = await call<{ secret: string; uri: string; qrSvg: string }>('POST', '/auth/totp/setup', { cookie });
  assert.match(setup.body.data.uri, /^otpauth:\/\/totp\/ThumbDesk:/);
  assert.match(setup.body.data.qrSvg, /^<svg/);
  const wrong = await call('POST', '/auth/totp/enable', { body: { code: '000000' }, cookie });
  assert.equal(wrong.status, 401);
  const secret = base32Decode(setup.body.data.secret);
  const enabled = await call<{ recoveryCodes: string[]; account: Account }>('POST', '/auth/totp/enable', { body: { code: totpCode(secret, totpStep(Date.now())) }, cookie });
  assert.equal(enabled.status, 200);
  assert.equal(enabled.body.data.recoveryCodes.length, 10);
  assert.equal(enabled.body.data.account.needsTotpSetup, false);
  assert.equal((await call('GET', '/projects', { cookie: enabled.cookie })).status, 200);
  const stored = await sqlClient.unsafe(`SELECT totp_secret_enc FROM users WHERE email = '${email}'`);
  assert.ok(!String(stored[0]?.totp_secret_enc).includes(setup.body.data.secret), 'the secret is stored encrypted');

  const ip = freshIp();
  const first = await call<{ status: string }>('POST', '/auth/login', { body: { email, password: NEW_PASSWORD }, ip });
  assert.equal(first.status, 200);
  assert.equal(first.body.data.status, 'code_required');
  assert.equal(first.cookie, null, 'no session before the code');
  const bad = await call('POST', '/auth/login', { body: { email, password: NEW_PASSWORD, code: '123456' }, ip });
  assert.equal(bad.status, 401);
  // The step used to enable it is spent; the next step's code is accepted (one step of drift).
  const code = totpCode(secret, totpStep(Date.now()) + 1);
  const ok = await call<{ status: string }>('POST', '/auth/login', { body: { email, password: NEW_PASSWORD, code }, ip });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.status, 'signed_in');
  const replay = await call('POST', '/auth/login', { body: { email, password: NEW_PASSWORD, code }, ip });
  assert.equal(replay.status, 401, 'the same code does not work twice');
});

test('a recovery code signs in once, and the person is told at the next sign-in', async () => {
  const { email, temporaryPassword } = await newOwner();
  const { recoveryCodes, secret } = await enrol(await activate(email, temporaryPassword));
  const ip = freshIp();
  const code = recoveryCodes[0] ?? '';
  const ok = await call<{ status: string; account: Account }>('POST', '/auth/login', { body: { email, password: NEW_PASSWORD, code: code.toLowerCase() }, ip });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.account.recoveryCodesLeft, 9);
  assert.equal((await call('POST', '/auth/login', { body: { email, password: NEW_PASSWORD, code }, ip })).status, 401);

  const withCode = await call<SessionInfo>('GET', '/auth/session', { cookie: ok.cookie });
  assert.ok(withCode.body.data.notices.some((n) => n.kind === 'recovery_code_used'));
  // The next sign-in hears about the failed try made with the spent code.
  const next = await call('POST', '/auth/login', { body: { email, password: NEW_PASSWORD, code: totpCode(secret, totpStep(Date.now()) + 1) }, ip });
  const info = await call<SessionInfo>('GET', '/auth/session', { cookie: next.cookie });
  assert.ok(info.body.data.notices.some((n) => n.kind === 'failed_sign_ins'));
});

test('five wrong passwords lock the email; 100 tries check the password only five times', async () => {
  const { email, temporaryPassword } = await newMember();
  const ip = freshIp();
  const statuses: number[] = [];
  for (let i = 0; i < 100; i++) statuses.push((await call('POST', '/auth/login', { body: { email, password: `wrong-${i}-password` }, ip })).status);
  assert.equal(statuses.filter((s) => s === 401).length, 5);
  assert.equal(statuses.filter((s) => s === 429).length, 95);
  const right = await call('POST', '/auth/login', { body: { email, password: temporaryPassword }, ip });
  assert.equal(right.status, 429, 'even the right password waits');
  assert.match(right.body.error?.message ?? '', /chờ/);
  const failures = await sqlClient.unsafe(`SELECT count(*)::int AS n FROM account_events e JOIN users u ON u.id = e.user_id WHERE u.email = '${email}' AND e.kind = 'login_failed'`);
  assert.equal(failures[0]?.n, 5);
});

test('tries made at the same moment cannot slip past the limit', async () => {
  const { email } = await newMember();
  const ip = freshIp();
  const results = await Promise.all(Array.from({ length: 30 }, (_, i) => call('POST', '/auth/login', { body: { email, password: `parallel-${i}-wrong` }, ip })));
  assert.equal(results.filter((r) => r.status === 401).length, 5);
});

test('one address trying many emails is limited too', async () => {
  const ip = freshIp();
  const statuses: number[] = [];
  for (let i = 0; i < 25; i++) statuses.push((await call('POST', '/auth/login', { body: { email: `nobody-${i}@example.com`, password: 'whatever-password' }, ip })).status);
  assert.equal(statuses.filter((s) => s === 401).length, 20);
  assert.equal(statuses.at(-1), 429);
});

test('a session id from before sign-in is never kept (session fixation)', async () => {
  const { email, temporaryPassword } = await newMember();
  const cookie = await activate(email, temporaryPassword);
  // An attacker plants their own valid cookie, or a made-up one, before the victim signs in.
  const planted = await call('POST', '/auth/login', { body: { email, password: NEW_PASSWORD }, cookie, ip: freshIp() });
  assert.ok(planted.cookie);
  assert.notEqual(planted.cookie, cookie);
  assert.equal((await call('GET', '/projects', { cookie })).status, 401, 'the planted session was ended');
  const madeUp = 'td_session=made-up-token-chosen-by-attacker';
  const fresh = await call('POST', '/auth/login', { body: { email, password: NEW_PASSWORD }, cookie: madeUp, ip: freshIp() });
  assert.notEqual(fresh.cookie, madeUp);
  assert.equal((await call('GET', '/projects', { cookie: madeUp })).status, 401);
});

test('sign-out ends the session on the server; 12 hours idle ends it too', async () => {
  const { email, temporaryPassword } = await newMember();
  const cookie = await activate(email, temporaryPassword);
  const out = await call('POST', '/auth/logout', { cookie });
  assert.equal(out.status, 204);
  assert.match(out.setCookie ?? '', /Max-Age=0/);
  assert.equal((await call('GET', '/projects', { cookie })).status, 401);

  const login = await call('POST', '/auth/login', { body: { email, password: NEW_PASSWORD }, ip: freshIp() });
  assert.equal((await call('GET', '/projects', { cookie: login.cookie })).status, 200);
  await db.update(schema.sessions).set({ lastSeenAt: new Date(Date.now() - 13 * 3600 * 1000) }).where(sql`true`);
  assert.equal((await call('GET', '/projects', { cookie: login.cookie })).status, 401);
});

test('a disabled account loses its session and cannot sign in', async () => {
  const { email, temporaryPassword } = await newMember();
  const cookie = await activate(email, temporaryPassword);
  await db.update(schema.users).set({ isDisabled: true }).where(eq(schema.users.email, email));
  assert.equal((await call('GET', '/projects', { cookie })).status, 401);
  const login = await call('POST', '/auth/login', { body: { email, password: NEW_PASSWORD }, ip: freshIp() });
  assert.equal(login.status, 403);
  assert.equal(login.body.error?.code, 'ACCOUNT_DISABLED');
});

test('members may turn two-step sign-in off; owners may not', async () => {
  const member = await newMember();
  const enrolled = await enrol(await activate(member.email, member.temporaryPassword));
  const off = await call<Account>('POST', '/auth/totp/disable', { body: { password: NEW_PASSWORD, code: totpCode(enrolled.secret, totpStep(Date.now()) + 1) }, cookie: enrolled.cookie });
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.equal(off.body.data.hasTotp, false);

  const owner = await newOwner();
  const ownerEnrolled = await enrol(await activate(owner.email, owner.temporaryPassword));
  const refused = await call('POST', '/auth/totp/disable', { body: { password: NEW_PASSWORD, code: totpCode(ownerEnrolled.secret, totpStep(Date.now()) + 1) }, cookie: ownerEnrolled.cookie });
  assert.equal(refused.status, 403);
});

test('the account log cannot be changed', async () => {
  await assert.rejects(sqlClient.unsafe(`UPDATE account_events SET kind = 'x'`), /append-only/);
  await assert.rejects(sqlClient.unsafe(`DELETE FROM account_events`), /append-only/);
});
