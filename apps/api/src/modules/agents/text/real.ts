import { z } from 'zod';
import * as z4 from 'zod/v4';
import { DEFAULT_TEXT_LINE_HEIGHT, diacriticClashes, fontFacts, hasWordSizes, MAX_WORD_SIZE, MIN_WORD_SIZE, normalizeTextStyles, phraseStyles, shiftTextStyles, type DocumentPatch, type LayerChanges } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { agentLabel, criticNotes, describeLayers, describeProject, designImages, userRequest } from '../shared/agent-inputs.js';
import { fitWords } from '../shared/fit-words.js';
import { clamp, clampX, clampY, editableLayer, editableTextLayers, hexOrUndefined } from '../shared/patch-guards.js';
import { systemPrompt } from '../system-prompts.js';
import { listChannelTextStyles } from '../../channel-text-styles/channel-text-styles.service.js';
import { orgFontInfos } from '../../org-fonts/org-fonts.service.js';
import { AGENT_EXTRUDE_DEPTH, describeTextLookChoices, textLookAnswerFields, textLookChanges, type TextLookChoices } from './text-look.js';

const inputSchema = z.object({ mode: z.enum(['design', 'fix']).default('design'), request: z.string().optional(), critique: z.string().optional() }).passthrough();

const answerSchema = z4.object({
  label: z4.string(),
  note: z4.string(),
  edits: z4.array(
    z4.object({
      layerId: z4.string(),
      text: z4.string().nullable(),
      fontSize: z4.number().nullable(),
      fill: z4.string().nullable(),
      strokeColor: z4.string().nullable(),
      strokeWidth: z4.number().nullable(),
      italic: z4.boolean().nullable(),
      x: z4.number().nullable(),
      y: z4.number().nullable(),
      /** Words to colour or size on their own (a key word in yellow, 1.5 times bigger); null keeps the current ones, [] removes them. */
      highlights: z4.array(z4.object({ words: z4.string(), fill: z4.string().nullable(), strokeColor: z4.string().nullable(), size: z4.number().nullable() })).nullable(),
      /** A two-colour gradient on the letters; null keeps the current fill, "none" in from removes the gradient. */
      gradient: z4.object({ from: z4.string(), to: z4.string(), angle: z4.number() }).nullable(),
      ...textLookAnswerFields,
    }),
  ),
});

/** skipped: the fonts and text styles the model named that the organisation does not have, in Vietnamese. */
type Prepared = { label: string; note: string; patch: DocumentPatch | null; skipped: string };

