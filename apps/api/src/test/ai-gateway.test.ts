/**
 * The AI gateway behind TEXT_PROVIDER=mcp-bridge (docs/07-mcp-gateway.md): the request queue,
 * leases between clients, stopping, the guard on the MCP endpoint, and the unattended worker
 * (with a stand-in program in place of Claude Code). No database is needed.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import Fastify, { type FastifyInstance } from 'fastify';
import * as z4 from 'zod/v4';

const TOKEN = 'test-gateway-token-0123456789abcdef';
process.env.TEXT_PROVIDER = 'mcp-bridge';
process.env.REAL_AGENTS = 'critic';
process.env.AI_GATEWAY_TOKEN = TOKEN;

const { AppError } = await import('../lib/app-error.js');
const { AgentFailure } = await import('../modules/agents/agent-types.js');
const { runScope } = await import('../modules/agents/run-scope.js');
const gateway = await import('../modules/ai-gateway/ai-gateway.service.js');
const { aiGatewayRoutes, mcpEndpoint } = await import('../modules/ai-gateway/ai-gateway.routes.js');
const worker = await import('../modules/ai-gateway/ai-gateway.worker.js');
const { registerErrorHandler } = await import('../plugins/error-handler.js');

const schema = z4.object({ agentId: z4.enum(['text', 'color']) });
const provider = (over: Partial<Parameters<typeof gateway.createBridgeProvider>[0]> = {}) =>
  gateway.createBridgeProvider({ timeoutMs: 5000, connectGraceMs: 5000, canAnswerUnattended: () => false, ...over });
const ask = (p = provider()) => p.generate({ purpose: 'chat.route', system: 'sys', prompt: 'Which agent?', schema });

let app: FastifyInstance;
let port = 0;

before(async () => {
  app = Fastify({ logger: false });
  registerErrorHandler(app);
  await app.register(aiGatewayRoutes, { prefix: '/api' });
  await app.register(mcpEndpoint);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  port = typeof address === 'object' && address ? address.port : 0;
});

after(async () => {
  worker.stopWorker();
  await app.close();
});

beforeEach(() => {
  worker.stopWorker();
  gateway.resetGatewayForTests();
});

test('a request waits, refuses a wrong answer, then resolves with the right one', async () => {
  const image = { caption: 'The design:', mediaType: 'image/png' as const, data: Buffer.from('png') };
  const answer = provider().generate({ purpose: 'chat.route', system: 'sys', prompt: 'Which agent?', images: [image], schema });
  const [waiting] = gateway.listBridgeRequests();
  assert.ok(waiting);
  assert.equal(waiting.purpose, 'chat.route');
  const detail = gateway.getBridgeRequest(waiting.id);
  assert.equal(detail.prompt, 'Which agent?');
  assert.equal(detail.images[0]?.dataBase64, Buffer.from('png').toString('base64'));
  assert.ok(JSON.stringify(detail.answerSchema).includes('agentId'), 'the answer schema is sent as JSON Schema');

  assert.throws(() => gateway.answerBridgeRequest(waiting.id, { agentId: 'layout' }), (e) => e instanceof AppError && e.code === 'VALIDATION_FAILED');
  assert.equal(gateway.listBridgeRequests().length, 1, 'a wrong answer leaves the request waiting');

  gateway.answerBridgeRequest(waiting.id, { agentId: 'color' });
  assert.deepEqual(await answer, { agentId: 'color' });
  assert.equal(gateway.listBridgeRequests().length, 0);
  assert.throws(() => gateway.answerBridgeRequest(waiting.id, { agentId: 'color' }), (e) => e instanceof AppError && e.code === 'NOT_FOUND');
});

test('with nothing connected the run fails soon, with a message that says so', async () => {
  const started = Date.now();
  await assert.rejects(ask(provider({ connectGraceMs: 40 })), (e) => e instanceof AgentFailure && /Chưa có AI nào kết nối/.test(e.message));
  assert.ok(Date.now() - started < 2000, 'well before the long timeout');
  assert.equal(gateway.listBridgeRequests().length, 0);
});

test('a listening session keeps the request waiting past the grace time, until the long timeout', async () => {
  gateway.touchClient('session:a', { name: 'Claude Code' });
  await assert.rejects(ask(provider({ connectGraceMs: 30, timeoutMs: 150 })), (e) => e instanceof AgentFailure && /không trả lời trong/.test(e.message));
});

test('a client that read a request holds it: others neither see nor answer it', async () => {
  const answer = ask();
  gateway.touchClient('session:a');
  gateway.touchClient('session:b');
  const [waiting] = gateway.listBridgeRequests('session:a');
  assert.ok(waiting);
  gateway.getBridgeRequest(waiting.id, 'session:a');
  assert.equal(gateway.listBridgeRequests('session:b').length, 0);
  assert.equal(gateway.listBridgeRequests('session:a').length, 1);
  assert.throws(() => gateway.answerBridgeRequest(waiting.id, { agentId: 'text' }, 'session:b'), (e) => e instanceof AppError && e.code === 'CONFLICT');
  gateway.answerBridgeRequest(waiting.id, { agentId: 'text' }, 'session:a');
  assert.deepEqual(await answer, { agentId: 'text' });
});

test('waiting for work returns as soon as a request arrives', async () => {
  gateway.touchClient('session:a');
  const waiter = gateway.waitForBridgeRequests('session:a', 5000);
  assert.equal(gateway.hasListeningSession(), true);
  const answer = ask();
  const found = await waiter;
  assert.equal(found.length, 1);
  gateway.answerBridgeRequest(found[0]?.id ?? '', { agentId: 'text' }, 'session:a');
  await answer;
});

test('docs/08 #20: a client that hangs up while waiting stops listening at once', async () => {
  gateway.touchClient('session:a');
  const hangUp = new AbortController();
  const waiter = gateway.waitForBridgeRequests('session:a', 60_000, hangUp.signal);
  const seenAt = gateway.gatewayClients()[0]?.lastSeenAt;
  assert.equal(gateway.isWaitingForWork('session:a'), true);
  hangUp.abort();
  assert.deepEqual(await waiter, [], 'the wait ends without waiting for its timeout');
  assert.equal(gateway.isWaitingForWork('session:a'), false);
  await new Promise((r) => setTimeout(r, 5));
  // A request after the hang-up does not count the gone client as seen again.
  const answer = ask();
  assert.equal(gateway.gatewayClients()[0]?.lastSeenAt, seenAt);
  const [request] = gateway.listBridgeRequests();
  gateway.answerBridgeRequest(request?.id ?? '', { agentId: 'text' });
  await answer;
});

test('docs/08 #20: the worker holds a request for its whole run, past a client\'s 3-minute lease', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const answer = ask();
  const job = gateway.leaseForWorker({ waitedAtLeastMs: 0, holdMs: 5 * 60 * 1000 });
  assert.ok(job);
  // The run reads the request: that renews its lease without cutting it to 3 minutes.
  gateway.getBridgeRequest(job.id, gateway.WORKER_CLIENT_ID);
  t.mock.timers.tick(4 * 60 * 1000);
  assert.deepEqual(gateway.bridgeCounts(), { waiting: 1, held: 1 }, 'still held: the app bar says working, not waiting');
  assert.equal(gateway.leaseForWorker({ waitedAtLeastMs: 0, holdMs: 5 * 60 * 1000 }), null, 'no second run takes the same request');
  assert.equal(gateway.listBridgeRequests('session:b').length, 0);
  t.mock.timers.tick(2 * 60 * 1000);
  assert.equal(gateway.bridgeCounts().held, 0, 'after the run could have lasted, the request is free again');
  gateway.answerBridgeRequest(job.id, { agentId: 'color' });
  assert.deepEqual(await answer, { agentId: 'color' });
});

test('stopping a run drops only the requests of that project', async () => {
  const p = provider();
  const mine = runScope.run({ projectId: 'project-1', runId: 'run-1' }, () => ask(p));
  const other = runScope.run({ projectId: 'project-2', runId: 'run-2' }, () => ask(p));
  assert.equal(gateway.cancelBridgeRequests({ projectId: 'project-1' }, new AgentFailure('stopped')), 1);
  await assert.rejects(mine, (e) => e instanceof AgentFailure && e.message === 'stopped');
  const [left] = gateway.listBridgeRequests();
  assert.ok(left);
  gateway.answerBridgeRequest(left.id, { agentId: 'text' });
  assert.deepEqual(await other, { agentId: 'text' });
});

// --- MCP over HTTP ---

type Rpc = { result?: { tools?: Array<{ name: string }>; content?: Array<{ type: string; text?: string }>; isError?: boolean; serverInfo?: { name: string } }; error?: { code: number; message: string } };

async function mcp(body: unknown, headers: Record<string, string> = {}) {
  const res = await app.inject({ method: 'POST', url: '/mcp', headers: { host: `localhost:${port}`, authorization: `Bearer ${TOKEN}`, ...headers }, payload: body as object });
  return { status: res.statusCode, sessionId: res.headers['mcp-session-id'], json: (res.body ? JSON.parse(res.body) : {}) as Rpc & { error?: { code: number | string; message: string } } };
}

test('MCP: handshake, tools, and a full read-and-answer round trip', async () => {
  const init = await mcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test-client', version: '1' } } });
  assert.equal(init.status, 200);
  assert.equal(init.json.result?.serverInfo?.name, 'thumbdesk-ai-gateway');
  assert.equal(typeof init.sessionId, 'string');
  const session = { 'mcp-session-id': String(init.sessionId) };

  assert.equal((await mcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, session)).status, 202);
  const tools = await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, session);
  assert.deepEqual(tools.json.result?.tools?.map((t) => t.name), ['list_model_requests', 'wait_for_model_request', 'get_model_request', 'answer_model_request']);

  const answer = ask();
  const waited = await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'wait_for_model_request', arguments: { timeoutSeconds: 2 } } }, session);
  const id = /- (\S+)\s+chat\.route/.exec(waited.json.result?.content?.[0]?.text ?? '')?.[1];
  assert.ok(id, 'the waiting request is listed');
  const read = await mcp({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_model_request', arguments: { id } } }, session);
  assert.match(read.json.result?.content?.at(-1)?.text ?? '', /ANSWER SCHEMA/);
  const wrong = await mcp({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'answer_model_request', arguments: { id, answer: { agentId: 'nope' } } } }, session);
  assert.equal(wrong.json.result?.isError, true);
  const right = await mcp({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'answer_model_request', arguments: { id, answer: { agentId: 'color' } } } }, session);
  assert.match(right.json.result?.content?.[0]?.text ?? '', /Answer accepted/);
  assert.deepEqual(await answer, { agentId: 'color' });

  const status = await app.inject({ method: 'GET', url: '/api/ai-gateway/status' });
  const data = (JSON.parse(status.body) as { data: { provider: string; clients: Array<{ name: string }>; lastAnswer: { by: string } | null } }).data;
  assert.equal(data.provider, 'mcp-bridge');
  assert.ok(data.clients.some((c) => c.name === 'test-client'), 'the status names the connected client');
  assert.equal(data.lastAnswer?.by, 'test-client');
});

test('MCP: a wait whose HTTP call was cut off no longer counts as a session listening', async () => {
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` };
  const url = `http://127.0.0.1:${port}/mcp`;
  const init = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'leaving-client', version: '1' } } }) });
  const sessionId = init.headers.get('mcp-session-id') ?? '';
  const session = { ...headers, 'mcp-session-id': sessionId };
  const hangUp = new AbortController();
  const call = fetch(url, { method: 'POST', headers: session, signal: hangUp.signal, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'wait_for_model_request', arguments: { timeoutSeconds: 60 } } }) });
  for (let i = 0; i < 200 && !gateway.isWaitingForWork(`session:${sessionId}`); i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.equal(gateway.isWaitingForWork(`session:${sessionId}`), true, 'the wait reached the gateway');
  const seenAt = gateway.gatewayClients().find((c) => c.name === 'leaving-client')?.lastSeenAt;
  assert.ok(seenAt);
  hangUp.abort();
  await assert.rejects(call);
  for (let i = 0; i < 200 && gateway.isWaitingForWork(`session:${sessionId}`); i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.equal(gateway.isWaitingForWork(`session:${sessionId}`), false, 'the wait ended with the call, not 60 seconds later');
  // Before the fix the wait went on, and a new request marked the gone client as just seen.
  const answer = ask();
  assert.equal(gateway.gatewayClients().find((c) => c.name === 'leaving-client')?.lastSeenAt, seenAt);
  const [request] = gateway.listBridgeRequests();
  gateway.answerBridgeRequest(request?.id ?? '', { agentId: 'text' });
  await answer;
});

test('MCP: refused without the token, from another site, or under another host name', async () => {
  const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} };
  assert.equal((await mcp(init, { authorization: '' })).status, 403);
  assert.equal((await mcp(init, { authorization: 'Bearer wrong-token-wrong-token-wrong' })).status, 403);
  assert.equal((await mcp(init, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await mcp(init, { host: 'evil.example' })).status, 403, 'DNS rebinding: the Host header is not this machine');
  assert.equal((await mcp(init, { origin: 'http://localhost:5280' })).status, 200);
  const rest = await app.inject({ method: 'GET', url: '/api/model-bridge/requests', headers: { host: 'localhost' } });
  assert.equal(rest.statusCode, 403, 'the REST routes need the token too');
  assert.equal((await app.inject({ method: 'GET', url: '/mcp', headers: { host: 'localhost', authorization: `Bearer ${TOKEN}` } })).statusCode, 405);
});

// --- the unattended worker, with a stand-in for Claude Code ---

/** A program that does what the worker asks of Claude Code: read the request over MCP and answer it. */
function standIn(body: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'thumbdesk-standin-')), 'claude-standin.mjs');
  writeFileSync(
    file,
    `import { readFileSync } from 'node:fs';
const args = process.argv.slice(2);
const prompt = args[args.indexOf('-p') + 1];
const server = JSON.parse(readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.thumbdesk;
const id = /id "([^"]+)"/.exec(prompt)[1];
const call = async (name, a) => (await (await fetch(server.url, { method: 'POST', headers: { 'content-type': 'application/json', ...server.headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: a } }) })).json()).result;
${body}
`,
  );
  return file;
}

