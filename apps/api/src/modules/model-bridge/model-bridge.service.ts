import * as z4 from 'zod/v4';
import { uuidv7 } from '@thumbdesk/shared';
import { AppError, notFound } from '../../lib/app-error.js';
import { AgentFailure } from '../agents/agent-types.js';
import type { TextProvider, TextRequest } from '../agents/providers/text-provider.js';

/**
 * Model bridge: instead of calling the Claude API with a key, agent requests wait here until
 * a Claude session connected through the MCP server (src/mcp/model-bridge-server.ts) reads
 * them and answers. Development only. Requests live in memory: a restart fails the waiting
 * runs, as recoverInterruptedRuns already does for every interrupted run.
 */

type Pending = {
  id: string;
  createdAt: Date;
  request: TextRequest<unknown>;
  resolve: (answer: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

const pending = new Map<string, Pending>();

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

export function listBridgeRequests(): BridgeRequestSummary[] {
  return [...pending.values()].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map(summary);
}

export function getBridgeRequest(id: string): BridgeRequestDetail {
  const p = pending.get(id);
  if (!p) throw notFound('Model request');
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
export function answerBridgeRequest(id: string, answer: unknown): { purpose: string } {
  const p = pending.get(id);
  if (!p) throw notFound('Model request');
  const parsed = p.request.schema.safeParse(answer);
  if (!parsed.success) {
    // The issues go in the message: the answering session needs them to correct its answer.
    throw new AppError('VALIDATION_FAILED', `The answer does not match the answer schema:\n${z4.prettifyError(parsed.error)}`);
  }
  clearTimeout(p.timer);
  pending.delete(id);
  p.resolve(parsed.data);
  return { purpose: p.request.purpose };
}

export function createBridgeProvider(options: { timeoutMs: number }): TextProvider {
  return {
    generate<T>(request: TextRequest<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const id = uuidv7();
        const timer = setTimeout(() => {
          pending.delete(id);
          const minutes = Math.round(options.timeoutMs / 60000);
          reject(new AgentFailure(`Không có phiên Claude nào trả lời qua MCP trong ${minutes} phút. Mở phiên Claude có kết nối ThumbDesk rồi chạy lại.`));
        }, options.timeoutMs);
        pending.set(id, {
          id,
          createdAt: new Date(),
          request: request as TextRequest<unknown>,
          resolve: (answer) => resolve(answer as T),
          reject,
          timer,
        });
      });
    },
  };
}
