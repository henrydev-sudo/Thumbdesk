import {
  buildRubric,
  ACCEPTED_IMAGE_TYPES,
  defaultStandardCriteria,
  MAX_REFERENCES_PER_STANDARD,
  MAX_TEMPLATES_PER_STANDARD,
  TEMPLATE_STARTERS,
  uuidv7,
  type RubricCriterion,
  type Standard,
  type StandardCriterion,
  type StandardReference,
  type StandardSummary,
  type StandardTemplate,
} from '@thumbdesk/shared';
import type { z } from 'zod';
import type {
  addStandardReferenceRequestSchema,
  addStandardTemplateRequestSchema,
  updateStandardTemplateRequestSchema,
  createStandardRequestSchema,
  updateStandardReferenceRequestSchema,
  updateStandardRequestSchema,
} from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { findOption } from '../design/design.queries.js';
import { findFile } from '../files/files.queries.js';
import { findSourceImagesWithFiles } from '../projects/projects.queries.js';
import { assertUsableFonts } from '../org-fonts/org-fonts.service.js';
import { layoutFromDocument } from './template-layout.js';
import {
  countReferences,
  countTemplates,
  findReferenceFileIds,
  findLatestVersion,
  findReference,
  findReferences,
  findStandard,
  findStandards,
  findTemplate,
  findTemplates,
  findVersion,
  insertReference,
  insertStandard,
  insertTemplate,
  insertVersion,
  updateReferenceRow,
  updateStandardRow,
  updateTemplateRow,
  type StandardReferenceRow,
  type StandardRow,
  type StandardTemplateRow,
  type StandardVersionRow,
} from './standards.queries.js';