const startStandIn = (file: string) =>
  worker.startWorker({ mode: 'auto', command: process.execPath, commandArgs: [file], model: undefined, apiPort: port, runTimeoutMs: 10_000, checksSignIn: false });

test('worker: a waiting request is answered without any session connected', async () => {
  startStandIn(standIn(`await call('get_model_request', { id });
const done = await call('answer_model_request', { id, answer: { agentId: 'color' } });
if (done.isError) process.exit(3);`));
  assert.equal(worker.canWorkerAnswer(), true);
  const answer = await ask(provider({ connectGraceMs: 50, canAnswerUnattended: worker.canWorkerAnswer }));
  assert.deepEqual(answer, { agentId: 'color' });
  assert.equal(gateway.lastBridgeAnswer()?.by, 'Claude Code (automatic)');
  // The stand-in exits a moment after its answer is accepted.
  for (let i = 0; i < 100 && worker.workerStatus().state === 'working'; i += 1) await new Promise((r) => setTimeout(r, 20));
  assert.equal(worker.workerStatus().state, 'ready');
});

test('worker: when Claude Code is not signed in, the run fails with that reason after one retry', async () => {
  startStandIn(standIn(`console.error('Not logged in · Please run /login'); process.exit(1);`));
  await assert.rejects(ask(provider({ canAnswerUnattended: worker.canWorkerAnswer })), (e) => e instanceof AgentFailure && /chưa đăng nhập/.test(e.message));
  const status = worker.workerStatus();
  assert.equal(status.state, 'error');
  assert.match(status.lastError ?? '', /chưa đăng nhập/);
});

test('worker: the status says "not signed in" before any request, and follows a later sign-in check', async () => {
  // The stand-in answers "auth status" with exit code 1, like Claude Code without an account.
  const file = standIn(`process.exit(1);`);
  worker.startWorker({ mode: 'auto', command: process.execPath, commandArgs: [file], model: undefined, apiPort: port, runTimeoutMs: 10_000 });
  for (let i = 0; i < 150 && worker.workerStatus().state !== 'error'; i += 1) await new Promise((r) => setTimeout(r, 20));
  const status = worker.workerStatus();
  assert.equal(status.state, 'error');
  assert.match(status.lastError ?? '', /chưa đăng nhập/);
});

test('worker: off or not installed means requests are not answered unattended', () => {
  worker.startWorker({ mode: 'off', command: undefined, model: undefined, apiPort: port, runTimeoutMs: 1000 });
  assert.equal(worker.canWorkerAnswer(), false);
  assert.equal(worker.workerStatus().state, 'off');
  worker.startWorker({ mode: 'auto', command: '/nonexistent/claude', model: undefined, apiPort: port, runTimeoutMs: 1000 });
  assert.equal(worker.canWorkerAnswer(), false);
  assert.equal(worker.workerStatus().state, 'unavailable');
});
