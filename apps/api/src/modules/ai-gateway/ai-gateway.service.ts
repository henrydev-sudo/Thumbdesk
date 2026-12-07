import { EventEmitter } from 'node:events';
import * as z4 from 'zod/v4';
import { uuidv7, type AiGatewayClient, type AiGatewayStatus } from '@thumbdesk/shared';
import { AppError, notFound } from '../../lib/app-error.js';
import { AgentFailure } from '../agents/agent-types.js';
import type { TextProvider, TextRequest } from '../agents/providers/text-provider.js';
import { runScope } from '../agents/run-scope.js';

/**
 * AI gateway (docs/07-mcp-gateway.md): instead of calling a model API with a key, each agent
 * request waits here until an AI client connected over MCP reads it and answers. A client is
 * either a Claude Code run the app starts by itself (the worker, ai-gateway.worker.ts) or a
 * Claude session a person opened.
 *
 * Requests live in memory: a restart fails the waiting runs, as recoverInterruptedRuns
 * already does for every interrupted run.
 */

/** A client that read a request keeps it for this long; then another client may take it. */
const LEASE_MS = 3 * 60 * 1000;
/** A session counts as listening this long after its last call, or while it waits for work. */
const LISTENING_MS = 20 * 1000;
const FORGET_CLIENT_MS = 10 * 60 * 1000;

export const WORKER_CLIENT_ID = 'worker';

type Pending = {
  id: string;
  createdAt: Date;
  request: TextRequest<unknown>;
  projectId: string | null;
  runId: string | null;
  lease: { holder: string; until: number } | null;
  /** How many times the worker tried and failed. */
  workerAttempts: number;
  resolve: (answer: unknown) => void;
  reject: (error: Error) => void;
  timers: NodeJS.Timeout[];
};

type Client = { id: string; name: string; kind: 'session' | 'worker'; lastSeenAt: number; waiting: number };

const pending = new Map<string, Pending>();
const clients = new Map<string, Client>();
const events = new EventEmitter();
events.setMaxListeners(0);
let lastAnswer: AiGatewayStatus['lastAnswer'] = null;

export type BridgeRequestSummary = { id: string; purpose: string; createdAt: string; imageCount: number };

export type BridgeRequestDetail = BridgeRequestSummary & {
  system: string;
  prompt: string;
  effort: string;
  answerSchema: unknown;
  images: Array<{ caption: string; mediaType: string; dataBase64: string }>;
};

function summary(p: Pending): BridgeRequestSummary {
  return { id: p.id, purpose: p.request.purpose, createdAt: p.createdAt.toISOString(), imageCount: p.request.images?.length ?? 0 };
}

function isLeasedToOther(p: Pending, holder: string | undefined): boolean {
  return p.lease !== null && p.lease.until > Date.now() && p.lease.holder !== holder;
}

function settle(p: Pending): void {
  for (const timer of p.timers) clearTimeout(timer);
  pending.delete(p.id);
  events.emit('settled', p.id);
}

/** Records that a client is alive. `kind` and `name` are set when the client first says who it is. */
export function touchClient(id: string, info?: { name?: string; kind?: Client['kind'] }): void {
  const now = Date.now();
  for (const [key, c] of clients) if (c.waiting === 0 && now - c.lastSeenAt > FORGET_CLIENT_MS) clients.delete(key);
  const known = clients.get(id);
  if (known) {
    known.lastSeenAt = now;
    // The worker keeps the name the app gave it, whatever the program calls itself.
    if (info?.name && known.kind === 'session') known.name = info.name;
    return;
  }
  clients.set(id, { id, name: info?.name ?? 'AI client', kind: info?.kind ?? 'session', lastSeenAt: now, waiting: 0 });
}

function isListening(c: Client): boolean {
  return c.waiting > 0 || Date.now() - c.lastSeenAt < LISTENING_MS;
}

/** Whether this client has a wait for work open right now (wait_for_model_request). */
export function isWaitingForWork(clientId: string): boolean {
  return (clients.get(clientId)?.waiting ?? 0) > 0;
}

/** Whether a session a person opened is waiting for work right now. */
export function hasListeningSession(): boolean {
  return [...clients.values()].some((c) => c.kind === 'session' && isListening(c));
}

/** Requests the holder may work on, oldest first: the ones another client holds are left out. */
export function listBridgeRequests(holder?: string): BridgeRequestSummary[] {
  return [...pending.values()]
    .filter((p) => !isLeasedToOther(p, holder))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map(summary);
}

