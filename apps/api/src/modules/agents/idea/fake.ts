import { z } from 'zod';
import { uuidv7, type DocumentPatch, type OptionLabel } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { buildOptionDocument, mainText, OPTION_STYLE } from '../shared/design-helpers.js';
import { findOptions } from '../../projects/projects.queries.js';
import { insertOptions } from '../../design/design.queries.js';
import { appendEvent } from '../../history/history.service.js';
import { updateProjectRow } from '../../projects/projects.queries.js';

const LABELS: OptionLabel[] = ['A', 'B', 'C'];

/**
 * Fake. Step 1 (no option): builds three options from the uploaded photos.
 * Step 2 (with an option): proposes a different background and wording as a patch.
 * Idea references are used only as written notes, never as pictures (docs/02 §7).
 */
export const ideaAgent = defineAgent({
  id: 'idea',
  needsOption: false,
  inputSchema: z.object({}).passthrough(),
  outputSchema: z.object({ optionIds: z.array(z.string()).optional() }),
  async run(_input, ctx) {
    if (!ctx.option || !ctx.document) {
      const existing = await findOptions(ctx.tx, ctx.project.id);
      if (existing.length > 0) {
        return {
          resultNote: '3 phương án đã có ở bước Design. Dùng Idea agent ở bước Design để đề xuất hướng khác',
          output: { optionIds: existing.map((o) => o.id) },
        };
      }
      if (!ctx.sourceImages.some((s) => s.layerKind === 'background')) {
        throw new AgentFailure('Cần ít nhất một ảnh Background để dựng phương án.');
      }
      const maxWords = ctx.project.brief?.maxWords ?? 3;
      const rows = await insertOptions(
        ctx.tx,
        LABELS.map((label) => ({
          id: uuidv7(),
          projectId: ctx.project.id,
          label,
          document: buildOptionDocument(label, ctx.sourceImages, maxWords),
          documentVersion: 1,
          updatedBy: 'system',
        })),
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
      const defaultOption = rows.find((r) => r.label === 'B') ?? rows[0];
      if (defaultOption) await updateProjectRow(ctx.tx, ctx.project.id, { selectedOptionId: defaultOption.id, updatedBy: 'system' });
      return {
        resultNote: '3 phương án đã sẵn sàng ở bước Design',
        output: { optionIds: rows.map((r) => r.id) },
        event: { summary: 'Proposed 3 options (A, B, C) from your photos and brief' },
      };
    }
    const doc = ctx.document;
    const text = mainText(doc);
    const background = doc.layers.find((l) => l.kind === 'image' && l.name.startsWith('Background'));
    const backgrounds = ctx.sourceImages.filter((s) => s.layerKind === 'background');
    const patch: DocumentPatch = [];
    if (background && background.kind === 'image' && backgrounds.length > 1) {
      const index = backgrounds.findIndex((b) => b.fileId === background.fileId);
      const next = backgrounds[(index + 1) % backgrounds.length];
      if (next) patch.push({ op: 'updateLayer', layerId: background.id, changes: { fileId: next.fileId } });
    }
    if (text) {
      const style = OPTION_STYLE[ctx.option.label];
      const others = Object.values(OPTION_STYLE).flatMap((s) => s.words).filter((w) => w !== text.text && !style.words.includes(w));
      const word = others[Math.floor(Math.random() * others.length)] ?? 'Watch';
      patch.push({ op: 'updateLayer', layerId: text.id, changes: { text: word, name: `Text · ${word}` } });
    }
    return {
      resultNote: 'Đã đề xuất một hướng khác để so sánh',
      output: {},
      proposal: { label: 'Idea agent · a different direction', note: 'Đề xuất nền và chữ khác để so sánh với bản đang làm.', patch: patch.length ? patch : null },
    };
  },
});
