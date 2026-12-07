import { z } from 'zod';
import { optionSlot, type DocumentPatch } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { findChannel } from '../../projects/projects.queries.js';
import { buildOptionDocument, mainText, OPTION_STYLE } from '../shared/design-helpers.js';
import { insertOptionRound, nextOptionRound, projectTemplates } from './create-options.js';
import { readReferenceId, simulatedIdea, storeIdea } from './read-reference.js';
import { insertVariants, isVariantsInput, mirrored, variantLabels, withColours, withWords, type Variant } from './variants.js';

/**
 * Fake. Step 1 (no option): builds a round of three options from the uploaded photos;
 * running it again adds another round and keeps the earlier options.
 * Step 2 (with an option): proposes a different background and wording as a patch.
 * "More like this" (`{ mode: 'variants' }` with an option): two new options, one with other
 * words and one mirrored (else in other colours).
 * Idea references are used only as written notes, never as pictures (docs/02 §7).
 */
export const ideaAgent = defineAgent({
  id: 'idea',
  needsOption: false,
  inputSchema: z.object({}).passthrough(),
  outputSchema: z.object({ optionIds: z.array(z.string()).optional() }),
  async run(input, ctx) {
    // "Read this reference": the fake writes fixed text and marks it simulated.
    const ideaReferenceId = readReferenceId(input);
    if (ideaReferenceId) return storeIdea(ctx, ideaReferenceId, simulatedIdea(), true);
    if (isVariantsInput(input)) {
      if (!ctx.option || !ctx.document) throw new AgentFailure('Chọn một phương án để làm biến thể.');
      const labels = await variantLabels(ctx);
      const doc = ctx.document;
      const current = mainText(doc)?.text ?? '';
      const words = Object.values(OPTION_STYLE).flatMap((s) => s.words).find((w) => w !== current) ?? 'Watch this';
      const fill = Object.values(OPTION_STYLE).map((s) => s.fill).find((f) => f !== mainText(doc)?.fill);
      const candidates: Array<Variant | null> = [
        ((d) => (d ? { change: 'words' as const, document: d, why: 'Chữ khác' } : null))(withWords(doc, words)),
        ((d) => (d ? { change: 'layout' as const, document: d, why: 'Đổi bên' } : null))(mirrored(doc, ctx)),
        ((d) => (d ? { change: 'colour' as const, document: d, why: 'Màu khác' } : null))(withColours(doc, fill, undefined)),
      ];
      return insertVariants(ctx, labels, candidates.filter((v): v is Variant => v !== null));
    }
    if (!ctx.option || !ctx.document) {
      if (!ctx.sourceImages.some((s) => s.layerKind === 'background')) {
        throw new AgentFailure('Cần ít nhất một ảnh Background để dựng phương án.');
      }
      const identity = (await findChannel(ctx.tx, ctx.project.channelId))?.identity ?? null;
      const maxWords = ctx.project.brief?.maxWords ?? identity?.maxWords ?? 3;
      const round = await nextOptionRound(ctx);
      // The user's template for all three; else the topic's templates in turn; else the default layout.
      const templates = await projectTemplates(ctx);
      const used = round.labels.map((_, i) => templates.chosen ?? templates.all[i % Math.max(1, templates.all.length)] ?? null);
      const documents = round.labels.map((label, i) => buildOptionDocument(label, ctx.sourceImages, maxWords, identity, used[i]));
      return insertOptionRound(ctx, round, documents, 1, '', used.map((t) => t?.name ?? null));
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
      const style = OPTION_STYLE[optionSlot(ctx.option.label)];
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
