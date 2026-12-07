import sharp from 'sharp';
import {
  applyPatch,
  designDocumentSchema,
  isLayerCopy,
  PatchError,
  stampProvenance,
  uuidv7,
  type ImageLayer,
  type Layer,
  type DesignDocument,
  type DesignEvent,
  type DesignOption,
  type DocumentPatch,
  type AgentId,
} from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { storage } from '../../deps.js';
import { layerPicture, photoPicture } from '../../lib/render/render-document.js';
import { readFileBytes, saveFile } from '../files/files.service.js';
import { assertUsableFonts } from '../org-fonts/org-fonts.service.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { appendEvent, DOCUMENT_ACTIONS, toEventDto, type EventRow } from '../history/history.service.js';
import { findLastProjectEventOfAction } from '../history/history.queries.js';
import { requireProject, toOptionDto } from '../projects/projects.service.js';
import { updateProjectRow } from '../projects/projects.queries.js';
import {
  findOption,
  findOptionDocumentEvents,
  findOptionEvents,
  findOptionForUpdate,
  findOriginalFileMap,
  insertMergedPicture,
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

export function validDocument(doc: DesignDocument): DesignDocument {
  const parsed = designDocumentSchema.safeParse(doc);
  if (!parsed.success) {
    throw new AppError('VALIDATION_FAILED', `The change would make the design invalid: ${parsed.error.issues[0]?.message ?? ''}`);
  }
  return parsed.data;
}

export function applyOrFail(doc: DesignDocument, patch: DocumentPatch): DesignDocument {
  try {
    return applyPatch(doc, patch);
  } catch (error) {
    if (error instanceof PatchError) throw new AppError('VALIDATION_FAILED', error.message);
    throw error;
  }
}

/** A picture the server just made from a layer's hand edits: the one file that layer may now point at. */
type Merged = { layerId: string; fileId: string };

/**
 * Looking at another option writes nothing (docs/08 #15). The first change a person makes or
 * keeps on an option they switched to is what records the pick, once, just before it.
 */
export async function recordPickBeforeChange(tx: DbOrTx, option: { id: string; projectId: string; label: string }, userId: string): Promise<void> {
  const lastPick = await findLastProjectEventOfAction(tx, option.projectId, 'option_selected');
  if (lastPick?.optionId === option.id) return;
  await appendEvent(tx, {
    projectId: option.projectId,
    optionId: option.id,
    actorType: 'user',
    actorUserId: userId,
    action: 'option_selected',
    summary: `Picked option ${option.label}`,
  });
}

function layerFonts(layers: readonly Layer[]): string[] {
  return layers.flatMap((l) => (l.kind === 'text' ? [l.fontFamily] : l.kind === 'group' ? layerFonts(l.children) : []));
}

/** The fonts a patch sets: on new text layers and on changed ones. */
function patchFonts(patch: DocumentPatch): string[] {
  return patch.flatMap((op) => (op.op === 'addLayer' ? layerFonts([op.layer]) : op.op === 'updateLayer' && op.changes.fontFamily !== undefined ? [op.changes.fontFamily] : []));
}

type Change =
  | { kind: 'manual'; userId: string; patch: DocumentPatch; summary: string; merged?: Merged }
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
      const merged = change.merged;
      const isMergedFile = (layerId: string, fileId: string | undefined) => merged !== undefined && merged.layerId === layerId && merged.fileId === fileId;
      if (op.op === 'updateLayer' && op.changes.editedFileId !== undefined && !isMergedFile(op.layerId, op.changes.editedFileId)) {
        throw new AppError('VALIDATION_FAILED', 'Merged pictures are made by Merge edits, not by hand');
      }
      if (op.op === 'addLayer' && op.layer.kind === 'image' && (op.layer.editedFileId !== undefined || !originals.has(op.layer.fileId))) {
        if (isMergedFile(op.layer.id, op.layer.fileId) && op.layer.editedFileId === undefined) continue;
        throw new AppError('VALIDATION_FAILED', 'Bạn chỉ thêm được ảnh gốc của dự án làm layer mới');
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
    }
  }
  // Fonts, by hand or from an agent: bundled, or in the organisation's list (docs/12 #3).
  // A font the design already uses stays allowed (a duplicate, or an upload removed since).
  await assertUsableFonts(tx, patchFonts(change.patch), layerFonts(option.document.layers));
  const after = applyOrFail(option.document, change.patch);
  const actor =
    change.kind === 'manual'
      ? ({ type: 'user', userId: change.userId } as const)
      : ({ type: 'agent', agentId: change.agentId, approvedByUserId: change.approvedByUserId } as const);
  const stamped = validDocument(stampProvenance(option.document, after, change.patch, actor, originals));
  const updatedBy = change.kind === 'manual' ? change.userId : change.approvedByUserId;
  const updated = await updateOptionDocument(tx, optionId, stamped, option.documentVersion + 1, updatedBy);
  await recordPickBeforeChange(tx, option, updatedBy);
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
 * Merges a layer's hand edits into a new picture, so the layer can take more marks.
 * - A photo keeps its original (fileId) and gets the merged picture (editedFileId), its
 *   mask and every softened, cloned, erased and cut-away part applied; its marks are cleared.
 * - A text, shape or brush layer becomes a picture layer with the same id, name, place in
 *   the stack and provenance. Its text or outline can no longer be edited.
 * No stored file changes (trust rule 1). One history row; undo brings the layer back.
 */
