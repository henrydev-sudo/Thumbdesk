import { z } from 'zod';
import { uuidv7 } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agents/agent-types.js';
import { findOption } from '../design/design.queries.js';
import { findActiveAbTestForProject, insertAbTest } from './ab-tests.queries.js';
import { testRunner } from './test-runner.js';

const inputSchema = z.object({
  method: z.enum(['take_turns', 'youtube_test']),
  optionAId: z.string().uuid(),
  optionBId: z.string().uuid(),
  durationDays: z.number().int().min(2).max(28),
});

/**
 * Starts an A/B test. In v1 the runner is simulated (one day per second) and every record
 * says so. Changing the thumbnail on the channel only happens with the real runner.
 */
export const testAgent = defineAgent({
  id: 'test',
  needsOption: false,
  inputSchema,
  outputSchema: z.object({ abTestId: z.string() }),
  async run(input, ctx) {
    if (input.optionAId === input.optionBId) throw new AgentFailure('Chọn hai phương án khác nhau để test.');
    const [a, b] = await Promise.all([findOption(ctx.tx, input.optionAId), findOption(ctx.tx, input.optionBId)]);
    if (!a || !b || a.projectId !== ctx.project.id || b.projectId !== ctx.project.id) throw new AgentFailure('Phương án không thuộc dự án này.');
    if (await findActiveAbTestForProject(ctx.tx, ctx.project.id)) throw new AgentFailure('Đang có một A/B test chạy. Dừng test đó trước.');
    const row = await insertAbTest(ctx.tx, {
      id: uuidv7(),
      projectId: ctx.project.id,
      method: input.method,
      optionAId: a.id,
      optionBId: b.id,
      durationDays: input.durationDays,
      status: 'active',
      isSimulated: true,
      startedAt: new Date(),
      updatedBy: ctx.userId,
    });
    testRunner.start(row.id);
    const method = input.method === 'take_turns' ? 'Take turns' : 'YouTube test';
    return {
      resultNote: `Đã bắt đầu test ${input.durationDays} ngày (mô phỏng)`,
      output: { abTestId: row.id },
      event: { summary: `Started a ${input.durationDays}-day A/B test (${method}, simulated): option ${a.label} vs option ${b.label}` },
    };
  },
});
