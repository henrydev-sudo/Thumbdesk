import { env } from '../../../env.js';
import { createBridgeProvider } from '../../ai-gateway/ai-gateway.service.js';
import { canWorkerAnswer } from '../../ai-gateway/ai-gateway.worker.js';
import { createClaudeProvider } from './claude.js';
import { createClaudeSvgGenerator } from './claude-svg.js';
import { createFalGenerator, createFalProvider } from './fal.js';
import type { ImageGenerator, ImageProvider } from './image-provider.js';
import { createLocalCutoutProvider, findLocalCutout } from './local-cutout.js';
import type { TextProvider } from './text-provider.js';
import { runScope } from '../run-scope.js';
import { currentSettings, recordPrompt, withTraining } from '../settings-cache.js';

let textProvider: TextProvider | undefined;
let imageProvider: ImageProvider | undefined;
let imageGenerator: ImageGenerator | undefined;

/**
 * Inside an agent run, each request carries that agent's settings from the Agents page: its
 * model and, after the built-in system prompt, its instructions and examples.
 */
function withAgentSettings(base: TextProvider): TextProvider {
  return {
    generate(request) {
      const agentId = runScope.getStore()?.agentId;
      if (!agentId) return base.generate(request);
      recordPrompt(agentId, request.purpose, request.system);
      const settings = currentSettings(agentId);
      return base.generate({ ...request, system: withTraining(request.system, settings), model: settings.textModel ?? request.model });
    },
  };
}

export function getTextProvider(): TextProvider {
  return withAgentSettings(baseTextProvider());
}

function baseTextProvider(): TextProvider {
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
  if (!imageProvider && env.FAL_KEY) imageProvider = createFalProvider({ credentials: env.FAL_KEY, cutoutModel: env.FAL_CUTOUT_MODEL });
  if (!imageProvider) {
    const command = findLocalCutout(env.CUTOUT_COMMAND);
    if (!command) throw new Error('No background removal: set FAL_KEY or install the local cut-out program');
    imageProvider = createLocalCutoutProvider({ command });
  }
  return imageProvider;
}

/**
 * The model that draws new pictures for the Image agent: FLUX on fal.ai when FAL_KEY is set,
 * otherwise Claude drawing an SVG illustration through the text provider.
 */
export function getImageGenerator(): ImageGenerator {
  if (!imageGenerator) {
    imageGenerator = env.FAL_KEY ? createFalGenerator({ credentials: env.FAL_KEY, model: env.FAL_IMAGE_MODEL }) : createClaudeSvgGenerator(getTextProvider);
  }
  return imageGenerator;
}

/** Tests swap in stub providers; never used by app code. */
export function setProvidersForTests(providers: { text?: TextProvider; image?: ImageProvider; generator?: ImageGenerator }): void {
  if (providers.text) textProvider = providers.text;
  if (providers.image) imageProvider = providers.image;
  if (providers.generator) imageGenerator = providers.generator;
}

export type { ImageGenerator, ImageProvider } from './image-provider.js';
export type { ProviderImage, TextProvider, TextRequest } from './text-provider.js';
