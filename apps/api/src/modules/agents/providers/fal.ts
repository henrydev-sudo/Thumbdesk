import { createFalClient } from '@fal-ai/client';
import { recordModelUsage } from '../usage-meter.js';
import { AgentFailure } from '../agent-types.js';
import type { ImageGenerator, ImageProvider, PhotoEditor } from './image-provider.js';

function dataUri(image: Buffer, mimeType: string): string {
  return `data:${mimeType};base64,${image.toString('base64')}`;
}

async function fromDataUriOrUrl(url: string): Promise<Buffer> {
  const match = /^data:[^;,]+;base64,(.*)$/s.exec(url);
  if (match?.[1]) return Buffer.from(match[1], 'base64');
  const response = await fetch(url);
  if (!response.ok) throw new AgentFailure('Không tải được kết quả tách nền từ fal.ai. Chạy lại.');
  return Buffer.from(await response.arrayBuffer());
}

/** ImageProvider on fal.ai. Photos are sent inline (sync mode) and not kept in fal's history. */
export function createFalProvider(options: { credentials: string; cutoutModel: string; isOwnKey?: boolean }): ImageProvider {
  const fal = createFalClient({ credentials: options.credentials });
  return {
    async subjectMask(image: Buffer, call?: { model?: string }): Promise<Buffer> {
      try {
        const model = call?.model ?? options.cutoutModel;
        const result = await fal.subscribe(model, {
          input: { image_url: dataUri(image, 'image/png'), mask_only: true, output_format: 'png', sync_mode: true },
        });
        // fal.ai is paid per request: one call, priced on the Admin page.
        recordModelUsage({ model });
        const data = result.data as { image?: { url?: string }; mask_image?: { url?: string } };
        const url = data.mask_image?.url ?? data.image?.url;
        if (!url) throw new AgentFailure('Dịch vụ tách nền không trả về kết quả. Bạn chạy lại.');
        return await fromDataUriOrUrl(url);
      } catch (error) {
        if (error instanceof AgentFailure) throw error;
        console.error('fal.ai cutout failed', error);
        throw new AgentFailure(
          options.isOwnKey
            ? 'Không tách nền được bằng khoá fal.ai của tổ chức. Bạn kiểm tra mạng rồi chạy lại. Nếu vẫn lỗi, chủ tổ chức kiểm tra khoá và số dư fal.ai ở trang Team.'
            : 'Không tách nền được: dịch vụ tách nền không trả lời. Bạn kiểm tra mạng rồi chạy lại. Nếu vẫn lỗi, bạn báo người cài ThumbDesk kiểm tra khoá của dịch vụ tách nền.',
        );
      }
    },
  };
}

/**
 * ImageGenerator on fal.ai (FLUX by default). The description goes inline (sync mode) and the
 * picture comes back in the answer, so nothing is kept in fal's request history. fal's safety
 * checker stays on; a picture it blanks out is refused rather than shown.
 */
export function createFalGenerator(options: { credentials: string; model: string; isOwnKey?: boolean }): ImageGenerator {
  const fal = createFalClient({ credentials: options.credentials });
  return {
    kind: 'photo',
    async generate({ prompt, width, height, model }) {
      let data: { images?: Array<{ url?: string }>; has_nsfw_concepts?: boolean[] };
      try {
        const used = model ?? options.model;
        const result = await fal.subscribe(used, {
          input: { prompt, image_size: { width, height }, num_images: 1, output_format: 'png', sync_mode: true, enable_safety_checker: true },
        });
        recordModelUsage({ model: used });
        data = result.data as typeof data;
      } catch (error) {
        console.error('fal.ai image generation failed', error);
        throw new AgentFailure(
          options.isOwnKey
            ? 'Không vẽ được ảnh bằng khoá fal.ai của tổ chức. Bạn kiểm tra mạng rồi chạy lại. Nếu vẫn lỗi, chủ tổ chức kiểm tra khoá và số dư fal.ai ở trang Team.'
            : 'Không vẽ được ảnh: dịch vụ vẽ ảnh không trả lời. Bạn kiểm tra mạng rồi chạy lại. Nếu vẫn lỗi, bạn báo người cài ThumbDesk kiểm tra khoá fal.ai và số dư.',
        );
      }
      if (data.has_nsfw_concepts?.[0]) throw new AgentFailure('Dịch vụ vẽ ảnh chặn kết quả này vì nội dung nhạy cảm. Bạn đổi mô tả rồi chạy lại.');
      const url = data.images?.[0]?.url;
      if (!url) throw new AgentFailure('Dịch vụ vẽ ảnh không trả về ảnh. Bạn chạy lại.');
      return fromDataUriOrUrl(url);
    },
  };
}

