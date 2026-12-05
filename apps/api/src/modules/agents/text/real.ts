import { z } from 'zod';
import * as z4 from 'zod/v4';
import type { DocumentPatch, LayerChanges } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { agentLabel, criticNotes, describeLayers, describeProject, designImages, SYSTEM_BASE, userRequest } from '../shared/agent-inputs.js';
import { clamp, clampX, clampY, editableLayer, editableTextLayers, hexOrUndefined, limitWords } from '../shared/patch-guards.js';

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
      x: z4.number().nullable(),
      y: z4.number().nullable(),
    }),
  ),
});

type Prepared = { label: string; note: string; patch: DocumentPatch | null };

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
    const task =
      input.mode === 'fix'
        ? 'The critic found the text weak (its points are below). For readability at phone size: bigger font size, thicker outline, stronger contrast, and move the text off the face. Change the wording only when the critic asks for more curiosity or the text is too long.'
        : 'Improve the thumbnail text: wording that makes people curious together with the video title (do not repeat the title), size and position that read well at phone size, colours that stand out.';
    const answer = await getTextProvider().generate({
      purpose: `text.${input.mode}`,
      system: `${SYSTEM_BASE}\nYou are the text agent. You change only text layers.`,
      images,
      prompt: `${await describeProject(ctx, 'text')}\n\nLayers:\n${describeLayers(doc, ctx)}\n\n${task}
Rules: change only unlocked text layers, by id; at most ${maxWords} words per layer; font size 40 to 300; colours as #RRGGBB; x and y are the layer's top-left corner; use null for anything you keep. Text is in the language of the video title. label: 2 to 5 English words saying what changed. note: one sentence in Vietnamese.${criticNotes(input)}${userRequest(input)}`,
      schema: answerSchema,
      effort: 'medium',
    });
    const patch: DocumentPatch = [];
    for (const edit of answer.edits) {
      const layer = editableLayer(doc, edit.layerId, 'text');
      if (!layer) continue;
      const changes: LayerChanges = {};
      if (edit.text?.trim()) {
        const text = limitWords(edit.text, maxWords);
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
      if (edit.strokeWidth !== null) changes.strokeWidth = Math.round(clamp(edit.strokeWidth, 0, 40));
      if (edit.x !== null || edit.y !== null) {
        changes.transform = { ...layer.transform, x: edit.x !== null ? clampX(edit.x) : layer.transform.x, y: edit.y !== null ? clampY(edit.y) : layer.transform.y };
      }
      if (Object.keys(changes).length > 0) patch.push({ op: 'updateLayer', layerId: layer.id, changes });
    }
    return { label: agentLabel('text', answer.label.trim().slice(0, 60) || 'new text'), note: answer.note.trim(), patch: patch.length > 0 ? patch : null };
  },
  async run(_input, _ctx, prepared) {
    return {
      resultNote: prepared.patch ? prepared.note || 'Đã đề xuất chữ mới' : 'Chữ hiện tại đã ổn, không đề xuất đổi',
      output: {},
      proposal: prepared,
    };
  },
});
