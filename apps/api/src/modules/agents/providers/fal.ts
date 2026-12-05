import { createFalClient } from '@fal-ai/client';
import { AgentFailure } from '../agent-types.js';
import type { ImageProvider } from './image-provider.js';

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
export function createFalProvider(options: { credentials: string; cutoutModel: string }): ImageProvider {
  const fal = createFalClient({ credentials: options.credentials });
  return {
    async subjectMask(image: Buffer): Promise<Buffer> {
      try {
        const result = await fal.subscribe(options.cutoutModel, {
          input: { image_url: dataUri(image, 'image/png'), mask_only: true, output_format: 'png', sync_mode: true },
        });
        const data = result.data as { image?: { url?: string }; mask_image?: { url?: string } };
        const url = data.mask_image?.url ?? data.image?.url;
        if (!url) throw new AgentFailure('Dịch vụ tách nền không trả về kết quả. Bạn chạy lại.');
        return await fromDataUriOrUrl(url);
      } catch (error) {
        if (error instanceof AgentFailure) throw error;
        console.error('fal.ai cutout failed', error);
        throw new AgentFailure('Không tách nền được: dịch vụ tách nền không trả lời. Bạn kiểm tra mạng rồi chạy lại. Nếu vẫn lỗi, bạn báo người cài ThumbDesk kiểm tra khoá của dịch vụ tách nền.');
      }
    },
  };
}
