import { applyPatch, CANVAS_WIDTH, OPTION_LABELS, uuidv7, type AgentId, type DesignDocument, type DocumentPatch, type Layer, type OptionLabel } from '@thumbdesk/shared';
import { AgentFailure, type AgentContext, type AgentOutcome } from '../agent-types.js';
import { estimateTextWidth, imageSize, mainText } from '../shared/design-helpers.js';
import { insertOptions } from '../../design/design.queries.js';
import { appendEvent } from '../../history/history.service.js';
import { findOptions } from '../../projects/projects.queries.js';

/**
 * "More like this" (docs/12 #10): the idea agent makes two variants of the open option, each
 * changing one different thing, and adds them as new options. The option the user works on
 * stays selected and unchanged.
 */

export const VARIANT_COUNT = 2;
export const VARIANT_CHANGES = ['words', 'layout', 'colour'] as const;
export type VariantChange = (typeof VARIANT_CHANGES)[number];

export type Variant = { change: VariantChange; document: DesignDocument; why: string };

const CHANGE_NOTES: Record<VariantChange, string> = { words: 'different words', layout: 'the layout mirrored', colour: 'different colours' };

/** True when the input asks for variants of the open option. */
export function isVariantsInput(input: Record<string, unknown>): boolean {
  return input.mode === 'variants';
}

/**
 * The labels the variants get: the next free ones after the project's options. Fails when
 * the project already has the most options; makes one variant when only one label is left.
 */
export async function variantLabels(ctx: AgentContext): Promise<OptionLabel[]> {
  const rows = await findOptions(ctx.tx, ctx.project.id);
  const start = rows.reduce((max, o) => Math.max(max, OPTION_LABELS.indexOf(o.label) + 1), 0);
  const labels = OPTION_LABELS.slice(start, start + VARIANT_COUNT);
  if (labels.length === 0) {
    throw new AgentFailure(`Dự án đã có ${rows.length} phương án, là mức tối đa nên không thêm biến thể được. Bạn sửa tiếp một phương án đang có, hoặc tạo dự án mới.`);
  }
  return labels;
}

/** Notes that the agent changed these layers, keeping who made them (trust rule 3). */
function markEdited(doc: DesignDocument, patch: DocumentPatch, agentId: AgentId): DesignDocument {
  const touched = new Set(patch.flatMap((op) => (op.op === 'updateLayer' ? [op.layerId] : [])));
  const after = applyPatch(doc, patch);
  const mark = (l: Layer): Layer => {
    if (!touched.has(l.id)) return l;
    const editedBy = l.provenance.editedBy ?? [];
    return { ...l, provenance: { ...l.provenance, editedBy: editedBy.includes(agentId) ? editedBy : [...editedBy, agentId] } };
  };
  return { ...after, layers: after.layers.map(mark) };
}

/** The open option with its main text changed (and renamed after it). */
export function withWords(doc: DesignDocument, words: string): DesignDocument | null {
  const text = mainText(doc);
  if (!text || !words.trim() || words === text.text) return null;
  return markEdited(doc, [{ op: 'updateLayer', layerId: text.id, changes: { text: words, name: `Text · ${words.replace(/\n/g, ' ')}`.slice(0, 120), styles: [] } }], 'idea');
}

/** The open option with its main text in other colours. */
export function withColours(doc: DesignDocument, fill: string | undefined, strokeColor: string | undefined): DesignDocument | null {
  const text = mainText(doc);
  if (!text) return null;
  const changes = { ...(fill && fill !== text.fill ? { fill } : {}), ...(strokeColor && strokeColor !== text.strokeColor ? { strokeColor, strokeWidth: text.strokeWidth || 8 } : {}) };
  if (Object.keys(changes).length === 0) return null;
  return markEdited(doc, [{ op: 'updateLayer', layerId: text.id, changes: { ...changes, fillGradient: null } }], 'idea');
}

/**
 * The open option mirrored left to right: every unlocked photo and text swaps sides (the
 * background stays, it is locked), as the layout agent's mirror does.
 */
export function mirrored(doc: DesignDocument, ctx: Pick<AgentContext, 'sourceImages' | 'pictureSizes'>): DesignDocument | null {
  const patch: DocumentPatch = [];
  for (const layer of doc.layers) {
    if (layer.isLocked || (layer.kind !== 'image' && layer.kind !== 'text') || layer.transform.rotation !== 0) continue;
    const width = layer.kind === 'text' ? estimateTextWidth(layer) : imageSize(layer, ctx.sourceImages, ctx.pictureSizes).width * layer.transform.scaleX;
    // A mirrored photo (negative scale) is anchored at its right edge.
    const left = width < 0 ? layer.transform.x + width : layer.transform.x;
    const x = Math.round(CANVAS_WIDTH - left - Math.abs(width) - (width < 0 ? width : 0));
    if (x !== Math.round(layer.transform.x)) patch.push({ op: 'updateLayer', layerId: layer.id, changes: { transform: { ...layer.transform, x } } });
  }
  return patch.length > 0 ? markEdited(doc, patch, 'idea') : null;
}

/**
 * Stores the variants as new options with the next labels, one history row each, and leaves
 * the selected option as it is.
 */
export async function insertVariants(ctx: AgentContext, labels: OptionLabel[], variants: Variant[]): Promise<AgentOutcome<{ optionIds?: string[] }>> {
  const source = ctx.option;
  if (!source) throw new AgentFailure('Chọn một phương án để làm biến thể.');
  const made = variants.slice(0, labels.length);
  if (made.length === 0) throw new AgentFailure('Idea agent không làm được biến thể nào khác phương án này. Bạn thử lại hoặc sửa tay.');
  const rows = await insertOptions(
    ctx.tx,
    made.map((v, i) => ({ id: uuidv7(), projectId: ctx.project.id, label: labels[i] as OptionLabel, document: v.document, documentVersion: 1, updatedBy: 'system' })),
  );
  for (const [i, row] of rows.entries()) {
    const variant = made[i] as Variant;
    await appendEvent(ctx.tx, {
      projectId: ctx.project.id,
      optionId: row.id,
      actorType: 'agent',
      agentId: 'idea',
      action: 'options_created',
      summary: `Proposed option ${row.label}, a variant of option ${source.label} with ${CHANGE_NOTES[variant.change]}: "${mainText(row.document)?.text ?? ''}"`,
      documentAfter: row.document,
      documentVersion: row.documentVersion,
    });
  }
  const list = rows.map((r) => r.label).join(', ');
  const isShort = rows.length < VARIANT_COUNT;
  return {
    resultNote: `${rows.length} biến thể của phương án ${source.label} (${list}) đã có ở dải phương án.${isShort ? ' Dự án đã đủ số phương án tối đa nên chỉ thêm được chừng này.' : ''}`,
    output: { optionIds: rows.map((r) => r.id) },
    event: { summary: `Made ${rows.length} variants of option ${source.label} (${list}): ${made.map((v) => CHANGE_NOTES[v.change]).join(', ')}`, optionId: source.id },
  };
}
