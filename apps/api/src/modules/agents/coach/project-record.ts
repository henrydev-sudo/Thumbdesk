import { AGENT_META, type AgentId } from '@thumbdesk/shared';
import { findAbTestArms, findLatestAbTest } from '../../ab-tests/ab-tests.queries.js';
import { findOptionEvaluations, findSimulatedEvaluationIds } from '../../evaluations/evaluations.queries.js';
import { findProjectEvents } from '../../history/history.queries.js';
import { findLessonsByIds, findProjectRunsWithDecisions, findScopeLessons, type LessonRow } from '../../lessons/lessons.queries.js';
import { findOptions } from '../../projects/projects.queries.js';
import type { AgentContext } from '../agent-types.js';
import { mainText } from '../shared/design-helpers.js';

/** The most rows of each kind the coach reads, newest kept, so the prompt stays short. */
const MAX_ROWS = 40;

export type ProjectRecord = {
  text: string;
  /** Proposals the user decided, real scores, the user's own edits and real test results. */
  signalCount: number;
  /** Lessons of this channel and topic in any state, so none is proposed twice. */
  known: LessonRow[];
};

const label = (agentId: AgentId) => AGENT_META[agentId].label;
const quote = (s: string) => `"${s.replace(/\s+/g, ' ').trim().slice(0, 300)}"`;

/**
 * What happened while this thumbnail was made, as plain text: what the agents proposed and
 * what the user did with it, the user's own edits, the scores, and the test result. Only
 * facts stored by the app go in; simulated scores and simulated tests are left out, because
 * nothing can be learned from numbers that were made up.
 */
export async function projectRecord(ctx: AgentContext): Promise<ProjectRecord> {
  const { tx, project } = ctx;
  const [options, runs, events, known, abTest] = await Promise.all([
    findOptions(tx, project.id),
    findProjectRunsWithDecisions(tx, project.id),
    findProjectEvents(tx, project.id),
    findScopeLessons(tx, project.channelId, project.standardId),
    findLatestAbTest(tx, project.id),
  ]);
  const labelOf = new Map(options.map((o) => [o.id, o.label]));
  let signalCount = 0;
  const parts: string[] = [];

  parts.push(
    `Options made:\n${
      options
        .slice(-9)
        .map((o) => `- ${o.label}: text ${quote(mainText(o.document)?.text ?? '')}${o.id === project.selectedOptionId ? ' (the one the user worked on)' : ''}${o.id === project.approvedOptionId ? ' (approved for export)' : ''}`)
        .join('\n') || '- none'
    }`,
  );

  const usedIds = [...new Set(runs.flatMap((r) => r.lessonIds))];
  const usedText = new Map((await findLessonsByIds(tx, usedIds)).map((l) => [l.id, l.text]));
  const proposals = runs.filter((r) => r.proposal?.patch).slice(-MAX_ROWS);
  if (proposals.length > 0) {
    parts.push(
      `Agent proposals and what the user did with each, oldest first:\n${proposals
        .map((r) => {
          const request = typeof r.input.request === 'string' && r.input.request.trim() ? `; the user had asked: ${quote(r.input.request)}` : '';
          const lessons = r.lessonIds.map((id) => usedText.get(id)).filter(Boolean);
          if (r.decision) signalCount += 1;
          return `- ${label(r.agentId)}: ${quote(r.proposal?.label ?? '')}, note ${quote(r.proposal?.note ?? '')}${request} -> ${r.decision ? r.decision.toUpperCase() : 'not decided'}${
            lessons.length > 0 ? ` (lessons in its prompt: ${lessons.map((t) => quote(t ?? '')).join('; ')})` : ''
          }`;
        })
        .join('\n')}`,
    );
  }

  const asked = events.filter((e) => e.actorType === 'user' && (e.action === 'request' || e.action === 'asked')).slice(-MAX_ROWS);
  if (asked.length > 0) parts.push(`What the user asked the team in chat:\n${asked.map((e) => `- ${e.summary}`).join('\n')}`);

  const edits = events.filter((e) => e.actorType === 'user' && e.action === 'manual_edit').slice(-MAX_ROWS);
  if (edits.length > 0) {
    signalCount += 1;
    parts.push(`The user's own edits on the design (what the agents left for the user to fix), oldest first:\n${edits.map((e) => `- ${e.optionId ? `${labelOf.get(e.optionId) ?? '?'}: ` : ''}${e.summary}`).join('\n')}`);
  }

  const scoredOptionId = project.approvedOptionId ?? project.selectedOptionId;
  if (scoredOptionId) {
    const all = await findOptionEvaluations(tx, scoredOptionId);
    const simulated = await findSimulatedEvaluationIds(tx, all.map((e) => e.id));
    const real = all.filter((e) => !simulated.has(e.id));
    const first = real[0];
    const last = real.at(-1);
    if (first && last) {
      signalCount += 1;
      const line = (e: typeof first) => `${e.total}/100 (${e.criteria.map((c) => `${c.label} ${c.score}/${c.max}`).join(', ')})`;
      const weak = [...last.criteria].sort((a, b) => a.score / a.max - b.score / b.max).slice(0, 3);
      parts.push(
        `Critic scores of option ${labelOf.get(scoredOptionId) ?? '?'}: ${real.length} scorings.\n- first: ${line(first)}${real.length > 1 ? `\n- last: ${line(last)}` : ''}\n- weakest in the last scoring: ${weak
          .map((c) => `${c.label} ${c.score}/${c.max}, the critic's reason ${quote(c.reason)}`)
          .join('; ')}`,
      );
    } else if (all.length > 0) {
      parts.push('Critic scores: only simulated ones exist. Do not learn from scores.');
    }
  }
  parts.push(project.approvedAt ? `The user approved option ${labelOf.get(project.approvedOptionId ?? '') ?? '?'} for export.` : 'The thumbnail is not approved yet.');

  if (abTest && !abTest.isSimulated && abTest.resultsEnteredAt) {
    const arms = await findAbTestArms(tx, abTest.id);
    signalCount += 1;
    parts.push(
      `Real YouTube test result, entered by the user:\n${arms
        .map((a) => `- option ${labelOf.get(a.optionId) ?? '?'}: ${a.watchTimeShareBp !== null ? `watch time share ${(a.watchTimeShareBp / 100).toFixed(1)}%` : 'no share entered'}${a.ctrBp !== null ? `, CTR ${(a.ctrBp / 100).toFixed(1)}%` : ''}${a.optionId === abTest.winnerOptionId ? ' (winner)' : ''}`)
        .join('\n')}`,
    );
  }

  const inState = (status: LessonRow['status']) => known.filter((l) => l.status === status);
  const list = (rows: LessonRow[]) => rows.map((l) => `- [${l.channelId ? 'channel' : 'topic'}] ${l.text}`).join('\n');
  if (inState('kept').length > 0) parts.push(`Lessons already in use (do not repeat them):\n${list(inState('kept'))}`);
  if (inState('proposed').length > 0) parts.push(`Lessons already proposed and waiting for the user (do not repeat them):\n${list(inState('proposed'))}`);
  if (inState('discarded').length > 0) parts.push(`Lessons the user rejected (never propose these or the same idea in other words):\n${list(inState('discarded').slice(0, MAX_ROWS))}`);

  return { text: parts.join('\n\n'), signalCount, known };
}