/**
 * Resolves with the open requests as soon as there is one, or with none when the time is up.
 * `gone` fires when the caller hung up (docs/08 #20): its wait then ends at once and no longer
 * counts as a session listening. Otherwise a client that left kept "listening" until its wait
 * timed out, the worker gave it a head start it never used, and the app bar showed
 * "AI starting" with nobody there.
 */
export function waitForBridgeRequests(holder: string, timeoutMs: number, gone?: AbortSignal): Promise<BridgeRequestSummary[]> {
  const now = listBridgeRequests(holder);
  if (now.length > 0 || gone?.aborted) return Promise.resolve(now);
  const client = clients.get(holder);
  if (client) client.waiting += 1;
  return new Promise((resolve) => {
    const finish = (isCallerThere: boolean) => {
      clearTimeout(timer);
      events.off('request', onRequest);
      gone?.removeEventListener('abort', onGone);
      if (client) {
        client.waiting -= 1;
        if (isCallerThere) client.lastSeenAt = Date.now();
      }
      resolve(isCallerThere ? listBridgeRequests(holder) : []);
    };
    const onRequest = () => {
      if (listBridgeRequests(holder).length > 0) finish(true);
    };
    const onGone = () => finish(false);
    const timer = setTimeout(() => finish(true), timeoutMs);
    events.on('request', onRequest);
    gone?.addEventListener('abort', onGone, { once: true });
  });
}

/**
 * Reading a request takes it: other clients stop seeing it until it is answered or the lease
 * ends. Reading it again renews the lease but never shortens it (the worker's lease covers its
 * whole run, see leaseForWorker).
 */
export function getBridgeRequest(id: string, holder?: string): BridgeRequestDetail {
  const p = pending.get(id);
  if (!p) throw notFound('Model request');
  if (isLeasedToOther(p, holder)) throw new AppError('CONFLICT', 'Another AI client is already answering this request.');
  if (holder) {
    const until = Date.now() + LEASE_MS;
    p.lease = { holder, until: p.lease?.holder === holder ? Math.max(p.lease.until, until) : until };
  }
  return {
    ...summary(p),
    system: p.request.system,
    prompt: p.request.prompt,
    effort: p.request.effort ?? 'medium',
    answerSchema: z4.toJSONSchema(p.request.schema),
    images: (p.request.images ?? []).map((i) => ({ caption: i.caption, mediaType: i.mediaType, dataBase64: i.data.toString('base64') })),
  };
}

/** Checks the answer against the request's schema; a wrong answer leaves the request waiting. */
export function answerBridgeRequest(id: string, answer: unknown, holder?: string): { purpose: string } {
  const p = pending.get(id);
  if (!p) throw notFound('Model request');
  if (isLeasedToOther(p, holder)) throw new AppError('CONFLICT', 'Another AI client is already answering this request.');
  const parsed = p.request.schema.safeParse(answer);
  if (!parsed.success) {
    // The issues go in the message: the answering client needs them to correct its answer.
    throw new AppError('VALIDATION_FAILED', `The answer does not match the answer schema:\n${z4.prettifyError(parsed.error)}`);
  }
  settle(p);
  lastAnswer = { purpose: p.request.purpose, by: (holder && clients.get(holder)?.name) || 'AI client', at: new Date().toISOString() };
  p.resolve(parsed.data);
  return { purpose: p.request.purpose };
}

/** Drops the requests an agent run (or everything in a project) is waiting on; the run fails with `error`. */
export function cancelBridgeRequests(target: { projectId: string; runId?: string }, error: Error): number {
  let count = 0;
  for (const p of [...pending.values()]) {
    if (p.projectId !== target.projectId) continue;
    if (target.runId && p.runId !== target.runId) continue;
    settle(p);
    p.reject(error);
    count += 1;
  }
  return count;
}

// --- worker hooks (ai-gateway.worker.ts) ---

export type WorkerJob = { id: string; purpose: string; effort: string };

/**
 * The oldest request nobody holds, leased to the worker. Null when there is none. The lease
 * lasts as long as the run may (`holdMs`, never less than a client's lease): a run is stopped
 * after AI_WORKER_TIMEOUT_MS (5 minutes), longer than a client's 3-minute lease. With the
 * shorter lease, a slow answer (the coach after an export) read as "waiting" in the app bar
 * while the worker was still on it, and a second run could take the same request.
 */
