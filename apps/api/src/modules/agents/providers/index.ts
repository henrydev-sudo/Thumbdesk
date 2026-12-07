import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { env } from '../../../env.js';
import { ownAiKey } from '../../ai-keys/ai-keys.cache.js';
import { createBridgeProvider } from '../../ai-gateway/ai-gateway.service.js';
import { canWorkerAnswer } from '../../ai-gateway/ai-gateway.worker.js';
import { createClaudeProvider } from './claude.js';
import { createClaudeSvgGenerator } from './claude-svg.js';
import { createFalGenerator, createFalPhotoEditor, createFalProvider, type PhotoEditModels } from './fal.js';
import type { ImageGenerator, ImageProvider, PhotoEditor } from './image-provider.js';
import { createLocalCutoutProvider, findLocalCutout } from './local-cutout.js';
import type { TextProvider } from './text-provider.js';
import { runScope } from '../run-scope.js';
import { currentSettings, withTraining } from '../settings-cache.js';

let textProvider: TextProvider | undefined;
let imageProvider: ImageProvider | undefined;
let imageGenerator: ImageGenerator | undefined;

/**
 * Providers on an organisation's own key (docs/09 section 8, question 4), by a hash of the key:
 * a changed key makes a new client, and the key itself is not a map key that could be logged.
 */
const ownKeyProviders = new Map<string, TextProvider | ImageProvider | ImageGenerator | PhotoEditor>();
let ownClaudeClient = (apiKey: string): Anthropic => new Anthropic({ apiKey });

function ownKeyed<T extends TextProvider | ImageProvider | ImageGenerator | PhotoEditor>(kind: string, key: string, make: () => T): T {
  const id = `${kind}:${createHash('sha256').update(key).digest('hex')}`;
  const found = ownKeyProviders.get(id);
  if (found) return found as T;
  const made = make();
  ownKeyProviders.set(id, made);
  return made;
}

/**
 * Inside an agent run, each request carries that agent's settings from the Agents page: its
 * model (its draft model for a draft request, when set) and, after its system prompt (`systemPrompt`, built-in or edited), its instructions
 * and examples.
 */
function withAgentSettings(base: TextProvider): TextProvider {
  return {
    generate(request) {
      const agentId = runScope.getStore()?.agentId;
      if (!agentId) return base.generate(request);
      const settings = currentSettings(agentId);
      const model = (request.isDraft ? settings.draftModel : null) ?? settings.textModel ?? request.model;
      return base.generate({ ...request, system: withTraining(request.system, settings), model });
    },
  };
}

export function getTextProvider(): TextProvider {
  return withAgentSettings(baseTextProvider());
}

function baseTextProvider(): TextProvider {
  // The organisation's own Claude key wins over the server's provider, the gateway included.
  const ownKey = ownAiKey('anthropic');
  if (ownKey) {
    return ownKeyed('claude', ownKey, () => createClaudeProvider({ model: env.CLAUDE_MODEL ?? '', client: ownClaudeClient(ownKey), isOwnKey: true }));
  }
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
  const ownKey = ownAiKey('fal');
  if (ownKey) return ownKeyed('fal-cutout', ownKey, () => createFalProvider({ credentials: ownKey, cutoutModel: env.FAL_CUTOUT_MODEL, isOwnKey: true }));
  if (!imageProvider && env.FAL_KEY) imageProvider = createFalProvider({ credentials: env.FAL_KEY, cutoutModel: env.FAL_CUTOUT_MODEL });
  if (!imageProvider) {
    const command = findLocalCutout(env.CUTOUT_COMMAND);
    if (!command) throw new Error('No background removal: set FAL_KEY or install the local cut-out program');
    imageProvider = createLocalCutoutProvider({ command });
  }
  return imageProvider;
}

/**
 * The model that draws new pictures for the Image agent: FLUX on fal.ai with the organisation's
 * own fal.ai key or the server's FAL_KEY, otherwise Claude drawing an SVG illustration through
 * the text provider (on the organisation's own Claude key when it has one).
 */
export function getImageGenerator(): ImageGenerator {
  const ownKey = ownAiKey('fal');
  if (ownKey) return ownKeyed('fal-image', ownKey, () => createFalGenerator({ credentials: ownKey, model: env.FAL_IMAGE_MODEL, isOwnKey: true }));
  if (!imageGenerator) {
    imageGenerator = env.FAL_KEY ? createFalGenerator({ credentials: env.FAL_KEY, model: env.FAL_IMAGE_MODEL }) : createClaudeSvgGenerator(getTextProvider);
  }
  return imageGenerator;
}

let photoEditor: PhotoEditor | undefined;
let ownPhotoEditor = (credentials: string): PhotoEditor => createFalPhotoEditor({ credentials, models: photoEditModels(), isOwnKey: true });

function photoEditModels(): PhotoEditModels {
  return { expand: env.FAL_EXPAND_MODEL, erase: env.FAL_ERASE_MODEL, upscale: env.FAL_UPSCALE_MODEL, face: env.FAL_FACE_MODEL, relight: env.FAL_RELIGHT_MODEL };
}

/**
 * The models behind the AI photo edits: fal.ai with the organisation's own fal.ai key, else the
 * server's FAL_KEY. Null when neither exists: the edits are then refused (docs/02 §6).
 */
export function getPhotoEditor(): PhotoEditor | null {
  const ownKey = ownAiKey('fal');
  if (ownKey) return ownKeyed('fal-edit', ownKey, () => ownPhotoEditor(ownKey));
  if (!env.FAL_KEY) return null;
  if (!photoEditor) photoEditor = createFalPhotoEditor({ credentials: env.FAL_KEY, models: photoEditModels() });
  return photoEditor;
}

/** Tests swap in stub providers; never used by app code. */
export function setProvidersForTests(providers: {
  text?: TextProvider;
  image?: ImageProvider;
  generator?: ImageGenerator;
  ownClaudeClient?: (apiKey: string) => Anthropic;
  photoEditor?: PhotoEditor;
  ownPhotoEditor?: (apiKey: string) => PhotoEditor;
}): void {
  if (providers.ownClaudeClient) {
    ownClaudeClient = providers.ownClaudeClient;
    ownKeyProviders.clear();
  }
  if (providers.ownPhotoEditor) {
    ownPhotoEditor = providers.ownPhotoEditor;
    ownKeyProviders.clear();
  }
  if (providers.photoEditor) photoEditor = providers.photoEditor;
  if (providers.text) textProvider = providers.text;
  if (providers.image) imageProvider = providers.image;
  if (providers.generator) imageGenerator = providers.generator;
}

export type { ImageGenerator, ImageProvider, PhotoEditor } from './image-provider.js';
export type { ProviderImage, TextProvider, TextRequest } from './text-provider.js';
