import { uuidv7, type DesignDocument, type OptionLabel } from '@thumbdesk/shared';
import type { AgentContext, AgentOutcome } from '../agent-types.js';
import { mainText } from '../shared/design-helpers.js';
import { insertOptions } from '../../design/design.queries.js';
import { appendEvent } from '../../history/history.service.js';
import { findOptions, updateProjectRow } from '../../projects/projects.queries.js';

export const OPTION_LABELS: OptionLabel[] = ['A', 'B', 'C'];

/** Step 1 runs once per project; later runs point the user to the Design screen. */
export async function existingOptionsOutcome(ctx: AgentContext): Promise<AgentOutcome<{ optionIds?: string[] }> | null> {
  const existing = await findOptions(ctx.tx, ctx.project.id);
  if (existing.length === 0) return null;
  return {
    resultNote: '3 phương án đã có ở bước Design. Dùng Idea agent ở bước Design để đề xuất hướng khác',
    output: { optionIds: existing.map((o) => o.id) },
  };
}

/** Stores the three options, one history row each, and selects `selected`. */
export async function insertThreeOptions(
  ctx: AgentContext,
  documents: Record<OptionLabel, DesignDocument>,
  selected: OptionLabel,
  summary: string,
): Promise<AgentOutcome<{ optionIds?: string[] }>> {
  const rows = await insertOptions(
    ctx.tx,
    OPTION_LABELS.map((label) => ({ id: uuidv7(), projectId: ctx.project.id, label, document: documents[label], documentVersion: 1, updatedBy: 'system' })),
  );
  for (const row of rows) {
    await appendEvent(ctx.tx, {
      projectId: ctx.project.id,
      optionId: row.id,
      actorType: 'agent',
      agentId: 'idea',
      action: 'options_created',
      summary: `Proposed option ${row.label}: "${mainText(row.document)?.text ?? ''}"`,
      documentAfter: row.document,
      documentVersion: row.documentVersion,
    });
  }
  const defaultOption = rows.find((r) => r.label === selected) ?? rows[0];
  if (defaultOption) await updateProjectRow(ctx.tx, ctx.project.id, { selectedOptionId: defaultOption.id, updatedBy: 'system' });
  return {
    resultNote: '3 phương án đã sẵn sàng ở bước Design',
    output: { optionIds: rows.map((r) => r.id) },
    event: { summary },
  };
}
