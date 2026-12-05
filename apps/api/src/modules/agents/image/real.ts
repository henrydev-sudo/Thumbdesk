import { AI_PICTURE_NOTES } from '@thumbdesk/shared';
import sharp from 'sharp';
import { z } from 'zod';
import * as z4 from 'zod/v4';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { applyMask } from '../../../lib/placeholder-images.js';
import { saveFile } from '../../files/files.service.js';
import { toAlphaMask } from '../cutout/real.js';
import { getImageGenerator, getImageProvider, getTextProvider } from '../providers/index.js';
import { currentSettings } from '../settings-cache.js';
import { NoSubjectError } from '../providers/image-provider.js';
import { agentLabel, describeProject, designImages, SYSTEM_BASE } from '../shared/agent-inputs.js';
import { drawSize, imageInputSchema, PICTURE_KINDS, pictureLayerPatch, type ImageInput, type PictureKind } from './picture-layer.js';

const answerSchema = z4.object({
  pictureKind: z4.enum(PICTURE_KINDS),
  prompt: z4.string(),
  name: z4.string(),
  note: z4.string(),
});

type Prepared = { png: Buffer; width: number; height: number; kind: PictureKind; prompt: string; name: string; note: string; isCut: boolean; isIllustration: boolean };

/** Asked of the image model for one object, so the cut-out has a clean edge to find. */
const OBJECT_STAGING = 'Single subject, whole and centred, isolated on a plain light grey studio background, soft even light, no other objects, no text.';

/**
 * Real Image agent: a language model turns the user's description (and what the design
 * already looks like) into an English prompt; an image model on fal.ai draws it (an object
 * is then cut out with the background-removal model), or without FAL_KEY Claude draws it as
 * an SVG illustration, an object straight on transparency. The picture is a new file; the
 * proposal adds it as one image layer the user keeps or discards. Nothing is overwritten.
 */
export const imageAgent = defineAgent<ImageInput, { pictureKind: PictureKind; prompt: string }, Prepared>({
  id: 'image',
  needsOption: true,
  inputSchema: imageInputSchema,
  outputSchema: z.object({ pictureKind: z.enum(PICTURE_KINDS), prompt: z.string() }),
  async prepare(input, ctx) {
    const doc = ctx.document;
    if (!doc) throw new AgentFailure('Chưa có thiết kế.');
    const request = input.request?.trim();
    if (!request) throw new AgentFailure('Bạn mô tả ảnh cần vẽ trong thẻ Image hoặc ô chat rồi chạy lại.');
    const { images } = await designImages(doc, ctx);
    const kindRule = input.pictureKind
      ? `pictureKind must be "${input.pictureKind}" (the user chose it).`
      : 'pictureKind: "background" for a whole scene behind everything, "object" for one thing (a person, animal, vehicle, prop, effect) to place in the design.';
    const answer = await getTextProvider().generate({
      purpose: 'image.prompt',
      system: `${SYSTEM_BASE}\nYou are the image agent. You write the prompt for an image model that draws one new picture for this thumbnail.`,
      images,
      prompt: `${await describeProject(ctx)}\n\nThe user wants this picture (Vietnamese): "${request}"\n\n${kindRule}
prompt: one English paragraph for an image model, under 90 words: the subject, setting, lighting, camera angle and style, matching the mood and colours of the current design; bold, clear shapes that read at phone size. Never ask for words, letters, logos or watermarks in the picture. Do not describe real, identifiable people.
name: a layer name of 2 to 4 English words, e.g. "Rusty barn door".
note: one sentence in Vietnamese saying what you drew and why it fits.`,
      schema: answerSchema,
      effort: 'low',
      maxTokens: 1024,
    });
    const kind = input.pictureKind ?? answer.pictureKind;
    const prompt = answer.prompt.trim().slice(0, 1500);
    if (!prompt) throw new AgentFailure('Agent không viết được mô tả ảnh. Bạn viết rõ hơn rồi chạy lại.');
    const size = drawSize(kind);
    const generator = getImageGenerator();
    // An illustration can be drawn on transparency; a photo model draws on a plain background and is cut out.
    const isIllustration = generator.kind === 'illustration';
    const drawn = await generator.generate({ prompt: kind === 'object' && !isIllustration ? `${prompt} ${OBJECT_STAGING}` : prompt, ...size, isTransparent: kind === 'object', model: currentSettings('image').imageModel ?? undefined });
    const { data: png, info } = await sharp(drawn).png().toBuffer({ resolveWithObject: true });
    let picture: Buffer = png;
    let isCut = isIllustration && kind === 'object';
    if (kind === 'object' && !isIllustration) {
      try {
        const mask = await toAlphaMask(await getImageProvider().subjectMask(png, { model: currentSettings('cutout').imageModel ?? undefined }), info.width, info.height);
        picture = await applyMask(png, mask);
        isCut = true;
      } catch (error) {
        // No clear subject: the whole square is kept; the user can erase around it by hand.
        if (!(error instanceof NoSubjectError)) throw error;
      }
    }
    return { png: picture, width: info.width, height: info.height, kind, prompt, name: answer.name.trim() || 'AI picture', note: answer.note.trim(), isCut, isIllustration };
  },
  async run(_input, ctx, prepared) {
    const doc = ctx.document;
    if (!doc) throw new AgentFailure('Chưa có thiết kế.');
    const file = await saveFile(ctx.tx, ctx.storage, prepared.png, 'image/png', 'system', { width: prepared.width, height: prepared.height });
    const { patch } = pictureLayerPatch(doc, { fileId: file.id, width: prepared.width, height: prepared.height, kind: prepared.kind, name: `${prepared.isIllustration ? 'AI illustration' : 'AI picture'} · ${prepared.name}`, note: prepared.isIllustration ? AI_PICTURE_NOTES.illustration : AI_PICTURE_NOTES.model });
    const cutNote = prepared.kind === 'object' && !prepared.isCut ? ' Ảnh không có chủ thể rõ nên chưa tách nền; bạn dùng Eraser để xoá phần thừa.' : '';
    return {
      resultNote: prepared.note || 'Đã vẽ một ảnh mới',
      output: { pictureKind: prepared.kind, prompt: prepared.prompt },
      proposal: {
        label: agentLabel('image', prepared.name.slice(0, 40)),
        note: `${prepared.note}${cutNote}`.trim(),
        patch,
      },
    };
  },
});
