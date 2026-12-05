import { z } from 'zod';
import { ideaReferenceLabel, RUBRIC_VERSION, uuidv7, type CriterionId } from '@thumbdesk/shared';
import { findProject } from '../../projects/projects.queries.js';
import { findIdeaReference, softDeleteIdeaBenchmarks, type IdeaReferenceRow } from '../../resources/resources.queries.js';
import { findReferences, type StandardReferenceRow } from '../../standards/standards.queries.js';
import { resolveProjectRubric, rubricName, type ProjectRubric } from '../../standards/standards.service.js';
import { AgentFailure, defineAgent, type AgentContext, type AnyAgentHandler } from '../agent-types.js';
import { insertBenchmarks, softDeleteBenchmarks } from '../agents.queries.js';

export type CriterionScores = Array<{ id: CriterionId; score: number }>;

/** Scores each reference picture on the rubric; null for a picture the scorer could not score completely. */
export type ReferenceScorer = (ctx: AgentContext, rubric: ProjectRubric, references: StandardReferenceRow[]) => Promise<Array<CriterionScores | null>>;

/** One idea reference scored on the rubric, with a sentence per criterion on what the picture does; null when incomplete. */
export type NotedScores = Array<{ id: CriterionId; score: number; note: string }>;
export type IdeaReferenceScorer = (ctx: AgentContext, rubric: ProjectRubric, reference: IdeaReferenceRow) => Promise<NotedScores | null>;

/** Input of a run that scores one of the project's idea references instead of the topic's pictures. */
const ideaReferenceInput = z.object({ mode: z.literal('idea_reference'), ideaReferenceId: z.string().uuid() });

type Prepared =
  | { kind: 'idea'; rubric: ProjectRubric; reference: IdeaReferenceRow; criteria: NotedScores }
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
/** Like checkScores, and every criterion needs its sentence. */
export function checkNotedScores(rubric: ProjectRubric, answer: Array<{ id: string; score: number; note: string }> | undefined): NotedScores | null {
  const scores = checkScores(rubric, answer);
  if (!scores) return null;
  const out: NotedScores = [];
  for (const s of scores) {
    const note = answer?.find((a) => a.id === s.id)?.note.trim().slice(0, 300);
    if (!note) return null;
    out.push({ ...s, note });
  }
  return out;
}

export function defineResearchAgent(options: { score: ReferenceScorer; scoreIdeaReference: IdeaReferenceScorer; isSimulated: boolean }): AnyAgentHandler {
  return defineAgent<Record<string, unknown>, { count: number }, Prepared>({
    id: 'research',
    needsOption: false,
    inputSchema: z.object({}).passthrough(),
    outputSchema: z.object({ count: z.number().int() }),
    async prepare(input, ctx) {
      const rubric = await resolveProjectRubric(ctx.tx, ctx.project.standardId);
      const one = ideaReferenceInput.safeParse(input);
      if (one.success) {
        // An idea reference is scored on the project's criteria: the topic's, or the built-in ones.
        const reference = await findIdeaReference(ctx.tx, one.data.ideaReferenceId);
        if (!reference || reference.projectId !== ctx.project.id) throw new AgentFailure('Mẫu này không còn trong danh sách. Bạn chọn mẫu khác.');
        const criteria = await options.scoreIdeaReference(ctx, rubric, reference);
        if (!criteria) throw new AgentFailure('Research agent trả điểm thiếu tiêu chí hoặc thiếu nhận xét. Bạn chạy lại.');
        return { kind: 'idea', rubric, reference, criteria };
      }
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
      if (prepared.kind === 'idea') {
        const reference = await findIdeaReference(ctx.tx, prepared.reference.id);
        if (!reference) throw new AgentFailure('Mẫu đã bị gỡ trong lúc chấm.');
        const total = prepared.criteria.reduce((sum, c) => sum + c.score, 0);
        const label = ideaReferenceLabel(reference).slice(0, 120);
        await softDeleteIdeaBenchmarks(ctx.tx, reference.id);
        await insertBenchmarks(ctx.tx, [
          {
            id: uuidv7(),
            projectId: ctx.project.id,
            source: 'idea',
            label,
            thumbnailFileId: reference.fileId,
            metricKind: null,
            metricValueBp: null,
            scoreTotal: total,
            rubricVersion: RUBRIC_VERSION,
            criteria: prepared.criteria,
            standardVersionId: prepared.rubric.standardVersionId,
            ideaReferenceId: reference.id,
            youtubeVideoId: reference.youtubeVideoId,
            channelTitle: reference.channelTitle,
            isSimulated: options.isSimulated,
            updatedBy: 'system',
          },
        ]);
        const name = rubricName(prepared.rubric);
        return {
          resultNote: `Mẫu "${label.slice(0, 60)}": ${total}/100 theo ${name}${options.isSimulated ? ' (điểm giả lập)' : ''}`,
          output: { count: 1 },
          event: { summary: `Scored idea reference "${label.slice(0, 80)}": ${total} of 100 on ${name}${options.isSimulated ? ' (simulated score)' : ''}` },
        };
      }
      // The topic's pictures are scored again; the project's own idea references keep their scores.
      await softDeleteBenchmarks(ctx.tx, ctx.project.id, { keepIdeaReferences: true });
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
