import type { ProposalAgentId } from '@thumbdesk/shared';

/** Picks the agent for a free-text request. Swap for a language-model classifier later. */
export type MessageRouter = (message: string) => Promise<ProposalAgentId>;

const RULES: Array<[RegExp, ProposalAgentId]> = [
  [/mặt|face|biểu cảm|expression/i, 'retouch'],
  [/chữ|text|word|tiêu đề|font/i, 'text'],
  [/sáng|tối|màu|light|bright|dark|colou?r|tông/i, 'color'],
  [/bố cục|layout|đổi bên|swap|mirror|lật/i, 'layout'],
  [/điểm|chấm|đánh giá|check|điện thoại|phone/i, 'critic'],
];

export const keywordRouter: MessageRouter = async (message) => RULES.find(([re]) => re.test(message))?.[1] ?? 'idea';
