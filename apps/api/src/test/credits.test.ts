/**
 * Credits (docs/09 section 4, phase 4): no credits, no run; a failed or stopped run gives its
 * hold back; nothing is charged twice; a member's allowance caps them; a restart releases the
 * holds it cut short; the ledger is append-only and its hash chain shows tampering; tokens and
 * the real cost are written on the run. Stub providers: no network, no keys.
 * Uses TEST_DATABASE_URL (wiped and migrated here).
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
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
process.env.REAL_AGENTS = 'all';
process.env.TEXT_PROVIDER = 'claude-api';
// Placeholders that satisfy env.ts; the stub providers below never send them anywhere.
process.env.ANTHROPIC_API_KEY = 'stub-not-a-key';
process.env.CLAUDE_MODEL = 'stub-model';
process.env.FAL_KEY = 'stub-not-a-key';
process.env.AUTH_MODE = 'accounts';
process.env.TOTP_ENCRYPTION_KEY = randomBytes(32).toString('base64');

const { configureFonts } = await import('../lib/render/fonts.js');
configureFonts();
const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const { eq } = await import('drizzle-orm');
const schema = await import('../db/schema.js');
const providers = await import('../modules/agents/providers/index.js');
const { recordModelUsage } = await import('../modules/agents/usage-meter.js');
const credits = await import('../modules/credits/credits.service.js');
const { createAccount } = await import('../modules/auth/auth.service.js');
const { base32Decode, totpCode, totpStep } = await import('../lib/totp.js');
const { AgentFailure } = await import('../modules/agents/agent-types.js');

type AgentRun = import('@thumbdesk/shared').AgentRun;
type AgentsOverview = import('@thumbdesk/shared').AgentsOverview;
type Project = import('@thumbdesk/shared').Project;
type TeamMember = import('@thumbdesk/shared').TeamMember;
type CreditSummary = import('@thumbdesk/shared').CreditSummary;
type CreditPrices = import('@thumbdesk/shared').CreditPrices;
type OrganizationSummary = import('@thumbdesk/shared').OrganizationSummary;
type CreateOrganizationResult = import('@thumbdesk/shared').CreateOrganizationResult;
type TemporaryPassword = import('@thumbdesk/shared').TemporaryPassword;
type UsageReport = import('@thumbdesk/shared').UsageReport;
type ProjectCredits = import('@thumbdesk/shared').ProjectCredits;
type OrganizationUsage = import('@thumbdesk/shared').OrganizationUsage;

/** How the stub brief model answers the next call: normally, with an error, or only once released. */
let briefMode: 'ok' | 'fail' | 'wait' = 'ok';
let releaseBrief: (() => void) | null = null;
providers.setProvidersForTests({
  text: {
    async generate(request) {
      if (request.purpose !== 'brief') throw new Error(`no stub answer for ${request.purpose}`);
      // As the Claude provider does: the tokens are counted before the answer is checked.
      recordModelUsage({ model: 'stub-model-20261201', inputTokens: 1000, outputTokens: 200, cacheReadTokens: 500 });
      if (briefMode === 'fail') throw new AgentFailure('Mô hình không trả lời.');
      if (briefMode === 'wait') await new Promise<void>((resolve) => (releaseBrief = resolve));
      return request.schema.parse({ emotion: 'surprised', maxWords: 2, mainColor: 'red', mustHave: [], summary: 'ngạc nhiên · tối đa 2 từ' });
    },
  },
  image: {
    async subjectMask() {
      throw new Error('not used');
    },
  },
});

const PASSWORD = 'correct horse battery 42';
type Res<T> = { status: number; body: { data: T; error?: { code: string; message: string } }; cookie: string | null };
let app: FastifyInstance;
let ip = 0;

async function call<T = unknown>(method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, options: { body?: unknown; cookie?: string | null } = {}): Promise<Res<T>> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(options.body !== undefined ? { payload: options.body as object } : {}),
    headers: options.cookie ? { cookie: options.cookie } : {},
    remoteAddress: `10.3.0.${++ip % 250}`,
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
let org: OrganizationSummary;
let member: TeamMember;
let projectId = '';

