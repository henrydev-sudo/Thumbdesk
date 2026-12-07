import { setTimeout as delay } from 'node:timers/promises';
import {
  AGENT_META,
  applyPatch,
  PatchError,
  PROPOSAL_AGENT_IDS,
  TEAMS,
  type AgentId,
  type AgentRun,
  type AgentState,
  type DesignDocument,
  type DocumentPatch,
  type Layer,
  type Proposal,
  type ProposalAgentId,
  type TeamId,
  type TeamRun,
} from '@thumbdesk/shared';
import { isActiveAgentId, isCriterionGood, photoEditOf, priceKeyOfRun, uuidv7 } from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { briefStateOf } from '../../lib/brief-request.js';
import { storage } from '../../deps.js';
import { env } from '../../env.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { commitPatch } from '../design/design.service.js';
import { findOption } from '../design/design.queries.js';
import { appendEvent } from '../history/history.service.js';
import { listBenchmarks, listIdeaReferences, listSourceImages, requireProject } from '../projects/projects.service.js';
import { findLatestEvaluationForVersion } from '../evaluations/evaluations.queries.js';
import { findFiles } from '../files/files.queries.js';
import { AgentFailure, type AgentContext } from './agent-types.js';
import {
  failInterruptedRuns,
  findAgentRun,
  findAgentRunForUpdate,
  findAgentRuns,
  findLatestTeamRun,
  findRecentRuns,
  findRunningAgentRun,
  findRunningTeamRun,
  findTeamRun,
  findTeamRunForUpdate,
  insertAgentRun,
  insertTeamRun,
  isUniqueViolation,
  updateAgentRun,
  updateTeamRun,
  type AgentRunRow,
  type TeamRunRow,
} from './agents.queries.js';
import { keywordRouter, modelRouter, type MessageRouter } from './chat-router.js';
import { handlerFor, photoEditAvailability, usesOwnKeysFor } from './registry.js';
import { checkPhotoEditStart } from './image/photo-edit.js';
import { runScope } from './run-scope.js';
import { currentSettings } from './settings-cache.js';
import { cancelBridgeRequests } from '../ai-gateway/ai-gateway.service.js';
import { holdFor, recordRunCost, requireSpendable, settle } from '../credits/credits.service.js';
import { takeRunUsage } from './usage-meter.js';

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const BUSY_MESSAGE = 'Một agent khác đang chạy. Chờ agent đó xong rồi thử lại.';
const STOPPED_MESSAGE = 'Bạn đã dừng agent. Thiết kế không đổi.';

/** Runs and team runs the user asked to stop. The code working on them checks this set. */
const stopRequested = new Set<string>();

function throwIfStopped(runId: string): void {
  if (stopRequested.has(runId)) throw new AgentFailure(STOPPED_MESSAGE);
}

export function toRunDto(row: AgentRunRow): AgentRun {
  return {
    id: row.id,
    projectId: row.projectId,
    agentId: row.agentId,
    teamRunId: row.teamRunId,
    status: row.status,
    resultNote: row.resultNote,
    output: row.output ?? null,
    proposal: row.proposal ?? null,
    decision: row.decision,
    errorMessage: row.errorMessage,
    ideaReferenceId: typeof row.input?.ideaReferenceId === 'string' ? row.input.ideaReferenceId : null,
    photoEdit: row.agentId === 'image' ? photoEditOf(row.input) : null,
    startedAt: iso(row.startedAt),
    finishedAt: iso(row.finishedAt),
  };
}

export function toTeamDto(row: TeamRunRow): TeamRun {
  return {
    id: row.id,
    projectId: row.projectId,
    team: row.team,
    status: row.status,
    currentAgentId: row.currentAgentId,
    runIds: row.runIds,
    proposal: row.proposal ?? null,
    decision: row.decision,
    errorMessage: row.errorMessage,
    startedAt: row.startedAt.toISOString(),
    finishedAt: iso(row.finishedAt),
  };
}

function isProposalAgent(agentId: AgentId): boolean {
  return (PROPOSAL_AGENT_IDS as readonly AgentId[]).includes(agentId);
}