export type PhotoEditModels = { expand: string; erase: string; upscale: string; face: string; relight: string };

/** The picture in a fal.ai answer: one `image`, or the first of `images`. */
function resultUrl(data: unknown): string | undefined {
  const d = data as { image?: { url?: string }; images?: Array<{ url?: string }> };
  return d.image?.url ?? d.images?.[0]?.url;
}

/** fal.ai marks a result its safety checker blocked; the edit is then refused, not shown. */
function isFlagged(data: unknown): boolean {
  const flags = (data as { has_nsfw_concepts?: unknown }).has_nsfw_concepts;
  return Array.isArray(flags) && flags.some((f) => f === true);
}

export const BLOCKED_EDIT_MESSAGE = 'Dịch vụ sửa ảnh chặn kết quả này vì nội dung nhạy cảm. Ảnh của bạn không đổi. Bạn thử vùng khác hoặc yêu cầu khác.';

/**
 * PhotoEditor on fal.ai: one request per edit, priced per call on the Admin page. Only the
 * layer's picture (and, to remove something, the mask) is sent, inline. Results come back as
 * a link on fal's file store and are copied into ThumbDesk's storage at once.
 */
export function createFalPhotoEditor(options: { credentials: string; models: PhotoEditModels; isOwnKey?: boolean }): PhotoEditor {
  const fal = createFalClient({ credentials: options.credentials });
  const call = async (model: string, input: Record<string, unknown>): Promise<Buffer> => {
    let data: unknown;
    try {
      const result = await fal.subscribe(model, { input });
      // fal.ai is paid per request: one call, priced on the Admin page.
      recordModelUsage({ model });
      data = result.data;
    } catch (error) {
      console.error('fal.ai photo edit failed', error);
      // A request the model's safety checker refused comes back as an error that says so.
      if (/nsfw|safety|content (policy|moderation)|flagged/i.test(JSON.stringify((error as { body?: unknown }).body ?? '') + String(error))) throw new AgentFailure(BLOCKED_EDIT_MESSAGE);
      throw new AgentFailure(
        options.isOwnKey
          ? 'Không sửa được ảnh bằng khoá fal.ai của tổ chức. Bạn kiểm tra mạng rồi chạy lại. Nếu vẫn lỗi, chủ tổ chức kiểm tra khoá và số dư fal.ai ở trang Team.'
          : 'Không sửa được ảnh: dịch vụ sửa ảnh không trả lời. Bạn kiểm tra mạng rồi chạy lại. Nếu vẫn lỗi, bạn báo người cài ThumbDesk kiểm tra khoá fal.ai và số dư.',
      );
    }
    if (isFlagged(data)) throw new AgentFailure(BLOCKED_EDIT_MESSAGE);
    const url = resultUrl(data);
    if (!url) throw new AgentFailure('Dịch vụ sửa ảnh không trả về ảnh. Bạn chạy lại.');
    return fromDataUriOrUrl(url);
  };
  return {
    kind: 'model',
    expand: ({ image, width, height, canvas, place }) =>
      call(options.models.expand, {
        image_url: dataUri(image, 'image/png'),
        canvas_size: [canvas.width, canvas.height],
        original_image_size: [width, height],
        original_image_location: [place.x, place.y],
      }),
    erase: ({ image, mask }) => call(options.models.erase, { image_url: dataUri(image, 'image/png'), mask_url: dataUri(mask, 'image/png'), mask_type: 'manual' }),
    upscale: ({ image }) =>
      call(options.models.upscale, {
        image_url: dataUri(image, 'image/png'),
        upscale_factor: 2,
        prompt: 'sharp, detailed, high quality photo',
        // Low creativity: sharper, not a different picture.
        creativity: 0.2,
        resemblance: 0.8,
        enable_safety_checker: true,
      }),
    instruct: ({ image, prompt, kind }) =>
      call(kind === 'relight' ? options.models.relight : options.models.face, { image_url: dataUri(image, 'image/png'), prompt, safety_tolerance: '2', output_format: 'png', num_images: 1 }),
  };
}
