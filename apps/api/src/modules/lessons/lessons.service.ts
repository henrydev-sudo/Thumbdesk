import {
  LESSON_AGENT_IDS,
  MAX_LESSONS_IN_PROMPT,
  MAX_LESSONS_PER_SCOPE,
  uuidv7,
  type createLessonRequestSchema,
  type Lesson,
  type LessonAgentId,
  type ProjectLessons,
} from '@thumbdesk/shared';
import type { z } from 'zod';
import { db, type DbOrTx } from '../../db/client.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { appendEvent } from '../history/history.service.js';
import { findChannel, type ProjectRow } from '../projects/projects.queries.js';
import { requireProject } from '../projects/projects.service.js';
import { findStandard } from '../standards/standards.queries.js';
import { countKeptLessons, findAgentLessons, findLessonForUpdate, findRunsUsingLessons, findScopeLessons, insertLessons, updateLesson, type LessonRow } from './lessons.queries.js';

const iso = (d: Date | null) => (d ? d.toISOString() : null);

type ScopeNames = { channel: string; topic: string | null };

async function scopeNames(dbx: DbOrTx, project: Pick<ProjectRow, 'channelId' | 'standardId'>): Promise<ScopeNames> {
  const [channel, standard] = await Promise.all([findChannel(dbx, project.channelId), project.standardId ? findStandard(dbx, project.standardId) : undefined]);
  return { channel: channel?.name ?? 'unknown', topic: standard?.name ?? null };
}

type Usage = { usedInRuns: number; keptProposals: number; discardedProposals: number };

/** How often each lesson was in a prompt, and what the user did with the proposals made then. */
async function usageOf(dbx: DbOrTx, lessonIds: string[]): Promise<Map<string, Usage>> {
  const usage = new Map<string, Usage>(lessonIds.map((id) => [id, { usedInRuns: 0, keptProposals: 0, discardedProposals: 0 }]));
  for (const run of await findRunsUsingLessons(dbx, lessonIds)) {
    for (const id of run.lessonIds) {
      const u = usage.get(id);
      if (!u) continue;
      u.usedInRuns += 1;
      if (run.hasChange && run.decision === 'kept') u.keptProposals += 1;
      if (run.hasChange && run.decision === 'discarded') u.discardedProposals += 1;
    }
  }
  return usage;
}

function toLessonDto(row: LessonRow, names: ScopeNames, usage: Usage | undefined): Lesson {
  const isChannel = row.channelId !== null;
  return {
    id: row.id,
    scope: isChannel ? 'channel' : 'topic',
    scopeName: isChannel ? names.channel : (names.topic ?? ''),
    agentId: row.agentId && (LESSON_AGENT_IDS as readonly string[]).includes(row.agentId) ? row.agentId : null,
    text: row.text,
    evidence: row.evidence,
    origin: row.origin,
    status: row.status,
    sourceProjectId: row.sourceProjectId,
    usedInRuns: usage?.usedInRuns ?? 0,
    keptProposals: usage?.keptProposals ?? 0,
    discardedProposals: usage?.discardedProposals ?? 0,
    createdAt: row.createdAt.toISOString(),
    decidedAt: iso(row.decidedAt),
  };
}

/** The lessons of the project's channel and topic: the ones in use and the ones waiting for a decision. */
export async function listProjectLessons(projectId: string): Promise<ProjectLessons> {
  const project = await requireProject(db, projectId);
  const [rows, names] = await Promise.all([findScopeLessons(db, project.channelId, project.standardId), scopeNames(db, project)]);
  const usage = await usageOf(db, rows.filter((r) => r.status === 'kept').map((r) => r.id));
  const dto = (r: LessonRow) => toLessonDto(r, names, usage.get(r.id));
  return {
    inUse: rows.filter((r) => r.status === 'kept').map(dto),
    proposed: rows.filter((r) => r.status === 'proposed').map(dto),
    scopes: [{ scope: 'channel' as const, name: names.channel }, ...(names.topic ? [{ scope: 'topic' as const, name: names.topic }] : [])],
  };
}

async function requireRoom(tx: DbOrTx, row: Pick<LessonRow, 'channelId' | 'standardId'>): Promise<void> {
  if ((await countKeptLessons(tx, row)) >= MAX_LESSONS_PER_SCOPE) {
    throw new AppError('ZONE_FULL', `Đã có ${MAX_LESSONS_PER_SCOPE} bài học đang dùng cho ${row.channelId ? 'kênh' : 'chủ đề'} này. Bạn bỏ bớt bài học cũ rồi thêm.`);
  }
}

/** A lesson the user writes by hand. It is in use at once: the user is the one who decides. */
export async function createLesson(projectId: string, userId: string, input: z.infer<typeof createLessonRequestSchema>): Promise<Lesson> {
  const project = await requireProject(db, projectId);
  if (input.scope === 'topic' && !project.standardId) throw new AppError('VALIDATION_FAILED', 'Dự án chưa chọn chủ đề. Bạn chọn chủ đề ở thẻ 3, hoặc lưu bài học cho kênh.');
  const scope = input.scope === 'channel' ? { channelId: project.channelId, standardId: null } : { channelId: null, standardId: project.standardId };
  const row = await db.transaction(async (tx) => {
    await requireRoom(tx, scope);
    const [inserted] = await insertLessons(tx, [
      { id: uuidv7(), ...scope, agentId: input.agentId, text: input.text, evidence: '', origin: 'user', status: 'kept', decidedBy: userId, decidedAt: new Date(), sourceProjectId: projectId, updatedBy: userId },
    ]);
    if (!inserted) throw new Error('Lesson insert failed');
    await appendEvent(tx, { projectId, actorType: 'user', actorUserId: userId, action: 'lesson_added', summary: `Wrote a lesson for the ${input.scope}: "${input.text}"` });
    return inserted;
  });
  return toLessonDto(row, await scopeNames(db, project), undefined);
}

