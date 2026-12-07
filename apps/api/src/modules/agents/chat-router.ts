import * as z4 from 'zod/v4';
import { PROPOSAL_AGENT_IDS, type ProposalAgentId } from '@thumbdesk/shared';
import { getTextProvider } from './providers/index.js';

/** What the router knows besides the words: the project's own photos that are not in the design yet. */
export type RouteContext = { unusedPhotos: Array<{ fileName: string; layerKind: string }> };

/** Picks the agent for a free-text request from the Design screen. */
export type MessageRouter = (message: string, context?: RouteContext) => Promise<ProposalAgentId>;

const RULES: Array<[RegExp, ProposalAgentId]> = [
  [/vẽ|tạo ảnh|ảnh mới|thêm ảnh|generate|draw|picture of|image of/i, 'image'],
  [/mặt|face|biểu cảm|expression/i, 'retouch'],
  [/chữ|text|word|tiêu đề|font/i, 'text'],
  [/sáng|tối|màu|light|bright|dark|colou?r|tông/i, 'color'],
  [/bố cục|layout|đổi bên|swap|mirror|lật/i, 'layout'],
  [/điểm|chấm|đánh giá|check|điện thoại|phone/i, 'critic'],
];

/** Words of a file name, for matching a request against the user's own photos ("card-terminal.png" → card, terminal). */
function nameWords(fileName: string): string[] {
  return fileName
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 4 && !/^v?\d+$/.test(w));
}

/** True when the request names one of the user's photos that is not in the design yet. */
export function namesUnusedPhoto(message: string, context?: RouteContext): boolean {
  const text = message.toLowerCase();
  return (context?.unusedPhotos ?? []).some((p) => nameWords(p.fileName).some((w) => text.includes(w)));
}

export const keywordRouter: MessageRouter = async (message, context) => {
  const agentId = RULES.find(([re]) => re.test(message))?.[1] ?? 'idea';
  // Placing a photo the user already has comes before drawing a new one (docs/08 #6).
  return agentId === 'image' && namesUnusedPhoto(message, context) ? 'layout' : agentId;
};

const ROUTER_GUIDE: Record<ProposalAgentId, string> = {
  idea: 'a different overall direction: new words and mood, another background photo',
  layout: "where things sit: move, resize, swap sides, more space; also puts one of the user's own photos that is not in the design yet into it",
  text: 'the words on the thumbnail, their size, font, outline',
  retouch: "the character's face: bigger, closer, clearer expression",
  color: 'brightness, contrast, saturation, colour tone, curves, text colours',
  critic: 'a check: can it be read on a phone, is it good enough',
  image: "draw a brand-new picture that is not among the user's photos: a new background scene, or an object, animal, vehicle or effect to add",
};

const routeAnswer = z4.object({ agentId: z4.enum(PROPOSAL_AGENT_IDS) });

/**
 * A language model reads the request and names the agent. Only the agent id comes back,
 * so the message cannot make the app do anything an agent would not do anyway.
 */
export const modelRouter: MessageRouter = async (message, context) => {
  const unused = context?.unusedPhotos ?? [];
  const photos = unused.length > 0
    ? `\n\nThe user's own photos that are not in the design yet:\n${unused.map((p) => `- "${p.fileName}" (${p.layerKind})`).join('\n')}\nWhen the request asks to add something one of these photos shows, pick layout: it places the user's photo. Pick image only for something none of them shows.`
    : '';
  const answer = await getTextProvider().generate({
    purpose: 'chat.route',
    system: 'You route requests in a YouTube thumbnail design tool to one specialist agent. Answer with the agent id only.',
    prompt: `Agents:\n${PROPOSAL_AGENT_IDS.map((id) => `- ${id}: ${ROUTER_GUIDE[id]}`).join('\n')}${photos}\n\nThe user's request (usually Vietnamese): "${message}"\n\nWhich one agent should handle it? If none fits, pick idea.`,
    schema: routeAnswer,
    effort: 'low',
    maxTokens: 256,
  });
  // The model can still miss it; a request that names one of the unused photos never goes to drawing.
  return answer.agentId === 'image' && namesUnusedPhoto(message, context) ? 'layout' : answer.agentId;
};
