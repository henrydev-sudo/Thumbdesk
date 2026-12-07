import { AGENT_META, isActiveAgentId, photoEditOf, type ActiveAgentId, type AgentId } from '@thumbdesk/shared';
import { AppError } from '../../lib/app-error.js';
import { ownAiKey } from '../ai-keys/ai-keys.cache.js';
import { env, type RealAgentChoice } from '../../env.js';
import type { AnyAgentHandler } from './agent-types.js';
import { briefAgent as fakeBrief } from './brief/fake.js';
import { briefAgent as realBrief } from './brief/real.js';
import { coachAgent as fakeCoach } from './coach/fake.js';
import { coachAgent as realCoach } from './coach/real.js';
import { colorAgent as fakeColor } from './color/fake.js';
import { colorAgent as realColor } from './color/real.js';
import { criticAgent as fakeCritic } from './critic/fake.js';
import { criticAgent as realCritic } from './critic/real.js';
import { cutoutAgent as fakeCutout } from './cutout/fake.js';
import { cutoutAgent as realCutout } from './cutout/real.js';
import { imageAgent as fakeImage } from './image/fake.js';
import { imageAgent as realImage } from './image/real.js';
import { ideaAgent as fakeIdea } from './idea/fake.js';
import { ideaAgent as realIdea } from './idea/real.js';
import { layoutAgent as fakeLayout } from './layout/fake.js';
import { layoutAgent as realLayout } from './layout/real.js';
import { researchAgent as fakeResearch } from './research/fake.js';
import { researchAgent as realResearch } from './research/real.js';
import { retouchAgent as fakeRetouch } from './retouch/fake.js';
import { retouchAgent as realRetouch } from './retouch/real.js';
import { textAgent as fakeText } from './text/fake.js';
import { textAgent as realText } from './text/real.js';
import { copyrightAgent } from '../exports/copyright.agent.js';
import { exportAgent } from '../exports/export.agent.js';
import { testAgent } from '../ab-tests/test.agent.js';
import { findLocalCutout } from './providers/local-cutout.js';
import { currentSettings } from './settings-cache.js';

type Pair = { fake: AnyAgentHandler; real?: AnyAgentHandler };

const PAIRS: Record<ActiveAgentId, Pair> = {
  brief: { fake: fakeBrief, real: realBrief },
  cutout: { fake: fakeCutout, real: realCutout },
  research: { fake: fakeResearch, real: realResearch },
  idea: { fake: fakeIdea, real: realIdea },
  layout: { fake: fakeLayout, real: realLayout },
  text: { fake: fakeText, real: realText },
  retouch: { fake: fakeRetouch, real: realRetouch },
  color: { fake: fakeColor, real: realColor },
  critic: { fake: fakeCritic, real: realCritic },
  // Draws with fal.ai when FAL_KEY is set, otherwise Claude draws an SVG illustration.
  image: { fake: fakeImage, real: realImage },
  // Simulated A/B test until the YouTube channel connection exists.
  test: { fake: testAgent },
  // Export and copyright do their work in code; they have no model behind them.
  export: { fake: exportAgent, real: exportAgent },
  copyright: { fake: copyrightAgent, real: copyrightAgent },
  coach: { fake: fakeCoach, real: realCoach },
};

/** Real when REAL_AGENTS names the agent and a real implementation exists; otherwise the fake. */
export function pickAgents(realAgents: readonly RealAgentChoice[]): Record<ActiveAgentId, AnyAgentHandler> {
  const picked = {} as Record<ActiveAgentId, AnyAgentHandler>;
  for (const [id, pair] of Object.entries(PAIRS) as Array<[ActiveAgentId, Pair]>) {
    const isNamed = (realAgents as readonly string[]).includes(id);
    if (pair.real && (isNamed || pair.real === pair.fake)) picked[id] = pair.real;
    else picked[id] = { ...pair.fake, isFake: true };
  }
  return picked;
}

/**
 * REAL_AGENTS plus the agents that turn real by themselves: cut-outs when a cut-out program
 * is on this machine, and the Image agent when the Claude agents are real (it writes its
 * prompt with Claude, and draws with fal.ai or, without a key, with Claude), so turning it
 * on needs no change to REAL_AGENTS.
 */
export function effectiveRealAgents(settings: { realAgents: readonly RealAgentChoice[]; hasLocalCutout: boolean }): RealAgentChoice[] {
  const agents = [...settings.realAgents];
  if (settings.hasLocalCutout && !agents.includes('cutout')) agents.push('cutout');
  const hasClaudeAgent = agents.some((a) => a !== 'cutout' && a !== 'image');
  if (hasClaudeAgent && !agents.includes('image')) agents.push('image');
  return agents;
}

/** What the server's .env chose for every agent, at start-up. "auto" on the Agents page follows it. */
export const AGENTS: Record<ActiveAgentId, AnyAgentHandler> = pickAgents(
  effectiveRealAgents({ realAgents: env.REAL_AGENTS, hasLocalCutout: Boolean(findLocalCutout(env.CUTOUT_COMMAND)) }),
);

/** Agents that do their work in code, with no model to set. */
export const CODE_AGENT_IDS: readonly ActiveAgentId[] = ['export', 'copyright', 'test'];

/**
 * Whether this work runs on the organisation's own AI keys only (docs/09 section 8, question 4):
 * then it costs just the software fee. Claude agents need the Claude key; cut-outs the fal.ai
 * key; the Image agent draws with fal.ai, or with Claude when the server has no fal.ai key.
 */
export function usesOwnKeys(agentId: ActiveAgentId): boolean {
  if (CODE_AGENT_IDS.includes(agentId)) return false;
  if (agentId === 'cutout') return Boolean(ownAiKey('fal'));
  if (agentId === 'image') return Boolean(ownAiKey('fal')) || (Boolean(ownAiKey('anthropic')) && !env.FAL_KEY);
  return Boolean(ownAiKey('anthropic'));
}