/**
 * One decision on one locked lesson. Both decisions are written to the history of the project
 * it came from. The lesson stays the agent's (`origin`), approved by the user. Single and bulk
 * decisions both go through here, so they are checked and logged the same way.
 */
async function applyDecision(tx: DbOrTx, lesson: LessonRow, decision: 'kept' | 'discarded', userId: string): Promise<LessonRow> {
  if (lesson.status !== 'proposed') throw new AppError('PROPOSAL_ALREADY_DECIDED', 'Bài học này đã được quyết định.');
  if (decision === 'kept') await requireRoom(tx, lesson);
  const updated = await updateLesson(tx, lesson.id, { status: decision, decidedBy: userId, decidedAt: new Date(), updatedBy: userId });
  if (!updated) throw notFound('Lesson');
  if (lesson.sourceProjectId) {
    await appendEvent(tx, {
      projectId: lesson.sourceProjectId,
      actorType: 'user',
      actorUserId: userId,
      agentId: 'coach',
      action: 'lesson_decided',
      summary: `${decision === 'kept' ? 'Kept' : 'Discarded'} lesson: "${lesson.text}"`,
    });
  }
  return updated;
}

/** Keep or discard a lesson the coach proposed. */
export async function decideLesson(lessonId: string, decision: 'kept' | 'discarded', userId: string): Promise<Lesson> {
  const row = await db.transaction(async (tx) => {
    const lesson = await findLessonForUpdate(tx, lessonId);
    if (!lesson) throw notFound('Lesson');
    return applyDecision(tx, lesson, decision, userId);
  });
  return toLessonDto(row, await namesOfLesson(row), undefined);
}

/**
 * Keep or discard several proposed lessons at once (docs/08 #18). Each lesson still gets its
 * own decision and its own history row, exactly as when decided one by one. All or nothing:
 * when one lesson is missing, already decided, or has no room to be kept, nothing changes.
 * Every lesson is locked (in id order) before any history is written, and the history rows
 * are written project by project, so two batches at the same time cannot deadlock.
 */
export async function decideLessons(ids: readonly string[], decision: 'kept' | 'discarded', userId: string): Promise<Lesson[]> {
  const rows = await db.transaction(async (tx) => {
    const locked = new Map<string, LessonRow>();
    for (const id of [...ids].sort()) {
      const lesson = await findLessonForUpdate(tx, id);
      if (!lesson) throw notFound('Lesson');
      if (lesson.status !== 'proposed') throw new AppError('PROPOSAL_ALREADY_DECIDED', `Bài học "${lesson.text}" đã được quyết định. Bạn tải lại danh sách rồi chọn lại.`);
      locked.set(id, lesson);
    }
    // The user's order within one project; projects in a fixed order (the project locks).
    const ordered = ids.flatMap((id) => locked.get(id) ?? []).sort((a, b) => (a.sourceProjectId ?? '').localeCompare(b.sourceProjectId ?? ''));
    const decided = new Map<string, LessonRow>();
    for (const lesson of ordered) decided.set(lesson.id, await applyDecision(tx, lesson, decision, userId));
    return ids.flatMap((id) => decided.get(id) ?? []);
  });
  const names = await Promise.all(rows.map((r) => namesOfLesson(r)));
  return rows.map((r, i) => toLessonDto(r, names[i] ?? { channel: 'unknown', topic: null }, undefined));
}

/** Takes a lesson out of use. It is not edited or erased: runs that used it still point to it. */
export async function retireLesson(lessonId: string, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const lesson = await findLessonForUpdate(tx, lessonId);
    if (!lesson) throw notFound('Lesson');
    await updateLesson(tx, lessonId, { deletedAt: new Date(), updatedBy: userId });
    if (lesson.sourceProjectId) {
      await appendEvent(tx, { projectId: lesson.sourceProjectId, actorType: 'user', actorUserId: userId, action: 'lesson_retired', summary: `Retired lesson: "${lesson.text}"` });
    }
  });
}

async function namesOfLesson(row: LessonRow): Promise<ScopeNames> {
  const [channel, standard] = await Promise.all([row.channelId ? findChannel(db, row.channelId) : undefined, row.standardId ? findStandard(db, row.standardId) : undefined]);
  return { channel: channel?.name ?? 'unknown', topic: standard?.name ?? null };
}

/** For the Agents page: the lessons one design agent reads, across channels and topics, kept and waiting. */
export async function listAgentLessons(agentId: LessonAgentId): Promise<Lesson[]> {
  const rows = await findAgentLessons(db, agentId);
  const usage = await usageOf(db, rows.filter((r) => r.status === 'kept').map((r) => r.id));
  const names = await Promise.all(rows.map((r) => namesOfLesson(r)));
  return rows.map((r, i) => toLessonDto(r, names[i] ?? { channel: 'unknown', topic: null }, usage.get(r.id)));
}

/** The approved lessons one agent reads for a project: its channel's and its topic's, newest first. */
export async function lessonsForAgent(dbx: DbOrTx, project: Pick<ProjectRow, 'channelId' | 'standardId'>, agentId: LessonAgentId): Promise<LessonRow[]> {
  const rows = await findScopeLessons(dbx, project.channelId, project.standardId);
  return rows.filter((r) => r.status === 'kept' && (r.agentId === null || r.agentId === agentId)).slice(0, MAX_LESSONS_IN_PROMPT);
}