/** Real text agent: writes and sets the thumbnail text, within the brief's word limit. */
export const textAgent = defineAgent<z.infer<typeof inputSchema>, Record<string, never>, Prepared>({
  id: 'text',
  needsOption: true,
  inputSchema,
  outputSchema: z.object({}),
  async prepare(input, ctx) {
    const doc = ctx.document;
    if (!doc || !ctx.option) throw new AgentFailure('Chưa có thiết kế.');
    const texts = editableTextLayers(doc);
    if (texts.length === 0) throw new AgentFailure('Thiết kế chưa có layer chữ nào mở khoá.');
    const maxWords = ctx.project.brief?.maxWords ?? 3;
    const { images } = await designImages(doc, ctx);
    const project = await describeProject(ctx, 'text');
    // Fonts and text styles the lettering may use (docs/12 #3, #8); the API checks fonts again when a proposal is kept.
    const choices: TextLookChoices = { orgFonts: await orgFontInfos(ctx.tx), styles: await listChannelTextStyles(ctx.project.channelId, ctx.tx) };
    const task =
      input.mode === 'fix'
        ? 'The critic found the text weak (its points are below). For readability at phone size: bigger font size, thicker outline, stronger contrast, and move the text off the face. Change the wording only when the critic asks for more curiosity or the text is too long.'
        : 'Improve the thumbnail text: wording that makes people curious together with the video title (do not repeat the title), size and position that read well at phone size, colours that stand out.';
    const answer = await getTextProvider().generate({
      purpose: `text.${input.mode}`,
      system: systemPrompt('text'),
      images,
      prompt: `${project}\n\nLayers:\n${describeLayers(doc, ctx)}\n\n${task}
Rules: change only unlocked text layers, by id; at most ${maxWords} words per layer, as a complete phrase (it is never shortened for you); italic true for slanted letters, false for upright; font size 40 to 300; colours as #RRGGBB; x and y are the layer's top-left corner; use null for anything you keep.
Tools beyond plain colour: "highlights" colours or sizes a few words of the layer on their own, e.g. the one key word in yellow and 1.5 times bigger while the rest stays white ("words" must appear in the final text; "size" is a multiple of the layer's font size from ${MIN_WORD_SIZE} to ${MAX_WORD_SIZE}, null keeps the layer's size; null keeps the current highlighted words, an empty list removes them). "gradient" fills the letters with two colours (angle 90 runs top to bottom; from "none" removes a gradient). Use them when they make the key idea pop, not on every layer.
Lettering: "font" is the name of one allowed font, or null to keep it. "textStyle" is the exact name of one of the channel's saved text styles, or null; a style sets the font, colours, outline, shadow and effects at once, so fill, strokeColor, strokeWidth, italic and font are ignored when you use one (text, size, position and highlights still apply). Prefer the channel's own style when one fits. "extrude" makes 3D block letters under the text: depth ${AGENT_EXTRUDE_DEPTH.min} to ${AGENT_EXTRUDE_DEPTH.max} design units (8 to 20 reads as a strong block at thumbnail size), angle in degrees (45 runs down to the right, 90 straight down), color as #RRGGBB or null for a darker shade of the fill, farColor for the far end or null; depth 0 removes it; null keeps what the layer has. Use 3D for bold, playful titles, not by default.
${describeTextLookChoices(choices)}
Text is in the language of the video title. label: 2 to 5 English words saying what changed. note: one sentence in Vietnamese.${criticNotes(input)}${userRequest(input)}`,
      schema: answerSchema,
      effort: 'medium',
    });
    const patch: DocumentPatch = [];
    const ignored: string[] = [];
    // Text over the word limit is rewritten whole by the model, never cut (docs/08 #3).
    const wanted = answer.edits.map((e) => e.text?.trim() ?? '');
    const fitted = wanted.some(Boolean) ? await fitWords(wanted, maxWords, { purpose: `text.${input.mode}`, system: 'text', context: project }) : wanted;
    for (const [index, edit] of answer.edits.entries()) {
      const layer = editableLayer(doc, edit.layerId, 'text');
      if (!layer) continue;
      const changes: LayerChanges = {};
      if (fitted[index]) {
        const text = fitted[index];
        if (text && text !== layer.text) {
          changes.text = text;
          changes.name = `Text · ${text.replace(/\n/g, ' ')}`.slice(0, 120);
        }
      }
      if (edit.fontSize) changes.fontSize = Math.round(clamp(edit.fontSize, 40, 300));
      const fill = hexOrUndefined(edit.fill);
      if (fill) changes.fill = fill;
      const stroke = hexOrUndefined(edit.strokeColor);
      if (stroke) changes.strokeColor = stroke;
      if (edit.italic !== null && edit.italic !== (layer.italic === true)) changes.italic = edit.italic;
      if (edit.strokeWidth !== null) changes.strokeWidth = Math.round(clamp(edit.strokeWidth, 0, 40));
      // Coloured words: new ones on the final text, or the old ones moved with the edited text.
      const finalText = changes.text ?? layer.text;
      if (edit.highlights) {
        const styles = normalizeTextStyles(
          finalText,
          edit.highlights.flatMap((h) => {
            const fill = hexOrUndefined(h.fill);
            const strokeColor = hexOrUndefined(h.strokeColor);
            const size = typeof h.size === 'number' && Number.isFinite(h.size) ? clamp(h.size, MIN_WORD_SIZE, MAX_WORD_SIZE) : undefined;
            return phraseStyles(finalText, h.words, { ...(fill ? { fill } : {}), ...(strokeColor ? { strokeColor } : {}), ...(size !== undefined ? { size } : {}) });
          }),
        );
        if (styles.length > 0 || layer.styles?.length) changes.styles = styles;
      } else if (changes.text && layer.styles?.length) {
        changes.styles = shiftTextStyles(layer.text, changes.text, layer.styles);
      }
      if (edit.gradient) {
        const from = hexOrUndefined(edit.gradient.from);
        const to = hexOrUndefined(edit.gradient.to);
        if (edit.gradient.from.trim().toLowerCase() === 'none') {
          if (layer.fillGradient) changes.fillGradient = null;
        } else if (from && to) changes.fillGradient = { from, to, angle: Math.round(clamp(edit.gradient.angle, -360, 360)) };
      }
      if (edit.x !== null || edit.y !== null) {
        changes.transform = { ...layer.transform, x: edit.x !== null ? clampX(edit.x) : layer.transform.x, y: edit.y !== null ? clampY(edit.y) : layer.transform.y };
      }
      const look = textLookChanges(edit, layer, changes, choices);
      ignored.push(...look.ignored);
      const proposed = look.changes;
      // Bigger words or another font reach higher: when accents would touch the line above, the line height clears them.
      if ((proposed.styles && hasWordSizes({ styles: proposed.styles })) || proposed.fontFamily) {
        const final = { ...layer, ...proposed, styles: proposed.styles ?? layer.styles };
        const needed = Math.max(0, ...diacriticClashes(final, fontFacts(final.fontFamily, choices.orgFonts)).map((c) => c.neededLineHeight));
        if (needed > (layer.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT)) proposed.lineHeight = Math.min(3, needed);
      }
      if (Object.keys(proposed).length > 0) patch.push({ op: 'updateLayer', layerId: layer.id, changes: proposed });
    }
    // A font or style the organisation does not have is left out; the note says so.
    const skipped = ignored.length > 0 ? `Bỏ qua ${[...new Set(ignored)].join(', ')} vì kênh không có.` : '';
    const note = [answer.note.trim(), skipped].filter(Boolean).join(' ');
    return { label: agentLabel('text', answer.label.trim().slice(0, 60) || 'new text'), note, patch: patch.length > 0 ? patch : null, skipped };
  },
  async run(_input, _ctx, prepared) {
    return {
      resultNote: prepared.patch ? prepared.note || 'Đã đề xuất chữ mới' : ['Chữ hiện tại đã ổn, không đề xuất đổi.', prepared.skipped].filter(Boolean).join(' '),
      output: {},
      proposal: { label: prepared.label, note: prepared.note, patch: prepared.patch },
    };
  },
});
