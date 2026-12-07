import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { AgentFailure } from '../agent-types.js';
import type { TextProvider, TextRequest } from './text-provider.js';
import { recordModelUsage } from '../usage-meter.js';

/** Turns SDK errors into messages the user can act on (Vietnamese, docs/02 §3). */
function failureFor(error: unknown, isOwnKey: boolean): Error {
  if (error instanceof AgentFailure) return error;
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new AgentFailure(
      isOwnKey
        ? 'Khoá Claude của tổ chức không dùng được. Chủ tổ chức kiểm tra khoá ở trang Team.'
        : 'Khoá API của Claude không dùng được. Bạn báo người cài ThumbDesk kiểm tra khoá.',
    );
  }
  if (error instanceof Anthropic.RateLimitError) return new AgentFailure('Claude đang giới hạn lượt gọi. Chờ một lát rồi chạy lại.');
  if (error instanceof Anthropic.BadRequestError) return new AgentFailure('Claude không nhận yêu cầu này. Chạy lại; nếu vẫn lỗi, báo người quản trị.');
  if (error instanceof Anthropic.APIConnectionError) return new AgentFailure('Không kết nối được tới Claude. Kiểm tra mạng rồi chạy lại.');
  if (error instanceof Anthropic.APIError) return new AgentFailure('Claude đang gặp lỗi. Chạy lại sau ít phút.');
  return error instanceof Error ? error : new Error(String(error));
}

/** TextProvider on the Claude API: one structured-output request per agent step. */
export function createClaudeProvider(options: { model: string; client?: Anthropic; isOwnKey?: boolean }): TextProvider {
  const client = options.client ?? new Anthropic();
  return {
    async generate<T>(request: TextRequest<T>): Promise<T> {
      const content: Anthropic.Beta.BetaContentBlockParam[] = [];
      for (const image of request.images ?? []) {
        content.push({ type: 'text', text: image.caption });
        content.push({ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data.toString('base64') } });
      }
      content.push({ type: 'text', text: request.prompt });
      const model = request.model ?? options.model;
      if (!model) throw new AgentFailure('Chưa chọn model Claude cho agent này. Bạn chọn model ở trang Agents.');
      try {
        const response = await client.beta.messages.parse({
          model,
          max_tokens: request.maxTokens ?? 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: request.system,
          messages: [{ role: 'user', content }],
          output_config: { effort: request.effort ?? 'medium', format: betaZodOutputFormat(request.schema) },
        });
        // Counted before any check: a refused or cut answer was still paid for.
        recordModelUsage({
          model: response.model,
          inputTokens: response.usage.input_tokens,
          outputTokens: response.usage.output_tokens,
          cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
        });
        if (response.stop_reason === 'refusal') {
          throw new AgentFailure('Claude từ chối yêu cầu này. Đổi mô tả hoặc ảnh rồi chạy lại.');
        }
        if (response.stop_reason === 'max_tokens') throw new AgentFailure('Câu trả lời của Claude bị cắt giữa chừng. Chạy lại.');
        if (response.parsed_output === null || response.parsed_output === undefined) {
          throw new AgentFailure('Claude trả kết quả không đúng mẫu. Chạy lại.');
        }
        return response.parsed_output as T;
      } catch (error) {
        throw failureFor(error, options.isOwnKey ?? false);
      }
    },
  };
}
