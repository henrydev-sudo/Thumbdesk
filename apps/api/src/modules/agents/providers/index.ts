import { env } from '../../../env.js';
import { createBridgeProvider } from '../../model-bridge/model-bridge.service.js';
import { createClaudeProvider } from './claude.js';
import { createFalProvider } from './fal.js';
import type { ImageProvider } from './image-provider.js';
import type { TextProvider } from './text-provider.js';
import { fetchYoutubeThumbnail, type ThumbnailFetcher } from './youtube-thumbnails.js';

let textProvider: TextProvider | undefined;
let imageProvider: ImageProvider | undefined;
let researchProvider: TextProvider | undefined;
let thumbnailFetcher: ThumbnailFetcher = fetchYoutubeThumbnail;

export function getTextProvider(): TextProvider {
  if (!textProvider && env.TEXT_PROVIDER === 'mcp-bridge') {
    textProvider = createBridgeProvider({ timeoutMs: env.MODEL_BRIDGE_TIMEOUT_MS });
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

/**
 * TubeIQ has no API address yet, so the research agent reads it through the model bridge:
 * a Claude session that has the TubeIQ tools answers the request. Always the bridge, even
 * when the other agents call the Claude API.
 */
export function getResearchProvider(): TextProvider {
  if (!researchProvider) researchProvider = createBridgeProvider({ timeoutMs: env.MODEL_BRIDGE_TIMEOUT_MS });
  return researchProvider;
}

export function getThumbnailFetcher(): ThumbnailFetcher {
  return thumbnailFetcher;
}

/** Tests swap in stub providers; never used by app code. */
export function setProvidersForTests(providers: { text?: TextProvider; image?: ImageProvider; research?: TextProvider; thumbnails?: ThumbnailFetcher }): void {
  if (providers.text) textProvider = providers.text;
  if (providers.image) imageProvider = providers.image;
  if (providers.research) researchProvider = providers.research;
  if (providers.thumbnails) thumbnailFetcher = providers.thumbnails;
}

export type { ImageProvider } from './image-provider.js';
export type { ProviderImage, TextProvider, TextRequest } from './text-provider.js';
export type { ThumbnailFetcher } from './youtube-thumbnails.js';
