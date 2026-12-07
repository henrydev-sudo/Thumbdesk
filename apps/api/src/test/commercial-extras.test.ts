/**
 * The commercial edition's last pieces (docs/09): an organisation's own AI keys (sealed, used
 * instead of the server's, charged only the software fee, left out of DIGINOVATE's cost), the
 * monthly allowance refill, and "Forgot password?" by email through a fake SMTP server on this
 * machine. Stub models: no network, no keys. Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type Anthropic from '@anthropic-ai/sdk';
import type { FastifyInstance } from 'fastify';

/** A mail server that accepts everything and keeps what it was sent (no TLS: it is on this machine). */
const mails: Array<{ from: string; to: string; data: string }> = [];
const smtpServer = net.createServer((socket) => {
  let buffer = '';
  let isData = false;
  let current = { from: '', to: '', data: '' };
  socket.write('220 fake ESMTP\r\n');
  socket.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    for (;;) {
      if (isData) {
        const end = buffer.indexOf('\r\n.\r\n');
        if (end < 0) return;
        current.data = buffer.slice(0, end);
        buffer = buffer.slice(end + 5);
        isData = false;
        mails.push(current);
        current = { from: '', to: '', data: '' };
        socket.write('250 queued\r\n');
        continue;
      }
      const end = buffer.indexOf('\r\n');
      if (end < 0) return;
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (line.startsWith('EHLO')) socket.write('250-fake\r\n250 AUTH PLAIN\r\n');
      else if (line.startsWith('AUTH PLAIN')) socket.write('235 ok\r\n');
      else if (line.startsWith('MAIL FROM:')) {
        current.from = line.slice(10);
        socket.write('250 ok\r\n');
      } else if (line.startsWith('RCPT TO:')) {
        current.to = line.slice(8);
        socket.write('250 ok\r\n');
      } else if (line === 'DATA') {
        isData = true;
        socket.write('354 go\r\n');
      } else if (line === 'QUIT') socket.end('221 bye\r\n');
      else socket.write('500 what\r\n');
    }
  });
});
await new Promise<void>((resolve) => smtpServer.listen(0, '127.0.0.1', resolve));
const smtpPort = (smtpServer.address() as net.AddressInfo).port;

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
process.env.REAL_AGENTS = 'brief';
process.env.TEXT_PROVIDER = 'claude-api';
// Placeholders that satisfy env.ts; the stubs below never send them anywhere.
process.env.ANTHROPIC_API_KEY = 'stub-server-key';
process.env.CLAUDE_MODEL = 'stub-model';
process.env.FAL_KEY = '';
process.env.AUTH_MODE = 'accounts';
process.env.TOTP_ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.SMTP_URL = `smtp://mailer:secret@127.0.0.1:${smtpPort}`;
process.env.MAIL_FROM = 'ThumbDesk <no-reply@example.com>';
process.env.APP_URL = 'https://thumbdesk.example.com/';

const { configureFonts } = await import('../lib/render/fonts.js');
configureFonts();
const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const { eq } = await import('drizzle-orm');
const schema = await import('../db/schema.js');
const providers = await import('../modules/agents/providers/index.js');
const { recordModelUsage } = await import('../modules/agents/usage-meter.js');
const credits = await import('../modules/credits/credits.service.js');
const aiKeys = await import('../modules/ai-keys/ai-keys.service.js');
const { clearAiKeyCache } = await import('../modules/ai-keys/ai-keys.cache.js');
const { createAccount } = await import('../modules/auth/auth.service.js');
const { buildMessage, sendMail, parseSmtpUrl } = await import('../lib/smtp.js');
const { base32Decode, totpCode, totpStep } = await import('../lib/totp.js');

