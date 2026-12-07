import { and, count, desc, eq, max, sql } from 'drizzle-orm';
import type { ActiveAgentId } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import { inOrg, projectInOrg } from '../../db/org-scope.js';
import { agentRuns, agentSettings, projects, teamRuns, users } from '../../db/schema.js';

export type AgentSettingsRow = typeof agentSettings.$inferSelect;

/**
 * The newest version of every agent's settings in every organisation, for the in-memory
 * cache at start-up (no request context then). Each row carries its organisation.
 */
export async function findLatestSettingsOfEveryOrganization(db: DbOrTx): Promise<AgentSettingsRow[]> {
  return db
    .selectDistinctOn([agentSettings.organizationId, agentSettings.agentId])
    .from(agentSettings)
    .orderBy(agentSettings.organizationId, agentSettings.agentId, desc(agentSettings.version));
}

export async function findLatestVersion(tx: DbOrTx, agentId: ActiveAgentId): Promise<number> {
  const [row] = await tx.select({ version: max(agentSettings.version) }).from(agentSettings).where(and(eq(agentSettings.agentId, agentId), inOrg(agentSettings.organizationId)));
  return row?.version ?? 0;
}

export async function insertSettings(tx: DbOrTx, row: typeof agentSettings.$inferInsert): Promise<AgentSettingsRow> {
  const [inserted] = await tx.insert(agentSettings).values(row).returning();
  if (!inserted) throw new Error('Agent settings insert failed');
  return inserted;
}

export async function findVersions(db: DbOrTx, agentId: ActiveAgentId, limit: number) {
  return db
    .select({ version: agentSettings.version, mode: agentSettings.mode, updatedAt: agentSettings.updatedAt, updatedBy: agentSettings.updatedBy })
    .from(agentSettings)
    .where(and(eq(agentSettings.agentId, agentId), inOrg(agentSettings.organizationId)))
    .orderBy(desc(agentSettings.version))
    .limit(limit);
}

export async function findUserNames(db: DbOrTx): Promise<Map<string, string>> {
  const rows = await db.select({ id: users.id, name: users.name }).from(users).where(inOrg(users.organizationId));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Per agent: runs, failed runs, and proposals kept or discarded (on the run or on its team). */
export async function findRunStats(db: DbOrTx) {
  const decision = sql<string | null>`coalesce(${agentRuns.decision}, ${teamRuns.decision})`;
  return db
    .select({
      agentId: agentRuns.agentId,
      runs: count(),
      failed: sql<number>`count(*) filter (where ${agentRuns.status} = 'failed')`.mapWith(Number),
      kept: sql<number>`count(*) filter (where ${agentRuns.proposal} is not null and ${decision} = 'kept')`.mapWith(Number),
      discarded: sql<number>`count(*) filter (where ${agentRuns.proposal} is not null and ${decision} = 'discarded')`.mapWith(Number),
      lastRunAt: max(agentRuns.startedAt),
    })
    .from(agentRuns)
    .leftJoin(teamRuns, eq(agentRuns.teamRunId, teamRuns.id))
    .where(projectInOrg(agentRuns.projectId))
    .groupBy(agentRuns.agentId);
}

export async function findRecentRuns(db: DbOrTx, agentId: ActiveAgentId, limit: number) {
  return db
    .select({
      id: agentRuns.id,
      projectId: agentRuns.projectId,
      projectName: projects.fileName,
      status: agentRuns.status,
      proposal: agentRuns.proposal,
      decision: sql<'kept' | 'discarded' | null>`coalesce(${agentRuns.decision}, ${teamRuns.decision})`,
      resultNote: agentRuns.resultNote,
      errorMessage: agentRuns.errorMessage,
      settingsVersion: agentRuns.settingsVersion,
      startedAt: agentRuns.startedAt,
    })
    .from(agentRuns)
    .innerJoin(projects, eq(agentRuns.projectId, projects.id))
    .leftJoin(teamRuns, eq(agentRuns.teamRunId, teamRuns.id))
    .where(and(eq(agentRuns.agentId, agentId), inOrg(projects.organizationId)))
    .orderBy(desc(agentRuns.createdAt), desc(agentRuns.id))
    .limit(limit);
}
