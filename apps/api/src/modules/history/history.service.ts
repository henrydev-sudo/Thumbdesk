import { canonicalJson, uuidv7, type AgentId, type DesignDocument, type DesignEvent, type DocumentPatch } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import { sha256 } from '../../lib/hash.js';
import { findLastEvent, findProjectEvents, insertEvent, lockProject, type EventRow } from './history.queries.js';

export type { EventRow };

export const GENESIS_HASH = '0'.repeat(64);

/** Actions that change a document (they carry documentAfter and take part in undo/redo). */
export const DOCUMENT_ACTIONS = ['options_created', 'design_copied', 'manual_edit', 'proposal_kept', 'undo', 'redo'] as const;
/** Actions that are a human decision (docs/04-psd-export.md section 6). */
export const DECISION_ACTIONS = ['decision', 'option_selected', 'approved'] as const;
/** User actions that count as manual edits. */
export const MANUAL_ACTIONS = ['manual_edit', 'undo', 'redo'] as const;

export type NewEvent = {
  projectId: string;
  optionId?: string | null;
  action: string;
  summary: string;
  patch?: DocumentPatch | null;
  documentAfter?: DesignDocument | null;
  documentVersion?: number | null;
} & (
  | { actorType: 'user'; actorUserId: string; agentId?: AgentId | null; approvedBy?: null }
  | { actorType: 'agent'; agentId: AgentId; approvedBy?: string | null; actorUserId?: null }
);

/** The exact content that is hashed. Changing any stored field breaks every later hash. */
export function hashedContent(e: Pick<
  EventRow,
  'projectId' | 'optionId' | 'seq' | 'actorType' | 'actorUserId' | 'agentId' | 'action' | 'summary' | 'patch' | 'documentAfter' | 'approvedBy' | 'documentVersion' | 'createdAt'
>): string {
  return canonicalJson({
    projectId: e.projectId,
    optionId: e.optionId,
    seq: e.seq,
    actorType: e.actorType,
    actorUserId: e.actorUserId,
    agentId: e.agentId,
    action: e.action,
    summary: e.summary,
    patch: e.patch,
    documentAfter: e.documentAfter,
    approvedBy: e.approvedBy,
    documentVersion: e.documentVersion,
    createdAt: e.createdAt.toISOString(),
  });
}

export function computeHash(prevHash: string, content: string): string {
  return sha256(prevHash + content);
}

/**
 * Appends one row to the project's history. Locks the project row so that `seq` and
 * `prev_hash` are assigned one at a time. Must run inside the caller's transaction.
 */
export async function appendEvent(tx: DbOrTx, input: NewEvent): Promise<EventRow> {
  await lockProject(tx, input.projectId);
  const last = await findLastEvent(tx, input.projectId);
  const createdAt = new Date();
  const row = {
    id: uuidv7(),
    projectId: input.projectId,
    optionId: input.optionId ?? null,
    seq: (last?.seq ?? 0) + 1,
    actorType: input.actorType,
    actorUserId: input.actorType === 'user' ? input.actorUserId : null,
    agentId: input.agentId ?? null,
    action: input.action,
    summary: input.summary,
    patch: input.patch ?? null,
    documentAfter: input.documentAfter ?? null,
    approvedBy: input.actorType === 'agent' ? (input.approvedBy ?? null) : null,
    documentVersion: input.documentVersion ?? null,
    createdAt,
    updatedAt: createdAt,
    updatedBy: input.actorType === 'user' ? input.actorUserId : 'system',
  };
  const prevHash = last?.hash ?? GENESIS_HASH;
  const hash = computeHash(prevHash, hashedContent(row));
  return insertEvent(tx, { ...row, prevHash, hash });
}

export async function listProjectEvents(db: DbOrTx, projectId: string): Promise<EventRow[]> {
  return findProjectEvents(db, projectId);
}

/** Re-computes the chain from the first row. Returns the first broken seq, or null. */
export function verifyChain(rows: EventRow[]): { isValid: true } | { isValid: false; brokenAtSeq: number } {
  let prev = GENESIS_HASH;
  for (const row of rows) {
    if (row.prevHash !== prev || computeHash(prev, hashedContent(row)) !== row.hash) {
      return { isValid: false, brokenAtSeq: row.seq };
    }
    prev = row.hash;
  }
  return { isValid: true };
}

export function toEventDto(row: EventRow): DesignEvent {
  return {
    id: row.id,
    projectId: row.projectId,
    optionId: row.optionId,
    seq: row.seq,
    actorType: row.actorType,
    actorUserId: row.actorUserId,
    agentId: row.agentId,
    action: row.action,
    summary: row.summary,
    patch: row.patch,
    approvedBy: row.approvedBy,
    documentVersion: row.documentVersion,
    prevHash: row.prevHash,
    hash: row.hash,
    createdAt: row.createdAt.toISOString(),
  };
}

export type HumanWorkCounts = { originalPhotos: number; manualEdits: number; decisions: number; agentSteps: number };

/** "Proof of human work": counted from stored rows, never typed in. */
export function countHumanWork(rows: EventRow[], originalPhotos: number): HumanWorkCounts {
  const isIn = (list: readonly string[], action: string) => list.includes(action);
  return {
    originalPhotos,
    manualEdits: rows.filter((r) => r.actorType === 'user' && isIn(MANUAL_ACTIONS, r.action)).length,
    decisions: rows.filter((r) => r.actorType === 'user' && isIn(DECISION_ACTIONS, r.action)).length,
    agentSteps: rows.filter((r) => r.actorType === 'agent').length,
  };
}
