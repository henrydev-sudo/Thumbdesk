import { LESSON_AGENT_IDS, MAX_LESSONS_PER_RUN, uuidv7, type LessonAgentId } from '@thumbdesk/shared';
import { z } from 'zod';
import { insertLessons, type LessonRow } from '../../lessons/lessons.queries.js';
import type { AgentContext, AgentOutcome } from '../agent-types.js';

export const coachOutputSchema = z.object({ proposedCount: z.number().int(), lessonIds: z.array(z.string()) });
export type CoachOutput = z.infer<typeof coachOutputSchema>;

export type DraftLesson = { scope: 'channel' | 'topic'; agentId: string; text: string; evidence: string };

const same = (a: string, b: string) => a.trim().toLowerCase().replace(/[\s.]+$/g, '') === b.trim().toLowerCase().replace(/[\s.]+$/g, '');

/**
 * Stores what the coach drafted as proposals: nothing is in use until the user keeps it
 * (trust rule 4). Drafts that are too short, too long, or already known are dropped, and a
 * topic lesson for a project without a topic becomes a channel lesson.
 */
export async function saveProposedLessons(ctx: AgentContext, drafts: DraftLesson[], known: LessonRow[], summary: string): Promise<AgentOutcome<CoachOutput>> {
  const accepted: DraftLesson[] = [];
  for (const draft of drafts) {
    const text = draft.text.replace(/\s+/g, ' ').trim();
    if (text.length < 8 || text.length > 240) continue;
    if (known.some((l) => same(l.text, text)) || accepted.some((l) => same(l.text, text))) continue;
    accepted.push({ ...draft, text, evidence: draft.evidence.replace(/\s+/g, ' ').trim().slice(0, 300) });
    if (accepted.length === MAX_LESSONS_PER_RUN) break;
  }
  const rows = await insertLessons(
    ctx.tx,
    accepted.map((l) => {
      const isTopic = l.scope === 'topic' && ctx.project.standardId !== null;
      return {
        id: uuidv7(),
        channelId: isTopic ? null : ctx.project.channelId,
        standardId: isTopic ? ctx.project.standardId : null,
        agentId: (LESSON_AGENT_IDS as readonly string[]).includes(l.agentId) ? (l.agentId as LessonAgentId) : null,
        text: l.text,
        evidence: l.evidence,
        origin: 'agent' as const,
        status: 'proposed' as const,
        sourceProjectId: ctx.project.id,
        sourceRunId: ctx.runId,
        updatedBy: 'system',
      };
    }),
  );
  return {
    resultNote: rows.length > 0 ? `Đề xuất ${rows.length} bài học. Bạn giữ hoặc bỏ từng bài.` : summary.trim() || 'Chưa rút được bài học mới từ thumbnail này.',
    output: { proposedCount: rows.length, lessonIds: rows.map((r) => r.id) },
    event: { summary: rows.length > 0 ? `Proposed ${rows.length} lessons from this thumbnail; none is in use until the user keeps it` : 'Read this thumbnail’s record; no new lesson to propose' },
  };
}
