import type { AbTest, AgentRun } from '@thumbdesk/shared';
import { z } from 'zod';
import { startAbTestRequestSchema } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { startAgentRun } from '../agents/agents.service.js';
import { requireProject } from '../projects/projects.service.js';
import { findAbTest, findAbTestDays, findActiveAbTests, findLatestAbTest, type AbTestRow } from './ab-tests.queries.js';
import { stopAndFinish, testRunner } from './test-runner.js';

async function toDto(row: AbTestRow): Promise<AbTest> {
  const days = await findAbTestDays(db, row.id);
  return {
    id: row.id,
    projectId: row.projectId,
    method: row.method,
    optionAId: row.optionAId,
    optionBId: row.optionBId,
    durationDays: row.durationDays,
    status: row.status,
    isSimulated: row.isSimulated,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    winnerOptionId: row.winnerOptionId,
    days: days.map((d) => ({ day: d.day, optionId: d.optionId, impressions: d.impressions, ctrBp: d.ctrBp, watchTimeShareBp: d.watchTimeShareBp })),
  };
}

export async function startAbTest(projectId: string, body: z.infer<typeof startAbTestRequestSchema>, userId: string): Promise<AgentRun> {
  await requireProject(db, projectId);
  return startAgentRun({ projectId, agentId: 'test', input: body, userId });
}

export async function getAbTest(id: string): Promise<AbTest> {
  const row = await findAbTest(db, id);
  if (!row) throw notFound('A/B test');
  return toDto(row);
}

export async function getLatestAbTest(projectId: string): Promise<AbTest | null> {
  await requireProject(db, projectId);
  const row = await findLatestAbTest(db, projectId);
  return row ? toDto(row) : null;
}

export async function stopAbTest(id: string): Promise<AbTest> {
  const row = await findAbTest(db, id);
  if (!row) throw notFound('A/B test');
  if (row.status !== 'active') throw new AppError('CONFLICT', 'Test này đã dừng.');
  await stopAndFinish(row);
  return getAbTest(id);
}

/** After a restart, simulated tests carry on where they were. */
export async function resumeActiveTests(): Promise<void> {
  for (const test of await findActiveAbTests(db)) if (test.isSimulated) testRunner.start(test.id);
}