const summaryOf = async (cookie: string) => (await call<CreditSummary>('GET', '/credits/summary', { cookie })).body.data;
const grant = (amountMc: number, idempotencyKey = randomUUID()) =>
  call<OrganizationSummary>('POST', `/admin/organizations/${org.id}/credits`, { body: { kind: 'grant', amountMc, reference: 'UNC-0001', idempotencyKey }, cookie: adminCookie });

async function settled(run: AgentRun, cookie: string): Promise<AgentRun> {
  for (let i = 0; i < 200; i++) {
    const now = (await call<AgentRun>('GET', `/agent-runs/${run.id}`, { cookie })).body.data;
    if (now.status !== 'running') return now;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`run ${run.id} never finished`);
}

async function briefVersion(): Promise<number> {
  const overview = await call<AgentsOverview>('GET', '/agents', { cookie: ownerCookie });
  return overview.body.data.agents.find((a) => a.agentId === 'brief')?.settings.version ?? 0;
}

/** Waits until the stub brief model holds its answer; returns what lets it answer. */
async function untilWaiting(): Promise<() => void> {
  for (let i = 0; i < 400 && !releaseBrief; i++) await new Promise((r) => setTimeout(r, 5));
  const release: (() => void) | null = releaseBrief;
  assert.ok(release, 'the brief model was never asked');
  return release;
}

const startBrief = (cookie: string) => call<AgentRun>('POST', `/projects/${projectId}/agent-runs`, { body: { agentId: 'brief' }, cookie });
const ledgerOf = (runId: string) => db.select().from(schema.creditEntries).where(eq(schema.creditEntries.agentRunId, runId)).orderBy(schema.creditEntries.seq);
const runRow = async (runId: string) => (await db.select().from(schema.agentRuns).where(eq(schema.agentRuns.id, runId)))[0];

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
  const admin = await createAccount({ name: 'Ops', email: 'ops@example.com', role: 'platform_admin', organizationId: null }, null, { ip: null, userAgent: null });
  adminCookie = await activate('ops@example.com', admin.temporaryPassword, true);
  const made = await call<CreateOrganizationResult>('POST', '/admin/organizations', { body: { name: 'Studio C', ownerName: 'Chi Owner', ownerEmail: 'chi@example.com' }, cookie: adminCookie });
  org = made.body.data.organization;
  ownerCookie = await activate('chi@example.com', made.body.data.owner.temporaryPassword, true);
  const added = await call<{ member: TeamMember; password: TemporaryPassword }>('POST', '/team/members', { body: { name: 'Lan Designer', email: 'lan@example.com' }, cookie: ownerCookie });
  member = added.body.data.member;
  memberCookie = await activate('lan@example.com', added.body.data.password.temporaryPassword, false);
  projectId = (await call<Project>('POST', '/projects', { body: { fileName: 'credits' }, cookie: ownerCookie })).body.data.id;
  await call('PATCH', `/projects/${projectId}`, { body: { description: 'Xe nằm kho nổ máy', videoTitle: 'Xe nằm kho 20 năm nổ máy lại' }, cookie: ownerCookie });
  // Model prices so the real cost of each run can be worked out (USD per million tokens).
  const prices = await call<CreditPrices>('PUT', '/admin/credit-prices', { body: { baseVersion: 0, prices: {}, modelPrices: { 'stub-model': { inputUsdPerMTok: 3, outputUsdPerMTok: 15, cacheReadUsdPerMTok: 0.3 } } }, cookie: adminCookie });
  assert.equal(prices.status, 200, JSON.stringify(prices.body));
  assert.equal(prices.body.data.version, 1);
  assert.equal(prices.body.data.prices.brief, 10, 'the trial prices carry over');
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('without credits a real agent does not start, and the refusal says how much is left and who adds more', async () => {
  const summary = await summaryOf(ownerCookie);
  assert.equal(summary.isBillingOn, true);
  assert.equal(summary.spendableMc, 0);
  assert.equal(summary.prices.brief, 10);
  assert.ok(!summary.freeKeys.includes('brief'), 'the brief agent runs for real here');
  const refused = await startBrief(ownerCookie);
  assert.equal(refused.status, 402);
  assert.equal(refused.body.error?.code, 'CREDITS_EXHAUSTED');
  assert.equal(refused.body.error?.message, 'Tổ chức còn 0.00 credit, việc này cần 0.01. Bạn liên hệ DIGINOVATE để mua thêm.');
  const fromMember = await startBrief(memberCookie);
  assert.match(fromMember.body.error?.message ?? '', /nhờ chủ tổ chức mua thêm/);
  assert.equal((await db.select().from(schema.agentRuns).where(eq(schema.agentRuns.projectId, projectId))).length, 0, 'no run was created');
});

