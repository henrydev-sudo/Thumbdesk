import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AiGatewayStatus } from '@thumbdesk/shared';
import { env, usesModelBridge } from '../../env.js';
import { hasRealModelAgent } from '../agents/registry.js';
import { AppError } from '../../lib/app-error.js';
import { ok, parse } from '../../lib/http.js';
import { clientNameOf, handleMcpMessage, mcpMessageSchema, type McpResponse } from './ai-gateway.mcp.js';
import { answerBridgeRequest, bridgeCounts, gatewayClients, getBridgeRequest, hasListeningSession, lastBridgeAnswer, listBridgeRequests, touchClient, WORKER_CLIENT_ID } from './ai-gateway.service.js';
import { getWorkerToken, workerStatus } from './ai-gateway.worker.js';

const idParams = z.object({ id: z.string().uuid() });
const answerBody = z.object({ answer: z.unknown() });
const mcpBody = z.union([mcpMessageSchema, z.array(mcpMessageSchema).min(1).max(20)]);

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const LOCAL_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function hostName(value: string): string {
  if (value.startsWith('[')) return value.slice(0, value.indexOf(']') + 1);
  return value.split(':')[0] ?? '';
}

function isSameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Who may talk to the gateway: a program on this machine that holds the token. The checks on
 * Host and Origin stop a web page open in the user's browser from reaching it (DNS rebinding,
 * cross-site requests). Returns the client id the caller acts as.
 */
function authorize(request: FastifyRequest): string {
  if (!LOCAL_ADDRESSES.has(request.ip)) throw new AppError('FORBIDDEN', 'The AI gateway answers only on this machine.');
  if (!LOCAL_HOSTS.has(hostName(request.headers.host ?? ''))) throw new AppError('FORBIDDEN', 'The AI gateway answers only to localhost.');
  const origin = request.headers.origin;
  if (origin) {
    let originHost = '';
    try {
      originHost = new URL(origin).hostname;
    } catch {
      // Not a URL: refused below.
    }
    if (!LOCAL_HOSTS.has(originHost) && !LOCAL_HOSTS.has(`[${originHost}]`)) throw new AppError('FORBIDDEN', 'This page may not use the AI gateway.');
  }
  const header = request.headers.authorization ?? '';
  const given = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
  if (given && isSameSecret(given, getWorkerToken())) return WORKER_CLIENT_ID;
  if (env.AI_GATEWAY_TOKEN && !(given && isSameSecret(given, env.AI_GATEWAY_TOKEN))) {
    throw new AppError('FORBIDDEN', 'The AI gateway needs its token. Send it as "Authorization: Bearer <AI_GATEWAY_TOKEN>".');
  }
  // One id per connection: the MCP session when there is one, else a name the caller gives.
  const session = firstHeader(request.headers['mcp-session-id']) ?? firstHeader(request.headers['x-thumbdesk-client']);
  return session && /^[\w.:-]{1,80}$/.test(session) ? `session:${session}` : 'session:anonymous';
}

export function gatewayStatus(): AiGatewayStatus {
  const worker = workerStatus();
  const lastAnswer = lastBridgeAnswer();
  if (!hasRealModelAgent()) return { provider: 'none', state: 'simulated', waitingCount: 0, clients: [], worker: { state: 'off', lastError: null }, lastAnswer: null };
  if (!usesModelBridge(env)) return { provider: 'claude-api', state: 'ready', waitingCount: 0, clients: [], worker: { state: 'off', lastError: null }, lastAnswer: null };
  const counts = bridgeCounts();
  const canAnswer = hasListeningSession() || worker.state === 'ready' || worker.state === 'working';
  // A worker run under way is an AI answering, whatever the leases say (docs/08 #20).
  const isAnswering = counts.held > 0 || worker.state === 'working';
  const state: AiGatewayStatus['state'] = isAnswering ? 'working' : !canAnswer ? 'not_connected' : counts.waiting > 0 ? 'waiting' : 'ready';
  return { provider: 'mcp-bridge', state, waitingCount: counts.waiting, clients: gatewayClients(), worker, lastAnswer };
}

/** Under /api. The status is always there; the request routes only in mcp-bridge mode. */
export async function aiGatewayRoutes(app: FastifyInstance): Promise<void> {
  app.get('/ai-gateway/status', async () => ok(gatewayStatus()));
  if (!usesModelBridge(env)) return;

  // The same queue over plain REST, for scripts and tests. Paths kept from the first bridge.
  app.get('/model-bridge/requests', async (request) => {
    const clientId = authorize(request);
    touchClient(clientId);
    return ok(listBridgeRequests(clientId));
  });

  app.get('/model-bridge/requests/:id', async (request) => {
    const clientId = authorize(request);
    const { id } = parse(idParams, request.params);
    touchClient(clientId);
    // No lease over REST: a script that only looks must not hide the request from AI clients.
    return ok(getBridgeRequest(id));
  });

  app.post('/model-bridge/requests/:id/answer', async (request) => {
    const clientId = authorize(request);
    const { id } = parse(idParams, request.params);
    const body = parse(answerBody, request.body);
    touchClient(clientId);
    return ok(answerBridgeRequest(id, body.answer, clientId));
  });
}

/**
 * MCP endpoint at /mcp (Streamable HTTP, JSON answers, no server-sent stream). Registered at
 * the root: MCP clients are configured with this one URL.
 */
export async function mcpEndpoint(app: FastifyInstance): Promise<void> {
  if (!usesModelBridge(env)) return;

  app.post('/mcp', async (request, reply) => {
    let clientId = authorize(request);
    const body = parse(mcpBody, request.body);
    const messages = Array.isArray(body) ? body : [body];
    const first = messages.find((m) => m.method === 'initialize');
    if (first && clientId !== WORKER_CLIENT_ID) {
      // A new connection gets its own session id, sent back by the client on every later call.
      const sessionId = randomUUID();
      clientId = `session:${sessionId}`;
      touchClient(clientId, { name: clientNameOf(first) });
      void reply.header('mcp-session-id', sessionId);
    }
    // The caller hanging up ends its wait for work: a client that left is not listening (docs/08 #20).
    const gone = new AbortController();
    reply.raw.on('close', () => {
      if (!reply.raw.writableEnded) gone.abort();
    });
    const answers: McpResponse[] = [];
    for (const message of messages) {
      const answer = await handleMcpMessage(message, clientId, gone.signal);
      if (answer) answers.push(answer);
    }
    if (answers.length === 0) return reply.status(202).send();
    return reply.status(200).type('application/json').send(Array.isArray(body) ? answers : answers[0]);
  });

  // No server-initiated stream: the spec lets a server say so with 405.
  app.get('/mcp', async (request, reply) => {
    authorize(request);
    return reply.status(405).header('allow', 'POST, DELETE').send({ error: { code: 'VALIDATION_FAILED', message: 'This MCP endpoint answers POST only.' } });
  });

  app.delete('/mcp', async (request, reply) => {
    authorize(request);
    return reply.status(204).send();
  });
}