async function buildContext(tx: DbOrTx, run: AgentRunRow, userId: string, document: DesignDocument | undefined, usedLessonIds: Set<string>): Promise<AgentContext> {
  const project = await requireProject(tx, run.projectId);
  const option = run.optionId ? ((await findOption(tx, run.optionId)) ?? null) : null;
  const [sourceImages, benchmarks] = await Promise.all([listSourceImages(tx, run.projectId), listBenchmarks(tx, run.projectId)]);
  // Agents get a deep copy: nothing they do to it can reach the stored document.
  const doc = document ?? option?.document ?? null;
  const uploaded = new Set(sourceImages.map((s) => s.fileId));
  const otherPictures = [...new Set((doc?.layers ?? []).flatMap((l) => (l.kind === 'image' && !uploaded.has(l.fileId) ? [l.fileId] : [])))];
  const pictureSizes = new Map((await findFiles(tx, otherPictures)).flatMap((f) => (f.width && f.height ? [[f.id, { width: f.width, height: f.height }] as const] : [])));
  return {
    tx,
    storage,
    runId: run.id,
    userId,
    project,
    sourceImages,
    pictureSizes,
    benchmarks,
    option,
    document: doc ? (structuredClone(doc) as DesignDocument) : null,
    usedLessonIds,
  };
}

/** Runs one agent to completion. Never throws: failures are stored on the run. */
async function executeRun(runId: string, userId: string, document?: DesignDocument): Promise<AgentRunRow> {
  // Read once: whether this run works on the organisation's own AI keys (costs then are theirs).
  let isOwnKeyRun = false;
  try {
    const started = await findAgentRun(db, runId);
    if (!started) throw new Error('Run disappeared');
    isOwnKeyRun = isActiveAgentId(started.agentId) && usesOwnKeysFor(started.agentId, started.input);
    const handler = handlerFor(started.agentId);
    if (handler.isFake) await delay(env.FAKE_AGENT_DELAY_MS);
    throwIfStopped(runId);
    const input = handler.inputSchema.parse(started.input);
    let prepared: unknown;
    let preparedVersion: number | undefined;
    // Filled while the prompts are built, in prepare or in run.
    const usedLessonIds = new Set<string>();
    if (handler.prepare) {
      const readCtx = await buildContext(db, started, userId, document, usedLessonIds);
      if (handler.needsOption && (!readCtx.option || !readCtx.document)) throw new AgentFailure('Chưa chọn phương án để làm việc.');
      preparedVersion = readCtx.option?.documentVersion;
      // The scope tags the model requests this run makes, so stopping the run can drop them.
      prepared = await runScope.run({ projectId: started.projectId, runId, agentId: isActiveAgentId(started.agentId) ? started.agentId : undefined }, () => handler.prepare?.(input, readCtx));
      throwIfStopped(runId);
    }
    return await db.transaction(async (tx) => {
      const run = await findAgentRun(tx, runId);
      if (!run) throw new Error('Run disappeared');
      const ctx = await buildContext(tx, run, userId, document, usedLessonIds);
      if (handler.needsOption && (!ctx.option || !ctx.document)) throw new AgentFailure('Chưa chọn phương án để làm việc.');
      // Outside work was done on the document as it was then; refuse if it changed meanwhile.
      if (preparedVersion !== undefined && ctx.option?.documentVersion !== preparedVersion) {
        throw new AgentFailure('Thiết kế đã đổi trong lúc agent làm việc. Chạy lại agent.');
      }
      const outcome = await runScope.run({ projectId: run.projectId, runId, agentId: isActiveAgentId(run.agentId) ? run.agentId : undefined }, () => handler.run(input, ctx, prepared));
      handler.outputSchema.parse(outcome.output);
      let proposal: Proposal | null = null;
      if (outcome.proposal) {
        if (!ctx.option || !ctx.document) throw new AgentFailure('Đề xuất cần một phương án.');
        // A proposal must apply cleanly to the document it was made for.
        if (outcome.proposal.patch) applyPatch(ctx.document, outcome.proposal.patch);
        proposal = {
          agentId: run.agentId,
          label: outcome.proposal.label,
          note: outcome.proposal.note,
          optionId: ctx.option.id,
          baseVersion: ctx.option.documentVersion,
          patch: outcome.proposal.patch,
        };
      }
      if (outcome.event) {
        await appendEvent(tx, {
          projectId: run.projectId,
          optionId: outcome.event.optionId ?? null,
          actorType: 'agent',
          agentId: run.agentId,
          action: 'agent_result',
          summary: outcome.event.summary,
        });
      }
      // The credits held at the start are spent in the same transaction that finishes the run.
      const chargedMc = await settle(tx, { agentRunId: runId }, true);
      await recordRunCost(tx, runId, takeRunUsage(runId), chargedMc, isOwnKeyRun);
      return updateAgentRun(tx, runId, {
        status: 'done',
        output: outcome.output ?? null,
        resultNote: outcome.resultNote,
        proposal,
        lessonIds: [...usedLessonIds],
        finishedAt: new Date(),
        updatedBy: 'system',
      });
    });
  } catch (error) {
    const message =
      error instanceof AgentFailure
        ? error.message
        : error instanceof PatchError
          ? 'Đề xuất của agent không áp được vào thiết kế. Chạy lại agent.'
          : 'Agent gặp lỗi không mong muốn. Thử chạy lại.';
    if (!(error instanceof AgentFailure)) console.error(`agent run ${runId} failed`, error);
    return db.transaction(async (tx) => {
      // A failed or stopped run costs nothing: its hold goes back. The tokens are still recorded.
      await settle(tx, { agentRunId: runId }, false);
      await recordRunCost(tx, runId, takeRunUsage(runId), null, isOwnKeyRun);
      return updateAgentRun(tx, runId, { status: 'failed', errorMessage: message, finishedAt: new Date(), updatedBy: 'system' });
    });
  } finally {
    stopRequested.delete(runId);
  }
}