export function toReferenceDto(row: StandardReferenceRow): StandardReference {
  return {
    id: row.id,
    standardId: row.standardId,
    fileId: row.fileId,
    label: row.label,
    channelTitle: row.channelTitle,
    viewCount: row.viewCount,
    ctrBp: row.ctrBp,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Templates as the API returns them, each with the picture of the thumbnail it was read from. */
export async function toTemplateDtos(dbx: DbOrTx, rows: StandardTemplateRow[]): Promise<StandardTemplate[]> {
  const files = await findReferenceFileIds(dbx, [...new Set(rows.flatMap((r) => (r.sourceReferenceId ? [r.sourceReferenceId] : [])))]);
  return rows.map((row) => ({
    id: row.id,
    standardId: row.standardId,
    name: row.name,
    note: row.note,
    layout: row.layout,
    guide: row.guide,
    origin: row.origin,
    status: row.status,
    sourceReferenceId: row.sourceReferenceId,
    sourceFileId: (row.sourceReferenceId && files.get(row.sourceReferenceId)) || null,
    createdAt: row.createdAt.toISOString(),
  }));
}

async function toTemplateDto(dbx: DbOrTx, row: StandardTemplateRow): Promise<StandardTemplate> {
  const [dto] = await toTemplateDtos(dbx, [row]);
  if (!dto) throw notFound('Template');
  return dto;
}

function toStandardDto(row: StandardRow, version: StandardVersionRow, references: StandardReferenceRow[], templates: StandardTemplate[]): Standard {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    versionId: version.id,
    version: version.version,
    versionOrigin: version.analysisId ? 'agent' : 'user',
    criteria: buildRubric(version.criteria),
    references: references.map(toReferenceDto),
    templates,
    isDeleted: row.deletedAt !== null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function requireLatestVersion(dbx: DbOrTx, standardId: string): Promise<StandardVersionRow> {
  const version = await findLatestVersion(dbx, standardId);
  if (!version) throw notFound('Standard version');
  return version;
}

/** The standard at its latest version with its pictures; null when the id names none. Removed ones included. */
export async function loadStandard(dbx: DbOrTx, standardId: string): Promise<Standard | null> {
  const row = await findStandard(dbx, standardId);
  if (!row) return null;
  const [version, references, templates] = await Promise.all([requireLatestVersion(dbx, standardId), findReferences(dbx, standardId), findTemplates(dbx, standardId)]);
  return toStandardDto(row, version, references, await toTemplateDtos(dbx, templates));
}

export async function requireActiveStandard(dbx: DbOrTx, standardId: string): Promise<StandardRow> {
  const row = await findStandard(dbx, standardId);
  if (!row || row.deletedAt) throw notFound('Standard');
  return row;
}

export async function getStandard(standardId: string): Promise<Standard> {
  const standard = await loadStandard(db, standardId);
  if (!standard) throw notFound('Standard');
  return standard;
}

export async function listStandards(): Promise<StandardSummary[]> {
  const rows = await findStandards(db);
  return Promise.all(
    rows.map(async (row) => {
      const [version, referenceCount, templateCount] = await Promise.all([requireLatestVersion(db, row.id), countReferences(db, row.id), countTemplates(db, row.id)]);
      return { id: row.id, name: row.name, version: version.version, referenceCount, templateCount, updatedAt: row.updatedAt.toISOString() };
    }),
  );
}

/** Starts at version 1 with rubric v1's points and the default wording; the user adjusts both per topic. */
export async function createStandard(userId: string, input: z.infer<typeof createStandardRequestSchema>): Promise<Standard> {
  const id = await db.transaction(async (tx) => {
    const row = await insertStandard(tx, { id: uuidv7(), name: input.name, description: input.description, updatedBy: userId });
    await insertVersion(tx, {
      id: uuidv7(),
      standardId: row.id,
      version: 1,
      criteria: defaultStandardCriteria(),
      updatedBy: userId,
    });
    return row.id;
  });
  return getStandard(id);
}

export async function updateStandard(standardId: string, userId: string, changes: z.infer<typeof updateStandardRequestSchema>): Promise<Standard> {
  await requireActiveStandard(db, standardId);
  await updateStandardRow(db, standardId, { ...changes, updatedBy: userId });
  return getStandard(standardId);
}

/** Removes the standard from the list. Projects that chose it keep reading it, and its versions stay. */
export async function removeStandard(standardId: string, userId: string): Promise<void> {
  await requireActiveStandard(db, standardId);
  await updateStandardRow(db, standardId, { deletedAt: new Date(), updatedBy: userId });
}

/** The same list in the same order, read the way it is scored (names and fix agents filled in). */
export function sameCriteria(a: StandardCriterion[], b: StandardCriterion[]): boolean {
  const left = buildRubric(a);
  const right = buildRubric(b);
  return (
    left.length === right.length &&
    left.every((c, i) => {
      const d = right[i];
      return d && d.id === c.id && d.label === c.label && d.max === c.max && d.guidance === c.guidance && d.high === c.high && d.low === c.low && d.fixAgent === c.fixAgent;
    })
  );
}

/**
 * Saving the criteria adds a version; earlier versions never change, so every score keeps
 * pointing at what it was scored on. Scores on the old version show as out of date.
 */
export async function saveCriteria(standardId: string, userId: string, criteria: StandardCriterion[]): Promise<Standard> {
  await requireActiveStandard(db, standardId);
  await db.transaction(async (tx) => {
    const latest = await requireLatestVersion(tx, standardId);
    if (sameCriteria(latest.criteria, criteria)) return;
    // Stored complete: every criterion carries its name and fix agent, so the version reads the same forever.
    await insertVersion(tx, { id: uuidv7(), standardId, version: latest.version + 1, criteria: buildRubric(criteria), updatedBy: userId });
    await updateStandardRow(tx, standardId, { updatedBy: userId });
  });
  return getStandard(standardId);
}

export async function addReference(standardId: string, userId: string, input: z.infer<typeof addStandardReferenceRequestSchema>): Promise<StandardReference> {
  await requireActiveStandard(db, standardId);
  const file = await findFile(db, input.fileId);
  if (!file) throw notFound('File');
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.mimeType)) throw new AppError('UNSUPPORTED_FILE', 'Ảnh tham chiếu phải là JPG, PNG hoặc WebP.');
  const row = await db.transaction(async (tx) => {
    if ((await countReferences(tx, standardId)) >= MAX_REFERENCES_PER_STANDARD) {
      throw new AppError('ZONE_FULL', `Chủ đề này đã đủ ${MAX_REFERENCES_PER_STANDARD} ảnh tham chiếu.`);
    }
    const inserted = await insertReference(tx, { id: uuidv7(), standardId, ...input, updatedBy: userId });
    await updateStandardRow(tx, standardId, { updatedBy: userId });
    return inserted;
  });
  return toReferenceDto(row);
}

export async function updateReference(referenceId: string, userId: string, changes: z.infer<typeof updateStandardReferenceRequestSchema>): Promise<StandardReference> {
  const existing = await findReference(db, referenceId);
  if (!existing) throw notFound('Reference');
  await requireActiveStandard(db, existing.standardId);
  const row = await updateReferenceRow(db, referenceId, { ...changes, updatedBy: userId });
  if (!row) throw notFound('Reference');
  return toReferenceDto(row);
}

/** Takes the picture off the standard; the stored file stays. */
export async function removeReference(referenceId: string, userId: string): Promise<void> {
  const existing = await findReference(db, referenceId);
  if (!existing) throw notFound('Reference');
  await updateReferenceRow(db, referenceId, { deletedAt: new Date(), updatedBy: userId });
}

/**
 * Adds a design template to the topic: from a built-in starter layout, or from the layout of
 * a design option (positions and text style only; no photo and no wording is copied).
 */
export async function addTemplate(standardId: string, userId: string, input: z.infer<typeof addStandardTemplateRequestSchema>): Promise<StandardTemplate> {
  await requireActiveStandard(db, standardId);
  let values: { name: string; note: string; layout: StandardTemplateRow['layout'] };
  if (input.from === 'starter') {
    values = TEMPLATE_STARTERS[input.starter];
  } else {
    const option = await findOption(db, input.optionId);
    if (!option) throw notFound('Design option');
    const photos = (await findSourceImagesWithFiles(db, option.projectId)).map(({ image, file }) => ({ fileId: image.fileId, layerKind: image.layerKind, width: file.width ?? 0, height: file.height ?? 0 }));
    values = { name: input.name, note: '', layout: layoutFromDocument(option.document, photos) };
  }
  const row = await db.transaction(async (tx) => {
    if ((await countTemplates(tx, standardId)) >= MAX_TEMPLATES_PER_STANDARD) {
      throw new AppError('ZONE_FULL', `Chủ đề này đã đủ ${MAX_TEMPLATES_PER_STANDARD} mẫu thiết kế. Bạn xoá bớt mẫu không dùng.`);
    }
    const inserted = await insertTemplate(tx, { id: uuidv7(), standardId, ...values, updatedBy: userId });
    await updateStandardRow(tx, standardId, { updatedBy: userId });
    return inserted;
  });
  return toTemplateDto(db, row);
}

export async function updateTemplate(templateId: string, userId: string, changes: z.infer<typeof updateStandardTemplateRequestSchema>): Promise<StandardTemplate> {
  const existing = await findTemplate(db, templateId);
  if (!existing) throw notFound('Template');
  await requireActiveStandard(db, existing.standardId);
  // The template's font: a bundled font or one in the organisation's list (docs/12 #3).
  const font = changes.layout?.textStyle?.fontFamily;
  if (font) await assertUsableFonts(db, [font], existing.layout.textStyle ? [existing.layout.textStyle.fontFamily] : []);
  const row = await updateTemplateRow(db, templateId, { ...changes, updatedBy: userId });
  if (!row) throw notFound('Template');
  return toTemplateDto(db, row);
}

/** Takes the template off the topic. Designs already built on it are not changed; projects that chose it go back to the idea agent's pick. */
export async function removeTemplate(templateId: string, userId: string): Promise<void> {
  const existing = await findTemplate(db, templateId);
  if (!existing) throw notFound('Template');
  await updateTemplateRow(db, templateId, { deletedAt: new Date(), updatedBy: userId });
}

export type ProjectRubric = {
  /** Null when the project has no topic standard: the built-in rubric v1. */
  standardVersionId: string | null;
  standardName: string | null;
  version: number | null;
  criteria: RubricCriterion[];
};

/** What a project's designs and references are scored on right now. */
export async function resolveProjectRubric(dbx: DbOrTx, standardId: string | null): Promise<ProjectRubric> {
  if (!standardId) return { standardVersionId: null, standardName: null, version: null, criteria: buildRubric(null) };
  const [row, version] = await Promise.all([findStandard(dbx, standardId), findLatestVersion(dbx, standardId)]);
  if (!row || !version) return { standardVersionId: null, standardName: null, version: null, criteria: buildRubric(null) };
  return { standardVersionId: version.id, standardName: row.name, version: version.version, criteria: buildRubric(version.criteria) };
}

/** What an evaluation was scored on, by its stored standard version: for records. */
export async function describeScoredOn(dbx: DbOrTx, standardVersionId: string | null): Promise<string> {
  const version = standardVersionId ? await findVersion(dbx, standardVersionId) : undefined;
  const standard = version ? await findStandard(dbx, version.standardId) : undefined;
  return version && standard ? rubricName({ standardVersionId: version.id, standardName: standard.name, version: version.version, criteria: [] }) : 'rubric v1';
}

/** "standard "Car restoration" v2", or "rubric v1" without a standard; for history rows and records. */
export function rubricName(rubric: ProjectRubric): string {
  return rubric.standardName ? `standard "${rubric.standardName}" v${rubric.version ?? 1}` : 'rubric v1';
}
