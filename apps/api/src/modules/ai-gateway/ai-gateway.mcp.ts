import { z } from 'zod';
import { AppError } from '../../lib/app-error.js';
import { answerBridgeRequest, getBridgeRequest, listBridgeRequests, touchClient, waitForBridgeRequests, type BridgeRequestSummary } from './ai-gateway.service.js';
import { MCP_INSTRUCTIONS, MCP_PROTOCOL_VERSIONS, MCP_SERVER_INFO, MCP_TOOLS, type McpContent, type McpToolResult } from './mcp-tools.js';

/**
 * MCP over JSON-RPC 2.0 for the AI gateway. One message in, at most one message out: the
 * protocol is small enough to implement here, so no MCP library is added.
 */

export const mcpMessageSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string().optional(),
  params: z.record(z.unknown()).optional(),
});
export type McpMessage = z.infer<typeof mcpMessageSchema>;
export type McpResponse = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

const idArgs = z.object({ id: z.string().min(1) });
const waitArgs = z.object({ timeoutSeconds: z.number().min(1).max(300).optional() });
const answerArgs = z.object({ id: z.string().min(1), answer: z.record(z.unknown()) });
const clientInfoSchema = z.object({ name: z.string().min(1).max(80) }).passthrough();

const listText = (items: BridgeRequestSummary[]) =>
  items.length === 0 ? 'No requests are waiting.' : items.map((r) => `- ${r.id}  ${r.purpose}  (${r.imageCount} pictures, since ${r.createdAt})`).join('\n');

const text = (value: string): McpToolResult => ({ content: [{ type: 'text', text: value }] });

async function callTool(name: string, args: unknown, clientId: string, gone?: AbortSignal): Promise<McpToolResult> {
  switch (name) {
    case 'list_model_requests':
      return text(listText(listBridgeRequests(clientId)));
    case 'wait_for_model_request': {
      const { timeoutSeconds = 50 } = waitArgs.parse(args ?? {});
      return text(listText(await waitForBridgeRequests(clientId, timeoutSeconds * 1000, gone)));
    }
    case 'get_model_request': {
      const { id } = idArgs.parse(args);
      const r = getBridgeRequest(id, clientId);
      const content: McpContent[] = [{ type: 'text', text: `Request ${r.id} · ${r.purpose} · effort ${r.effort}\n\nSYSTEM:\n${r.system}` }];
      for (const image of r.images) {
        content.push({ type: 'text', text: image.caption });
        content.push({ type: 'image', data: image.dataBase64, mimeType: image.mediaType });
      }
      content.push({ type: 'text', text: `PROMPT:\n${r.prompt}\n\nANSWER SCHEMA (JSON Schema):\n${JSON.stringify(r.answerSchema, null, 1)}` });
      return { content };
    }
    case 'answer_model_request': {
      const { id, answer } = answerArgs.parse(args);
      const result = answerBridgeRequest(id, answer, clientId);
      return text(`Answer accepted for ${result.purpose}.`);
    }
    default:
      throw new AppError('NOT_FOUND', `Unknown tool ${name}`);
  }
}

/** The client's name from an `initialize` message, when it gives one. */
export function clientNameOf(message: McpMessage): string | undefined {
  if (message.method !== 'initialize') return undefined;
  const info = clientInfoSchema.safeParse(message.params?.clientInfo);
  return info.success ? info.data.name : undefined;
}

/** Answers one message. Null for notifications and stray responses, which get no answer. */
export async function handleMcpMessage(message: McpMessage, clientId: string, gone?: AbortSignal): Promise<McpResponse | null> {
  const { id, method, params } = message;
  if (id === undefined || !method) return null;
  const reply = (result: unknown): McpResponse => ({ jsonrpc: '2.0', id, result });
  touchClient(clientId, { name: clientNameOf(message) });
  switch (method) {
    case 'initialize': {
      const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
      const protocolVersion = (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requested) ? requested : MCP_PROTOCOL_VERSIONS[0];
      return reply({ protocolVersion, capabilities: { tools: {} }, serverInfo: MCP_SERVER_INFO, instructions: MCP_INSTRUCTIONS });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: MCP_TOOLS });
    case 'tools/call': {
      const name = typeof params?.name === 'string' ? params.name : '';
      try {
        return reply(await callTool(name, params?.arguments, clientId, gone));
      } catch (error) {
        // Tool failures are results the model can read and act on, not protocol errors.
        const reason =
          error instanceof z.ZodError
            ? `Invalid arguments: ${error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`
            : error instanceof AppError
              ? error.message
              : 'The request could not be handled.';
        if (!(error instanceof z.ZodError) && !(error instanceof AppError)) console.error('ai gateway tool failed', error);
        return reply({ content: [{ type: 'text', text: reason }], isError: true });
      }
    }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  }
}
