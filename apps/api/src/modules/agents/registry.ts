import { AGENT_META, isActiveAgentId, type ActiveAgentId, type AgentId } from '@thumbdesk/shared';
import { AppError } from '../../lib/app-error.js';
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
  // Drawing needs fal.ai; without FAL_KEY the agent stays simulated even when named.
  image: { fake: fakeImage, real: env.FAL_KEY ? realImage : undefined },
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
 * is on this machine, and the Image agent when there is a fal.ai key and the Claude agents are
 * real (it needs both), so turning it on needs no change to REAL_AGENTS.
 */
export function effectiveRealAgents(settings: { realAgents: readonly RealAgentChoice[]; hasLocalCutout: boolean; hasFalKey: boolean }): RealAgentChoice[] {
  const agents = [...settings.realAgents];
  if (settings.hasLocalCutout && !agents.includes('cutout')) agents.push('cutout');
  const hasClaudeAgent = agents.some((a) => a !== 'cutout' && a !== 'image');
  if (settings.hasFalKey && hasClaudeAgent && !agents.includes('image')) agents.push('image');
  return agents;
}

/** Every agent behind the same AgentHandler interface, chosen once at start-up. */
export const AGENTS: Record<ActiveAgentId, AnyAgentHandler> = pickAgents(
  effectiveRealAgents({ realAgents: env.REAL_AGENTS, hasLocalCutout: Boolean(findLocalCutout(env.CUTOUT_COMMAND)), hasFalKey: Boolean(env.FAL_KEY) }),
);

/** The handler for an agent id read from a request or a stored run; retired agents no longer run. */
export function handlerFor(agentId: AgentId): AnyAgentHandler {
  if (!isActiveAgentId(agentId)) throw new AppError('VALIDATION_FAILED', `${AGENT_META[agentId].label} đã gỡ khỏi phần mềm.`);
  return AGENTS[agentId];
}

/** Agents whose results are simulated in this run of the server, for the UI and logs. */
export function fakeAgentIds(): ActiveAgentId[] {
  return (Object.keys(AGENTS) as ActiveAgentId[]).filter((id) => AGENTS[id].isFake);
}
