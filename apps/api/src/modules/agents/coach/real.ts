import { LESSON_AGENT_IDS, MAX_LESSONS_PER_RUN } from '@thumbdesk/shared';
import { z } from 'zod';
import * as z4 from 'zod/v4';
import type { LessonRow } from '../../lessons/lessons.queries.js';
import { findStandard } from '../../standards/standards.queries.js';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { describeProject, SYSTEM_BASE } from '../shared/agent-inputs.js';
import { projectRecord } from './project-record.js';
import { coachOutputSchema, saveProposedLessons, type CoachOutput, type DraftLesson } from './save-lessons.js';

const answerSchema = z4.object({
  lessons: z4.array(
    z4.object({
      scope: z4.enum(['channel', 'topic']),
      agentId: z4.enum([...LESSON_AGENT_IDS, 'all']),
      text: z4.string(),
      evidence: z4.string(),
    }),
  ),
  summary: z4.string(),
});

type Prepared = { drafts: DraftLesson[]; known: LessonRow[]; summary: string };

/**
 * Real coach agent: reads what happened while a thumbnail was made and drafts lessons for
 * the design agents. It writes nothing that is in use: every lesson waits for the user's
 * Keep or Discard, and only kept lessons reach later prompts (docs/02 §8).
 */
export const coachAgent = defineAgent<Record<string, unknown>, CoachOutput, Prepared>({
  id: 'coach',
  needsOption: false,
  inputSchema: z.object({}).passthrough(),
  outputSchema: coachOutputSchema,
  async prepare(_input, ctx) {
    const record = await projectRecord(ctx);
    if (record.signalCount === 0) {
      throw new AgentFailure('Chưa có gì để học từ thumbnail này. Bạn giữ hoặc bỏ vài đề xuất của AI, chấm điểm, hoặc duyệt thiết kế rồi chạy lại.');
    }
    const topic = ctx.project.standardId ? await findStandard(ctx.tx, ctx.project.standardId) : undefined;
    const answer = await getTextProvider().generate({
      purpose: 'coach',
      system: `${SYSTEM_BASE}\nYou are the coach agent. After a thumbnail is made you read its record and write down what the design agents should do differently next time for this channel or this topic.`,
      prompt: `${await describeProject(ctx)}\nTopic: ${topic ? topic.name : 'none chosen'}\n\nThe record of this thumbnail:\n\n${record.text}\n\nWrite at most ${MAX_LESSONS_PER_RUN} lessons, and fewer when the record does not support more; an empty list is a good answer when nothing clear happened. A lesson is one rule a design agent can follow on the next thumbnail, in Vietnamese, one sentence, concrete (name the colour, size, position, wording style or number), and true beyond this one video.
Rules:
- Every lesson must rest on something in the record: a proposal the user discarded or kept, an edit the user made by hand after the agents, a criterion that stayed weak, or a real test result. Put that in "evidence": one Vietnamese sentence that says what happened.
- One event is weak evidence. Prefer what happened more than once, or what the user said in words.
- scope "channel": about this channel's look or voice (fonts, colours, how the host is shown, tone of the wording). scope "topic": about this kind of video (what viewers of the topic respond to).${topic ? '' : ' No topic is chosen, so use "channel" only.'}
- agentId: the agent that should follow it (brief: reading the request; idea: wording and concept of the options; layout: positions and sizes; text: wording and text style; color: colour and light), or "all".
- Do not repeat or reword a lesson that is in use, waiting, or rejected.
- Do not contradict the saved channel design identity, and do not write lessons about how to score: scoring is set by the topic standard.
- Do not write a lesson that only restates this video's request.
summary: one Vietnamese sentence for the user about what you found.`,
      schema: answerSchema,
      effort: 'medium',
    });
    return { drafts: answer.lessons, known: record.known, summary: answer.summary };
  },
  async run(_input, ctx, prepared) {
    return saveProposedLessons(ctx, prepared.drafts, prepared.known, prepared.summary);
  },
});
