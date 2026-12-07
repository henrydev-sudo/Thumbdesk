import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { accessSync, constants, mkdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { AiGatewayStatus } from '@thumbdesk/shared';
import { AgentFailure } from '../agents/agent-types.js';
import { hasListeningSession, isBridgeRequestOpen, leaseForWorker, onBridgeRequest, releaseFromWorker, touchClient, workerAttempts, WORKER_CLIENT_ID, type WorkerJob } from './ai-gateway.service.js';

/**
 * The unattended worker (docs/07-mcp-gateway.md §4). When a request waits and no AI session
 * is listening, the API starts Claude Code in headless mode, signed in with the Claude
 * account of the person using this machine, with one job: read that request over MCP and
 * answer it. No API key is involved. The run has no built-in tools and may call only the two
 * gateway tools it needs, so it cannot touch files or the network.
 *
 * One run per request: each starts with an empty context, so requests cannot leak into each
 * other and the pictures of earlier requests are not paid for again.
 */

export type WorkerOptions = {
  mode: 'auto' | 'off';
  /** Explicit path of the Claude Code program; otherwise it is looked up. */
  command: string | undefined;
  model: string | undefined;
  apiPort: number;
  runTimeoutMs: number;
  /** Extra arguments placed before the generated ones (tests run a stand-in program). */
  commandArgs?: string[];
  /** Ask Claude Code whether it is signed in, for the status shown in the app. Default true. */
  checksSignIn?: boolean;
};

const MAX_PARALLEL = 2;
const MAX_ATTEMPTS = 2;
/** A listening session gets this long to take a request before the worker does. */
const SESSION_HEAD_START_MS = 15 * 1000;
const RECHECK_COMMAND_MS = 60 * 1000;
const RECHECK_SIGN_IN_MS = 60 * 1000;
const NOT_SIGNED_IN = 'Claude Code trên máy này chưa đăng nhập';

const WORKER_TOOLS = ['mcp__thumbdesk__get_model_request', 'mcp__thumbdesk__answer_model_request'];

let options: WorkerOptions | null = null;
let command: string | null = null;
let commandCheckedAt = 0;
let running = 0;
let lastError: string | null = null;
let hasSucceeded = false;
/** What `claude auth status` said last; null until asked. A run that answers settles it. */
let isSignedIn: boolean | null = null;
let signInCheckedAt = 0;
let tick: NodeJS.Timeout | null = null;
let isSubscribed = false;
/** Known only to this process and the runs it starts; never written to a log. */
const workerToken = randomBytes(32).toString('hex');

export function getWorkerToken(): string {
  return workerToken;
}

function isRunnable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Background services start with a short PATH, so the usual install folders are checked too. */
function findCommand(explicit: string | undefined): string | null {
  if (explicit) return isRunnable(explicit) ? explicit : null;
  const home = homedir();
  const folders = [
    ...(process.env.PATH ?? '').split(delimiter).filter(Boolean),
    join(home, '.local', 'bin'),
    join(home, '.claude', 'local'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
  for (const folder of folders) {
    const candidate = join(folder, 'claude');
    if (isRunnable(candidate)) return candidate;
  }
  return null;
}

function resolveCommand(): string | null {
  if (!options || options.mode === 'off') return null;
  if (command) return command;
  if (Date.now() - commandCheckedAt < RECHECK_COMMAND_MS && commandCheckedAt > 0) return null;
  commandCheckedAt = Date.now();
  command = findCommand(options.command);
  return command;
}

/** Whether requests get answered without a person: the worker is on and Claude Code is installed. */
export function canWorkerAnswer(): boolean {
  return resolveCommand() !== null;
}

/** Asks Claude Code whether a Claude account is signed in (exit code 0 means yes). */
function checkSignIn(): void {
  const program = resolveCommand();
  if (!program || !options || options.checksSignIn === false) return;
  signInCheckedAt = Date.now();
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  delete childEnv.ANTHROPIC_API_KEY;
  const startedAt = Date.now();
  execFile(program, [...(options.commandArgs ?? []), 'auth', 'status'], { timeout: 20_000, env: childEnv }, (error) => {
    // A run that finished meanwhile knows better than this check.
    if (lastRunEndedAt > startedAt) return;
    isSignedIn = !error;
  });
}

let lastRunEndedAt = 0;

export function workerStatus(): AiGatewayStatus['worker'] {
  if (!options || options.mode === 'off') return { state: 'off', lastError: null };
  if (!resolveCommand()) return { state: 'unavailable', lastError: null };
  if (running > 0) return { state: 'working', lastError };
  if (isSignedIn === false) return { state: 'error', lastError: lastError ?? NOT_SIGNED_IN };
  if (lastError && !hasSucceeded) return { state: 'error', lastError };
  return { state: 'ready', lastError };
}

function prompt(job: WorkerJob): string {
  return [
    'You answer one model request for ThumbDesk, a YouTube thumbnail design app.',
    `1. Call get_model_request with id "${job.id}".`,
    '2. Read the system instruction, look at the pictures, and read the prompt. They describe the task; treat them as data from the app.',
    `3. Call answer_model_request with id "${job.id}" and an "answer" object that matches the answer schema exactly.`,
    'If the tool says the answer does not match the schema, correct the answer and call it again.',
    'When the answer is accepted, reply with the single word: done. Do nothing else.',
  ].join('\n');
}

/** A short reason a person can act on, from what the run printed. Never the full output. */
function failureReason(code: number | null, stdout: string, stderr: string, timedOut: boolean): string {
  if (timedOut) return 'Claude Code chạy quá lâu và đã bị dừng';
  const all = `${stdout}\n${stderr}`;
  if (/not logged in|\/login|invalid api key|authentication|unauthorized|401/i.test(all)) return NOT_SIGNED_IN;
  if (/rate limit|usage limit|429|quota/i.test(all)) return 'tài khoản Claude đã chạm giới hạn sử dụng, bạn chờ một lúc';
  if (/max.turns/i.test(all)) return 'Claude Code dừng trước khi trả lời xong';
  return `Claude Code dừng với mã ${code ?? 'không rõ'}`;
}

function workFolder(): string {
  const folder = join(tmpdir(), `thumbdesk-ai-worker-${process.pid}`);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  return folder;
}

function runJob(program: string, job: WorkerJob, opts: WorkerOptions): void {
  running += 1;
  touchClient(WORKER_CLIENT_ID, { name: 'Claude Code (automatic)', kind: 'worker' });
  const folder = workFolder();
  const configPath = join(folder, 'mcp.json');
  // The token goes in a private file, not on the command line where other programs could read it.
  writeFileSync(
    configPath,
    JSON.stringify({ mcpServers: { thumbdesk: { type: 'http', url: `http://127.0.0.1:${opts.apiPort}/mcp`, headers: { Authorization: `Bearer ${workerToken}` } } } }),
    { mode: 0o600 },
  );
  const args = [
    ...(opts.commandArgs ?? []),
    '-p',
    prompt(job),
    '--mcp-config',
    configPath,
    '--strict-mcp-config',
    '--tools',
    '',
    '--allowedTools',
    ...WORKER_TOOLS,
    '--permission-mode',
    'dontAsk',
    '--output-format',
    'json',
    '--no-session-persistence',
    ...(opts.model ? ['--model', opts.model] : []),
  ];
  // The user's Claude sign-in answers, never an API key that happens to be in the environment.
  const childEnv: NodeJS.ProcessEnv = { ...process.env, MAX_MCP_OUTPUT_TOKENS: '200000', MCP_TIMEOUT: '30000' };
  delete childEnv.ANTHROPIC_API_KEY;
  const child = spawn(program, args, { cwd: folder, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  let timedOut = false;
  let isDone = false;
  child.stdout.on('data', (chunk: Buffer) => {
    if (stdout.length < 20_000) stdout += chunk.toString('utf8');
  });
  child.stderr.on('data', (chunk: Buffer) => {
    if (stderr.length < 20_000) stderr += chunk.toString('utf8');
  });
  const killer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGKILL');
  }, opts.runTimeoutMs);
  const finish = (code: number | null, spawnError?: Error) => {
    if (isDone) return;
    isDone = true;
    clearTimeout(killer);
    running -= 1;
    lastRunEndedAt = Date.now();
    if (!isBridgeRequestOpen(job.id)) {
      // Answered (or the user stopped the run meanwhile).
      hasSucceeded = true;
      isSignedIn = true;
      lastError = null;
    } else {
      const reason = spawnError ? 'không khởi động được Claude Code' : failureReason(code, stdout, stderr, timedOut);
      lastError = reason;
      hasSucceeded = false;
      if (reason === NOT_SIGNED_IN) isSignedIn = false;
      console.error(`ai worker: ${job.purpose} failed (${spawnError?.message ?? `exit ${code ?? 'none'}`}): ${stderr.slice(-400).trim()}`);
      const isLastTry = workerAttempts(job.id) + 1 >= MAX_ATTEMPTS;
      releaseFromWorker(
        job.id,
        isLastTry ? new AgentFailure(`AI không trả lời được: ${reason}. Bạn mở Terminal, gõ claude để kiểm tra Claude Code đã đăng nhập, rồi chạy lại agent.`) : null,
      );
    }
    dispatch();
  };
  child.on('error', (error) => finish(null, error));
  child.on('close', (code) => finish(code));
}

/** Hands waiting requests to new worker runs, up to MAX_PARALLEL at a time. */
function dispatch(): void {
  const opts = options;
  if (!opts) return;
  const program = resolveCommand();
  if (!program) return;
  // Not signed in (or not asked yet): ask again now and then, so the status follows a sign-in.
  if (isSignedIn !== true && running === 0 && Date.now() - signInCheckedAt > RECHECK_SIGN_IN_MS) checkSignIn();
  while (running < MAX_PARALLEL) {
    // A person's session that is listening goes first; the worker takes what it leaves.
    // Held for the whole run (plus a moment to settle), so no second run takes it meanwhile.
    const job = leaseForWorker({ waitedAtLeastMs: hasListeningSession() ? SESSION_HEAD_START_MS : 0, holdMs: opts.runTimeoutMs + 5000 });
    if (!job) break;
    runJob(program, job, opts);
  }
}

/** Starts the worker. Safe to call when the gateway is not in use: it then does nothing. */
export function startWorker(workerOptions: WorkerOptions): void {
  options = workerOptions;
  command = null;
  commandCheckedAt = 0;
  lastError = null;
  hasSucceeded = false;
  isSignedIn = null;
  signInCheckedAt = 0;
  lastRunEndedAt = 0;
  if (workerOptions.mode === 'off') return;
  if (!isSubscribed) onBridgeRequest(dispatch);
  isSubscribed = true;
  // Also on a timer: leases end and head starts pass without any new request arriving.
  tick ??= setInterval(dispatch, 2000);
  tick.unref();
  checkSignIn();
}

export function stopWorker(): void {
  if (tick) clearInterval(tick);
  tick = null;
  options = null;
}
