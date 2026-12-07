import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { briefRequestHash } from '../../lib/brief-request.js';
import type { Brief, CutoutMethod } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import { inOrg, projectInOrg } from '../../db/org-scope.js';
import { agentRuns, benchmarks, evaluations, projects, sourceImages, teamRuns } from '../../db/schema.js';
import { shareCutoutWithAsset } from '../channel-assets/channel-assets.queries.js';

export type AgentRunRow = typeof agentRuns.$inferSelect;
export type TeamRunRow = typeof teamRuns.$inferSelect;

/** Postgres unique violation: another run already holds the one-at-a-time lock. */
export function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code ?? (error as { cause?: { code?: string } } | null)?.cause?.code;
  return code === '23505';
}

export async function insertAgentRun(db: DbOrTx, row: typeof agentRuns.$inferInsert): Promise<AgentRunRow> {
  const [inserted] = await db.insert(agentRuns).values(row).returning();
  if (!inserted) throw new Error('Agent run insert failed');
  return inserted;
}

export async function findAgentRun(db: DbOrTx, id: string): Promise<AgentRunRow | undefined> {
  const [row] = await db.select().from(agentRuns).where(and(eq(agentRuns.id, id), projectInOrg(agentRuns.projectId)));
  return row;
}

export async function findAgentRunForUpdate(tx: DbOrTx, id: string): Promise<AgentRunRow | undefined> {
  await tx.execute(sql`SELECT 1 FROM ${agentRuns} WHERE ${agentRuns.id} = ${id} FOR UPDATE`);
  return findAgentRun(tx, id);
}

export async function findAgentRuns(db: DbOrTx, ids: string[]): Promise<AgentRunRow[]> {
  if (ids.length === 0) return [];
  return db.select().from(agentRuns).where(and(inArray(agentRuns.id, ids), projectInOrg(agentRuns.projectId)));
}

export async function updateAgentRun(db: DbOrTx, id: string, changes: Partial<typeof agentRuns.$inferInsert>): Promise<AgentRunRow> {
  const [row] = await db
    .update(agentRuns)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(agentRuns.id, id), projectInOrg(agentRuns.projectId)))
    .returning();
  if (!row) throw new Error('Agent run update failed');
  return row;
}

export async function findRecentRuns(db: DbOrTx, projectId: string): Promise<AgentRunRow[]> {
  return db.select().from(agentRuns).where(eq(agentRuns.projectId, projectId)).orderBy(desc(agentRuns.createdAt)).limit(300);
}

export async function findRunningAgentRun(db: DbOrTx, projectId: string): Promise<AgentRunRow | undefined> {
  const [row] = await db
    .select()
    .from(agentRuns)
    .where(and(eq(agentRuns.projectId, projectId), eq(agentRuns.status, 'running')));
  return row;
}

export async function insertTeamRun(db: DbOrTx, row: typeof teamRuns.$inferInsert): Promise<TeamRunRow> {
  const [inserted] = await db.insert(teamRuns).values(row).returning();
  if (!inserted) throw new Error('Team run insert failed');
  return inserted;
}

export async function findTeamRun(db: DbOrTx, id: string): Promise<TeamRunRow | undefined> {
  const [row] = await db.select().from(teamRuns).where(and(eq(teamRuns.id, id), projectInOrg(teamRuns.projectId)));
  return row;
}

export async function findTeamRunForUpdate(tx: DbOrTx, id: string): Promise<TeamRunRow | undefined> {
  await tx.execute(sql`SELECT 1 FROM ${teamRuns} WHERE ${teamRuns.id} = ${id} FOR UPDATE`);
  return findTeamRun(tx, id);
}

export async function updateTeamRun(db: DbOrTx, id: string, changes: Partial<typeof teamRuns.$inferInsert>): Promise<TeamRunRow> {
  const [row] = await db
    .update(teamRuns)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(teamRuns.id, id), projectInOrg(teamRuns.projectId)))
    .returning();
  if (!row) throw new Error('Team run update failed');
  return row;
}

