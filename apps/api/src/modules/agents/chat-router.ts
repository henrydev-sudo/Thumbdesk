import * as z4 from 'zod/v4';
import { PROPOSAL_AGENT_IDS, type ProposalAgentId } from '@thumbdesk/shared';
import { getTextProvider } from './providers/index.js';

/** Picks the agent for a free-text request from the Design screen. */
export type MessageRouter = (message: string) => Promise<ProposalAgentId>;

const RULES: Array<[RegExp, ProposalAgentId]> = [
  [/vẽ|tạo ảnh|ảnh mới|thêm ảnh|generate|draw|picture of|image of/i, 'image'],
  [/mặt|face|biểu cảm|expression/i, 'retouch'],
  [/chữ|text|word|tiêu đề|font/i, 'text'],
  [/sáng|tối|màu|light|bright|dark|colou?r|tông/i, 'color'],
  [/bố cục|layout|đổi bên|swap|mirror|lật/i, 'layout'],
  [/điểm|chấm|đánh giá|check|điện thoại|phone/i, 'critic'],
];

export const keywordRouter: MessageRouter = async (message) => RULES.find(([re]) => re.test(message))?.[1] ?? 'idea';

const ROUTER_GUIDE: Record<ProposalAgentId, string> = {
  idea: 'a different overall direction: new words and mood, another background photo',
  layout: 'where things sit: move, resize, swap sides, more space',
  text: 'the words on the thumbnail, their size, font, outline',
  retouch: "the character's face: bigger, closer, clearer expression",
  color: 'brightness, contrast, saturation, colour tone, text colours',
  critic: 'a check: can it be read on a phone, is it good enough',
  image: 'draw a brand-new picture that is not in the photos: a new background scene, or an object, animal, vehicle or effect to add',
};

const routeAnswer = z4.object({ agentId: z4.enum(PROPOSAL_AGENT_IDS) });

/**
 * A language model reads the request and names the agent. Only the agent id comes back,
 * so the message cannot make the app do anything an agent would not do anyway.
 */
export const modelRouter: MessageRouter = async (message) => {
  const answer = await getTextProvider().generate({
    purpose: 'chat.route',
    system: 'You route requests in a YouTube thumbnail design tool to one specialist agent. Answer with the agent id only.',
    prompt: `Agents:\n${PROPOSAL_AGENT_IDS.map((id) => `- ${id}: ${ROUTER_GUIDE[id]}`).join('\n')}\n\nThe user's request (usually Vietnamese): "${message}"\n\nWhich one agent should handle it? If none fits, pick idea.`,
    schema: routeAnswer,
    effort: 'low',
    maxTokens: 256,
  });
  return answer.agentId;
};
