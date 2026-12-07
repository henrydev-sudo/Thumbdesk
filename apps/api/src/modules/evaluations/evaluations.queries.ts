import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { agentRuns, evaluations } from '../../db/schema.js';

export type EvaluationRow = typeof evaluations.$inferSelect;

export async function findLatestEvaluation(db: DbOrTx, optionId: string): Promise<EvaluationRow | undefined> {
  const [row] = await db.select().from(evaluations).where(eq(evaluations.optionId, optionId)).orderBy(desc(evaluations.createdAt)).limit(1);
  return row;
}

/** The latest full score of an option: draft scores (docs/12 #13) are left out. */
export async function findLatestFullEvaluation(db: DbOrTx, optionId: string): Promise<EvaluationRow | undefined> {
  const [row] = await db
    .select()
    .from(evaluations)
    .where(and(eq(evaluations.optionId, optionId), eq(evaluations.isDraft, false)))
    .orderBy(desc(evaluations.createdAt))
    .limit(1);
  return row;
}

/** Every score of an option, oldest first. */
export async function findOptionEvaluations(db: DbOrTx, optionId: string): Promise<EvaluationRow[]> {
  return db.select().from(evaluations).where(eq(evaluations.optionId, optionId)).orderBy(asc(evaluations.createdAt));
}

export async function findLatestEvaluationForVersion(db: DbOrTx, optionId: string, documentVersion: number): Promise<EvaluationRow | undefined> {
  const [row] = await db
    .select()
    .from(evaluations)
    .where(and(eq(evaluations.optionId, optionId), eq(evaluations.documentVersion, documentVersion)))
    .orderBy(desc(evaluations.createdAt))
    .limit(1);
  return row;
}

/** The latest full score of one design version: what the gates, the export and the records read. */
export async function findLatestFullEvaluationForVersion(db: DbOrTx, optionId: string, documentVersion: number): Promise<EvaluationRow | undefined> {
  const [row] = await db
    .select()
    .from(evaluations)
    .where(and(eq(evaluations.optionId, optionId), eq(evaluations.documentVersion, documentVersion), eq(evaluations.isDraft, false)))
    .orderBy(desc(evaluations.createdAt))
    .limit(1);
  return row;
}

/**
 * Which of these evaluations the simulated critic made. An evaluation is written by a critic
 * run, and the simulated critic says so in the run's output (agents/critic/fake.ts), so the
 * answer comes from the run that made the score and cannot be changed afterwards by a setting.
 */
export async function findSimulatedEvaluationIds(db: DbOrTx, evaluationIds: string[]): Promise<Set<string>> {
  if (evaluationIds.length === 0) return new Set();
  const evaluationId = sql<string>`${agentRuns.output}->>'evaluationId'`;
  const rows = await db
    .select({ evaluationId })
    .from(agentRuns)
    .where(and(eq(agentRuns.agentId, 'critic'), inArray(evaluationId, evaluationIds), sql`${agentRuns.output}->>'isSimulated' = 'true'`));
  return new Set(rows.map((r) => r.evaluationId));
}

export async function isSimulatedEvaluation(db: DbOrTx, evaluationId: string): Promise<boolean> {
  return (await findSimulatedEvaluationIds(db, [evaluationId])).has(evaluationId);
}