type AgentRun = import('@thumbdesk/shared').AgentRun;
type AiKeys = import('@thumbdesk/shared').AiKeys;
type Project = import('@thumbdesk/shared').Project;
type TeamMember = import('@thumbdesk/shared').TeamMember;
type CreditSummary = import('@thumbdesk/shared').CreditSummary;
type CreditPrices = import('@thumbdesk/shared').CreditPrices;
type OrganizationUsage = import('@thumbdesk/shared').OrganizationUsage;
type CreateOrganizationResult = import('@thumbdesk/shared').CreateOrganizationResult;
type TemporaryPassword = import('@thumbdesk/shared').TemporaryPassword;
type SessionInfo = import('@thumbdesk/shared').SessionInfo;

const BRIEF = { emotion: 'surprised', maxWords: 2, mainColor: 'red', mustHave: [], summary: 'ngạc nhiên · tối đa 2 từ' };

/** The server's own model (no organisation key): counts its calls. */
let serverCalls = 0;
/** The Claude API as an organisation's key reaches it: the keys and models it was called with. */
const ownKeyCalls: Array<{ apiKey: string; model: string }> = [];
providers.setProvidersForTests({
  text: {
    async generate(request) {
      serverCalls++;
      recordModelUsage({ model: 'stub-model-20261201', inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0 });
      return request.schema.parse(BRIEF);
    },
  },
  ownClaudeClient: (apiKey: string) =>
    ({
      beta: {
        messages: {
          async parse(body: { model: string }) {
            ownKeyCalls.push({ apiKey, model: body.model });
            return { model: 'stub-model-20261201', usage: { input_tokens: 2000, output_tokens: 300, cache_read_input_tokens: 0 }, stop_reason: 'end_turn', parsed_output: BRIEF };
          },
        },
      },
    }) as unknown as Anthropic,
});

const PASSWORD = 'correct horse battery 42';
const NEW_PASSWORD = 'violet lantern river 77';
const OWN_KEY = 'sk-ant-test-0000000000000000000wxyz';
type Res<T> = { status: number; body: { data: T; error?: { code: string; message: string } }; cookie: string | null };
let app: FastifyInstance;
let ip = 0;

async function call<T = unknown>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, options: { body?: unknown; cookie?: string | null } = {}): Promise<Res<T>> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(options.body !== undefined ? { payload: options.body as object } : {}),
    headers: options.cookie ? { cookie: options.cookie } : {},
    remoteAddress: `10.4.0.${++ip % 250}`,
  });
  const header = res.headers['set-cookie'];
  const pair = (typeof header === 'string' ? header : Array.isArray(header) ? header[0] : undefined)?.split(';')[0] ?? null;
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {}, cookie: pair && !pair.endsWith('=') ? pair : null };
}

async function activate(email: string, temporaryPassword: string, withTotp: boolean): Promise<string> {
  const login = await call('POST', '/auth/login', { body: { email, password: temporaryPassword } });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const changed = await call('POST', '/auth/password', { body: { currentPassword: temporaryPassword, newPassword: PASSWORD }, cookie: login.cookie });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  if (!withTotp) return changed.cookie ?? '';
  const setup = await call<{ secret: string }>('POST', '/auth/totp/setup', { cookie: changed.cookie });
  const enabled = await call('POST', '/auth/totp/enable', { body: { code: totpCode(base32Decode(setup.body.data.secret), totpStep(Date.now())) }, cookie: changed.cookie });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  return enabled.cookie ?? '';
}

let adminCookie = '';
let ownerCookie = '';
let memberCookie = '';
let orgId = '';
let member: TeamMember;
let projectId = '';

const summaryOf = async (cookie: string) => (await call<CreditSummary>('GET', '/credits/summary', { cookie })).body.data;

async function runBrief(cookie: string): Promise<AgentRun> {
  const started = await call<AgentRun>('POST', `/projects/${projectId}/agent-runs`, { body: { agentId: 'brief' }, cookie });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let i = 0; i < 300; i++) {
    const now = (await call<AgentRun>('GET', `/agent-runs/${started.body.data.id}`, { cookie })).body.data;
    if (now.status !== 'running') return now;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('run never finished');
}

