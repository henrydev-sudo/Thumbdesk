import type { AbTest, AgentRun } from '@thumbdesk/shared';
import { z } from 'zod';
import { abTestResultsRequestSchema, startAbTestRequestSchema } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { runAs } from '../../lib/request-context.js';
import { storage } from '../../deps.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { startAgentRun, startCoachIfIdle } from '../agents/agents.service.js';
import { findOption, type OptionRow } from '../design/design.queries.js';
import { findFile } from '../files/files.queries.js';
import { appendEvent } from '../history/history.service.js';
import { requireProject } from '../projects/projects.service.js';
import {
  findAbTest,
  findAbTestArms,
  findAbTestDays,
  findActiveAbTests,
  findLatestAbTest,
  lockAbTest,
  updateAbTest,
  updateAbTestArm,
  type AbTestRow,
} from './ab-tests.queries.js';
import { testImageName, youtubeTestGate } from './ab-test-rules.js';
import { stopAndFinish, testRunner } from './test-runner.js';

async function toDto(row: AbTestRow): Promise<AbTest> {
  const [days, arms] = await Promise.all([findAbTestDays(db, row.id), findAbTestArms(db, row.id)]);
  const files = await Promise.all(arms.map((a) => (a.imageFileId ? findFile(db, a.imageFileId) : undefined)));
  return {
    id: row.id,
    projectId: row.projectId,
    method: row.method,
    optionAId: row.optionAId,
    optionBId: row.optionBId,
    optionCId: row.optionCId,
    durationDays: row.durationDays,
    status: row.status,
    isSimulated: row.isSimulated,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    winnerOptionId: row.winnerOptionId,
    resultsEnteredAt: row.resultsEnteredAt?.toISOString() ?? null,
    days: days.map((d) => ({ day: d.day, optionId: d.optionId, impressions: d.impressions, ctrBp: d.ctrBp, watchTimeShareBp: d.watchTimeShareBp })),
    arms: arms.map((a, i) => ({
      optionId: a.optionId,
      imageFileId: a.imageFileId,
      imageBytes: files[i]?.byteSize ?? null,
      watchTimeShareBp: a.watchTimeShareBp,
      impressions: a.impressions,
      ctrBp: a.ctrBp,
    })),
  };
}

async function requireOptions(projectId: string, ids: string[]): Promise<OptionRow[]> {
  const options = await Promise.all(ids.map((id) => findOption(db, id)));
  if (options.some((o) => !o || o.projectId !== projectId)) throw notFound('Design option');
  return options.filter((o): o is OptionRow => Boolean(o));
}

