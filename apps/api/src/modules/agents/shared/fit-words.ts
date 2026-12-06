import * as z4 from 'zod/v4';
import { AgentFailure } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import type { SystemPromptId } from '../system-prompts.js';
import { systemPrompt } from '../system-prompts.js';

/** Lines are joined and blank lines dropped, as the canvas shows them. */
export function tidyText(text: string): string {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, 200);
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

const shortenAnswer = z4.object({ texts: z4.array(z4.string()) });

/**
 * Keeps the brief's word limit without cutting a phrase in half (docs/08 #3): a text over the
 * limit goes back to the model once, to be rewritten whole within it. A text that is still too
 * long fails the run, so the user never gets words chopped into nonsense.
 */
export async function fitWords(texts: string[], maxWords: number, from: { purpose: string; system: SystemPromptId; context: string }): Promise<string[]> {
  const tidy = texts.map(tidyText);
  const over = tidy.map((t, i) => ({ t, i })).filter(({ t }) => countWords(t) > maxWords);
  if (over.length === 0) return tidy;
  const answer = await getTextProvider().generate({
    purpose: `${from.purpose}.shorten`,
    system: systemPrompt(from.system),
    prompt: `${from.context}\n\nThese thumbnail texts are longer than the limit of ${maxWords} words:\n${over.map(({ t }, n) => `${n + 1}. "${t.replace(/\n/g, ' ')}"`).join('\n')}\n\nRewrite each one, in the same order, as a complete phrase of at most ${maxWords} words in the same language, keeping its meaning and its hook. Never cut a phrase in the middle: say it in fewer words instead. texts: the rewritten texts, one per input.`,
    schema: shortenAnswer,
    effort: 'low',
  });
  const result = [...tidy];
  over.forEach(({ i }, n) => {
    const rewritten = tidyText(answer.texts[n] ?? '');
    if (!rewritten || countWords(rewritten) > maxWords) {
      throw new AgentFailure(`AI viết chữ dài hơn ${maxWords} từ cả khi được yêu cầu viết lại. Bạn chạy lại, hoặc tăng số từ tối đa trong brief.`);
    }
    result[i] = rewritten;
  });
  return result;
}
