import {
  DEFAULT_PROJECT_NAME,
  LAYER_KIND_LABELS as ZONE_LABEL,
  splitOriginals,
  uuidv7,
  type DesignDocument,
  type DesignEvent,
  type DesignOption,
  type DocumentPatch,
  type Layer,
  type LayerGroup,
  type PasteLayersRequest,
  type Project,
  type Provenance,
  type SourceImage,
} from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { findProjectSourceImageByFile } from '../channel-assets/channel-assets.queries.js';
import { insertOptions, findOptionForUpdate, updateOptionDocument } from '../design/design.queries.js';
import { applyOrFail, recordPickBeforeChange, requireOption, validDocument } from '../design/design.service.js';
import { appendEvent, toEventDto } from '../history/history.service.js';
import { findOptionLabels, findOptions, insertProject, updateProjectRow, type ProjectRow } from '../projects/projects.queries.js';
import { copySourceOf, listSourceImages, requireProject, toOptionDto, toProjectDto } from '../projects/projects.service.js';
import { insertSourceImage } from '../resources/resources.queries.js';
import { loadStandard } from '../standards/standards.service.js';
import { findOptionDocumentAtVersion } from './copies.queries.js';

/** The same layers with every photo's provenance pointing at the target project's record of that photo. */
function withSourceImages(layers: readonly Layer[], sourceIdMap: ReadonlyMap<string, string>): Layer[] {
  return layers.map((layer): Layer => {
    const mapped = layer.provenance.sourceImageId ? sourceIdMap.get(layer.provenance.sourceImageId) : undefined;
    const provenance: Provenance = mapped ? { ...layer.provenance, sourceImageId: mapped } : layer.provenance;
    return layer.kind === 'group' ? { ...layer, provenance, children: withSourceImages(layer.children, sourceIdMap) } : ({ ...layer, provenance } as Layer);
  });
}

type PlannedOriginal = { photo: SourceImage; targetId: string; isNew: boolean };

/**
 * The originals the layers show, each with the id it has (or will have) in the target project.
 * A photo the target already has is reused; the others get a new record pointing at the SAME
 * stored file (same file id, same sha256; no upload, no new bytes).
 */
async function planOriginals(tx: DbOrTx, targetProjectId: string, layers: readonly Layer[], sources: readonly SourceImage[]): Promise<PlannedOriginal[]> {
  const used = splitOriginals({ width: 1280, height: 720, layers: [...layers] }, sources).used;
  const plan: PlannedOriginal[] = [];
  // The same picture uploaded twice is one stored file: the target gets one record for it.
  const byFile = new Map<string, string>();
  for (const photo of used) {
    const planned = byFile.get(photo.fileId);
    if (planned) {
      plan.push({ photo, targetId: planned, isNew: false });
      continue;
    }
    const existing = await findProjectSourceImageByFile(tx, targetProjectId, photo.fileId);
    const entry = existing ? { photo, targetId: existing.id, isNew: false } : { photo, targetId: uuidv7(), isNew: true };
    byFile.set(photo.fileId, entry.targetId);
    plan.push(entry);
  }
  return plan;
}

const idMapOf = (plan: readonly PlannedOriginal[]) => new Map(plan.map((p) => [p.photo.id, p.targetId]));

/** Stores the new records of a plan, one history row each saying where the photo came from. */
async function attachPlannedOriginals(tx: DbOrTx, input: { targetProjectId: string; from: ProjectRow; plan: readonly PlannedOriginal[]; userId: string }): Promise<void> {
  for (const { photo, targetId, isNew } of input.plan) {
    if (!isNew) continue;
    await insertSourceImage(tx, {
      id: targetId,
      projectId: input.targetProjectId,
      fileId: photo.fileId,
      layerKind: photo.layerKind,
      originalFileName: photo.originalFileName,
      cutoutFileId: photo.cutoutFileId,
      maskFileId: photo.maskFileId,
      cutoutMethod: photo.cutoutMethod,
      // The earliest origin is kept: a frame or an asset stays one through every copy.
      originNote: ((photo.originNote ? `${photo.originNote}; ` : '') + `from project "${input.from.fileName}"`).slice(0, 200),
      copiedFromProjectId: input.from.id,
      channelAssetId: photo.channelAssetId,
      updatedBy: input.userId,
    });
    await appendEvent(tx, {
      projectId: input.targetProjectId,
      actorType: 'user',
      actorUserId: input.userId,
      action: 'source_image_added',
      summary: `Added photo ${photo.originalFileName} (${ZONE_LABEL[photo.layerKind]}) from project "${input.from.fileName}", the same stored original (uploaded ${photo.uploadedAt.slice(0, 16).replace('T', ' ')} UTC, no new upload) · sha256 ${photo.sha256.slice(0, 12)}`.slice(0, 400),
    });
  }
}

