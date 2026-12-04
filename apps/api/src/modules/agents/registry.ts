import type { AgentId } from '@thumbdesk/shared';
import type { AnyAgentHandler } from './agent-types.js';
import { briefAgent } from './brief/fake.js';
import { colorAgent } from './color/fake.js';
import { criticAgent } from './critic/fake.js';
import { cutoutAgent } from './cutout/fake.js';
import { ideaAgent } from './idea/fake.js';
import { layoutAgent } from './layout/fake.js';
import { researchAgent } from './research/fake.js';
import { retouchAgent } from './retouch/fake.js';
import { textAgent } from './text/fake.js';
import { uploadAgent } from './upload/fake.js';
import { copyrightAgent } from '../exports/copyright.agent.js';
import { exportAgent } from '../exports/export.agent.js';
import { testAgent } from '../ab-tests/test.agent.js';

/** Every agent behind the same AgentHandler interface. Replace a fake by swapping one entry. */
export const AGENTS: Record<AgentId, AnyAgentHandler> = {
  brief: briefAgent,
  cutout: cutoutAgent,
  research: researchAgent,
  idea: ideaAgent,
  layout: layoutAgent,
  text: textAgent,
  retouch: retouchAgent,
  color: colorAgent,
  critic: criticAgent,
  test: testAgent,
  export: exportAgent,
  copyright: copyrightAgent,
  upload: uploadAgent,
};