export function leaseForWorker(options: { waitedAtLeastMs: number; holdMs?: number }): WorkerJob | null {
  const now = Date.now();
  const free = [...pending.values()]
    .filter((p) => !(p.lease && p.lease.until > now) && now - p.createdAt.getTime() >= options.waitedAtLeastMs)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
  if (!free) return null;
  free.lease = { holder: WORKER_CLIENT_ID, until: now + Math.max(LEASE_MS, options.holdMs ?? 0) };
  return { id: free.id, purpose: free.request.purpose, effort: free.request.effort ?? 'medium' };
}

export function isBridgeRequestOpen(id: string): boolean {
  return pending.has(id);
}

/**
 * The worker gave up on a request. It goes back to the queue for another try, or fails the
 * agent run with a message for the user when `giveUp` is set.
 */
export function releaseFromWorker(id: string, giveUp: Error | null): void {
  const p = pending.get(id);
  if (!p) return;
  p.workerAttempts += 1;
  p.lease = null;
  if (giveUp) {
    settle(p);
    p.reject(giveUp);
    return;
  }
  events.emit('request', p.id);
}

export function workerAttempts(id: string): number {
  return pending.get(id)?.workerAttempts ?? 0;
}

export function onBridgeRequest(listener: () => void): void {
  events.on('request', listener);
}

export function bridgeCounts(): { waiting: number; held: number } {
  const now = Date.now();
  let held = 0;
  for (const p of pending.values()) if (p.lease && p.lease.until > now) held += 1;
  return { waiting: pending.size, held };
}

export function gatewayClients(): AiGatewayClient[] {
  return [...clients.values()]
    .filter((c) => c.kind === 'session')
    .map((c) => ({ name: c.name, kind: c.kind, lastSeenAt: new Date(c.lastSeenAt).toISOString(), isListening: isListening(c) }));
}

export function lastBridgeAnswer(): AiGatewayStatus['lastAnswer'] {
  return lastAnswer;
}

export const NOT_CONNECTED_MESSAGE =
  'Chưa có AI nào kết nối với ThumbDesk nên agent không có ai trả lời. Bạn cài Claude Code trên máy này và đăng nhập, rồi chạy lại agent. Trạng thái kết nối hiện ở mục AI trên thanh trên cùng.';

export type BridgeProviderOptions = {
  /** The longest a request waits for its answer. */
  timeoutMs: number;
  /** How long a request waits for any AI client to show up before the run fails. */
  connectGraceMs: number;
  /** Whether something (the worker) will pick requests up without a person. */
  canAnswerUnattended: () => boolean;
};

export function createBridgeProvider(options: BridgeProviderOptions): TextProvider {
  return {
    generate<T>(request: TextRequest<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const id = uuidv7();
        const scope = runScope.getStore();
        const fail = (error: Error) => {
          const p = pending.get(id);
          if (!p) return;
          settle(p);
          reject(error);
        };
        const timeout = setTimeout(() => {
          const minutes = Math.max(1, Math.round(options.timeoutMs / 60000));
          fail(new AgentFailure(`AI không trả lời trong ${minutes} phút. Bạn kiểm tra Claude Code trên máy này rồi chạy lại agent.`));
        }, options.timeoutMs);
        // Nobody there to answer: say so soon instead of letting the user wait for the long timeout.
        const grace = setTimeout(() => {
          const p = pending.get(id);
          if (!p) return;
          const isHeld = p.lease !== null && p.lease.until > Date.now();
          if (!isHeld && !hasListeningSession() && !options.canAnswerUnattended()) fail(new AgentFailure(NOT_CONNECTED_MESSAGE));
        }, options.connectGraceMs);
        pending.set(id, {
          id,
          createdAt: new Date(),
          request: request as TextRequest<unknown>,
          projectId: scope?.projectId ?? null,
          runId: scope?.runId ?? null,
          lease: null,
          workerAttempts: 0,
          resolve: (answer) => resolve(answer as T),
          reject,
          timers: [timeout, grace],
        });
        events.emit('request', id);
      });
    },
  };
}

/** Tests only: forget every client and request. */
export function resetGatewayForTests(): void {
  for (const p of [...pending.values()]) settle(p);
  clients.clear();
  lastAnswer = null;
}
