import { z } from 'zod';
import * as z4 from 'zod/v4';
import type { DesignDocument, DocumentPatch, LayerChanges, SourceImage } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import {
  agentLabel,
  benchmarkImages,
  describeIdeaNotes,
  describeLayers,
  describeProject,
  designImages,
  SYSTEM_BASE,
  userRequest,
} from '../shared/agent-inputs.js';
import { buildDocumentFromPlan, inChannelIdentity, mainText } from '../shared/design-helpers.js';
import { findChannel } from '../../projects/projects.queries.js';
import { editableLayer, hexOrUndefined, limitWords } from '../shared/patch-guards.js';
import { insertOptionRound, nextOptionRound } from './create-options.js';
import { readIdeaWithModel, readReferenceId, requireReference, storeIdea, type ReadIdea } from './read-reference.js';

/** The model always plans one round as A, B and C; the app gives the options their real labels. */
const PLAN_SLOTS = ['A', 'B', 'C'] as const;

const planSchema = z4.object({
  label: z4.enum(PLAN_SLOTS),
  text: z4.string(),
  fill: z4.string(),
  strokeColor: z4.string(),
  textOnRight: z4.boolean(),
  backgroundId: z4.string().nullable(),
  characterId: z4.string().nullable(),
  propId: z4.string().nullable(),
  why: z4.string(),
});

const createAnswer = z4.object({ options: z4.array(planSchema), recommended: z4.enum(PLAN_SLOTS) });

const directionAnswer = z4.object({
  text: z4.string().nullable(),
  fill: z4.string().nullable(),
  backgroundId: z4.string().nullable(),
  note: z4.string(),
});

type Prepared =
  | { step: 'learn'; ideaReferenceId: string; idea: ReadIdea }
  | { step: 'create'; documents: DesignDocument[]; recommendedIndex: number; why: string }
  | { step: 'direction'; patch: DocumentPatch | null; note: string };

function describePhotos(sources: SourceImage[]): string {
  return sources.map((s) => `- id ${s.id}: ${s.layerKind}, "${s.originalFileName}", ${s.width}×${s.height}${s.maskFileId ? ', cut out' : ''}`).join('\n');
}

/**
 * Real idea agent. Step 1: a model plans three different options (words, colours, photos,
 * side) and the code lays them out. Running step 1 again adds three more options that
 * differ from the ones already made; the earlier ones are kept. Step 2: proposes a different direction for the open
 * option. Idea references reach both steps as words only (docs/02 §7). With
 * `{ mode: 'learn', ideaReferenceId }` it reads one reference thumbnail and writes its ideas
 * down as those words.
 */
