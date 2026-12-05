import {
  applyPatch,
  designDocumentSchema,
  isLayerCopy,
  PatchError,
  stampProvenance,
  TEXT_FONTS,
  type DesignDocument,
  type DesignEvent,
  type DesignOption,
  type DocumentPatch,
  type AgentId,
} from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { appendEvent, DOCUMENT_ACTIONS, toEventDto, type EventRow } from '../history/history.service.js';
import { requireProject, toOptionDto } from '../projects/projects.service.js';
import { updateProjectRow } from '../projects/projects.queries.js';
import {
  findOption,
  findOptionDocumentEvents,
  findOptionEvents,
  findOptionForUpdate,
  findOriginalFileMap,
  updateOptionDocument,
  type OptionRow,
} from './design.queries.js';

export async function requireOption(dbx: DbOrTx, optionId: string): Promise<OptionRow> {
  const option = await findOption(dbx, optionId);
  if (!option) throw notFound('Design option');
  return option;
}

export async function getOption(optionId: string): Promise<DesignOption> {
  return toOptionDto(await requireOption(db, optionId));
}

function validDocument(doc: DesignDocument): DesignDocument {
  const parsed = designDocumentSchema.safeParse(doc);
  if (!parsed.success) {
    throw new AppError('VALIDATION_FAILED', `The change would make the design invalid: ${parsed.error.issues[0]?.message ?? ''}`);
  }
  return parsed.data;
}

function applyOrFail(doc: DesignDocument, patch: DocumentPatch): DesignDocument {
  try {
    return applyPatch(doc, patch);
  } catch (error) {
    if (error instanceof PatchError) throw new AppError('VALIDATION_FAILED', error.message);
    throw error;
  }
}

type Change =
  | { kind: 'manual'; userId: string; patch: DocumentPatch; summary: string }
  | { kind: 'agent'; agentId: AgentId; approvedByUserId: string; patch: DocumentPatch; summary: string };

/**
 * The only way a document changes from a patch. Checks the base version, stamps provenance
 * on the server, validates the result and appends one history row. Runs in the caller's tx.
 */
export async function commitPatch(tx: DbOrTx, optionId: string, baseVersion: number, change: Change): Promise<{ option: OptionRow; event: EventRow }> {
  const option = await findOptionForUpdate(tx, optionId);
  if (!option) throw notFound('Design option');
  if (option.documentVersion !== baseVersion) {
    throw new AppError('DOCUMENT_VERSION_CONFLICT', 'Thiết kế đã thay đổi. Tải lại rồi áp lại thay đổi của bạn.');
  }
  const originals = await findOriginalFileMap(tx, option.projectId);
  if (change.kind === 'manual') {
    for (const op of change.patch) {
      if (op.op === 'addLayer' && op.copyOf !== undefined) {
        // A duplicate: it must be the named layer again, and it then keeps that layer's
        // provenance, so the checks for hand-made layers below do not apply to it.
        const source = option.document.layers.find((l) => l.id === op.copyOf);
        if (!source || !isLayerCopy(op.layer, source)) {
          throw new AppError('VALIDATION_FAILED', 'Bản sao phải giống hệt layer gốc. Tải lại rồi nhân bản lại.');
        }
        continue;
      }
      if (op.op === 'addLayer' && op.layer.kind === 'image' && !originals.has(op.layer.fileId)) {
        throw new AppError('VALIDATION_FAILED', 'Bạn chỉ thêm được ảnh gốc của dự án làm layer mới');
      }
      if (op.op === 'updateLayer' && op.changes.fileId !== undefined && !originals.has(op.changes.fileId)) {
        throw new AppError('VALIDATION_FAILED', 'Bạn chỉ đổi được sang ảnh gốc của dự án');
      }
      if (op.op === 'updateLayer' && op.changes.maskFileId !== undefined) {
        throw new AppError('VALIDATION_FAILED', 'Masks are made by the Cutout agent, not by hand');
      }
      if (op.op === 'addLayer' && op.layer.kind === 'group') {
        throw new AppError('VALIDATION_FAILED', 'Groups cannot be added by hand in v1');
      }
      if (op.op === 'addLayer' && op.layer.kind === 'image' && op.layer.maskFileId !== undefined) {
        throw new AppError('VALIDATION_FAILED', 'Masks are made by the Cutout agent, not by hand');
      }
      const fontFamily = op.op === 'addLayer' ? (op.layer.kind === 'text' ? op.layer.fontFamily : undefined) : op.op === 'updateLayer' ? op.changes.fontFamily : undefined;
      if (fontFamily !== undefined && !(TEXT_FONTS as readonly string[]).includes(fontFamily)) {
        throw new AppError('VALIDATION_FAILED', `Chữ chỉ dùng được các font có sẵn: ${TEXT_FONTS.join(', ')}`);
      }
    }
  }
  const after = applyOrFail(option.document, change.patch);
  const actor =
    change.kind === 'manual'
      ? ({ type: 'user', userId: change.userId } as const)
      : ({ type: 'agent', agentId: change.agentId, approvedByUserId: change.approvedByUserId } as const);
  const stamped = validDocument(stampProvenance(option.document, after, change.patch, actor, originals));
  const updatedBy = change.kind === 'manual' ? change.userId : change.approvedByUserId;
  const updated = await updateOptionDocument(tx, optionId, stamped, option.documentVersion + 1, updatedBy);
  const event =
    change.kind === 'manual'
      ? await appendEvent(tx, {
          projectId: option.projectId,
          optionId,
          actorType: 'user',
          actorUserId: change.userId,
          action: 'manual_edit',
          summary: change.summary,
          patch: change.patch,
          documentAfter: stamped,
          documentVersion: updated.documentVersion,
        })
      : await appendEvent(tx, {
          projectId: option.projectId,
          optionId,
          actorType: 'agent',
          agentId: change.agentId,
          approvedBy: change.approvedByUserId,
          action: 'proposal_kept',
          summary: change.summary,
          patch: change.patch,
          documentAfter: stamped,
          documentVersion: updated.documentVersion,
        });
  return { option: updated, event };
}