export async function mergeLayerEdits(input: { optionId: string; layerId: string; userId: string; baseVersion: number }): Promise<{ option: DesignOption; event: DesignEvent }> {
  const option = await requireOption(db, input.optionId);
  if (option.documentVersion !== input.baseVersion) {
    throw new AppError('DOCUMENT_VERSION_CONFLICT', 'Thiết kế đã thay đổi. Tải lại rồi áp lại thay đổi của bạn.');
  }
  const index = option.document.layers.findIndex((l) => l.id === input.layerId);
  const layer = option.document.layers[index];
  if (!layer) throw notFound('Layer');
  if (layer.isLocked) throw new AppError('VALIDATION_FAILED', 'Layer đang khoá. Bạn mở khoá rồi gộp lại.');
  if (layer.kind !== 'image' && layer.kind !== 'text' && layer.kind !== 'shape' && layer.kind !== 'paint') {
    throw new AppError('VALIDATION_FAILED', 'Chỉ gộp được layer ảnh, chữ, hình và nét vẽ.');
  }
  const load = async (fileId: string) => (await readFileBytes(db, storage, fileId)).data;
  // Drawn before the transaction, which a slow picture would otherwise hold open; the
  // version check in commitPatch still refuses it if the design changed meanwhile.
  let picture: { png: Buffer; width: number; height: number; place?: { x: number; y: number; scale: number } };
  let marks: number;
  if (layer.kind === 'image') {
    marks = (layer.cuts?.length ?? 0) + (layer.smooths?.length ?? 0) + (layer.clones?.length ?? 0);
    if (marks === 0) throw new AppError('VALIDATION_FAILED', 'Layer này chưa có nét sửa tay nào để gộp.');
    picture = await photoPicture(layer, load);
  } else {
    marks = (layer.cuts?.length ?? 0) + (layer.kind === 'paint' ? layer.strokes.length : 0);
    const drawn = await layerPicture(layer, load);
    if (!drawn) throw new AppError('VALIDATION_FAILED', 'Layer này không còn phần nào hiện ra để gộp.');
    const size = await sharp(drawn.png).metadata();
    picture = { png: drawn.png, width: size.width ?? 1, height: size.height ?? 1, place: { x: drawn.x, y: drawn.y, scale: drawn.scale } };
  }
  const result = await db.transaction(async (tx) => {
    const file = await saveFile(tx, storage, picture.png, 'image/png', input.userId, { width: picture.width, height: picture.height });
    await insertMergedPicture(tx, {
      id: uuidv7(),
      updatedBy: input.userId,
      projectId: option.projectId,
      optionId: option.id,
      layerId: layer.id,
      layerKind: layer.kind,
      fromFileId: layer.kind === 'image' ? (layer.editedFileId ?? layer.fileId) : null,
      maskFileId: layer.kind === 'image' && !layer.editedFileId ? (layer.maskFileId ?? null) : null,
      resultFileId: file.id,
      marksMerged: marks,
    });
    const merged = { layerId: layer.id, fileId: file.id };
    if (layer.kind === 'image') {
      const patch: DocumentPatch = [{ op: 'updateLayer', layerId: layer.id, changes: { editedFileId: file.id, cuts: [], smooths: [], clones: [] } }];
      return commitPatch(tx, option.id, input.baseVersion, { kind: 'manual', userId: input.userId, patch, summary: `Merged ${marks} hand edits on ${layer.name} into a new picture`, merged });
    }
    const place = picture.place ?? { x: 0, y: 0, scale: 1 };
    const image: ImageLayer = {
      id: layer.id,
      name: layer.name,
      isVisible: layer.isVisible,
      isLocked: layer.isLocked,
      opacity: layer.opacity,
      provenance: layer.provenance,
      kind: 'image',
      fileId: file.id,
      transform: { x: place.x, y: place.y, scaleX: place.scale, scaleY: place.scale, rotation: 0 },
    };
    const patch: DocumentPatch = [
      { op: 'removeLayer', layerId: layer.id },
      { op: 'addLayer', layer: image, index },
    ];
    return commitPatch(tx, option.id, input.baseVersion, { kind: 'manual', userId: input.userId, patch, summary: `Turned ${layer.name} into a picture`, merged });
  });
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
    // A design copied from an earlier project starts the option like a created one (docs/12 #4).
    if (e.action === 'options_created' || e.action === 'design_copied') {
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
    await recordPickBeforeChange(tx, option, userId);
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
  // No history row here: the pick is recorded with the first change on this option.
  await updateProjectRow(db, projectId, { selectedOptionId: optionId, updatedBy: userId });
}
