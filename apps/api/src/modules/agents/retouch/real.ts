import sharp from 'sharp';
import { z } from 'zod';
import * as z4 from 'zod/v4';
import { CANVAS_HEIGHT, type DocumentPatch, type ImageLayer } from '@thumbdesk/shared';
import { AgentFailure, defineAgent, type AgentContext } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { agentLabel, loadFile, userRequest } from '../shared/agent-inputs.js';
import { characterLayer } from '../shared/design-helpers.js';
import { clamp } from '../shared/patch-guards.js';
import { systemPrompt } from '../system-prompts.js';

const answerSchema = z4.object({
  hasFace: z4.boolean(),
  /** Face box as fractions (0..1) of the photo's width and height. */
  face: z4.object({ left: z4.number(), top: z4.number(), width: z4.number(), height: z4.number() }),
  /** The face height the user asked for, as a share of the frame height (0.45 for "45%"), or null. */
  askedFaceShare: z4.number().nullable(),
  note: z4.string(),
});

/** Face height on the 720-unit canvas that reads well at phone size. */
const TARGET_FACE_HEIGHT = 250;
const MAX_GROWTH = 1.6;
/** Limits when the user names a size: the agent follows it, within what still shows a face. */
const ASKED_SHARE = { min: 0.1, max: 0.9 };
const ASKED_FACTOR = { min: 0.4, max: 3 };

type Prepared = { patch: DocumentPatch | null; note: string };

function findCharacter(ctx: AgentContext): ImageLayer | undefined {
  const doc = ctx.document;
  if (!doc) return undefined;
  const characterFiles = new Set(ctx.sourceImages.filter((s) => s.layerKind === 'character').flatMap((s) => [s.fileId, s.cutoutFileId ?? '']));
  return characterLayer(doc) ?? doc.layers.find((l): l is ImageLayer => l.kind === 'image' && characterFiles.has(l.fileId));
}

/**
 * Real retouch agent: a vision model finds the face in the character photo; the code then
 * proposes a bigger character, scaled around the face so the face stays where it was.
 * The photo itself is never edited (CLAUDE.md trust rule 1).
 */
export const retouchAgent = defineAgent<Record<string, unknown>, Record<string, never>, Prepared>({
  id: 'retouch',
  needsOption: true,
  inputSchema: z.object({ request: z.string().optional() }).passthrough(),
  outputSchema: z.object({}),
  async prepare(input, ctx) {
    const layer = findCharacter(ctx);
    if (!layer) throw new AgentFailure('Thiết kế chưa có layer nhân vật.');
    if (layer.isLocked) throw new AgentFailure('Layer nhân vật đang khoá. Mở khoá rồi chạy lại.');
    const photo = await sharp(await loadFile(ctx)(layer.fileId)).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
    const answer = await getTextProvider().generate({
      purpose: 'retouch',
      system: systemPrompt('retouch'),
      images: [{ caption: 'The character photo:', mediaType: 'image/png', data: photo.data }],
      prompt: `Find the main person's face (forehead to chin, ear to ear). Give its box as fractions of the photo's width and height (0 to 1). If there is no clear face, set hasFace to false. askedFaceShare: when the user's request names a size for the face (for example "45% chiều cao" or "nửa khung"), that size as a share of the frame height (0.45, 0.5); null when it names none. note: one sentence in Vietnamese about the expression.${userRequest(input)}`,
      schema: answerSchema,
      effort: 'low',
    });
    if (!answer.hasFace) return { patch: null, note: 'Không thấy khuôn mặt rõ trong ảnh nhân vật.' };
    const box = {
      left: clamp(answer.face.left, 0, 1),
      top: clamp(answer.face.top, 0, 1),
      width: clamp(answer.face.width, 0.01, 1),
      height: clamp(answer.face.height, 0.01, 1),
    };
    const size = await sharp(await loadFile(ctx)(layer.fileId)).rotate().metadata();
    const width = size.autoOrient?.width ?? size.width ?? 1;
    const height = size.autoOrient?.height ?? size.height ?? 1;
    const t = layer.transform;
    const faceHeight = box.height * height * Math.abs(t.scaleY);
    // A size the user named is followed (docs/08 #8); otherwise the face only grows to read at phone size.
    const asked = answer.askedFaceShare === null ? null : clamp(answer.askedFaceShare, ASKED_SHARE.min, ASKED_SHARE.max);
    const factor = asked === null ? clamp(TARGET_FACE_HEIGHT / faceHeight, 1, MAX_GROWTH) : clamp((asked * CANVAS_HEIGHT) / faceHeight, ASKED_FACTOR.min, ASKED_FACTOR.max);
    const share = Math.round(((faceHeight * factor) / CANVAS_HEIGHT) * 100);
    if (Math.abs(factor - 1) < 0.05) {
      const why = asked === null ? 'Mặt đã đủ lớn ở cỡ điện thoại.' : `Mặt đã chiếm khoảng ${share}% chiều cao khung, đúng cỡ bạn yêu cầu.`;
      return { patch: null, note: `${why} ${answer.note.trim()}`.trim() };
    }
    // Scale around the face centre (rotation ignored for the centre, as the layer list does).
    const fx = (box.left + box.width / 2) * width;
    const fy = (box.top + box.height / 2) * height;
    const centreX = t.x + fx * t.scaleX;
    const centreY = t.y + fy * t.scaleY;
    const scaleX = t.scaleX * factor;
    const scaleY = t.scaleY * factor;
    const transform = { ...t, scaleX, scaleY, x: Math.round(centreX - fx * scaleX), y: Math.round(centreY - fy * scaleY) };
    return {
      patch: [{ op: 'updateLayer', layerId: layer.id, changes: { transform } }],
      note: `${factor > 1 ? 'Phóng to' : 'Thu nhỏ'} nhân vật ${Math.abs(Math.round((factor - 1) * 100))}% quanh khuôn mặt; mặt chiếm khoảng ${share}% chiều cao khung${asked !== null && Math.abs(share - Math.round(asked * 100)) > 2 ? ` (bạn hỏi ${Math.round(asked * 100)}%, mình giới hạn để ảnh không vỡ)` : ''}. ${answer.note.trim()}`.trim(),
    };
  },
  async run(_input, _ctx, prepared) {
    return {
      resultNote: prepared.patch ? 'Đề xuất đổi cỡ mặt nhân vật' : prepared.note,
      output: {},
      proposal: { label: agentLabel('retouch', 'face size'), note: prepared.note, patch: prepared.patch },
    };
  },
});