const runRow = async (runId: string) => (await db.select().from(schema.agentRuns).where(eq(schema.agentRuns.id, runId)))[0];

async function untilMails(count: number): Promise<void> {
  for (let i = 0; i < 300 && mails.length < count; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(mails.length, count, 'the expected emails did not arrive');
}

function bodyOf(data: string): string {
  const [, encoded = ''] = data.split('\r\n\r\n');
  return Buffer.from(encoded.replace(/\r\n/g, ''), 'base64').toString('utf8');
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
  const admin = await createAccount({ name: 'Ops', email: 'ops@example.com', role: 'platform_admin', organizationId: null }, null, { ip: null, userAgent: null });
  adminCookie = await activate('ops@example.com', admin.temporaryPassword, true);
  const made = await call<CreateOrganizationResult>('POST', '/admin/organizations', { body: { name: 'Studio K', ownerName: 'Kim Owner', ownerEmail: 'kim@example.com' }, cookie: adminCookie });
  orgId = made.body.data.organization.id;
  ownerCookie = await activate('kim@example.com', made.body.data.owner.temporaryPassword, true);
  const added = await call<{ member: TeamMember; password: TemporaryPassword }>('POST', '/team/members', { body: { name: 'Minh Designer', email: 'minh@example.com' }, cookie: ownerCookie });
  member = added.body.data.member;
  memberCookie = await activate('minh@example.com', added.body.data.password.temporaryPassword, false);
  projectId = (await call<Project>('POST', '/projects', { body: { fileName: 'extras' }, cookie: ownerCookie })).body.data.id;
  await call('PATCH', `/projects/${projectId}`, { body: { description: 'Xe nằm kho nổ máy', videoTitle: 'Xe nằm kho 20 năm nổ máy lại' }, cookie: ownerCookie });
  const prices = await call<CreditPrices>('PUT', '/admin/credit-prices', {
    body: { baseVersion: 0, prices: {}, ownKeyPercent: 30, modelPrices: { 'stub-model': { inputUsdPerMTok: 3, outputUsdPerMTok: 15, cacheReadUsdPerMTok: 0.3 } } },
    cookie: adminCookie,
  });
  assert.equal(prices.status, 200, JSON.stringify(prices.body));
  assert.equal(prices.body.data.ownKeyPercent, 30);
  const granted = await call('POST', `/admin/organizations/${orgId}/credits`, { body: { kind: 'grant', amountMc: 1000, reference: 'UNC-9', idempotencyKey: randomUUID() }, cookie: adminCookie });
  assert.equal(granted.status, 201, JSON.stringify(granted.body));
});

after(async () => {
  await app?.close();
  await sqlClient.end();
  smtpServer.close();
});