async function ensureIdle(projectId: string, exceptTeamRunId?: string): Promise<void> {
  const [team, run] = await Promise.all([findRunningTeamRun(db, projectId), findRunningAgentRun(db, projectId)]);
  if ((team && team.id !== exceptTeamRunId) || run || waitingForBrief.has(projectId)) throw new AppError('AGENT_BUSY', BUSY_MESSAGE);
}

async function resolveOptionId(projectId: string, agentId: AgentId, optionId: string | undefined): Promise<string | null> {
  const handler = handlerFor(agentId);
  const project = await requireProject(db, projectId);
  const chosen = optionId ?? (handler.needsOption ? project.selectedOptionId : null) ?? null;
  if (handler.needsOption && !chosen) throw new AppError('VALIDATION_FAILED', 'Chưa có phương án nào. Chạy "Create with AI" ở bước Resources trước.');
  if (chosen) {
    const option = await findOption(db, chosen);
    if (!option || option.projectId !== projectId) throw notFound('Design option');
  }
  return chosen;
}

async function insertRunningRun(input: {
  projectId: string;
  agentId: AgentId;
  optionId: string | null;
  input: Record<string, unknown>;
  teamRunId: string | null;
  userId: string;
}): Promise<AgentRunRow> {
  try {
    // The run and the hold on its price are one transaction: without credits the run never exists.
    return await db.transaction(async (tx) => {
      const run = await insertAgentRun(tx, {
      id: uuidv7(),
      projectId: input.projectId,
      agentId: input.agentId,
      teamRunId: input.teamRunId,
      optionId: input.optionId,
      status: 'running',
      input: input.input,
      settingsVersion: isActiveAgentId(input.agentId) ? currentSettings(input.agentId).version : null,
      startedAt: new Date(),
      updatedBy: input.userId,
      });
      await holdFor(tx, { agentRunId: run.id }, priceKeyOfRun(input.agentId, input.input), input.userId);
      return run;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('AGENT_BUSY', BUSY_MESSAGE);
    throw error;
  }
}

/** Agents whose prompt opens with the brief: an out-of-date brief is written again before they run. */
const READS_BRIEF: ReadonlySet<AgentId> = new Set<AgentId>(['research', 'idea', 'layout', 'text', 'retouch', 'color', 'critic', 'image']);

/**
 * Agents waiting for the brief to be written again, by project. Between the brief run and the
 * agent's own run no row is running for a moment; the agent state reports this one meanwhile,
 * so a screen following the work does not stop polling in that gap.
 */
const waitingForBrief = new Map<string, AgentId>();

/** True when the title or description changed after the brief was written (docs/02 §1). */
async function isBriefOutOfDate(projectId: string, agentId: AgentId, input: unknown): Promise<boolean> {
  if (!READS_BRIEF.has(agentId)) return false;
  // An AI photo edit changes one picture as asked; it does not read the brief.
  if (agentId === 'image' && photoEditOf(input)) return false;
  const project = await requireProject(db, projectId);
  return briefStateOf(project) === 'stale' && project.description.trim() !== '';
}

/**
 * Starts one agent in the background and returns the running run (poll GET /agent-runs/:id).
 * When the request changed since the brief was written, the brief agent runs first and the
 * returned run is that brief run; the asked agent starts as soon as the brief is done, and
 * does not start on an old brief if writing it fails.
 */
export async function startAgentRun(input: {
  projectId: string;
  agentId: AgentId;
  optionId?: string;
  input?: Record<string, unknown>;
  userId: string;
}): Promise<AgentRun> {
  const handler = handlerFor(input.agentId);
  const parsed = handler.inputSchema.safeParse(input.input ?? {});
  if (!parsed.success) throw new AppError('VALIDATION_FAILED', `Invalid input for ${AGENT_META[input.agentId].label}`);
  const optionId = await resolveOptionId(input.projectId, input.agentId, input.optionId);
  await ensureIdle(input.projectId);
  // An AI photo edit is refused here, before any credit is held: no fal.ai key, a layer it cannot work on.
  const edit = input.agentId === 'image' ? photoEditOf(input.input) : null;
  if (edit && optionId) await checkPhotoEditStart(db, optionId, edit);
  let runInput = (input.input ?? {}) as Record<string, unknown>;
  // "Fix with AI" on one criterion: the agent gets what the critic said, as in the fix team.
  if (runInput.mode === 'fix' && optionId) {
    const option = await findOption(db, optionId);
    const evaluation = option ? await findLatestEvaluationForVersion(db, optionId, option.documentVersion) : undefined;
    if (evaluation) runInput = { ...runInput, critique: critiqueFor(evaluation.criteria, input.agentId) };
  }
  const target = { projectId: input.projectId, agentId: input.agentId, optionId, input: runInput, teamRunId: null, userId: input.userId };
  if (await isBriefOutOfDate(input.projectId, input.agentId, runInput)) {
    // Both runs must be covered before the brief starts, so the asked agent is not refused after it.
    await requireSpendable(['brief', input.agentId], input.userId);
    const briefRun = await insertRunningRun({ projectId: input.projectId, agentId: 'brief', optionId: null, input: { reason: 'request_changed' }, teamRunId: null, userId: input.userId });
    waitingForBrief.set(input.projectId, input.agentId);
    void (async () => {
      let run: AgentRunRow | null = null;
      try {
        const brief = await executeRun(briefRun.id, input.userId);
        if (brief.status === 'done') run = await insertRunningRun(target);
      } finally {
        waitingForBrief.delete(input.projectId);
      }
      if (run) await executeRun(run.id, input.userId);
    })().catch((error: unknown) => console.error(`agent run after brief ${briefRun.id} crashed`, error));
    return toRunDto(briefRun);
  }
  const run = await insertRunningRun(target);
  void executeRun(run.id, input.userId).catch((error: unknown) => console.error(`agent run ${run.id} crashed`, error));
  return toRunDto(run);
}

/** `isOptional`: the team goes on when this step fails; its run shows the error. */
type TeamStep = { agentId: AgentId; input: Record<string, unknown>; isOptional?: boolean };

/** Idea references the create team reads by itself, so a link added without a note still counts. */
const MAX_TEAM_READINGS = 4;

/** The weak criteria one agent can fix, as lines the agent reads: label, score, the critic's reason. */
function critiqueFor(criteria: ReadonlyArray<{ label: string; score: number; max: number; reason: string; fixAgent: AgentId | null }>, agentId: AgentId): string {
  return criteria
    .filter((c) => c.fixAgent === agentId && !isCriterionGood(c))
    .map((c) => `- ${c.label} (${c.score}/${c.max}): ${c.reason}`)
    .join('\n');
}

/**
 * Scored references help but are not needed to make options: when research fails (the model
 * gives no answer), its run shows the error, the old scores stay, and the team goes on.
 */
const OPTIONAL_TEAM_STEPS: readonly AgentId[] = ['research'];

async function executeTeam(teamRunId: string, steps: TeamStep[], optionId: string | null, userId: string): Promise<void> {
  const team = await findTeamRun(db, teamRunId);
  if (!team) return;
  const option = optionId ? await findOption(db, optionId) : undefined;
  let document = option?.document;
  const patches: DocumentPatch = [];
  const runIds: string[] = [];
  for (const step of steps) {
    await updateTeamRun(db, teamRunId, { currentAgentId: step.agentId, updatedBy: 'system' });
    let run: AgentRunRow;
    try {
      run = await insertRunningRun({ projectId: team.projectId, agentId: step.agentId, optionId, input: step.input, teamRunId, userId });
    } catch (error) {
      // Credits spent elsewhere since the team started: the team ends with the reason.
      if (!(error instanceof AppError && error.code === 'CREDITS_EXHAUSTED')) throw error;
      await updateTeamRun(db, teamRunId, { status: 'failed', currentAgentId: null, errorMessage: error.message, finishedAt: new Date(), updatedBy: 'system' });
      return;
    }
    runIds.push(run.id);
    await updateTeamRun(db, teamRunId, { runIds: [...runIds], updatedBy: 'system' });
    const result = await executeRun(run.id, userId, document);
    if (stopRequested.delete(teamRunId)) {
      await updateTeamRun(db, teamRunId, { status: 'failed', currentAgentId: null, errorMessage: 'Bạn đã dừng đội agent. Thiết kế không đổi.', finishedAt: new Date(), updatedBy: 'system' });
      return;
    }
    if (result.status === 'failed' && (step.isOptional || OPTIONAL_TEAM_STEPS.includes(step.agentId))) continue;
    if (result.status === 'failed') {
      await updateTeamRun(db, teamRunId, {
        status: 'failed',
        currentAgentId: null,
        errorMessage: `${AGENT_META[step.agentId].label}: ${result.errorMessage ?? 'lỗi'}`,
        finishedAt: new Date(),
        updatedBy: 'system',
      });
      return;
    }
    if (document && result.proposal?.patch) {
      document = applyPatch(document, result.proposal.patch);
      patches.push(...result.proposal.patch);
    }
  }
  let proposal: Proposal | null = null;
  if (option && (team.team === 'design' || team.team === 'fix')) {
    const names = steps.map((s) => AGENT_META[s.agentId].label.replace(' agent', ''));
    proposal = {
      agentId: steps[0]?.agentId ?? 'critic',
      label: `Team finished ${steps.length} jobs`,
      note: `${names.join(', ')} agent đã làm xong. Bạn duyệt một lần cho cả ${steps.length}.`,
      optionId: option.id,
      baseVersion: option.documentVersion,
      patch: patches.length > 0 ? patches : null,
    };
  }
  // The learning loop (docs/02 §8): once a thumbnail is exported, the coach reads its record
  // and proposes lessons. Its run is opened before the team closes, so the project is never
  // seen idle in between; the files are ready and do not wait for it.
  const coach = team.team === 'export' ? await insertRunningRun({ projectId: team.projectId, agentId: 'coach', optionId: null, input: {}, teamRunId: null, userId }).catch(() => null) : null;
  await updateTeamRun(db, teamRunId, { status: 'done', currentAgentId: null, proposal, finishedAt: new Date(), updatedBy: 'system' });
  if (coach) void executeRun(coach.id, userId).catch((error: unknown) => console.error(`agent run ${coach.id} crashed`, error));
}

/** Runs the coach when no other agent is working; a busy project is left alone. */
export async function startCoachIfIdle(projectId: string, userId: string): Promise<void> {
  try {
    await startAgentRun({ projectId, agentId: 'coach', userId });
  } catch (error) {
    // A busy project, or one without credits, is left alone: the coach is not needed for the export.
    if (!(error instanceof AppError && (error.code === 'AGENT_BUSY' || error.code === 'CREDITS_EXHAUSTED'))) throw error;
  }
}

async function insertRunningTeam(projectId: string, team: TeamId, optionId: string | null, userId: string): Promise<TeamRunRow> {
  await ensureIdle(projectId);
  try {
    return await insertTeamRun(db, {
      id: uuidv7(),
      projectId,
      team,
      optionId,
      status: 'running',
      startedAt: new Date(),
      updatedBy: userId,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('AGENT_BUSY', BUSY_MESSAGE);
    throw error;
  }
}

/** Starts a team run (docs/02-ai-agents.md section 4). Export teams start from the export endpoint. */
export async function startTeamRun(input: { projectId: string; team: TeamId; optionId?: string; userId: string }): Promise<TeamRun> {
  const project = await requireProject(db, input.projectId);
  if (input.team === 'export') throw new AppError('VALIDATION_FAILED', 'Start an export with POST /projects/:id/exports');
  let steps: TeamStep[];
  let optionId: string | null = null;
  if (input.team === 'create') {
    const images = await listSourceImages(db, input.projectId);
    if (!project.description.trim() || images.length === 0) {
      throw new AppError('VALIDATION_FAILED', 'Cần mô tả và ít nhất một ảnh gốc trước khi tạo bằng AI.');
    }
    // The idea agent builds the first three options on a Background photo; refuse here, not three agents in.
    // A selected option means the options already exist, and the idea agent then only points to them.
    if (project.selectedOptionId === null && !images.some((image) => image.layerKind === 'background')) {
      throw new AppError('VALIDATION_FAILED', 'Cần ít nhất một ảnh ở vùng Background để AI dựng phương án. Bạn thêm ảnh nền rồi bấm lại.');
    }
    // Before the idea agent makes options it reads the references nobody has read yet.
    const unread = (await listIdeaReferences(db, input.projectId)).filter((r) => !r.idea).slice(0, MAX_TEAM_READINGS);
    steps = TEAMS.create.flatMap((agentId): TeamStep[] => [
      ...(agentId === 'idea' ? unread.map((r): TeamStep => ({ agentId: 'idea', input: { mode: 'learn', ideaReferenceId: r.id }, isOptional: true })) : []),
      { agentId, input: {} },
    ]);
  } else {
    optionId = await resolveOptionId(input.projectId, 'text', input.optionId);
    if (!optionId) throw new AppError('VALIDATION_FAILED', 'Chưa chọn phương án.');
    if (input.team === 'design') {
      steps = TEAMS.design.map((agentId) => ({ agentId, input: agentId === 'critic' ? { mode: 'check' } : {} }));
    } else {
      const option = await findOption(db, optionId);
      const evaluation = option ? await findLatestEvaluationForVersion(db, optionId, option.documentVersion) : undefined;
      if (!evaluation) throw new AppError('EVALUATION_MISSING', 'Chấm điểm bản hiện tại trước khi sửa.');
      const agents = new Set(
        evaluation.criteria.filter((c) => c.fixAgent && !isCriterionGood(c)).map((c) => c.fixAgent as AgentId),
      );
      steps = TEAMS.fix.filter((a) => agents.has(a)).map((agentId) => ({ agentId, input: { mode: 'fix', critique: critiqueFor(evaluation.criteria, agentId) } }));
      if (steps.length === 0) throw new AppError('CONFLICT', 'Không còn tiêu chí nào agent sửa được.');
    }
    // The design and fix teams read the brief; one written for an older request is written again first.
    if (briefStateOf(project) === 'stale' && project.description.trim()) steps = [{ agentId: 'brief', input: { reason: 'request_changed' } }, ...steps];
  }
  // The whole team must be covered before its first agent starts (docs/09 section 4.3).
  await requireSpendable(steps.map((s) => s.agentId), input.userId);
  const team = await insertRunningTeam(input.projectId, input.team, optionId, input.userId);
  if (input.team === 'create') {
    const images = await listSourceImages(db, input.projectId);
    await db.transaction((tx) =>
      appendEvent(tx, {
        projectId: input.projectId,
        actorType: 'user',
        actorUserId: input.userId,
        action: 'request',
        summary: `Wrote the request and asked the AI team for options (${images.length} photos): "${project.description.slice(0, 160)}"`,
      }),
    );
  }
  void executeTeam(team.id, steps, optionId, input.userId).catch(async (error: unknown) => {
    console.error('team run failed', error);
    await updateTeamRun(db, team.id, { status: 'failed', errorMessage: 'Đội agent gặp lỗi không mong muốn.', finishedAt: new Date(), updatedBy: 'system' });
  });
  return toTeamDto(team);
}

/** Used by the export pipeline: export → copyright, with the export id as input. */
export async function startExportTeam(projectId: string, optionId: string, exportId: string, userId: string): Promise<TeamRun> {
  const team = await insertRunningTeam(projectId, 'export', optionId, userId);
  const steps = TEAMS.export.map((agentId) => ({ agentId, input: { exportId } }));
  void executeTeam(team.id, steps, optionId, userId).catch((error: unknown) => console.error('export team failed', error));
  return toTeamDto(team);
}

function shortLabel(label: string): string {
  return label.split(' · ').pop() ?? label;
}

/**
 * After a kept fix the critic scores again. With a draft model set for the critic on the Agents
 * page this is a draft score (docs/12 #13): quick and cheap, and the user makes the full score
 * that approval needs with the Score button.
 */
async function rescoreAfterFix(projectId: string, optionId: string, userId: string): Promise<void> {
  const input = currentSettings('critic').draftModel ? { mode: 'score', isDraft: true } : { mode: 'score' };
  try {
    await startAgentRun({ projectId, agentId: 'critic', optionId, input, userId });
  } catch (error) {
    // The kept change stands; without credits the user scores it later with the Score button.
    if (!(error instanceof AppError && (error.code === 'AGENT_BUSY' || error.code === 'CREDITS_EXHAUSTED'))) throw error;
  }
}

/** Keep or Discard one agent's proposal. Both decisions are written to the history. */
export async function decideRun(runId: string, decision: 'kept' | 'discarded', userId: string): Promise<AgentRun> {
  const result = await db.transaction(async (tx) => {
    const run = await findAgentRunForUpdate(tx, runId);
    if (!run) throw notFound('Agent run');
    const proposal = run.proposal;
    if (!proposal || !proposal.patch) throw new AppError('VALIDATION_FAILED', 'Lần chạy này không có thay đổi để giữ hay bỏ.');
    if (run.teamRunId) throw new AppError('VALIDATION_FAILED', 'Đề xuất của cả đội được duyệt một lần ở thẻ của đội.');
    if (run.decision) throw new AppError('PROPOSAL_ALREADY_DECIDED', 'Đề xuất này đã được quyết định.');
    await appendEvent(tx, {
      projectId: run.projectId,
      optionId: proposal.optionId,
      actorType: 'user',
      actorUserId: userId,
      agentId: run.agentId,
      action: 'decision',
      summary: `${decision === 'kept' ? 'Kept' : 'Discarded'}: ${proposal.label}`,
    });
    if (decision === 'kept') {
      await commitPatch(tx, proposal.optionId, proposal.baseVersion, {
        kind: 'agent',
        agentId: run.agentId,
        approvedByUserId: userId,
        patch: proposal.patch,
        summary: shortLabel(proposal.label),
      });
    }
    return updateAgentRun(tx, runId, { decision, decidedBy: userId, updatedBy: userId });
  });
  const input = result.input as { mode?: string };
  if (decision === 'kept' && input.mode === 'fix' && result.proposal) await rescoreAfterFix(result.projectId, result.proposal.optionId, userId);
  return toRunDto(result);
}

export async function decideTeamRun(teamRunId: string, decision: 'kept' | 'discarded', userId: string): Promise<TeamRun> {
  const result = await db.transaction(async (tx) => {
    const team = await findTeamRunForUpdate(tx, teamRunId);
    if (!team) throw notFound('Team run');
    if (!team.proposal?.patch) throw new AppError('VALIDATION_FAILED', 'Cả đội không đề xuất thay đổi nào.');
    if (team.decision) throw new AppError('PROPOSAL_ALREADY_DECIDED', 'Đề xuất này đã được quyết định.');
    const runs = await findAgentRuns(tx, team.runIds);
    const ordered = team.runIds.map((id) => runs.find((r) => r.id === id)).filter((r): r is AgentRunRow => Boolean(r));
    const withPatch = ordered.filter((r) => r.proposal?.patch);
    await appendEvent(tx, {
      projectId: team.projectId,
      optionId: team.proposal.optionId,
      actorType: 'user',
      actorUserId: userId,
      action: 'decision',
      summary: `${decision === 'kept' ? 'Kept' : 'Discarded'} the team's ${withPatch.length} changes (${withPatch.map((r) => AGENT_META[r.agentId].label).join(', ')})`,
    });
    if (decision === 'kept') {
      let version = team.proposal.baseVersion;
      for (const run of withPatch) {
        const proposal = run.proposal as Proposal;
        const committed = await commitPatch(tx, proposal.optionId, version, {
          kind: 'agent',
          agentId: run.agentId,
          approvedByUserId: userId,
          patch: proposal.patch as DocumentPatch,
          summary: shortLabel(proposal.label),
        });
        version = committed.option.documentVersion;
      }
    }
    for (const run of withPatch) await updateAgentRun(tx, run.id, { decision, decidedBy: userId, updatedBy: userId });
    return updateTeamRun(tx, teamRunId, { decision, decidedBy: userId, updatedBy: userId });
  });
  if (decision === 'kept' && result.team === 'fix' && result.proposal) await rescoreAfterFix(result.projectId, result.proposal.optionId, userId);
  return toTeamDto(result);
}

/**
 * Stops whatever agent work is running in a project. Nothing has been written to the design
 * yet at that point (agents only propose), so stopping never leaves a half-made change.
 * The stop is the user's decision and goes into the history.
 */
export async function stopAgents(projectId: string, userId: string): Promise<AgentState> {
  await requireProject(db, projectId);
  const [team, run] = await Promise.all([findRunningTeamRun(db, projectId), findRunningAgentRun(db, projectId)]);
  if (!team && !run) return getAgentState(projectId);
  if (team) stopRequested.add(team.id);
  if (run) stopRequested.add(run.id);
  await db.transaction((tx) =>
    appendEvent(tx, {
      projectId,
      optionId: run?.optionId ?? null,
      actorType: 'user',
      actorUserId: userId,
      agentId: run?.agentId,
      action: 'stopped',
      summary: `Stopped ${team ? `the ${team.team} team` : run ? AGENT_META[run.agentId].label : 'the agent'} before it finished`,
    }),
  );
  // A run waiting on the AI gateway ends at once; other work ends at its next checkpoint.
  cancelBridgeRequests({ projectId }, new AgentFailure(STOPPED_MESSAGE));
  return getAgentState(projectId);
}

export async function getAgentRun(runId: string): Promise<AgentRun> {
  const run = await findAgentRun(db, runId);
  if (!run) throw notFound('Agent run');
  return toRunDto(run);
}

export async function getTeamRun(teamRunId: string): Promise<TeamRun> {
  const team = await findTeamRun(db, teamRunId);
  if (!team) throw notFound('Team run');
  return toTeamDto(team);
}

export async function getAgentState(projectId: string): Promise<AgentState> {
  await requireProject(db, projectId);
  // Read before the runs, not after: the brief run can finish, the next run be inserted and the
  // entry be removed while the query is on its way. The rows would then predate the next run
  // and the entry be gone, and the project would read idle between the brief and that run.
  const waitingAfterBrief = waitingForBrief.get(projectId);
  const [runs, team] = await Promise.all([findRecentRuns(db, projectId), findLatestTeamRun(db, projectId)]);
  const latest = new Map<AgentId, AgentRunRow>();
  for (const run of runs) if (!latest.has(run.agentId)) latest.set(run.agentId, run);
  const running = runs.find((r) => r.status === 'running');
  const isActiveTeam = team && (team.status === 'running' || (team.status === 'done' && team.proposal?.patch && !team.decision) || team.status === 'failed');
  return {
    runningAgentId: running?.agentId ?? waitingAfterBrief ?? null,
    latest: [...latest.values()].map(toRunDto),
    activeTeamRun: isActiveTeam && team ? toTeamDto(team) : null,
    photoEdits: photoEditAvailability(),
  };
}

function defaultRouter(): MessageRouter {
  return env.REAL_AGENTS.includes('chat') ? modelRouter : keywordRouter;
}

/** Free-text request from the Design screen. The request itself is evidence and is logged. */
export async function chat(input: { projectId: string; optionId: string; message: string; layerId?: string; userId: string }, router: MessageRouter = defaultRouter()): Promise<AgentRun> {
  await requireProject(db, input.projectId);
  await ensureIdle(input.projectId);
  // The layer the user has selected: the request is read as being about it. An id that is not in the design is ignored.
  const found = await findOption(db, input.optionId);
  const option = found?.projectId === input.projectId ? found : undefined;
  const focus = input.layerId ? option?.document.layers.find((l) => l.id === input.layerId) : undefined;
  // The user's photos that the design does not use yet: a request for one of them places it instead of drawing a new one.
  const fileIdsIn = (layers: Layer[]): string[] => layers.flatMap((l) => (l.kind === 'image' ? [l.fileId] : l.kind === 'group' ? fileIdsIn(l.children) : []));
  const used = new Set(fileIdsIn(option?.document.layers ?? []));
  const unusedPhotos = (await listSourceImages(db, input.projectId)).filter((s) => !used.has(s.fileId)).map((s) => ({ fileName: s.originalFileName, layerKind: s.layerKind }));
  const focusNote = focus ? ` (The user has the ${focus.kind} layer "${focus.name}" selected, id ${focus.id}. Unless the request names something else, it is about that layer.)` : '';
  let agentId: ProposalAgentId;
  try {
    agentId = await runScope.run({ projectId: input.projectId }, () => router(`${input.message}${focus ? ` (about the selected ${focus.kind} layer "${focus.name}")` : ''}`, { unusedPhotos }));
  } catch (error) {
    // The model router is a convenience; when it fails, the keyword rules still route.
    if (router === keywordRouter) throw error;
    agentId = await keywordRouter(input.message, { unusedPhotos });
  }
  await db.transaction((tx) =>
    appendEvent(tx, {
      projectId: input.projectId,
      optionId: input.optionId,
      actorType: 'user',
      actorUserId: input.userId,
      action: 'asked',
      summary: `Asked: ${input.message}${focus ? ` · about ${focus.name}` : ''}`.slice(0, 600),
    }),
  );
  const request = `${input.message}${focusNote}`;
  return startAgentRun({ projectId: input.projectId, agentId, optionId: input.optionId, input: agentId === 'critic' ? { mode: 'check', request } : { request }, userId: input.userId });
}

export async function recoverInterruptedRuns(): Promise<number> {
  return failInterruptedRuns(db, 'Máy chủ khởi động lại khi agent đang chạy. Chạy lại agent.');
}

export { isProposalAgent };
