import { AGENT_META, uuidv7 } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { env } from '../../env.js';
import { findOption } from '../design/design.queries.js';
import { findLatestEvaluation } from '../evaluations/evaluations.queries.js';
import { appendEvent } from '../history/history.service.js';
import { findAbTest, findAbTestDays, insertAbTestDays, updateAbTest, type AbTestDayRow, type AbTestRow } from './ab-tests.queries.js';

/** Runs an A/B test day by day. The YouTube runner (phase 5) implements the same interface. */
export interface TestRunner {
  start(abTestId: string): void;
  stop(abTestId: string): void;
}

/** Deterministic wiggle so the simulated numbers look alive but repeat exactly. */
function wiggle(seed: number): number {
  return Math.sin(seed * 12.9898) * 0.5;
}

async function scoreOf(optionId: string): Promise<number> {
  return (await findLatestEvaluation(db, optionId))?.total ?? 75;
}

export function pickWinner(test: AbTestRow, days: AbTestDayRow[]): string | null {
  const avg = (optionId: string, pick: (d: AbTestDayRow) => number) => {
    const rows = days.filter((d) => d.optionId === optionId);
    return rows.length ? rows.reduce((s, d) => s + pick(d), 0) / rows.length : -1;
  };
  const metric = test.method === 'take_turns' ? (d: AbTestDayRow) => d.ctrBp : (d: AbTestDayRow) => d.watchTimeShareBp;
  const a = avg(test.optionAId, metric);
  const b = avg(test.optionBId, metric);
  if (a < 0 && b < 0) return null;
  return a >= b ? test.optionAId : test.optionBId;
}

async function finish(test: AbTestRow, reason: 'finished' | 'stopped'): Promise<void> {
  const days = await findAbTestDays(db, test.id);
  const winner = pickWinner(test, days);
  const [optionA, optionB] = await Promise.all([findOption(db, test.optionAId), findOption(db, test.optionBId)]);
  const winnerLabel = winner === test.optionAId ? optionA?.label : optionB?.label;
  await db.transaction(async (tx) => {
    await updateAbTest(tx, test.id, { status: 'archived', finishedAt: new Date(), winnerOptionId: winner, updatedBy: 'system' });
    await appendEvent(tx, {
      projectId: test.projectId,
      actorType: 'agent',
      agentId: 'test',
      action: 'agent_result',
      summary: `${reason === 'finished' ? 'A/B test finished' : 'A/B test stopped'}${test.isSimulated ? ' (simulated)' : ''}: option ${winnerLabel ?? '?'} is ahead`,
    });
  });
}

/** Development runner: one "day" every AB_TEST_DAY_MS, numbers derived from the scores. */
export class SimulatedTestRunner implements TestRunner {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  start(abTestId: string): void {
    if (this.timers.has(abTestId)) return;
    const timer = setInterval(() => {
      void this.tick(abTestId).catch((error: unknown) => console.error(`${AGENT_META.test.label} tick failed`, error));
    }, env.AB_TEST_DAY_MS);
    this.timers.set(abTestId, timer);
  }

  stop(abTestId: string): void {
    const timer = this.timers.get(abTestId);
    if (timer) clearInterval(timer);
    this.timers.delete(abTestId);
  }

  private async tick(abTestId: string): Promise<void> {
    const test = await findAbTest(db, abTestId);
    if (!test) return; // not committed yet; try again next tick
    if (test.status !== 'active') return this.stop(abTestId);
    const days = await findAbTestDays(db, abTestId);
    const day = days.length === 0 ? 1 : Math.max(...days.map((d) => d.day)) + 1;
    if (day > test.durationDays) {
      this.stop(abTestId);
      return finish(test, 'finished');
    }
    const [scoreA, scoreB] = await Promise.all([scoreOf(test.optionAId), scoreOf(test.optionBId)]);
    const ctr = (score: number, seed: number) => Math.round(200 + (score - 60) * 25 + wiggle(seed) * 80);
    const rows =
      test.method === 'take_turns'
        ? [
            {
              optionId: day % 2 === 1 ? test.optionAId : test.optionBId,
              impressions: 1200 + day * 37,
              ctrBp: ctr(day % 2 === 1 ? scoreA : scoreB, day),
              watchTimeShareBp: 10000,
            },
          ]
        : [test.optionAId, test.optionBId].map((optionId, i) => {
            const share = Math.max(2000, Math.min(8000, 5000 + (scoreB - scoreA) * 60 * (i === 1 ? 1 : -1) + wiggle(day + i) * 300));
            return { optionId, impressions: 600 + day * 19, ctrBp: ctr(i === 0 ? scoreA : scoreB, day + i), watchTimeShareBp: Math.round(share) };
          });
    await insertAbTestDays(
      db,
      rows.map((r) => ({ id: uuidv7(), abTestId, day, ...r, updatedBy: 'system' })),
    );
  }
}

export const testRunner: TestRunner = new SimulatedTestRunner();

export async function stopAndFinish(test: AbTestRow): Promise<void> {
  testRunner.stop(test.id);
  await finish(test, 'stopped');
}
