import type { z } from 'zod';
import type { AgentId, Benchmark, DesignDocument, DocumentPatch, SourceImage } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import type { Storage } from '../../lib/storage.js';
import type { OptionRow } from '../design/design.queries.js';
import type { ProjectRow } from '../projects/projects.queries.js';

export type AgentContext = {
  tx: DbOrTx;
  storage: Storage;
  runId: string;
  userId: string;
  project: ProjectRow;
  sourceImages: SourceImage[];
  benchmarks: Benchmark[];
  /** The option the agent works on, when it needs one. */
  option: OptionRow | null;
  /**
   * The document the agent reads. For team runs this already includes the earlier agents'
   * proposals. Agents return a patch against it; they never write it.
   */
  document: DesignDocument | null;
};

export type AgentOutcome<O> = {
  /** One short line shown on the agent card. */
  resultNote: string;
  output: O;
  /** Proposal agents only. A null patch means "nothing to change" (no Keep/Discard). */
  proposal?: { label: string; note: string; patch: DocumentPatch | null };
  /** Executor agents: one history row describing what was done. */
  event?: { summary: string; optionId?: string | null };
};

export type AgentHandler<I, O> = {
  id: AgentId;
  /** Whether the run needs a design option (optionId) to work on. */
  needsOption: boolean;
  inputSchema: z.ZodType<I>;
  outputSchema: z.ZodType<O>;
  run(input: I, ctx: AgentContext): Promise<AgentOutcome<O>>;
};

/** Thrown by a handler to fail with a message the user can act on (Vietnamese). */
export class AgentFailure extends Error {
  override name = 'AgentFailure';
}

// eslint-style helper to keep the registry strongly typed without `any`.
export type AnyAgentHandler = AgentHandler<unknown, unknown>;

export function defineAgent<I, O>(handler: AgentHandler<I, O>): AnyAgentHandler {
  return handler as unknown as AnyAgentHandler;
}