test('the admin grants credits once per idempotency key; others cannot grant or change prices', async () => {
  const key = randomUUID();
  const first = await grant(100, key);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.data.balanceMc, 100);
  assert.equal((await grant(100, key)).body.data.balanceMc, 100, 'a repeated request books nothing');
  assert.equal((await summaryOf(ownerCookie)).spendableMc, 100);
  assert.equal((await call('POST', `/admin/organizations/${org.id}/credits`, { body: { kind: 'grant', amountMc: 5, reference: 'x', idempotencyKey: randomUUID() }, cookie: ownerCookie })).status, 403);
  assert.equal((await call('PUT', '/admin/credit-prices', { body: { baseVersion: 1, prices: { brief: 0 }, modelPrices: {} }, cookie: ownerCookie })).status, 403);
  assert.equal((await call('PUT', '/admin/credit-prices', { body: { baseVersion: 0, prices: { brief: 0 }, modelPrices: {} }, cookie: adminCookie })).status, 409, 'a stale price table is refused');
  const adjust = await call('POST', `/admin/organizations/${org.id}/credits`, { body: { kind: 'adjust', amountMc: -500, reason: 'Sai số chứng từ', idempotencyKey: randomUUID() }, cookie: adminCookie });
  assert.equal(adjust.status, 400, 'an adjustment cannot make the wallet negative');
});

test('a finished run is charged once, with its tokens and real cost on the run', async () => {
  const started = await startBrief(ownerCookie);
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const run = await settled(started.body.data, ownerCookie);
  assert.equal(run.status, 'done', run.errorMessage ?? '');
  assert.equal((await summaryOf(ownerCookie)).organizationBalanceMc, 90);
  const rows = await ledgerOf(run.id);
  assert.deepEqual(rows.map((r) => [r.kind, r.amountMc]), [['hold', -10], ['release', 10], ['spend', -10]]);
  assert.equal(rows[0]?.priceVersion, 1);
  const stored = await runRow(run.id);
  assert.equal(stored?.creditMc, 10);
  assert.equal(stored?.model, 'stub-model-20261201');
  assert.deepEqual([stored?.inputTokens, stored?.outputTokens, stored?.cacheReadTokens], [1000, 200, 500]);
  assert.equal(stored?.costMicroUsd, 1000 * 3 + 200 * 15 + 500 * 0.3, 'priced by the longest matching model name');

  // Settling again (a retry, a second worker) books nothing more.
  const again = await db.transaction((tx) => credits.settle(tx, { agentRunId: run.id }, true));
  assert.equal(again, 0);
  assert.equal((await ledgerOf(run.id)).length, 3);
  assert.equal((await summaryOf(ownerCookie)).organizationBalanceMc, 90);
});

test('a run that fails gives its credits back and still records the tokens it used', async () => {
  briefMode = 'fail';
  try {
    const run = await settled((await startBrief(ownerCookie)).body.data, ownerCookie);
    assert.equal(run.status, 'failed');
    assert.deepEqual((await ledgerOf(run.id)).map((r) => [r.kind, r.amountMc]), [['hold', -10], ['release', 10]]);
    assert.equal((await summaryOf(ownerCookie)).organizationBalanceMc, 90);
    const stored = await runRow(run.id);
    assert.equal(stored?.creditMc, null);
    assert.equal(stored?.inputTokens, 1000, 'a failed answer was still paid for');
  } finally {
    briefMode = 'ok';
  }
});

