import { z } from 'zod';
import { RUBRIC_VERSION, uuidv7, type CriterionId } from '@thumbdesk/shared';
import { findProject } from '../../projects/projects.queries.js';
import { findReferences, type StandardReferenceRow } from '../../standards/standards.queries.js';
import { resolveProjectRubric, rubricName, type ProjectRubric } from '../../standards/standards.service.js';
import { AgentFailure, defineAgent, type AgentContext, type AnyAgentHandler } from '../agent-types.js';
import { insertBenchmarks, softDeleteBenchmarks } from '../agents.queries.js';

export type CriterionScores = Array<{ id: CriterionId; score: number }>;

/** Scores each reference picture on the rubric; null for a picture the scorer could not score completely. */
export type ReferenceScorer = (ctx: AgentContext, rubric: ProjectRubric, references: StandardReferenceRow[]) => Promise<Array<CriterionScores | null>>;

type Prepared =
  | { kind: 'nothing'; note: string }
  | { kind: 'scored'; rubric: ProjectRubric; items: Array<{ reference: StandardReferenceRow; criteria: CriterionScores | null }> };

/** Keeps each score inside 0..max and every criterion once; null unless all are there. */
export function checkScores(rubric: ProjectRubric, answer: Array<{ id: string; score: number }> | undefined): CriterionScores | null {
  const out: CriterionScores = [];
  for (const c of rubric.criteria) {
    const score = answer?.find((a) => a.id === c.id)?.score;
    if (score === undefined || !Number.isFinite(score)) return null;
    out.push({ id: c.id, score: Math.max(0, Math.min(c.max, Math.round(score))) });
  }
  return out;
}

/**
 * The research agent (docs/02 §1): scores the reference pictures of the project's topic
 * standard on the same criteria as the designs, so the Evaluate screen can compare them.
 * Pictures and the real results the user entered come from the standard; nothing is fetched.
 */
export function defineResearchAgent(options: { score: ReferenceScorer; isSimulated: boolean }): AnyAgentHandler {
  return defineAgent<Record<string, unknown>, { count: number }, Prepared>({
    id: 'research',
    needsOption: false,
    inputSchema: z.object({}).passthrough(),
    outputSchema: z.object({ count: z.number().int() }),
    async prepare(_input, ctx) {
      const rubric = await resolveProjectRubric(ctx.tx, ctx.project.standardId);
      if (!ctx.project.standardId || !rubric.standardVersionId) {
        return { kind: 'nothing', note: 'Chưa chọn chủ đề. Bạn chọn chủ đề ở thẻ 3 để có ảnh tham chiếu' };
      }
      const references = await findReferences(ctx.tx, ctx.project.standardId);
      if (references.length === 0) {
        return { kind: 'nothing', note: `Chủ đề ${rubric.standardName ?? ''} chưa có ảnh tham chiếu. Bạn thêm ở trang Standards` };
      }
      const scores = await options.score(ctx, rubric, references);
      return { kind: 'scored', rubric, items: references.map((reference, i) => ({ reference, criteria: scores[i] ?? null })) };
    },
    async run(_input, ctx, prepared) {
      if (prepared.kind === 'nothing') return { resultNote: prepared.note, output: { count: 0 } };
      const project = await findProject(ctx.tx, ctx.project.id);
      const now = await resolveProjectRubric(ctx.tx, project?.standardId ?? null);
      if (now.standardVersionId !== prepared.rubric.standardVersionId) {
        throw new AgentFailure('Chủ đề hoặc tiêu chí đã đổi trong lúc chấm. Bạn chạy lại Research agent.');
      }
      await softDeleteBenchmarks(ctx.tx, ctx.project.id);
      const rows = prepared.items.map(({ reference: r, criteria }) => ({
        id: uuidv7(),
        projectId: ctx.project.id,
        source: 'standard' as const,
        label: r.label,
        // The standard's own file: stored files never change, so no copy is needed.
        thumbnailFileId: r.fileId,
        metricKind: r.ctrBp !== null ? ('ctr' as const) : null,
        metricValueBp: r.ctrBp,
        scoreTotal: criteria ? criteria.reduce((sum, c) => sum + c.score, 0) : null,
        rubricVersion: criteria ? RUBRIC_VERSION : null,
        criteria,
        standardVersionId: prepared.rubric.standardVersionId,
        standardReferenceId: r.id,
        channelTitle: r.channelTitle,
        viewCount: r.viewCount,
        isSimulated: options.isSimulated,
        updatedBy: 'system',
      }));
      await insertBenchmarks(ctx.tx, rows);
      const scored = rows.filter((r) => r.scoreTotal !== null).length;
      const name = rubricName(prepared.rubric);
      return {
        resultNote: `Đã chấm ${scored} of ${rows.length} ảnh tham chiếu của chủ đề ${prepared.rubric.standardName ?? ''}${options.isSimulated ? ' (điểm giả lập)' : ''}`,
        output: { count: rows.length },
        event: { summary: `Scored ${scored} of ${rows.length} reference pictures on ${name}${options.isSimulated ? ' (simulated scores)' : ''}` },
      };
    },
  });
}