export async function startAbTest(projectId: string, body: z.infer<typeof startAbTestRequestSchema>, userId: string): Promise<AgentRun> {
  await requireProject(db, projectId);
  if (body.method === 'youtube_test') {
    // Checked here so the user gets the reason at once; the agent checks again.
    const options = await requireOptions(projectId, [body.optionAId, body.optionBId, ...(body.optionCId ? [body.optionCId] : [])]);
    const refused = await youtubeTestGate(db, options);
    if (refused) throw new AppError(refused.code, refused.message);
  }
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

const percent = (bp: number) => `${(bp / 100).toFixed(1)}%`;

/**
 * Stops a test. A simulated test finishes with the leader so far; a YouTube test is
 * cancelled without a winner, because its results live in YouTube Studio.
 */
export async function stopAbTest(id: string, userId: string): Promise<AbTest> {
  const row = await findAbTest(db, id);
  if (!row) throw notFound('A/B test');
  if (row.status !== 'active') throw new AppError('CONFLICT', 'Test này đã dừng.');
  if (row.isSimulated) {
    await stopAndFinish(row);
    return getAbTest(id);
  }
  await db.transaction(async (tx) => {
    const locked = await lockAbTest(tx, id);
    if (locked?.status !== 'active') throw new AppError('CONFLICT', 'Test này đã dừng.');
    await updateAbTest(tx, id, { status: 'archived', finishedAt: new Date(), winnerOptionId: null, updatedBy: userId });
    await appendEvent(tx, {
      projectId: row.projectId,
      actorType: 'user',
      actorUserId: userId,
      action: 'ab_test_cancelled',
      summary: 'Cancelled the YouTube test without results',
    });
  });
  return getAbTest(id);
}

/**
 * Records the results of a YouTube test as the user read them in YouTube Studio, and the
 * outcome YouTube reported. Allowed once, while the test is active; the entry is logged.
 */
export async function saveAbTestResults(id: string, body: z.infer<typeof abTestResultsRequestSchema>, userId: string): Promise<AbTest> {
  const row = await findAbTest(db, id);
  if (!row) throw notFound('A/B test');
  if (row.isSimulated || row.method !== 'youtube_test') throw new AppError('VALIDATION_FAILED', 'Chỉ YouTube test mới nhập kết quả tay.');
  const arms = await findAbTestArms(db, id);
  const armIds = arms.map((a) => a.optionId).sort();
  const resultIds = body.results.map((r) => r.optionId).sort();
  if (armIds.join() !== resultIds.join()) throw new AppError('VALIDATION_FAILED', 'Nhập kết quả cho đúng các phương án trong test.');
  const total = body.results.reduce((s, r) => s + r.watchTimeShareBp, 0);
  // YouTube Studio rounds each share to one decimal, so the sum can miss 100% slightly.
  if (Math.abs(total - 10000) > 100) throw new AppError('VALIDATION_FAILED', `Tỉ lệ thời gian xem cộng lại là ${percent(total)}. Bạn kiểm tra lại, tổng phải gần 100%.`);
  if (body.winnerOptionId && !armIds.includes(body.winnerOptionId)) throw new AppError('VALIDATION_FAILED', 'Bản thắng phải là một phương án trong test.');
  const options = await requireOptions(row.projectId, armIds);
  const label = (optionId: string) => options.find((o) => o.id === optionId)?.label ?? '?';
  await db.transaction(async (tx) => {
    const locked = await lockAbTest(tx, id);
    if (locked?.status !== 'active') throw new AppError('CONFLICT', 'Test này đã có kết quả hoặc đã dừng.');
    for (const r of body.results) {
      await updateAbTestArm(tx, id, r.optionId, { watchTimeShareBp: r.watchTimeShareBp, impressions: r.impressions, ctrBp: r.ctrBp, updatedBy: userId });
    }
    const now = new Date();
    await updateAbTest(tx, id, { status: 'archived', finishedAt: now, resultsEnteredAt: now, winnerOptionId: body.winnerOptionId, updatedBy: userId });
    const shares = [...body.results].sort((a, b) => label(a.optionId).localeCompare(label(b.optionId))).map((r) => `${label(r.optionId)} ${percent(r.watchTimeShareBp)}`);
    await appendEvent(tx, {
      projectId: row.projectId,
      actorType: 'user',
      actorUserId: userId,
      action: 'ab_test_results',
      summary: `Entered the YouTube test results from YouTube Studio: watch time share ${shares.join(', ')}; ${body.winnerOptionId ? `option ${label(body.winnerOptionId)} won` : 'performed the same'}`,
    });
  });
  // A real result is the strongest thing to learn from: the coach reads the project again.
  await startCoachIfIdle(row.projectId, userId);
  return getAbTest(id);
}

/** The JPG prepared for one option of a YouTube test, to upload in YouTube Studio. */
export async function openTestImage(id: string, optionId: string) {
  const arm = (await findAbTestArms(db, id)).find((a) => a.optionId === optionId);
  const file = arm?.imageFileId ? await findFile(db, arm.imageFileId) : undefined;
  const option = await findOption(db, optionId);
  if (!file || !option) throw notFound('Image');
  return { fileName: testImageName(option.label), byteSize: file.byteSize, stream: storage.stream(file.storageKey) };
}

/** After a restart, simulated tests carry on where they were. */
export async function resumeActiveTests(): Promise<void> {
  for (const test of await findActiveAbTests(db)) {
    if (!test.isSimulated) continue;
    // The ticker's timer keeps this context: each day is written inside the test's organisation.
    runAs({ userId: 'system', organizationId: test.organizationId, role: 'member' }, () => testRunner.start(test.id));
  }
}
