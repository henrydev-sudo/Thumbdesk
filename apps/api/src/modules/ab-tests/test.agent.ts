import sharp from 'sharp';
import { z } from 'zod';
import { CANVAS_HEIGHT, CANVAS_WIDTH, uuidv7, YOUTUBE_SIZE_TARGETS } from '@thumbdesk/shared';
import { AgentFailure, defineAgent, type AgentContext } from '../agents/agent-types.js';
import { findOption, type OptionRow } from '../design/design.queries.js';
import { encodeForYoutube } from '../exports/youtube-image.js';
import { readFileBytes, saveFile } from '../files/files.service.js';
import { findActiveAbTestForProject, insertAbTest, insertAbTestArms } from './ab-tests.queries.js';
import { gateMessage, optionsBelowGate } from './ab-test-rules.js';
import { testRunner } from './test-runner.js';

const inputSchema = z.object({
  method: z.enum(['take_turns', 'youtube_test']),
  optionAId: z.string().uuid(),
  optionBId: z.string().uuid(),
  optionCId: z.string().uuid().optional(),
  durationDays: z.number().int().min(2).max(28),
  compositeFileIds: z.record(z.string().uuid(), z.string().uuid()).optional(),
});
type Input = z.infer<typeof inputSchema>;

type Prepared = Array<{ optionId: string; documentVersion: number; data: Buffer }>;

const optionIdsOf = (input: Input) => [input.optionAId, input.optionBId, ...(input.optionCId ? [input.optionCId] : [])];

async function loadOptions(ctx: AgentContext, input: Input): Promise<OptionRow[]> {
  const ids = optionIdsOf(input);
  if (new Set(ids).size !== ids.length) throw new AgentFailure('Chọn các phương án khác nhau để test.');
  const options = await Promise.all(ids.map((id) => findOption(ctx.tx, id)));
  if (options.some((o) => !o || o.projectId !== ctx.project.id)) throw new AgentFailure('Phương án không thuộc dự án này.');
  return options.filter((o): o is OptionRow => Boolean(o));
}

/**
 * Starts an A/B test.
 * - YouTube test: the user runs it in YouTube Studio's "Test & compare". This agent makes
 *   one JPG per option under YouTube's 2 MB limit from the browser render; the user uploads
 *   them and later types in the results. Nothing here is simulated.
 * - Take turns: needs the YouTube channel connection, so it is simulated (one day per
 *   AB_TEST_DAY_MS) and every record says so.
 */
export const testAgent = defineAgent<Input, { abTestId: string }, Prepared>({
  id: 'test',
  needsOption: false,
  inputSchema,
  outputSchema: z.object({ abTestId: z.string() }),
  async prepare(input, ctx) {
    if (input.method !== 'youtube_test') return [];
    const options = await loadOptions(ctx, input);
    const failing = await optionsBelowGate(ctx.tx, options);
    if (failing.length > 0) throw new AgentFailure(gateMessage(failing));
    const prepared: Prepared = [];
    for (const option of options) {
      const fileId = input.compositeFileIds?.[option.id];
      if (!fileId) throw new AgentFailure(`Thiếu ảnh của phương án ${option.label}.`);
      const png = await readFileBytes(ctx.tx, ctx.storage, fileId);
      const meta = await sharp(png.data).metadata();
      if (meta.format !== 'png' || meta.width !== CANVAS_WIDTH || meta.height !== CANVAS_HEIGHT) {
        throw new AgentFailure(`Ảnh của phương án ${option.label} phải là PNG ${CANVAS_WIDTH} × ${CANVAS_HEIGHT}.`);
      }
      const image = await encodeForYoutube(png.data, '1280x720', 'jpg', YOUTUBE_SIZE_TARGETS.limit.maxBytes);
      prepared.push({ optionId: option.id, documentVersion: option.documentVersion, data: image.data });
    }
    return prepared;
  },
  async run(input, ctx, prepared) {
    const options = await loadOptions(ctx, input);
    if (input.method === 'take_turns' && options.length !== 2) throw new AgentFailure('Take turns chỉ so hai phương án.');
    if (await findActiveAbTestForProject(ctx.tx, ctx.project.id)) throw new AgentFailure('Đang có một A/B test chạy. Dừng test đó trước.');
    const isManual = input.method === 'youtube_test';
    if (isManual) {
      // The scores may have changed while the images were being made.
      const failing = await optionsBelowGate(ctx.tx, options);
      if (failing.length > 0) throw new AgentFailure(gateMessage(failing));
    }
    const [a, b, c] = options;
    if (!a || !b) throw new AgentFailure('Cần ít nhất hai phương án để test.');
    const row = await insertAbTest(ctx.tx, {
      id: uuidv7(),
      projectId: ctx.project.id,
      method: input.method,
      optionAId: a.id,
      optionBId: b.id,
      optionCId: c?.id ?? null,
      durationDays: input.durationDays,
      status: 'active',
      isSimulated: !isManual,
      startedAt: new Date(),
      updatedBy: ctx.userId,
    });
    const labels = options.map((o) => o.label).join(', ');
    if (!isManual) {
      testRunner.start(row.id);
      return {
        resultNote: `Đã bắt đầu test ${input.durationDays} ngày (mô phỏng)`,
        output: { abTestId: row.id },
        event: { summary: `Started a ${input.durationDays}-day A/B test (Take turns, simulated): options ${labels}` },
      };
    }
    const arms = [];
    for (const option of options) {
      const image = prepared.find((p) => p.optionId === option.id);
      if (!image) throw new AgentFailure(`Thiếu ảnh của phương án ${option.label}.`);
      if (image.documentVersion !== option.documentVersion) throw new AgentFailure('Thiết kế đã đổi trong lúc agent làm việc. Chạy lại agent.');
      const file = await saveFile(ctx.tx, ctx.storage, image.data, 'image/jpeg', 'system', { width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
      arms.push({ id: uuidv7(), abTestId: row.id, optionId: option.id, imageFileId: file.id, updatedBy: ctx.userId });
    }
    await insertAbTestArms(ctx.tx, arms);
    return {
      resultNote: `Đã chuẩn bị ${options.length} ảnh cho YouTube test. Bạn tải ảnh lên YouTube Studio`,
      output: { abTestId: row.id },
      event: { summary: `Prepared a YouTube test of options ${labels}: ${options.length} JPG images for YouTube Studio's Test & compare, run by the user` },
    };
  },
});