test('a stopped run gives its credits back', async () => {
  briefMode = 'wait';
  try {
    const started = (await startBrief(ownerCookie)).body.data;
    const release = await untilWaiting();
    assert.equal((await summaryOf(ownerCookie)).organizationBalanceMc, 80, 'the price is held while the agent works');
    assert.equal((await call('POST', `/projects/${projectId}/agent-runs/stop`, { body: {}, cookie: ownerCookie })).status, 200);
    release();
    const run = await settled(started, ownerCookie);
    assert.equal(run.status, 'failed');
    assert.equal((await summaryOf(ownerCookie)).organizationBalanceMc, 90);
  } finally {
    briefMode = 'ok';
    releaseBrief = null;
  }
});

test('a restart releases the holds it cut short, and the run is not charged when it ends after all', async () => {
  briefMode = 'wait';
  try {
    const started = (await startBrief(ownerCookie)).body.data;
    const release = await untilWaiting();
    assert.equal((await summaryOf(ownerCookie)).organizationBalanceMc, 80);
    assert.equal(await credits.releaseOpenHolds(), 1);
    assert.equal((await summaryOf(ownerCookie)).organizationBalanceMc, 90);
    release();
    const run = await settled(started, ownerCookie);
    assert.equal(run.status, 'done');
    assert.deepEqual((await ledgerOf(run.id)).map((r) => r.kind), ['hold', 'release'], 'no spend after the release');
    assert.equal((await summaryOf(ownerCookie)).organizationBalanceMc, 90);
  } finally {
    briefMode = 'ok';
    releaseBrief = null;
  }
});

test('a member with an allowance is capped by it; both wallets pay each run', async () => {
  const set = await call<TeamMember>('PUT', `/team/members/${member.id}/allowance`, { body: { hasLimit: true, balanceMc: 5 }, cookie: ownerCookie });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.deepEqual([set.body.data.hasCreditLimit, set.body.data.allowanceMc], [true, 5]);
  const refused = await startBrief(memberCookie);
  assert.equal(refused.body.error?.code, 'CREDITS_EXHAUSTED');
  assert.equal(refused.body.error?.message, 'Hạn mức của bạn còn 0.005 credit, việc này cần 0.01. Bạn nhờ chủ tổ chức cấp thêm.');

  await call('PUT', `/team/members/${member.id}/allowance`, { body: { hasLimit: true, balanceMc: 30 }, cookie: memberCookie }).then((r) => assert.equal(r.status, 403, 'a member cannot set allowances'));
  await call('PUT', `/team/members/${member.id}/allowance`, { body: { hasLimit: true, balanceMc: 30 }, cookie: ownerCookie });
  const run = await settled((await startBrief(memberCookie)).body.data, memberCookie);
  assert.equal(run.status, 'done');
  const summary = await summaryOf(memberCookie);
  assert.deepEqual([summary.organizationBalanceMc, summary.allowanceMc, summary.spendableMc], [80, 20, 20]);
  const team = (await call<TeamMember[]>('GET', '/team', { cookie: ownerCookie })).body.data;
  assert.equal(team.find((m) => m.id === member.id)?.allowanceMc, 20);

  // Removing the limit takes back what was left; the member then spends from the organisation.
  const removed = await call<TeamMember>('PUT', `/team/members/${member.id}/allowance`, { body: { hasLimit: false }, cookie: ownerCookie });
  assert.deepEqual([removed.body.data.hasCreditLimit, removed.body.data.allowanceMc], [false, null]);
  assert.equal((await summaryOf(memberCookie)).spendableMc, 80);
});

test('a simulated agent costs nothing', async () => {
  const saved = await call('PUT', '/agents/brief/settings', { body: { baseVersion: await briefVersion(), mode: 'simulated', textModel: '', imageModel: '', instructions: '', examples: [] }, cookie: ownerCookie });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  try {
    assert.ok((await summaryOf(ownerCookie)).freeKeys.includes('brief'));
    const run = await settled((await startBrief(ownerCookie)).body.data, ownerCookie);
    assert.equal(run.status, 'done');
    assert.equal((await ledgerOf(run.id)).length, 0);
    assert.equal((await summaryOf(ownerCookie)).organizationBalanceMc, 80);
  } finally {
    await call('PUT', '/agents/brief/settings', { body: { baseVersion: await briefVersion(), mode: 'auto', textModel: '', imageModel: '', instructions: '', examples: [] }, cookie: ownerCookie });
  }
});

