import { z } from 'zod';
import * as z4 from 'zod/v4';
import { describeGuide, describeLayout, type DesignDocument, type DocumentPatch, type LayerChanges, type SourceImage } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { agentLabel, benchmarkImages, describeIdeaNotes, describeLayers, describeProject, designImages, userRequest,  } from '../shared/agent-inputs.js';
import { TEXT_CORNERS, buildDocumentFromPlan, inChannelIdentity, mainText } from '../shared/design-helpers.js';
import { fitWords } from '../shared/fit-words.js';
import { findChannel } from '../../projects/projects.queries.js';
import { editableLayer, hexOrUndefined } from '../shared/patch-guards.js';
import { insertOptionRound, nextOptionRound, projectTemplates } from './create-options.js';
import { readIdeaWithModel, readReferenceId, requireReference, storeIdea, type ReadIdea } from './read-reference.js';
import { systemPrompt } from '../system-prompts.js';
import { insertVariants, isVariantsInput, mirrored, VARIANT_CHANGES, VARIANT_COUNT, variantLabels, withColours, withWords, type Variant } from './variants.js';

/** The model always plans one round as A, B and C; the app gives the options their real labels. */
const PLAN_SLOTS = ['A', 'B', 'C'] as const;

const planSchema = z4.object({
  label: z4.enum(PLAN_SLOTS),
  text: z4.string(),
  fill: z4.string(),
  strokeColor: z4.string(),
  textCorner: z4.enum(TEXT_CORNERS),
  italic: z4.boolean(),
  backgroundId: z4.string().nullable(),
  characterId: z4.string().nullable(),
  secondCharacterId: z4.string().nullable(),
  propId: z4.string().nullable(),
  graphicId: z4.string().nullable(),
  arrow: z4.boolean(),
  why: z4.string(),
});

const createAnswer = z4.object({ options: z4.array(planSchema), recommended: z4.enum(PLAN_SLOTS) });
/** Asked only when the topic has design templates and the user left the choice to the agent. */
const createAnswerWithTemplates = z4.object({ options: z4.array(planSchema.extend({ templateId: z4.string().nullable() })), recommended: z4.enum(PLAN_SLOTS) });

const directionAnswer = z4.object({
  text: z4.string().nullable(),
  fill: z4.string().nullable(),
  backgroundId: z4.string().nullable(),
  note: z4.string(),
});

const variantsAnswer = z4.object({
  variants: z4.array(
    z4.object({
      change: z4.enum(VARIANT_CHANGES),
      text: z4.string().nullable(),
      fill: z4.string().nullable(),
      strokeColor: z4.string().nullable(),
      why: z4.string(),
    }),
  ),
});

type Prepared =
  | { step: 'learn'; ideaReferenceId: string; idea: ReadIdea }
  | { step: 'variants'; variants: Variant[] }
  | { step: 'create'; documents: DesignDocument[]; recommendedIndex: number; why: string; templateNames: Array<string | null> }
  | { step: 'direction'; patch: DocumentPatch | null; note: string };

function describePhotos(sources: SourceImage[]): string {
  return sources.map((s) => `- id ${s.id}: ${s.layerKind}, "${s.originalFileName}", ${s.width}×${s.height}${s.maskFileId ? ', cut out' : ''}`).join('\n');
}