export async function applyManualPatch(input: {
  optionId: string;
  userId: string;
  baseVersion: number;
  patch: DocumentPatch;
  summary: string;
}): Promise<{ option: DesignOption; event: DesignEvent }> {
  const result = await db.transaction((tx) =>
    commitPatch(tx, input.optionId, input.baseVersion, { kind: 'manual', userId: input.userId, patch: input.patch, summary: input.summary }),
  );
  return { option: toOptionDto(result.option), event: toEventDto(result.event) };
}

/**
 * Replays the option's document events into undo and redo stacks.
 * New change → push undo, clear redo. Undo → move top to redo. Redo → move back.
 */
function stacks(events: EventRow[]): { undo: EventRow[]; redo: EventRow[]; previousOf: Map<string, DesignDocument> } {
  const undo: EventRow[] = [];
  let redo: EventRow[] = [];
  const previousOf = new Map<string, DesignDocument>();
  let current: DesignDocument | null = null;
  for (const e of events) {
    if (e.action === 'options_created') {
      current = e.documentAfter;
      continue;
    }
    if (e.action === 'manual_edit' || e.action === 'proposal_kept') {
      if (current) previousOf.set(e.id, current);
      undo.push(e);
      redo = [];
    } else if (e.action === 'undo') {
      const target = undo.pop();
      if (target) redo.push(target);
    } else if (e.action === 'redo') {
      const target = redo.pop();
      if (target) undo.push(target);
    }
    current = e.documentAfter;
  }
  return { undo, redo, previousOf };
}

async function step(optionId: string, userId: string, direction: 'undo' | 'redo'): Promise<{ option: DesignOption; event: DesignEvent }> {
  const result = await db.transaction(async (tx) => {
    const option = await findOptionForUpdate(tx, optionId);
    if (!option) throw notFound('Design option');
    const events = await findOptionDocumentEvents(tx, optionId, DOCUMENT_ACTIONS);
    const { undo, redo, previousOf } = stacks(events);
    const target = direction === 'undo' ? undo.at(-1) : redo.at(-1);
    if (!target) {
      throw new AppError(direction === 'undo' ? 'NOTHING_TO_UNDO' : 'NOTHING_TO_REDO', direction === 'undo' ? 'Không còn bước nào để hoàn tác' : 'Không còn bước nào để làm lại');
    }
    const restored = direction === 'undo' ? previousOf.get(target.id) : target.documentAfter;
    if (!restored) throw new AppError('INTERNAL', 'History is missing a document snapshot');
    // Snapshots carry their own provenance, so nothing is relabelled by undo or redo.
    const updated = await updateOptionDocument(tx, optionId, validDocument(restored), option.documentVersion + 1, userId);
    const event = await appendEvent(tx, {
      projectId: option.projectId,
      optionId,
      actorType: 'user',
      actorUserId: userId,
      action: direction,
      summary: direction === 'undo' ? `Undid last change: ${target.summary}` : `Redid: ${target.summary}`,
      documentAfter: updated.document,
      documentVersion: updated.documentVersion,
    });
    return { option: updated, event };
  });
  return { option: toOptionDto(result.option), event: toEventDto(result.event) };
}

export const undoLastChange = (optionId: string, userId: string) => step(optionId, userId, 'undo');
export const redoLastChange = (optionId: string, userId: string) => step(optionId, userId, 'redo');

export async function getUndoState(optionId: string): Promise<{ canUndo: boolean; canRedo: boolean }> {
  const events = await findOptionDocumentEvents(db, optionId, DOCUMENT_ACTIONS);
  const { undo, redo } = stacks(events);
  return { canUndo: undo.length > 0, canRedo: redo.length > 0 };
}

export async function listOptionEvents(optionId: string): Promise<DesignEvent[]> {
  const option = await requireOption(db, optionId);
  const rows = await findOptionEvents(db, option.projectId, optionId);
  return rows.map(toEventDto);
}

export async function selectOption(projectId: string, optionId: string, userId: string): Promise<void> {
  const project = await requireProject(db, projectId);
  const option = await requireOption(db, optionId);
  if (option.projectId !== projectId) throw notFound('Design option');
  if (project.selectedOptionId === optionId) return;
  await db.transaction(async (tx) => {
    await updateProjectRow(tx, projectId, { selectedOptionId: optionId, updatedBy: userId });
    await appendEvent(tx, {
      projectId,
      optionId,
      actorType: 'user',
      actorUserId: userId,
      action: 'option_selected',
      summary: `Picked option ${option.label}`,
    });
  });
}