/** AI photo edits run on fal.ai only: with the organisation's own fal.ai key they cost just the software fee. */
export function photoEditsUseOwnKey(): boolean {
  return Boolean(ownAiKey('fal'));
}

/** usesOwnKeys for one run: an Image agent run that edits a photo uses fal.ai only. */
export function usesOwnKeysFor(agentId: ActiveAgentId, input: unknown): boolean {
  return agentId === 'image' && photoEditOf(input) ? photoEditsUseOwnKey() : usesOwnKeys(agentId);
}

export const NO_FAL_KEY_FOR_EDITS = 'Chưa có khoá fal.ai nên chưa sửa ảnh bằng AI được. Chủ tổ chức thêm khoá fal.ai ở trang Team, hoặc người cài ThumbDesk đặt FAL_KEY.';

/**
 * AI photo edits use fal.ai only, so they are real whenever a fal.ai key is there (the
 * organisation's own or the server's FAL_KEY), whatever the Claude agents do.
 */
export function photoEditsAreReal(): boolean {
  return Boolean(env.FAL_KEY || ownAiKey('fal'));
}

/**
 * Whether the AI photo edits can run now (docs/02 §6, Image agent): real with a fal.ai key;
 * without one, labelled stand-ins while the Image agent is simulated, else refused with the
 * reason (the buttons are off).
 */
export function photoEditAvailability(): { isAvailable: boolean; isSimulated: boolean; reason: string | null } {
  if (photoEditsAreReal()) return { isAvailable: true, isSimulated: false, reason: null };
  if (!resolveAgent('image').isReal) return { isAvailable: true, isSimulated: true, reason: null };
  return { isAvailable: false, isSimulated: false, reason: NO_FAL_KEY_FOR_EDITS };
}

/** Why a real run is not possible on this server, or null when it is. */
export function realBlocker(agentId: ActiveAgentId): string | null {
  const pair = PAIRS[agentId];
  if (!pair.real) return 'Agent này chưa có bản chạy thật; nó chạy giả lập cho tới khi ThumbDesk nối kênh YouTube.';
  if (agentId === 'export' || agentId === 'copyright') return null;
  if (agentId === 'cutout') {
    return env.FAL_KEY || ownAiKey('fal') || findLocalCutout(env.CUTOUT_COMMAND) ? null : 'Máy chủ chưa có khoá fal.ai và chưa cài chương trình cắt nền, nên chỉ cắt giả lập được.';
  }
  if (ownAiKey('anthropic')) {
    return env.CLAUDE_MODEL || currentSettings(agentId).textModel ? null : 'Tổ chức có khoá Claude riêng nhưng agent này chưa có model. Bạn chọn model ở trang Agents.';
  }
  if (env.TEXT_PROVIDER === 'mcp-bridge') return null;
  if (!env.ANTHROPIC_API_KEY) return 'Máy chủ chưa có khoá API Claude, nên agent này chỉ chạy giả lập được.';
  if (!env.CLAUDE_MODEL) return 'Máy chủ chưa đặt model Claude mặc định, nên agent này chỉ chạy giả lập được.';
  return null;
}

export type ResolvedAgent = { handler: AnyAgentHandler; isReal: boolean; reason: string };

/** The handler an agent runs with now: the mode saved on the Agents page, else the .env choice. */
export function resolveAgent(agentId: ActiveAgentId): ResolvedAgent {
  const pair = PAIRS[agentId];
  const fake = { ...pair.fake, isFake: true };
  if (CODE_AGENT_IDS.includes(agentId)) {
    const handler = AGENTS[agentId];
    return { handler, isReal: !handler.isFake, reason: handler.isFake ? 'Chạy giả lập cho tới khi ThumbDesk nối kênh YouTube.' : 'Làm bằng code, không cần model.' };
  }
  const { mode } = currentSettings(agentId);
  const blocker = realBlocker(agentId);
  if (mode === 'simulated') return { handler: fake, isReal: false, reason: 'Bạn đặt agent này chạy giả lập.' };
  if (mode === 'real') {
    if (pair.real && !blocker) return { handler: pair.real, isReal: true, reason: 'Bạn bật chạy thật cho agent này.' };
    return { handler: fake, isReal: false, reason: blocker ?? 'Agent này chưa có bản chạy thật.' };
  }
  const handler = AGENTS[agentId];
  if (!handler.isFake) return { handler, isReal: true, reason: 'Theo cài đặt máy chủ: chạy thật.' };
  return { handler, isReal: false, reason: blocker ?? 'Theo cài đặt máy chủ: chạy giả lập. Bạn chọn Real để bật chạy thật.' };
}

/** The handler for an agent id read from a request or a stored run; retired agents no longer run. */
export function handlerFor(agentId: AgentId): AnyAgentHandler {
  if (!isActiveAgentId(agentId)) throw new AppError('VALIDATION_FAILED', `${AGENT_META[agentId].label} đã gỡ khỏi phần mềm.`);
  return resolveAgent(agentId).handler;
}

/** Agents whose results are simulated right now, for the UI and logs. */
export function fakeAgentIds(): ActiveAgentId[] {
  return (Object.keys(PAIRS) as ActiveAgentId[]).filter((id) => !resolveAgent(id).isReal);
}

/** Whether any agent that asks Claude runs for real now: the AI gateway is needed then. */
export function hasRealModelAgent(): boolean {
  return (Object.keys(PAIRS) as ActiveAgentId[]).some((id) => id !== 'cutout' && !CODE_AGENT_IDS.includes(id) && resolveAgent(id).isReal);
}
