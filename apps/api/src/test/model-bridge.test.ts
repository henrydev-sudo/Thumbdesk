/**
 * The model bridge queue behind TEXT_PROVIDER=mcp-bridge: requests wait until answered,
 * a wrong answer is refused and the request keeps waiting, and nobody answering fails.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as z4 from 'zod/v4';
import { AppError } from '../lib/app-error.js';
import { AgentFailure } from '../modules/agents/agent-types.js';
import { answerBridgeRequest, createBridgeProvider, getBridgeRequest, listBridgeRequests } from '../modules/model-bridge/model-bridge.service.js';

const schema = z4.object({ agentId: z4.enum(['text', 'color']) });

test('a request waits, refuses a wrong answer, then resolves with the right one', async () => {
  const provider = createBridgeProvider({ timeoutMs: 5000 });
  const image = { caption: 'The design:', mediaType: 'image/png' as const, data: Buffer.from('png') };
  const answer = provider.generate({ purpose: 'chat.route', system: 'sys', prompt: 'Which agent?', images: [image], schema });
  const [waiting] = listBridgeRequests();
  assert.ok(waiting);
  assert.equal(waiting.purpose, 'chat.route');
  const detail = getBridgeRequest(waiting.id);
  assert.equal(detail.prompt, 'Which agent?');
  assert.equal(detail.images[0]?.dataBase64, Buffer.from('png').toString('base64'));
  assert.ok(JSON.stringify(detail.answerSchema).includes('agentId'), 'the answer schema is sent as JSON Schema');

  assert.throws(() => answerBridgeRequest(waiting.id, { agentId: 'layout' }), (e) => e instanceof AppError && e.code === 'VALIDATION_FAILED');
  assert.equal(listBridgeRequests().length, 1, 'a wrong answer leaves the request waiting');

  answerBridgeRequest(waiting.id, { agentId: 'color' });
  assert.deepEqual(await answer, { agentId: 'color' });
  assert.equal(listBridgeRequests().length, 0);
  assert.throws(() => answerBridgeRequest(waiting.id, { agentId: 'color' }), (e) => e instanceof AppError && e.code === 'NOT_FOUND');
});

test('a request nobody answers fails the run with a message for the user', async () => {
  const provider = createBridgeProvider({ timeoutMs: 50 });
  await assert.rejects(provider.generate({ purpose: 'brief', system: 's', prompt: 'p', schema }), (e) => e instanceof AgentFailure && /MCP/.test(e.message));
  assert.equal(listBridgeRequests().length, 0);
});