/**
 * Starts a new thumbnail from an earlier project's design (docs/12 #4): a new project on the
 * same channel and topic whose option A is a copy of the approved design (or, with none
 * approved, of the option being worked on). Every layer keeps its provenance exactly: an
 * agent's layer stays the agent's, with who approved it. The photos come along as the same
 * stored originals. The new project's history starts with "Copied from …". One project at a
 * time; the user still scores and approves the new one.
 */
export async function copyDesignToNewProject(sourceProjectId: string, userId: string): Promise<Project> {
  const from = await requireProject(db, sourceProjectId);
  const options = await findOptions(db, from.id);
  const labels = new Map((await findOptionLabels(db, options.map((o) => o.id))).map((o) => [o.id, o.label]));
  const copySource = copySourceOf(from, labels);
  const option = copySource ? options.find((o) => o.id === copySource.optionId) : undefined;
  if (!copySource || !option) throw new AppError('VALIDATION_FAILED', 'Dự án này chưa có thiết kế nào để chép. Bạn tạo phương án ở Resources trước.');
  // The approved version is what was scored; later edits of that option are not part of it.
  const approvedVersion = copySource.isApproved ? from.approvedDocumentVersion : null;
  const document: DesignDocument =
    approvedVersion !== null && approvedVersion !== option.documentVersion ? ((await findOptionDocumentAtVersion(db, option.id, approvedVersion)) ?? option.document) : option.document;
  const sources = await listSourceImages(db, from.id);
  const standard = from.standardId ? await loadStandard(db, from.standardId) : null;
  const keepsStandard = standard !== null && !standard.isDeleted;
  const row = await db.transaction(async (tx) => {
    const project = await insertProject(tx, {
      id: uuidv7(),
      channelId: from.channelId,
      standardId: keepsStandard ? standard.id : null,
      templateId: keepsStandard ? from.templateId : null,
      fileName: DEFAULT_PROJECT_NAME,
      copiedFromProjectId: from.id,
      copiedFromOptionId: option.id,
      createdBy: userId,
      updatedBy: userId,
    });
    const plan = await planOriginals(tx, project.id, document.layers, sources);
    // Only the photo records point at the new project's copies of them; who made each layer stays.
    const copied = validDocument({ ...document, layers: withSourceImages(document.layers, idMapOf(plan)) });
    const [created] = await insertOptions(tx, [{ id: uuidv7(), projectId: project.id, label: 'A', document: copied, documentVersion: 1, updatedBy: userId }]);
    if (!created) throw new Error('Option insert failed');
    const which = copySource.isApproved ? `option ${option.label}, approved` : `option ${option.label}, the option being worked on; it was not approved`;
    await appendEvent(tx, {
      projectId: project.id,
      optionId: created.id,
      actorType: 'user',
      actorUserId: userId,
      action: 'design_copied',
      summary: `Copied from "${from.fileName}" (${which}): ${copied.layers.length} layers, each keeping who made it`.slice(0, 400),
      documentAfter: copied,
      documentVersion: 1,
    });
    await attachPlannedOriginals(tx, { targetProjectId: project.id, from, plan, userId });
    if (keepsStandard) {
      await appendEvent(tx, {
        projectId: project.id,
        actorType: 'user',
        actorUserId: userId,
        action: 'standard_chosen',
        summary: `Started on topic standard "${standard.name}" (v${standard.version}), the one "${from.fileName}" used`,
      });
    }
    return updateProjectRow(tx, project.id, { selectedOptionId: created.id, updatedBy: userId });
  });
  return toProjectDto(row);
}

const PASTE_OFFSET = 24;