export const ideaAgent = defineAgent<Record<string, unknown>, { optionIds?: string[] }, Prepared>({
  id: 'idea',
  needsOption: false,
  inputSchema: z.object({ request: z.string().optional() }).passthrough(),
  outputSchema: z.object({ optionIds: z.array(z.string()).optional() }),
  async prepare(input, ctx) {
    const ideaReferenceId = readReferenceId(input);
    if (ideaReferenceId) return { step: 'learn', ideaReferenceId, idea: await readIdeaWithModel(ctx, await requireReference(ctx, ideaReferenceId)) };
    const project = await describeProject(ctx);
    const notes = await describeIdeaNotes(ctx);
    const benchmarks = await benchmarkImages(ctx);
    const identity = (await findChannel(ctx.tx, ctx.project.channelId))?.identity ?? null;
    const maxWords = ctx.project.brief?.maxWords ?? identity?.maxWords ?? 3;
    if (!ctx.option || !ctx.document) {
      if (!ctx.sourceImages.some((s) => s.layerKind === 'background')) throw new AgentFailure('Cần ít nhất một ảnh Background để dựng phương án.');
      // Fails here, before the model is asked, when the project cannot take another round.
      const round = await nextOptionRound(ctx);
      const earlier = round.existing.length > 0 ? `\n\nOptions made earlier use these texts: ${round.existingTexts.filter(Boolean).map((t) => `"${t.replace(/\n/g, ' ')}"`).join(', ')}. The user asked for new options: make them clearly different from the earlier ones, in wording and in mood.` : '';
      const answer = await getTextProvider().generate({
        purpose: 'idea.create',
        system: `${SYSTEM_BASE}\nYou are the idea agent. You plan three clearly different thumbnail options; the app lays them out.`,
        images: benchmarks,
        prompt: `${project}\n\n${notes}\n\nThe user's photos:\n${describePhotos(ctx.sourceImages)}\n\nPlan options A, B and C. Each option: the thumbnail text (at most ${maxWords} words, in the language of the video title, making people curious together with the title without repeating it), text fill and outline colours as #RRGGBB, whether the text sits on the right (the character then stands on the right edge), and which photo ids to use for background, character and prop (null for none, ids from the list only). An option always has a background. Make the three options differ in wording and mood.${identity ? ` The channel has a saved design identity: the app sets its font, outline and letter case on every option, and the text fill must be ${identity.textFill} or ${identity.accentColor}; vary the fill between the options within those two.` : ''} "why": one sentence in Vietnamese. recommended: the option you would pick.${earlier}`,
        schema: createAnswer,
        effort: 'medium',
      });
      const documents: DesignDocument[] = [];
      for (const slot of PLAN_SLOTS) {
        const plan = answer.options.find((o) => o.label === slot);
        if (!plan) throw new AgentFailure('Idea agent không trả đủ 3 phương án. Chạy lại.');
        documents.push(
          buildDocumentFromPlan(
            inChannelIdentity({
              text: limitWords(plan.text, maxWords) || 'Watch',
              fill: hexOrUndefined(plan.fill) ?? '#FFFFFF',
              strokeColor: hexOrUndefined(plan.strokeColor) ?? '#000000',
              isFlipped: plan.textOnRight,
              backgroundId: plan.backgroundId ?? undefined,
              // Null is the model's "no character" or "no prop"; it must not fall back to the first photo.
              characterId: plan.characterId,
              propId: plan.propId,
            }, identity),
            ctx.sourceImages,
          ),
        );
      }
      const why = answer.options.find((o) => o.label === answer.recommended)?.why ?? '';
      return { step: 'create', documents, recommendedIndex: PLAN_SLOTS.indexOf(answer.recommended), why };
    }
    const doc = ctx.document;
    const { images } = await designImages(doc, ctx);
    const answer = await getTextProvider().generate({
      purpose: 'idea.direction',
      system: `${SYSTEM_BASE}\nYou are the idea agent. You propose one different direction for the open option, to compare with.`,
      images: [...images, ...benchmarks],
      prompt: `${project}\n\n${notes}\n\nLayers:\n${describeLayers(doc, ctx)}\n\nBackground photos:\n${describePhotos(ctx.sourceImages.filter((s) => s.layerKind === 'background'))}\n\nPropose a clearly different direction: new text for the main text layer (at most ${maxWords} words) or null, a new text fill colour #RRGGBB or null, and a different background photo id or null. note: one sentence in Vietnamese.${userRequest(input)}`,
      schema: directionAnswer,
      effort: 'medium',
    });
    const patch: DocumentPatch = [];
    const text = mainText(doc);
    const textLayer = text ? editableLayer(doc, text.id, 'text') : undefined;
    if (textLayer) {
      const changes: LayerChanges = {};
      const words = answer.text ? limitWords(answer.text, maxWords) : '';
      if (words && words !== textLayer.text) Object.assign(changes, { text: words, name: `Text · ${words.replace(/\n/g, ' ')}`.slice(0, 120) });
      const fill = hexOrUndefined(answer.fill);
      if (fill) changes.fill = fill;
      if (Object.keys(changes).length > 0) patch.push({ op: 'updateLayer', layerId: textLayer.id, changes });
    }
    const newBackground = ctx.sourceImages.find((s) => s.layerKind === 'background' && s.id === answer.backgroundId);
    const backgroundLayer = doc.layers.find((l) => l.kind === 'image' && ctx.sourceImages.some((s) => s.layerKind === 'background' && s.fileId === l.fileId));
    // Background layers are locked by default; swapping the photo is the idea agent's job.
    if (newBackground && backgroundLayer?.kind === 'image' && backgroundLayer.fileId !== newBackground.fileId) {
      patch.push({ op: 'updateLayer', layerId: backgroundLayer.id, changes: { fileId: newBackground.fileId } });
    }
    return { step: 'direction', patch: patch.length > 0 ? patch : null, note: answer.note.trim() };
  },
  async run(_input, ctx, prepared) {
    if (prepared.step === 'learn') return storeIdea(ctx, prepared.ideaReferenceId, prepared.idea, false);
    if (prepared.step === 'create') {
      // The labels are taken here, inside the transaction that stores the options.
      const round = await nextOptionRound(ctx);
      const recommended = round.labels[prepared.recommendedIndex] ?? round.labels[0];
      const outcome = await insertOptionRound(ctx, round, prepared.documents, prepared.recommendedIndex, `; recommended ${recommended}`);
      const kept = round.existing.length > 0 ? ' Các phương án trước vẫn được giữ.' : '';
      return { ...outcome, resultNote: `${round.labels.length} phương án ${round.existing.length > 0 ? `mới (${round.labels.join(', ')}) ` : ''}đã sẵn sàng. Gợi ý ${recommended}: ${prepared.why}`.trim() + kept };
    }
    return {
      resultNote: prepared.patch ? 'Đã đề xuất một hướng khác để so sánh' : 'Không có hướng khác đáng thử',
      output: {},
      proposal: { label: agentLabel('idea', 'a different direction'), note: prepared.note, patch: prepared.patch },
    };
  },
});