test('the ledger is append-only and its hash chain shows a changed row', async () => {
  const checked = await credits.verifyLedger(org.id);
  assert.equal(checked.brokenAt, null);
  assert.ok(checked.entries >= 10);
  await assert.rejects(sqlClient.unsafe(`UPDATE credit_entries SET amount_mc = 1000000 WHERE organization_id = '${org.id}'`), /append-only/);
  await assert.rejects(sqlClient.unsafe(`DELETE FROM credit_entries WHERE organization_id = '${org.id}'`), /append-only/);
  await assert.rejects(sqlClient.unsafe('TRUNCATE credit_entries CASCADE'), /append-only/);
  await assert.rejects(sqlClient.unsafe('UPDATE credit_prices SET version = 9'), /append-only/);

  // With the guard taken off (someone with database access), the chain still shows the change.
  const [grantRow] = await db.select().from(schema.creditEntries).where(eq(schema.creditEntries.kind, 'grant'));
  assert.ok(grantRow);
  await sqlClient.unsafe('ALTER TABLE credit_entries DISABLE TRIGGER credit_entries_no_update_delete');
  try {
    await sqlClient.unsafe(`UPDATE credit_entries SET amount_mc = 100000 WHERE id = '${grantRow.id}'`);
    assert.equal((await credits.verifyLedger(org.id)).brokenAt, grantRow.id);
  } finally {
    await sqlClient.unsafe(`UPDATE credit_entries SET amount_mc = ${grantRow.amountMc} WHERE id = '${grantRow.id}'`);
    await sqlClient.unsafe('ALTER TABLE credit_entries ENABLE TRIGGER credit_entries_no_update_delete');
  }
  assert.equal((await credits.verifyLedger(org.id)).brokenAt, null);
});

test('an unpriced model has no real cost rather than a guessed one; per-call models are priced per call', () => {
  const usage = (model: string, tokens: { inputTokens: number; outputTokens: number; cacheReadTokens: number; calls: number }) => ({
    model,
    inputTokens: tokens.inputTokens,
    outputTokens: tokens.outputTokens,
    cacheReadTokens: tokens.cacheReadTokens,
    requests: tokens.calls,
    byModel: { [model]: tokens },
  });
  assert.equal(credits.costOf(usage('other-model', { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, calls: 1 }), {}), null);
  assert.equal(
    credits.costOf(usage('stub-modelx', { inputTokens: 1, outputTokens: 0, cacheReadTokens: 0, calls: 1 }), { 'stub-model': { inputUsdPerMTok: 3, outputUsdPerMTok: 0, cacheReadUsdPerMTok: 0 } }),
    null,
    'a name that only starts alike is another model',
  );
  // fal.ai is priced per call; without a per-call price the cost stays unknown.
  const falPrice = { inputUsdPerMTok: 0, outputUsdPerMTok: 0, cacheReadUsdPerMTok: 0 };
  assert.equal(credits.costOf(usage('fal-ai/birefnet/v2', { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, calls: 2 }), { 'fal-ai/birefnet/v2': falPrice }), null);
  assert.equal(credits.costOf(usage('fal-ai/birefnet/v2', { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, calls: 2 }), { 'fal-ai/birefnet/v2': { ...falPrice, usdPerCall: 0.004 } }), 8000);
});

