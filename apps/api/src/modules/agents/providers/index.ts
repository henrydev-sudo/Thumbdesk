import { env } from '../../../env.js';
import { createBridgeProvider } from '../../ai-gateway/ai-gateway.service.js';
import { canWorkerAnswer } from '../../ai-gateway/ai-gateway.worker.js';
import { createClaudeProvider } from './claude.js';
import { createFalProvider } from './fal.js';
import type { ImageProvider } from './image-provider.js';
import type { TextProvider } from './text-provider.js';

let textProvider: TextProvider | undefined;
let imageProvider: ImageProvider | undefined;

export function getTextProvider(): TextProvider {
  if (!textProvider && env.TEXT_PROVIDER === 'mcp-bridge') {
    textProvider = createBridgeProvider({ timeoutMs: env.MODEL_BRIDGE_TIMEOUT_MS, connectGraceMs: env.AI_GATEWAY_CONNECT_GRACE_MS, canAnswerUnattended: canWorkerAnswer });
  }
  if (!textProvider) {
    if (!env.CLAUDE_MODEL) throw new Error('CLAUDE_MODEL is not set');
    textProvider = createClaudeProvider({ model: env.CLAUDE_MODEL });
  }
  return textProvider;
}

export function getImageProvider(): ImageProvider {
  if (!imageProvider) {
    if (!env.FAL_KEY) throw new Error('FAL_KEY is not set');
    imageProvider = createFalProvider({ credentials: env.FAL_KEY, cutoutModel: env.FAL_CUTOUT_MODEL });
  }
  return imageProvider;
}

/** Tests swap in stub providers; never used by app code. */
export function setProvidersForTests(providers: { text?: TextProvider; image?: ImageProvider }): void {
  if (providers.text) textProvider = providers.text;
  if (providers.image) imageProvider = providers.image;
}

export type { ImageProvider } from './image-provider.js';
export type { ProviderImage, TextProvider, TextRequest } from './text-provider.js';
