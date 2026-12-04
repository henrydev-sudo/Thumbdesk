import { z } from 'zod';
import { RUBRIC_VERSION, uuidv7 } from '@thumbdesk/shared';
import { env } from '../../../env.js';
import { thumbnailCard } from '../../../lib/placeholder-images.js';
import { saveImage } from '../../files/files.service.js';
import { defineAgent } from '../agent-types.js';
import { insertBenchmarks, softDeleteBenchmarks } from '../agents.queries.js';

type Sample = { label: string; source: 'tubeiq' | 'own_channel'; metric: number; score: number; color: string };

/** Fictional Garage Zero competitors (TorqueLab, Apex Archive) and own videos. Seed data only. */
export const SAMPLE_BENCHMARKS: Sample[] = [
  { label: 'Abandoned', source: 'tubeiq', metric: 42000, score: 88, color: '#3A4552' },
  { label: 'Seized?', source: 'tubeiq', metric: 31000, score: 79, color: '#C77A0A' },
  { label: 'Sleeper', source: 'own_channel', metric: 980, score: 86, color: '#0E7C66' },
  { label: '30 years', source: 'own_channel', metric: 810, score: 80, color: '#1F5FBF' },
  { label: 'Dead?', source: 'tubeiq', metric: 27000, score: 74, color: '#7A3FC4' },
  { label: 'Rust', source: 'tubeiq', metric: 24000, score: 71, color: '#5A3A1E' },
  { label: 'Runs!', source: 'tubeiq', metric: 21000, score: 69, color: '#7A2A22' },
  { label: '$500 fix', source: 'own_channel', metric: 760, score: 77, color: '#B4232A' },
];

/**
 * Fake: returns fixed, made-up benchmarks with pictures drawn locally, marked simulated.
 * The real agent (real.ts) reads videos and view counts from TubeIQ.
 * FAKE_TUBEIQ_DOWN=true simulates TubeIQ being unreachable (partial result).
 */
export const researchAgent = defineAgent({
  id: 'research',
  needsOption: false,
  inputSchema: z.object({}).passthrough(),
  outputSchema: z.object({ count: z.number().int(), isPartial: z.boolean() }),
  async run(_input, ctx) {
    const isPartial = env.FAKE_TUBEIQ_DOWN;
    const picked = SAMPLE_BENCHMARKS.filter((b) => !isPartial || b.source === 'own_channel');
    await softDeleteBenchmarks(ctx.tx, ctx.project.id);
    const rows = [];
    for (const b of picked) {
      const file = await saveImage(ctx.tx, ctx.storage, await thumbnailCard(b.color, b.label), 'system');
      rows.push({
        id: uuidv7(),
        projectId: ctx.project.id,
        source: b.source,
        label: b.label,
        thumbnailFileId: file.id,
        metricKind: b.source === 'tubeiq' ? ('views_multiple' as const) : ('ctr' as const),
        metricValueBp: b.metric,
        scoreTotal: b.score,
        rubricVersion: RUBRIC_VERSION,
        isSimulated: true,
        updatedBy: 'system',
      });
    }
    await insertBenchmarks(ctx.tx, rows);
    return {
      resultNote: isPartial
        ? `Không lấy được thumbnail đối thủ từ TubeIQ. Đã lấy ${rows.length} thumbnail trên kênh`
        : `Đã lấy ${rows.length} thumbnail đối chiếu kèm chỉ số`,
      output: { count: rows.length, isPartial },
      event: { summary: isPartial ? `Fetched ${rows.length} own-channel benchmarks (TubeIQ unreachable)` : `Fetched ${rows.length} benchmarks with metrics` },
    };
  },
});
