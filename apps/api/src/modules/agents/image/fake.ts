import { AI_PICTURE_NOTES } from '@thumbdesk/shared';
import sharp from 'sharp';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { saveFile } from '../../files/files.service.js';
import { agentLabel } from '../shared/agent-inputs.js';
import { photoEditOutcome, photoEditorForRun, preparePhotoEdit, type PreparedEdit } from './photo-edit.js';
import { drawSize, guessKind, imageInputSchema, imageOutputSchema, pictureLayerPatch, type ImageInput, type ImageOutput, type PictureKind } from './picture-layer.js';

function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c] ?? c);
}

/** A stand-in picture that says what it stands for, so nobody mistakes it for a real one. */
async function placeholder(kind: PictureKind, request: string): Promise<Buffer> {
  const { width, height } = drawSize(kind);
  const words = escapeXml(request.slice(0, 60));
  const svg =
    kind === 'background'
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3B5B8C"/><stop offset="0.6" stop-color="#C9825B"/><stop offset="1" stop-color="#3A2A22"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><text x="50%" y="88%" text-anchor="middle" font-family="sans-serif" font-size="30" fill="#FFFFFF" fill-opacity="0.75">Simulated picture · ${words}</text></svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><radialGradient id="g"><stop offset="0" stop-color="#FFE08A"/><stop offset="1" stop-color="#E07A2E"/></radialGradient></defs><circle cx="512" cy="512" r="380" fill="url(#g)"/><text x="512" y="530" text-anchor="middle" font-family="sans-serif" font-size="44" fill="#3A2A22">Simulated · ${words}</text></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * Fake: draws a labelled stand-in picture instead of calling an image model. A photo edit is
 * real with a fal.ai key; without one the simulated editor makes a labelled stand-in.
 */
export const imageAgent = defineAgent<ImageInput, ImageOutput, PreparedEdit | undefined>({
  id: 'image',
  needsOption: true,
  inputSchema: imageInputSchema,
  outputSchema: imageOutputSchema,
  async prepare(input, ctx) {
    // With a fal.ai key the edit is real even here: it uses fal.ai only.
    return input.edit ? preparePhotoEdit(input.edit, ctx, photoEditorForRun()) : undefined;
  },
  async run(input, ctx, prepared) {
    if (prepared) return photoEditOutcome(prepared, ctx);
    const doc = ctx.document;
    if (!doc) throw new AgentFailure('Chưa có thiết kế.');
    const request = input.request?.trim();
    if (!request) throw new AgentFailure('Bạn mô tả ảnh cần vẽ trong thẻ Image hoặc ô chat rồi chạy lại.');
    const kind = input.pictureKind ?? guessKind(request);
    const size = drawSize(kind);
    const file = await saveFile(ctx.tx, ctx.storage, await placeholder(kind, request), 'image/png', 'system', size);
    const { patch } = pictureLayerPatch(doc, { fileId: file.id, ...size, kind, name: `AI picture · ${request}`.slice(0, 60), note: AI_PICTURE_NOTES.simulated });
    return {
      resultNote: 'Đã vẽ một ảnh giả lập để bạn xem chỗ đặt',
      output: { pictureKind: kind, prompt: request },
      proposal: {
        label: agentLabel('image', kind === 'background' ? 'new background' : 'new object'),
        note: 'Ảnh giả lập: chưa có khoá fal.ai nên agent chỉ vẽ ảnh mẫu đúng chỗ và cỡ.',
        patch,
      },
    };
  },
});