test("an organisation's own Claude key is sealed, used instead of the server's, charged the software fee and kept out of DIGINOVATE's cost", async () => {
  const empty = await call<AiKeys>('GET', '/team/ai-keys', { cookie: ownerCookie });
  assert.equal(empty.status, 200, JSON.stringify(empty.body));
  assert.deepEqual(empty.body.data, { anthropic: null, fal: null, ownKeyPercent: 30 });
  assert.equal((await call('GET', '/team/ai-keys', { cookie: memberCookie })).status, 403, 'only the owner manages keys');
  assert.equal((await call('PUT', '/team/ai-keys/anthropic', { body: { key: 'not-a-claude-key-at-all-0000' }, cookie: ownerCookie })).status, 400);

  const saved = await call<AiKeys>('PUT', '/team/ai-keys/anthropic', { body: { key: OWN_KEY }, cookie: ownerCookie });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.data.anthropic, 'wxyz', 'only the last four characters come back');
  const [stored] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId));
  assert.ok(stored?.anthropicKeyEnc?.startsWith('v1.'));
  assert.ok(!stored?.anthropicKeyEnc?.includes(OWN_KEY), 'the key is not stored in clear');
  const events = await db.select().from(schema.accountEvents).where(eq(schema.accountEvents.kind, 'ai_key_set'));
  assert.equal(events.length, 1);
  assert.ok(!JSON.stringify(events[0]?.details).includes(OWN_KEY), 'the log holds no key');

  const summary = await summaryOf(memberCookie);
  assert.equal(summary.prices.brief, 3, '30 percent of 0.01 credit');
  assert.deepEqual(summary.ownKeyKeys.includes('brief'), true);

  const before = serverCalls;
  const run = await runBrief(memberCookie);
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.equal(serverCalls, before, "the server's model was not used");
  assert.deepEqual(ownKeyCalls.at(-1), { apiKey: OWN_KEY, model: 'stub-model' });
  const row = await runRow(run.id);
  assert.equal(row?.usesOwnKey, true);
  assert.equal(row?.creditMc, 3);
  assert.equal(row?.inputTokens, 2000);

  const usage = await call<{ organizations: OrganizationUsage[] }>('GET', '/admin/usage', { cookie: adminCookie });
  const mine = usage.body.data.organizations.find((o) => o.organizationId === orgId);
  assert.equal(mine?.revenueMc, 3);
  assert.equal(mine?.costMicroUsd, 0, "the model cost was the organisation's, not DIGINOVATE's");
  assert.equal(mine?.isLedgerSound, true, mine?.ledgerProblems.join(' '));

  // After a restart the key opens again from the database.
  clearAiKeyCache();
  assert.equal((await summaryOf(memberCookie)).prices.brief, 10);
  assert.equal(await aiKeys.loadAiKeys(), 1);
  assert.equal((await summaryOf(memberCookie)).prices.brief, 3);

  const removed = await call<AiKeys>('DELETE', '/team/ai-keys/anthropic', { cookie: ownerCookie });
  assert.equal(removed.body.data.anthropic, null);
  assert.equal((await summaryOf(memberCookie)).prices.brief, 10);
  const back = await runBrief(memberCookie);
  assert.equal(back.status, 'done', back.errorMessage ?? '');
  assert.equal(serverCalls, before + 1, "without the key the server's model answers again");
  assert.equal((await runRow(back.id))?.usesOwnKey, false);
});

test('a monthly allowance is topped back up once on the first day of the next month', async () => {
  const set = await call<TeamMember>('PUT', `/team/members/${member.id}/allowance`, { body: { hasLimit: true, balanceMc: 50, isMonthly: true }, cookie: ownerCookie });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.deepEqual([set.body.data.allowanceMc, set.body.data.monthlyAllowanceMc], [50, 50]);
  const run = await runBrief(memberCookie);
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.equal((await summaryOf(memberCookie)).allowanceMc, 40);

  assert.equal(await credits.refillMonthlyAllowances(new Date()), 0, 'set by hand this month: no refill yet');
  const nextMonth = new Date();
  nextMonth.setUTCDate(1);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  assert.equal(await credits.refillMonthlyAllowances(nextMonth), 1);
  assert.equal((await summaryOf(memberCookie)).allowanceMc, 50);
  assert.equal(await credits.refillMonthlyAllowances(nextMonth), 0, 'once a month');
  const refills = await db.select().from(schema.creditEntries).where(eq(schema.creditEntries.idempotencyKey, `allowance-month:${member.id}:${credits.allowanceMonth(nextMonth)}`));
  assert.deepEqual(refills.map((r) => [r.kind, r.amountMc]), [['allocate', 10]]);

  const removed = await call<TeamMember>('PUT', `/team/members/${member.id}/allowance`, { body: { hasLimit: false }, cookie: ownerCookie });
  assert.deepEqual([removed.body.data.allowanceMc, removed.body.data.monthlyAllowanceMc], [null, null]);
  assert.equal((await call<{ organizations: OrganizationUsage[] }>('GET', '/admin/usage', { cookie: adminCookie })).body.data.organizations.find((o) => o.organizationId === orgId)?.isLedgerSound, true);
});

