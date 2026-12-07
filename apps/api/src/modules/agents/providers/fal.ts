import { createFalClient } from '@fal-ai/client';
import { recordModelUsage } from '../usage-meter.js';
import { AgentFailure } from '../agent-types.js';
import type { ImageGenerator, ImageProvider } from './image-provider.js';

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