/** A layer's copy under new ids (a group's children too), with its provenance kept and the copy noted. */
function pastedCopy(layer: Layer, groupIds: ReadonlyMap<string, string>, isSameOption: boolean): Layer {
  const editedBy = layer.provenance.editedBy ?? [];
  const provenance: Provenance = { ...layer.provenance, editedBy: editedBy.includes('user') ? editedBy : [...editedBy, 'user'], copyOf: layer.id };
  const groupId = layer.groupId ? groupIds.get(layer.groupId) : undefined;
  const shifted = isSameOption && layer.kind !== 'adjustment' ? { ...layer.transform, x: layer.transform.x + PASTE_OFFSET, y: layer.transform.y + PASTE_OFFSET } : layer.transform;
  const base = { ...layer, id: uuidv7(), name: isSameOption ? `${layer.name} copy`.slice(0, 120) : layer.name, transform: shifted, provenance, groupId };
  if (base.groupId === undefined) delete base.groupId;
  return layer.kind === 'group' ? ({ ...base, kind: 'group', children: layer.children.map((c) => pastedCopy(c, new Map(), false)) } as Layer) : (base as Layer);
}

/**
 * Pastes layers copied from an option (docs/12 #6): into the same option, another option of
 * the project, or an option of another project of the same organisation. The layers are read
 * from the stored source design, never from the browser, so their provenance is the stored one:
 * an agent's layer stays the agent's. Photos from another project come along as the same
 * stored originals. One history row, "Pasted … from …"; undo removes the paste.
 */
export async function pasteLayers(targetOptionId: string, userId: string, request: PasteLayersRequest): Promise<{ option: DesignOption; event: DesignEvent }> {
  const target = await requireOption(db, targetOptionId);
  // Another organisation's option is not found, so nothing of it can be pasted.
  const source = await requireOption(db, request.fromOptionId);
  const [targetProject, sourceProject] = await Promise.all([requireProject(db, target.projectId), requireProject(db, source.projectId)]);
  const wanted = new Set(request.layerIds);
  const layers = source.document.layers.filter((l) => wanted.has(l.id));
  if (layers.length !== wanted.size) throw new AppError('VALIDATION_FAILED', 'Một số layer bạn chép không còn trong thiết kế gốc. Bạn chép lại rồi dán.');
  const isSameOption = source.id === target.id;
  const isSameProject = sourceProject.id === targetProject.id;
  const sources = isSameProject ? [] : await listSourceImages(db, sourceProject.id);
  const result = await db.transaction(async (tx) => {
    const option = await findOptionForUpdate(tx, target.id);
    if (!option) throw notFound('Design option');
    if (option.documentVersion !== request.baseVersion) {
      throw new AppError('DOCUMENT_VERSION_CONFLICT', 'Thiết kế đã thay đổi. Tải lại rồi dán lại.');
    }
    const plan = isSameProject ? [] : await planOriginals(tx, targetProject.id, layers, sources);
    await attachPlannedOriginals(tx, { targetProjectId: targetProject.id, from: sourceProject, plan, userId });
    // The copied layers' groups come along as new groups with the same names.
    const groupIds = new Map<string, string>();
    const groups: LayerGroup[] = [];
    for (const layer of layers) {
      const group = layer.groupId ? source.document.groups?.find((g) => g.id === layer.groupId) : undefined;
      if (group && !groupIds.has(group.id)) {
        const id = uuidv7();
        groupIds.set(group.id, id);
        groups.push({ id, name: group.name });
      }
    }
    const copies = withSourceImages(
      layers.map((l) => pastedCopy(l, groupIds, isSameOption)),
      idMapOf(plan),
    );
    const patch: DocumentPatch = [...groups.map((group) => ({ op: 'addGroup' as const, group })), ...copies.map((layer, index) => ({ op: 'addLayer' as const, layer, index }))];
    const after = validDocument(applyOrFail(option.document, patch));
    const updated = await updateOptionDocument(tx, option.id, after, option.documentVersion + 1, userId);
    await recordPickBeforeChange(tx, option, userId);
    const what = layers.length === 1 ? (layers[0]?.name ?? 'a layer') : `${layers.length} layers`;
    const from = isSameOption ? `within option ${source.label}` : isSameProject ? `from option ${source.label}` : `from "${sourceProject.fileName}" option ${source.label}`;
    const event = await appendEvent(tx, {
      projectId: option.projectId,
      optionId: option.id,
      actorType: 'user',
      actorUserId: userId,
      action: 'manual_edit',
      summary: `Pasted ${what} ${from}, each keeping who made it`.slice(0, 400),
      patch,
      documentAfter: after,
      documentVersion: updated.documentVersion,
    });
    return { option: updated, event };
  });
  return { option: toOptionDto(result.option), event: toEventDto(result.event) };
}
