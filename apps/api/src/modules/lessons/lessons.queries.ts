import { and, asc, count, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { LessonAgentId } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import { inOrg, projectInOrg } from '../../db/org-scope.js';
import { agentLessons, agentRuns, teamRuns } from '../../db/schema.js';

export type LessonRow = typeof agentLessons.$inferSelect;

/** Lessons of a channel and, when given, of a topic. Retired lessons are left out. */
export async function findScopeLessons(db: DbOrTx, channelId: string, standardId: string | null): Promise<LessonRow[]> {
  const scope = standardId ? or(eq(agentLessons.channelId, channelId), eq(agentLessons.standardId, standardId)) : eq(agentLessons.channelId, channelId);
  return db.select().from(agentLessons).where(and(scope, isNull(agentLessons.deletedAt), inOrg(agentLessons.organizationId))).orderBy(desc(agentLessons.createdAt), desc(agentLessons.id));
}

/** Every channel's and topic's lessons one agent reads: its own and those for all design agents. */
export async function findAgentLessons(db: DbOrTx, agentId: LessonAgentId): Promise<LessonRow[]> {
  return db
    .select()
    .from(agentLessons)
    .where(and(or(eq(agentLessons.agentId, agentId), isNull(agentLessons.agentId)), inArray(agentLessons.status, ['kept', 'proposed']), isNull(agentLessons.deletedAt), inOrg(agentLessons.organizationId)))
    .orderBy(desc(agentLessons.createdAt), desc(agentLessons.id));
}

/** Lessons in use for exactly one channel or one topic. */
export async function countKeptLessons(db: DbOrTx, scope: { channelId: string | null; standardId: string | null }): Promise<number> {
  const where = scope.channelId ? eq(agentLessons.channelId, scope.channelId) : scope.standardId ? eq(agentLessons.standardId, scope.standardId) : sql`false`;
  const [row] = await db.select({ n: count() }).from(agentLessons).where(and(where, eq(agentLessons.status, 'kept'), isNull(agentLessons.deletedAt), inOrg(agentLessons.organizationId)));
  return row?.n ?? 0;
}

export async function findLesson(db: DbOrTx, id: string): Promise<LessonRow | undefined> {
  const [row] = await db.select().from(agentLessons).where(and(eq(agentLessons.id, id), isNull(agentLessons.deletedAt), inOrg(agentLessons.organizationId)));
  return row;
}

export async function findLessonForUpdate(tx: DbOrTx, id: string): Promise<LessonRow | undefined> {
  const [row] = await tx.select().from(agentLessons).where(and(eq(agentLessons.id, id), isNull(agentLessons.deletedAt), inOrg(agentLessons.organizationId))).for('update');
  return row;
}

export async function insertLessons(db: DbOrTx, rows: Array<typeof agentLessons.$inferInsert>): Promise<LessonRow[]> {
  if (rows.length === 0) return [];
  return db.insert(agentLessons).values(rows).returning();
}

export async function updateLesson(db: DbOrTx, id: string, changes: Partial<typeof agentLessons.$inferInsert>): Promise<LessonRow | undefined> {
  const [row] = await db.update(agentLessons).set({ ...changes, updatedAt: new Date() }).where(and(eq(agentLessons.id, id), inOrg(agentLessons.organizationId))).returning();
  return row;
}

/** Runs that had any of these lessons in their prompt, with how their proposal was decided. */
export async function findRunsUsingLessons(db: DbOrTx, lessonIds: string[]) {
  if (lessonIds.length === 0) return [];
  return db
    .select({
      id: agentRuns.id,
      projectId: agentRuns.projectId,
      agentId: agentRuns.agentId,
      lessonIds: agentRuns.lessonIds,
      hasChange: sql<boolean>`(${agentRuns.proposal} -> 'patch') is not null and (${agentRuns.proposal} -> 'patch') <> 'null'::jsonb`,
      // A team's proposals are decided once, on the team run.
      decision: sql<'kept' | 'discarded' | null>`coalesce(${agentRuns.decision}, ${teamRuns.decision})`,
    })
    .from(agentRuns)
    .leftJoin(teamRuns, eq(agentRuns.teamRunId, teamRuns.id))
    .where(and(sql`${agentRuns.lessonIds} ?| array[${sql.join(lessonIds.map((id) => sql`${id}`), sql`, `)}]::text[]`, projectInOrg(agentRuns.projectId)));
}

/** Every run of a project, oldest first, with the decision made on it or on its team. */
export async function findProjectRunsWithDecisions(db: DbOrTx, projectId: string) {
  return db
    .select({
      id: agentRuns.id,
      agentId: agentRuns.agentId,
      status: agentRuns.status,
      input: agentRuns.input,
      proposal: agentRuns.proposal,
      resultNote: agentRuns.resultNote,
      lessonIds: agentRuns.lessonIds,
      decision: sql<'kept' | 'discarded' | null>`coalesce(${agentRuns.decision}, ${teamRuns.decision})`,
    })
    .from(agentRuns)
    .leftJoin(teamRuns, eq(agentRuns.teamRunId, teamRuns.id))
    .where(eq(agentRuns.projectId, projectId))
    .orderBy(asc(agentRuns.createdAt), asc(agentRuns.id));
}

export async function findLessonsByIds(db: DbOrTx, ids: string[]): Promise<LessonRow[]> {
  if (ids.length === 0) return [];
  return db.select().from(agentLessons).where(and(inArray(agentLessons.id, ids), inOrg(agentLessons.organizationId)));
}