test('the Usage page: the owner sees everyone by member and channel, a member only their own; CSV cannot carry a formula', async () => {
  const owner = await call<UsageReport>('GET', '/usage', { cookie: ownerCookie });
  assert.equal(owner.status, 200, JSON.stringify(owner.body));
  assert.equal(owner.body.data.scope, 'organization');
  assert.deepEqual([owner.body.data.totalMc, owner.body.data.count], [20, 2]);
  assert.deepEqual(owner.body.data.byMember?.map((g) => [g.label, g.amountMc]).sort(), [['Chi Owner', 10], ['Lan Designer', 10]]);
  assert.deepEqual(owner.body.data.byAgent.map((g) => [g.label, g.amountMc, g.count]), [['Brief', 20, 2]]);
  assert.equal(owner.body.data.byDay.length, 1);

  const mine = (await call<UsageReport>('GET', '/usage', { cookie: memberCookie })).body.data;
  assert.deepEqual([mine.scope, mine.totalMc, mine.byMember, mine.byChannel], ['mine', 10, null, null]);
  assert.equal((await call('GET', '/usage?from=2026-12-07&to=2026-01-01', { cookie: ownerCookie })).status, 400, 'a range that ends before it starts');

  await call('PATCH', `/projects/${projectId}`, { body: { fileName: '=HYPERLINK("x")' }, cookie: ownerCookie });
  const csv = await app.inject({ method: 'GET', url: '/api/usage.csv', headers: { cookie: ownerCookie } });
  assert.equal(csv.statusCode, 200);
  assert.match(String(csv.headers['content-type']), /text\/csv/);
  const lines = csv.body.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[1]?.includes(`"'=HYPERLINK(""x"")"`), 'a formula-like name is written as text');
  assert.ok(lines[1]?.includes('"0.01"'));
});

test('the Export cost line adds up what one thumbnail used', async () => {
  const credits = await call<ProjectCredits>('GET', `/projects/${projectId}/credits`, { cookie: memberCookie });
  assert.equal(credits.status, 200);
  assert.deepEqual([credits.body.data.isBillingOn, credits.body.data.totalMc], [true, 20]);
  assert.deepEqual(credits.body.data.byAgent.map((g) => [g.key, g.amountMc, g.count]), [['brief', 20, 2]]);
});

test('the admin sees credits earned against the real model cost, and the ledger reconciles with the runs', async () => {
  assert.equal((await call('GET', '/admin/usage', { cookie: ownerCookie })).status, 403);
  const usage = await call<{ organizations: OrganizationUsage[] }>('GET', '/admin/usage', { cookie: adminCookie });
  assert.equal(usage.status, 200, JSON.stringify(usage.body));
  const studio = usage.body.data.organizations.find((o) => o.organizationId === org.id);
  assert.ok(studio);
  assert.equal(studio.revenueMc, 20);
  assert.equal(studio.balanceMc, 80);
  // Every brief that asked the stub model was paid for, charged or not: done, failed, stopped, restarted, member.
  assert.equal(studio.costMicroUsd, 5 * (1000 * 3 + 200 * 15 + 500 * 0.3));
  assert.equal(studio.unpricedRuns, 0);
  assert.deepEqual([studio.isLedgerSound, studio.ledgerProblems], [true, []]);
  // Ledger and runs agree: what the ledger spent per run is what the run says it was charged.
  const runs = await db.select({ id: schema.agentRuns.id, creditMc: schema.agentRuns.creditMc }).from(schema.agentRuns).where(eq(schema.agentRuns.projectId, projectId));
  for (const run of runs) {
    const spent = (await ledgerOf(run.id)).filter((r) => r.kind === 'spend' && r.wallet === 'organization').reduce((sum, r) => sum - r.amountMc, 0);
    assert.equal(run.creditMc ?? 0, spent, `run ${run.id}`);
  }

  // A run whose credits were changed outside the ledger shows up.
  const charged = runs.find((r) => r.creditMc);
  assert.ok(charged);
  await db.update(schema.agentRuns).set({ creditMc: 99 }).where(eq(schema.agentRuns.id, charged.id));
  try {
    const problems = await credits.reconcileLedger(org.id);
    assert.equal(problems.length, 1);
    assert.match(problems[0] ?? '', new RegExp(charged.id));
  } finally {
    await db.update(schema.agentRuns).set({ creditMc: charged.creditMc }).where(eq(schema.agentRuns.id, charged.id));
  }
});