test('forgot password: the same answer for any email, a link that works once, every session ended, two-step sign-in kept', async () => {
  const session = await call<SessionInfo>('GET', '/auth/session');
  assert.equal(session.body.data.canResetByEmail, true);

  const unknown = await call('POST', '/auth/password-reset/request', { body: { email: 'nobody@example.com' } });
  assert.equal(unknown.status, 202);
  const known = await call('POST', '/auth/password-reset/request', { body: { email: 'MINH@example.com' } });
  assert.equal(known.status, 202);
  assert.deepEqual(known.body, unknown.body, 'no way to tell which email has an account');
  await untilMails(1);
  const mail = mails[0];
  assert.ok(mail);
  assert.equal(mail.to, '<minh@example.com>');
  const text = bodyOf(mail.data);
  const token = /https:\/\/thumbdesk\.example\.com\/reset-password#token=([\w-]{43})/.exec(text)?.[1];
  assert.ok(token, text);
  assert.match(mail.data, /Subject: =\?UTF-8\?B\?/);

  assert.equal((await call('POST', '/auth/password-reset/confirm', { body: { token: 'x'.repeat(43), newPassword: NEW_PASSWORD } })).status, 400);
  const confirmed = await call('POST', '/auth/password-reset/confirm', { body: { token, newPassword: NEW_PASSWORD } });
  assert.equal(confirmed.status, 204, JSON.stringify(confirmed.body));
  assert.equal((await call('GET', '/credits/summary', { cookie: memberCookie })).status, 401, 'the old session ended');
  assert.equal((await call('POST', '/auth/password-reset/confirm', { body: { token, newPassword: 'another long password 9' } })).status, 400, 'a link works once');
  assert.equal((await call('POST', '/auth/login', { body: { email: 'minh@example.com', password: PASSWORD } })).status, 401);
  const login = await call<{ status: string }>('POST', '/auth/login', { body: { email: 'minh@example.com', password: NEW_PASSWORD } });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const info = await call<SessionInfo>('GET', '/auth/session', { cookie: login.cookie });
  assert.ok(info.body.data.notices.some((n) => n.kind === 'password_reset_by_email'));

  // The owner has two-step sign-in: a reset changes the password, not the second step.
  await call('POST', '/auth/password-reset/request', { body: { email: 'kim@example.com' } });
  await untilMails(2);
  const ownerToken = /#token=([\w-]{43})/.exec(bodyOf(mails[1]?.data ?? ''))?.[1];
  assert.ok(ownerToken);
  assert.equal((await call('POST', '/auth/password-reset/confirm', { body: { token: ownerToken, newPassword: NEW_PASSWORD } })).status, 204);
  const ownerLogin = await call<{ status: string }>('POST', '/auth/login', { body: { email: 'kim@example.com', password: NEW_PASSWORD } });
  assert.equal(ownerLogin.body.data.status, 'code_required');

  // Three emails an hour per address: later requests answer the same and send nothing.
  for (let i = 0; i < 4; i++) assert.equal((await call('POST', '/auth/password-reset/request', { body: { email: 'kim@example.com' } })).status, 202);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(mails.length, 4, 'two more emails for the owner, then nothing');
});

test('mail: a line break cannot add a header, and a line starting with a dot survives', async () => {
  assert.throws(() => buildMessage({ from: 'a@example.com', to: 'b@example.com', subject: 'Hi\r\nBcc: x@example.com', text: 'x' }), /line break/);
  await sendMail(parseSmtpUrl(`smtp://127.0.0.1:${smtpPort}`), { from: 'a@example.com', to: 'b@example.com', subject: 'Dots', text: '.\n..hidden' });
  const last = mails.at(-1);
  assert.equal(bodyOf(last?.data ?? ''), '.\r\n..hidden');
  await assert.rejects(sendMail(parseSmtpUrl('smtp://mail.example.invalid:2525'), { from: 'a@example.com', to: 'b@example.com', subject: 'x', text: 'x' }));
});