/**
 * Real idea agent. Step 1: a model plans three different options (words, colours, photos,
 * side) and the code lays them out. Running step 1 again adds three more options that
 * differ from the ones already made; the earlier ones are kept. Step 2: proposes a different direction for the open
 * option. "More like this" (`{ mode: 'variants' }`): two new options close to the open one,
 * each changing one different thing. Idea references reach every step as words only (docs/02 §7). With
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
    const project = await describeProject(ctx, 'idea');
    const notes = await describeIdeaNotes(ctx);
    const benchmarks = await benchmarkImages(ctx);
    const identity = (await findChannel(ctx.tx, ctx.project.channelId))?.identity ?? null;
    const maxWords = ctx.project.brief?.maxWords ?? identity?.maxWords ?? 3;
    if (isVariantsInput(input)) {
      if (!ctx.option || !ctx.document) throw new AgentFailure('Chọn một phương án để làm biến thể.');
      // Fails here, before the model is asked, when the project has no labels left.
      const labels = await variantLabels(ctx);
      const doc = ctx.document;
      const { images } = await designImages(doc, ctx);
      const answer = await getTextProvider().generate({
        purpose: 'idea.variants',
        system: systemPrompt('idea.variants'),
        images: [...images, ...benchmarks],
        prompt: `${project}\n\n${notes}\n\nLayers:\n${describeLayers(doc, ctx)}\n\nThe user likes option ${ctx.option.label} and wants ${labels.length} variants of it. Each variant keeps the option and changes one thing, and no two variants change the same thing:\n- "words": new wording for the main text (at most ${maxWords} words, a complete phrase in the language of the video title) in "text";\n- "colour": new text fill and outline colours as #RRGGBB in "fill" and "strokeColor"${identity ? ` (the fill must stay ${identity.textFill} or ${identity.accentColor}, the channel's colours)` : ''};\n- "layout": the app mirrors the layout left to right; leave text, fill and strokeColor null.\nUse null for what a variant does not change. "why": one sentence in Vietnamese.${userRequest(input)}`,
        schema: variantsAnswer,
        effort: 'low',
      });
      const variants: Variant[] = [];
      for (const v of answer.variants) {
        if (variants.length >= labels.length || variants.some((x) => x.change === v.change)) continue;
        let document: DesignDocument | null = null;
        if (v.change === 'words' && v.text?.trim()) {
          const [words = ''] = await fitWords([v.text], maxWords, { purpose: 'idea.variants', system: 'idea.variants', context: project });
          document = withWords(doc, words);
        } else if (v.change === 'colour') {
          document = withColours(doc, hexOrUndefined(v.fill), hexOrUndefined(v.strokeColor));
        } else if (v.change === 'layout') {
          document = mirrored(doc, ctx);
        }
        if (document) variants.push({ change: v.change, document, why: v.why.trim() });
      }
      // An answer that changed too little still gets a mirrored variant when that is new.
      if (variants.length < Math.min(VARIANT_COUNT, labels.length) && !variants.some((v) => v.change === 'layout')) {
        const document = mirrored(doc, ctx);
        if (document) variants.push({ change: 'layout', document, why: 'Đổi bên bố cục để so sánh.' });
      }
      return { step: 'variants', variants };
    }
    if (!ctx.option || !ctx.document) {
      if (!ctx.sourceImages.some((s) => s.layerKind === 'background')) throw new AgentFailure('Cần ít nhất một ảnh Background để dựng phương án.');
      // Fails here, before the model is asked, when the project cannot take another round.
      const round = await nextOptionRound(ctx);
      const earlier = round.existing.length > 0 ? `\n\nOptions made earlier use these texts: ${round.existingTexts.filter(Boolean).map((t) => `"${t.replace(/\n/g, ' ')}"`).join(', ')}. The user asked for new options: make them clearly different from the earlier ones, in wording and in mood.` : '';
      const templates = await projectTemplates(ctx);
      const picks = !templates.chosen && templates.all.length > 0;
      const templateNote = templates.chosen
        ? `\n\nThe user chose the design template "${templates.chosen.name}" (${describeLayout(templates.chosen.layout)}). The app lays out all three options on it, so "textCorner", "secondCharacterId", "graphicId" and "arrow" have no effect${templates.chosen.layout.textStyle ? ', and it sets the text font and colours' : ''}.${templates.chosen.layout.character ? '' : ' It has no place for a person.'}${templates.chosen.layout.prop ? '' : ' It has no place for an object.'}${templates.chosen.note ? ` When it is used: ${templates.chosen.note}` : ''}${describeGuide(templates.chosen.guide) ? ` What belongs in each part, which every option must follow: ${describeGuide(templates.chosen.guide)}` : ''}`
        : picks
          ? `\n\nThis topic has design templates. Give each option a "templateId": the template that suits it best, or null for the default layout (text at the top, person on the left, object on the right). Use different templates for the three options when more than one fits. With a template, "textCorner", "secondCharacterId", "graphicId" and "arrow" have no effect.\n${templates.all.map((t) => `- templateId ${t.id}: "${t.name}", ${describeLayout(t.layout)}${t.note ? `. When to use: ${t.note}` : ''}${describeGuide(t.guide) ? `. What belongs in each part: ${describeGuide(t.guide)}` : ''}`).join('\n')}\nAn option on a template must follow what the template says belongs in each part: write its words and pick its photos to match.`
          : '';
      const answer = await getTextProvider().generate<z4.infer<typeof createAnswerWithTemplates> | z4.infer<typeof createAnswer>>({
        purpose: 'idea.create',
        system: systemPrompt('idea.create'),
        images: benchmarks,
        prompt: `${project}\n\n${notes}\n\nThe user's photos:\n${describePhotos(ctx.sourceImages)}\n\nPlan options A, B and C. Each option: the thumbnail text (a complete phrase of at most ${maxWords} words, never cut short, in the language of the video title, making people curious together with the title without repeating it; it is never shortened for you), text fill and outline colours as #RRGGBB, "textCorner" (where the text sits; the main character then stands on the opposite side), "italic" (slanted letters for energy), and which photo ids to use (ids from the list only, null for none): background, character (the main person), secondCharacter (another person, shown smaller beside the first), prop (an object) and graphic (a ready-made picture such as a screen, a logo or a sticker). An option always has a background. Use what the user uploaded: a photo the description or the brief needs belongs in at least one option. "arrow": an arrow from the text to the graphic, else the prop, else the second person. Make the three options differ in wording, mood and layout.${identity ? ` The channel has a saved design identity: the app sets its font, outline and letter case on every option, and the text fill must be ${identity.textFill} or ${identity.accentColor}; vary the fill between the options within those two.` : ''} "why": one sentence in Vietnamese. recommended: the option you would pick.${templateNote}${earlier}`,
        schema: picks ? createAnswerWithTemplates : createAnswer,
        effort: 'medium',
      });
      const documents: DesignDocument[] = [];
      const templateNames: Array<string | null> = [];
      const plans = PLAN_SLOTS.map((slot) => answer.options.find((o) => o.label === slot));
      if (plans.some((p) => !p)) throw new AgentFailure('Idea agent không trả đủ 3 phương án. Chạy lại.');
      // Text over the word limit is rewritten whole by the model, never cut (docs/08 #3).
      const texts = await fitWords(plans.map((p) => p?.text ?? ''), maxWords, { purpose: 'idea.create', system: 'idea.create', context: project });
      for (const [index, plan] of plans.entries()) {
        if (!plan) continue;
        // An id that is not one of the topic's templates means the default layout.
        const template = templates.chosen ?? ('templateId' in plan ? templates.all.find((t) => t.id === plan.templateId) : undefined) ?? null;
        templateNames.push(template?.name ?? null);
        documents.push(
          buildDocumentFromPlan(
            inChannelIdentity({
              text: texts[index] || 'Watch',
              fill: hexOrUndefined(plan.fill) ?? '#FFFFFF',
              strokeColor: hexOrUndefined(plan.strokeColor) ?? '#000000',
              textCorner: plan.textCorner,
              italic: plan.italic,
              backgroundId: plan.backgroundId ?? undefined,
              // Null is the model's "no character" or "no prop"; it must not fall back to the first photo.
              characterId: plan.characterId,
              secondCharacterId: plan.secondCharacterId,
              propId: plan.propId,
              graphicId: plan.graphicId,
              hasArrow: plan.arrow,
            }, identity),
            ctx.sourceImages,
            template,
          ),
        );
      }
      const why = answer.options.find((o) => o.label === answer.recommended)?.why ?? '';
      return { step: 'create', documents, recommendedIndex: PLAN_SLOTS.indexOf(answer.recommended), why, templateNames };
    }
    const doc = ctx.document;
    const { images } = await designImages(doc, ctx);
    const answer = await getTextProvider().generate({
      purpose: 'idea.direction',
      system: systemPrompt('idea.direction'),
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
      const [words = ''] = answer.text?.trim() ? await fitWords([answer.text], maxWords, { purpose: 'idea.direction', system: 'idea.direction', context: project }) : [];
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
    // The labels are taken again here, inside the transaction that stores the options.
    if (prepared.step === 'variants') return insertVariants(ctx, await variantLabels(ctx), prepared.variants);
    if (prepared.step === 'create') {
      // The labels are taken here, inside the transaction that stores the options.
      const round = await nextOptionRound(ctx);
      const recommended = round.labels[prepared.recommendedIndex] ?? round.labels[0];
      const outcome = await insertOptionRound(ctx, round, prepared.documents, prepared.recommendedIndex, `; recommended ${recommended}`, prepared.templateNames);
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