export async function findLatestTeamRun(db: DbOrTx, projectId: string): Promise<TeamRunRow | undefined> {
  const [row] = await db.select().from(teamRuns).where(eq(teamRuns.projectId, projectId)).orderBy(desc(teamRuns.createdAt)).limit(1);
  return row;
}

export async function findRunningTeamRun(db: DbOrTx, projectId: string): Promise<TeamRunRow | undefined> {
  const [row] = await db
    .select()
    .from(teamRuns)
    .where(and(eq(teamRuns.projectId, projectId), eq(teamRuns.status, 'running')));
  return row;
}

/** True while any agent or team run is working, in any project. */
export async function hasRunningRuns(db: DbOrTx): Promise<boolean> {
  const [agent] = await db.select({ id: agentRuns.id }).from(agentRuns).where(eq(agentRuns.status, 'running')).limit(1);
  if (agent) return true;
  const [team] = await db.select({ id: teamRuns.id }).from(teamRuns).where(eq(teamRuns.status, 'running')).limit(1);
  return Boolean(team);
}

/** After a restart nothing is running any more: mark leftovers as failed. */
export async function failInterruptedRuns(db: DbOrTx, message: string): Promise<number> {
  const now = new Date();
  const runs = await db
    .update(agentRuns)
    .set({ status: 'failed', errorMessage: message, finishedAt: now, updatedAt: now })
    .where(eq(agentRuns.status, 'running'))
    .returning({ id: agentRuns.id });
  await db
    .update(teamRuns)
    .set({ status: 'failed', errorMessage: message, finishedAt: now, updatedAt: now })
    .where(eq(teamRuns.status, 'running'));
  return runs.length;
}

// ----- Writes done by executor agents -----

/** Saves the brief with the request it was written from, so a later change to the request shows it is out of date. */
export async function setProjectBrief(db: DbOrTx, project: { id: string; description: string; videoTitle: string }, brief: Brief): Promise<void> {
  const stamped: Brief = { ...brief, requestHash: briefRequestHash(project) };
  await db.update(projects).set({ brief: stamped, updatedAt: new Date(), updatedBy: 'system' }).where(and(eq(projects.id, project.id), inOrg(projects.organizationId)));
}

export async function setCutout(
  db: DbOrTx,
  sourceImageId: string,
  cutoutFileId: string,
  maskFileId: string,
  cutoutMethod: CutoutMethod,
): Promise<void> {
  await db
    .update(sourceImages)
    .set({ cutoutFileId, maskFileId, cutoutMethod, updatedAt: new Date(), updatedBy: 'system' })
    .where(and(eq(sourceImages.id, sourceImageId), projectInOrg(sourceImages.projectId)));
  // A photo from the channel's asset shelf is cut out once; later projects reuse it (docs/12 #5).
  await shareCutoutWithAsset(db, sourceImageId, cutoutFileId, maskFileId, cutoutMethod);
}

/**
 * Takes a project's reference scores off the comparison. `keepIdeaReferences` leaves the
 * scores of the project's own idea references, which the topic's pictures do not replace.
 */
export async function softDeleteBenchmarks(db: DbOrTx, projectId: string, options: { keepIdeaReferences?: boolean } = {}): Promise<void> {
  await db
    .update(benchmarks)
    .set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: 'system' })
    .where(and(eq(benchmarks.projectId, projectId), isNull(benchmarks.deletedAt), inOrg(benchmarks.organizationId), options.keepIdeaReferences ? ne(benchmarks.source, 'idea') : undefined));
}

export async function insertBenchmarks(db: DbOrTx, rows: Array<typeof benchmarks.$inferInsert>): Promise<void> {
  if (rows.length > 0) await db.insert(benchmarks).values(rows);
}

export async function insertEvaluation(db: DbOrTx, row: typeof evaluations.$inferInsert) {
  const [inserted] = await db.insert(evaluations).values(row).returning();
  if (!inserted) throw new Error('Evaluation insert failed');
  return inserted;
}
