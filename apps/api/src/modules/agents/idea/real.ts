import { z } from 'zod';
import * as z4 from 'zod/v4';
import type { DesignDocument, DocumentPatch, LayerChanges, OptionLabel, SourceImage } from '@thumbdesk/shared';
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
import { buildDocumentFromPlan, mainText } from '../shared/design-helpers.js';
import { editableLayer, hexOrUndefined, limitWords } from '../shared/patch-guards.js';
import { existingOptionsOutcome, insertThreeOptions, OPTION_LABELS } from './create-options.js';

const planSchema = z4.object({
  label: z4.enum(['A', 'B', 'C']),
  text: z4.string(),
  fill: z4.string(),
  strokeColor: z4.string(),
  textOnRight: z4.boolean(),
  backgroundId: z4.string().nullable(),
  characterId: z4.string().nullable(),
  propId: z4.string().nullable(),
  why: z4.string(),
});

const createAnswer = z4.object({ options: z4.array(planSchema), recommended: z4.enum(['A', 'B', 'C']) });

const directionAnswer = z4.object({
  text: z4.string().nullable(),
  fill: z4.string().nullable(),
  backgroundId: z4.string().nullable(),
  note: z4.string(),
});

type Prepared =
  | { step: 'create'; documents: Record<OptionLabel, DesignDocument>; recommended: OptionLabel; why: string }
  | { step: 'existing' }
  | { step: 'direction'; patch: DocumentPatch | null; note: string };

function describePhotos(sources: SourceImage[]): string {
  return sources.map((s) => `- id ${s.id}: ${s.layerKind}, "${s.originalFileName}", ${s.width}×${s.height}${s.maskFileId ? ', cut out' : ''}`).join('\n');
}

/**
 * Real idea agent. Step 1: a model plans three different options (words, colours, photos,
 * side) and the code lays them out. Step 2: proposes a different direction for the open
 * option. Idea references reach it as notes only (docs/02 §7).
 */
export const ideaAgent = defineAgent<Record<string, unknown>, { optionIds?: string[] }, Prepared>({
  id: 'idea',
  needsOption: false,
  inputSchema: z.object({ request: z.string().optional() }).passthrough(),
  outputSchema: z.object({ optionIds: z.array(z.string()).optional() }),
  async prepare(input, ctx) {
    const project = await describeProject(ctx);
    const notes = await describeIdeaNotes(ctx);
    const benchmarks = await benchmarkImages(ctx);
    const maxWords = ctx.project.brief?.maxWords ?? 3;
    if (!ctx.option || !ctx.document) {
      if (await existingOptionsOutcome(ctx)) return { step: 'existing' };
      if (!ctx.sourceImages.some((s) => s.layerKind === 'background')) throw new AgentFailure('Cần ít nhất một ảnh Background để dựng phương án.');
      const answer = await getTextProvider().generate({
        purpose: 'idea.create',
        system: `${SYSTEM_BASE}\nYou are the idea agent. You plan three clearly different thumbnail options; the app lays them out.`,
        images: benchmarks,
        prompt: `${project}\n\n${notes}\n\nThe user's photos:\n${describePhotos(ctx.sourceImages)}\n\nPlan options A, B and C. Each option: the thumbnail text (at most ${maxWords} words, in the language of the video title, making people curious together with the title without repeating it), text fill and outline colours as #RRGGBB, whether the text sits on the right (the character then stands on the right edge), and which photo ids to use for background, character and prop (null for none, ids from the list only). Make the three options differ in wording and mood. "why": one sentence in Vietnamese. recommended: the option you would pick.`,
        schema: createAnswer,
        effort: 'medium',
      });
      const documents = {} as Record<OptionLabel, DesignDocument>;
      for (const label of OPTION_LABELS) {
        const plan = answer.options.find((o) => o.label === label);
        if (!plan) throw new AgentFailure('Idea agent không trả đủ 3 phương án. Chạy lại.');
        documents[label] = buildDocumentFromPlan(
          {
            text: limitWords(plan.text, maxWords) || 'Watch',
            fill: hexOrUndefined(plan.fill) ?? '#FFFFFF',
            strokeColor: hexOrUndefined(plan.strokeColor) ?? '#000000',
            isFlipped: plan.textOnRight,
            backgroundId: plan.backgroundId ?? undefined,
            // Null is the model's "no character" or "no prop"; it must not fall back to the first photo.
            characterId: plan.characterId,
            propId: plan.propId,
          },
          ctx.sourceImages,
        );
      }
      const why = answer.options.find((o) => o.label === answer.recommended)?.why ?? '';
      return { step: 'create', documents, recommended: answer.recommended, why };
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
    if (prepared.step === 'existing') {
      const existing = await existingOptionsOutcome(ctx);
      if (existing) return existing;
      throw new AgentFailure('Các phương án vừa bị xoá. Chạy lại.');
    }
    if (prepared.step === 'create') {
      const outcome = await insertThreeOptions(ctx, prepared.documents, prepared.recommended, `Proposed 3 options (A, B, C) from your photos and brief; recommended ${prepared.recommended}`);
      return { ...outcome, resultNote: `3 phương án đã sẵn sàng. Gợi ý ${prepared.recommended}: ${prepared.why}`.trim() };
    }
    return {
      resultNote: prepared.patch ? 'Đã đề xuất một hướng khác để so sánh' : 'Không có hướng khác đáng thử',
      output: {},
      proposal: { label: agentLabel('idea', 'a different direction'), note: prepared.note, patch: prepared.patch },
    };
  },
});
