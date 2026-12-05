import { OPTION_LABELS, OPTIONS_PER_ROUND, uuidv7, type DesignDocument, type OptionLabel } from '@thumbdesk/shared';
import { AgentFailure, type AgentContext, type AgentOutcome } from '../agent-types.js';
import { mainText } from '../shared/design-helpers.js';
import { insertOptions } from '../../design/design.queries.js';
import { appendEvent } from '../../history/history.service.js';
import { findOptions, updateProjectRow } from '../../projects/projects.queries.js';
import { findTemplates, type StandardTemplateRow } from '../../standards/standards.queries.js';

/** What a new round of options is added to: the options the project already has. */
export type OptionRound = {
  /** Labels of the options made so far, in order. */
  existing: OptionLabel[];
  /** The main text of each existing option, so a new round can avoid repeating it. */
  existingTexts: string[];
  /** Labels the new options get: the next OPTIONS_PER_ROUND in OPTION_LABELS. */
  labels: OptionLabel[];
};

/**
 * Step 1 can run again: every run adds a round of options with the next labels (D, E, F
 * after A, B, C). Options made earlier, and their history, are never changed or removed.
 */
export async function nextOptionRound(ctx: AgentContext): Promise<OptionRound> {
  const rows = await findOptions(ctx.tx, ctx.project.id);
  const existing = rows.map((o) => o.label);
  const start = existing.reduce((max, label) => Math.max(max, OPTION_LABELS.indexOf(label) + 1), 0);
  const labels = OPTION_LABELS.slice(start, start + OPTIONS_PER_ROUND);
  if (labels.length < OPTIONS_PER_ROUND) {
    throw new AgentFailure(`Dự án đã có ${existing.length} phương án, là mức tối đa. Bạn mở bước Design để sửa một phương án đang có, hoặc tạo dự án mới.`);
  }
  return { existing, existingTexts: rows.map((o) => mainText(o.document)?.text ?? ''), labels };
}

const list = (labels: readonly string[]) => labels.join(', ');

/**
 * Stores one round of options, one history row each, and selects `documents[selectedIndex]`.
 * `documents` are in label order. Runs in the agent's transaction; the unique index on
 * (project, label) stops two runs from storing the same round twice.
 */
export async function insertOptionRound(
  ctx: AgentContext,
  round: OptionRound,
  documents: DesignDocument[],
  selectedIndex: number,
  recommendedNote = '',
  /** The design template each document was built on, in the same order; null for the default layout. */
  templateNames: Array<string | null> = [],
): Promise<AgentOutcome<{ optionIds?: string[] }>> {
  const rows = await insertOptions(
    ctx.tx,
    round.labels.map((label, i) => {
      const document = documents[i];
      if (!document) throw new AgentFailure('Idea agent không trả đủ phương án. Chạy lại.');
      return { id: uuidv7(), projectId: ctx.project.id, label, document, documentVersion: 1, updatedBy: 'system' };
    }),
  );
  for (const row of rows) {
    const templateName = templateNames[round.labels.indexOf(row.label)] ?? null;
    await appendEvent(ctx.tx, {
      projectId: ctx.project.id,
      optionId: row.id,
      actorType: 'agent',
      agentId: 'idea',
      action: 'options_created',
      summary: `Proposed option ${row.label}: "${mainText(row.document)?.text ?? ''}"${templateName ? `, on design template "${templateName}"` : ''}`,
      documentAfter: row.document,
      documentVersion: row.documentVersion,
    });
  }
  const defaultOption = rows.find((r) => r.label === round.labels[selectedIndex]) ?? rows[0];
  if (defaultOption) await updateProjectRow(ctx.tx, ctx.project.id, { selectedOptionId: defaultOption.id, updatedBy: 'system' });
  const isFirstRound = round.existing.length === 0;
  const count = round.labels.length;
  return {
    resultNote: isFirstRound
      ? `${count} phương án đã sẵn sàng ở bước Design`
      : `${count} phương án mới (${list(round.labels)}) đã sẵn sàng ở bước Design. Các phương án trước vẫn được giữ`,
    output: { optionIds: rows.map((r) => r.id) },
    event: {
      summary: isFirstRound
        ? `Proposed ${count} options (${list(round.labels)}) from your photos and brief${recommendedNote}`
        : `Proposed ${count} more options (${list(round.labels)}) from your photos and brief${recommendedNote}; earlier options ${list(round.existing)} are kept`,
    },
  };
}

/** The topic's design templates the project can use, and the one the user chose (null: the agent picks). */
export async function projectTemplates(ctx: AgentContext): Promise<{ all: StandardTemplateRow[]; chosen: StandardTemplateRow | null }> {
  const all = ctx.project.standardId ? await findTemplates(ctx.tx, ctx.project.standardId) : [];
  return { all, chosen: all.find((t) => t.id === ctx.project.templateId) ?? null };
}
