import { and, desc, eq } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { evaluations } from '../../db/schema.js';

export type EvaluationRow = typeof evaluations.$inferSelect;

export async function findLatestEvaluation(db: DbOrTx, optionId: string): Promise<EvaluationRow | undefined> {
  const [row] = await db.select().from(evaluations).where(eq(evaluations.optionId, optionId)).orderBy(desc(evaluations.createdAt)).limit(1);
  return row;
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
