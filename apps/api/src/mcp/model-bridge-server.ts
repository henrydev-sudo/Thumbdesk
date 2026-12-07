/**
 * ThumbDesk AI gateway as an MCP server over stdio (newline-delimited JSON-RPC 2.0), for AI
 * clients that start MCP servers as programs (Claude Code, Claude Desktop).
 *
 * It holds no logic of its own: the handshake is answered here so the client connects even
 * while the app is starting, and every tool call is passed to the gateway's HTTP endpoint
 * (POST /mcp on the API, docs/07-mcp-gateway.md). The gateway token and the API port are
 * read from the environment, else from the repository's .env file.
 *
 * Logs go to stderr; stdout carries protocol messages only.
 */
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { MCP_INSTRUCTIONS, MCP_PROTOCOL_VERSIONS, MCP_SERVER_INFO, MCP_TOOLS } from '../modules/ai-gateway/mcp-tools.js';

function readDotEnv(): Record<string, string> {
  try {
    const text = readFileSync(fileURLToPath(new URL('../../../../.env', import.meta.url)), 'utf8');
    const values: Record<string, string> = {};
    for (const line of text.split('\n')) {
      const match = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line.trim());
      if (match?.[1]) values[match[1]] = (match[2] ?? '').replace(/^["']|["']$/g, '');
    }
    return values;
  } catch {
    return {};
  }
}

const dotEnv = readDotEnv();
const API_URL = (process.env.THUMBDESK_API_URL ?? `http://localhost:${dotEnv.API_PORT ?? '3001'}`).replace(/\/$/, '');
const TOKEN = process.env.THUMBDESK_GATEWAY_TOKEN ?? dotEnv.AI_GATEWAY_TOKEN ?? '';
/** Tells the gateway which connection this is, so two clients do not take the same request. */
const CLIENT_ID = `stdio-${process.pid}-${Date.now().toString(36)}`;
/** Sent on to the gateway with the first call, for the status shown in the app. */
let clientName = 'AI client';
let sessionId: string | undefined;

const messageSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string().optional(),
  params: z.record(z.unknown()).optional(),
});
const responseSchema = z.object({ result: z.unknown().optional(), error: z.object({ code: z.number(), message: z.string() }).optional() });

function send(message: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
}

async function post(message: Record<string, unknown>): Promise<z.infer<typeof responseSchema>> {
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json', 'x-thumbdesk-client': CLIENT_ID };
  if (TOKEN) headers.authorization = `Bearer ${TOKEN}`;
  if (sessionId) headers['mcp-session-id'] = sessionId;
  let res: Response;
  try {
    res = await fetch(`${API_URL}/mcp`, { method: 'POST', headers, body: JSON.stringify(message) });
  } catch {
    throw new Error(`Cannot reach ThumbDesk at ${API_URL}. Open ThumbDesk first, then try again.`);
  }
  if (res.status === 404) throw new Error('ThumbDesk is running without the AI gateway. Set TEXT_PROVIDER=mcp-bridge in its .env and restart it.');
  if (res.status === 403) throw new Error('ThumbDesk refused the gateway token. Check AI_GATEWAY_TOKEN in its .env.');
  if (!res.ok) throw new Error(`ThumbDesk answered ${res.status}.`);
  sessionId = res.headers.get('mcp-session-id') ?? sessionId;
  return responseSchema.parse(await res.json());
}

/** The gateway learns who is connected from an initialize message; sent once, before the first call. */
async function openSession(): Promise<void> {
  if (sessionId) return;
  await post({ jsonrpc: '2.0', id: 'open', method: 'initialize', params: { protocolVersion: MCP_PROTOCOL_VERSIONS[0], capabilities: {}, clientInfo: { name: clientName, version: '1' } } });
}

async function handle(raw: string): Promise<void> {
  let parsed: z.infer<typeof messageSchema>;
  try {
    parsed = messageSchema.parse(JSON.parse(raw));
  } catch {
    send({ id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  const { id, method, params } = parsed;
  if (id === undefined || !method) return; // notifications (e.g. notifications/initialized) and stray responses
  switch (method) {
    case 'initialize': {
      const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
      const info = z.object({ name: z.string().min(1).max(80) }).safeParse(params?.clientInfo);
      if (info.success) clientName = info.data.name;
      send({
        id,
        result: {
          protocolVersion: (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requested) ? requested : MCP_PROTOCOL_VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: MCP_SERVER_INFO,
          instructions: MCP_INSTRUCTIONS,
        },
      });
      return;
    }
    case 'ping':
      send({ id, result: {} });
      return;
    case 'tools/list':
      send({ id, result: { tools: MCP_TOOLS } });
      return;
    case 'tools/call':
      try {
        await openSession();
        const answer = await post({ jsonrpc: '2.0', id, method, params });
        send(answer.error ? { id, error: answer.error } : { id, result: answer.result });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        process.stderr.write(`thumbdesk ai gateway: ${message}\n`);
        send({ id, result: { content: [{ type: 'text', text: message }], isError: true } });
      }
      return;
    default:
      send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

const inFlight = new Set<Promise<void>>();
const lines = createInterface({ input: process.stdin });
lines.on('line', (line) => {
  if (!line.trim()) return;
  const work = handle(line).finally(() => inFlight.delete(work));
  inFlight.add(work);
});
// The client closed its side: finish the calls already under way, then leave.
lines.on('close', () => void Promise.allSettled([...inFlight]).then(() => process.exit(0)));
process.stderr.write(`ThumbDesk AI gateway (stdio) ready, app at ${API_URL}\n`);
