import type { AgentId } from '@thumbdesk/shared';
import { env, type RealAgentChoice } from '../../env.js';
import type { AnyAgentHandler } from './agent-types.js';
import { briefAgent as fakeBrief } from './brief/fake.js';
import { briefAgent as realBrief } from './brief/real.js';
import { colorAgent as fakeColor } from './color/fake.js';
import { colorAgent as realColor } from './color/real.js';
import { criticAgent as fakeCritic } from './critic/fake.js';
import { criticAgent as realCritic } from './critic/real.js';
import { cutoutAgent as fakeCutout } from './cutout/fake.js';
import { cutoutAgent as realCutout } from './cutout/real.js';
import { ideaAgent as fakeIdea } from './idea/fake.js';
import { ideaAgent as realIdea } from './idea/real.js';
import { layoutAgent as fakeLayout } from './layout/fake.js';
import { layoutAgent as realLayout } from './layout/real.js';
import { researchAgent as fakeResearch } from './research/fake.js';
import { retouchAgent as fakeRetouch } from './retouch/fake.js';
import { retouchAgent as realRetouch } from './retouch/real.js';
import { textAgent as fakeText } from './text/fake.js';
import { textAgent as realText } from './text/real.js';
import { uploadAgent as fakeUpload } from './upload/fake.js';
import { copyrightAgent } from '../exports/copyright.agent.js';
import { exportAgent } from '../exports/export.agent.js';
import { testAgent } from '../ab-tests/test.agent.js';

type Pair = { fake: AnyAgentHandler; real?: AnyAgentHandler };

const PAIRS: Record<AgentId, Pair> = {
  brief: { fake: fakeBrief, real: realBrief },
  cutout: { fake: fakeCutout, real: realCutout },
  // Waits for the TubeIQ API address (open decision).
  research: { fake: fakeResearch },
  idea: { fake: fakeIdea, real: realIdea },
  layout: { fake: fakeLayout, real: realLayout },
  text: { fake: fakeText, real: realText },
  retouch: { fake: fakeRetouch, real: realRetouch },
  color: { fake: fakeColor, real: realColor },
  critic: { fake: fakeCritic, real: realCritic },
  // Simulated A/B test until the YouTube channel connection exists.
  test: { fake: testAgent },
  // Export and copyright do their work in code; they have no model behind them.
  export: { fake: exportAgent, real: exportAgent },
  copyright: { fake: copyrightAgent, real: copyrightAgent },
  // Waits for Google OAuth (open decision).
  upload: { fake: fakeUpload },
};

/** Real when REAL_AGENTS names the agent and a real implementation exists; otherwise the fake. */
export function pickAgents(realAgents: readonly RealAgentChoice[]): Record<AgentId, AnyAgentHandler> {
  const picked = {} as Record<AgentId, AnyAgentHandler>;
  for (const [id, pair] of Object.entries(PAIRS) as Array<[AgentId, Pair]>) {
    const isNamed = (realAgents as readonly string[]).includes(id);
    if (pair.real && (isNamed || pair.real === pair.fake)) picked[id] = pair.real;
    else picked[id] = { ...pair.fake, isFake: true };
  }
  return picked;
}

/** Every agent behind the same AgentHandler interface, chosen once at start-up. */
export const AGENTS: Record<AgentId, AnyAgentHandler> = pickAgents(env.REAL_AGENTS);

/** Agents whose results are simulated in this run of the server, for the UI and logs. */
export function fakeAgentIds(): AgentId[] {
  return (Object.keys(AGENTS) as AgentId[]).filter((id) => AGENTS[id].isFake);
}
