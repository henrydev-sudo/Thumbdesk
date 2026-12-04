import { z } from 'zod';
import * as z4 from 'zod/v4';
import { RUBRIC_V1, RUBRIC_VERSION, uuidv7 } from '@thumbdesk/shared';
import { findChannel } from '../../projects/projects.queries.js';
import { saveImage } from '../../files/files.service.js';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { insertBenchmarks, softDeleteBenchmarks } from '../agents.queries.js';
import { getResearchProvider, getTextProvider, getThumbnailFetcher } from '../providers/index.js';
import { YOUTUBE_VIDEO_ID } from '../providers/youtube-thumbnails.js';
import { describeProject, SYSTEM_BASE } from '../shared/agent-inputs.js';

/** Most benchmarks kept, and the fewest that make a useful comparison. */
const MAX_BENCHMARKS = 8;
const MIN_BENCHMARKS = 3;
/** A channel's typical views need at least this many recent videos. */
const MIN_RECENT_COUNTS = 3;
const MAX_LABEL = 60;

const tubeiqAnswer = z4.object({
  status: z4.enum(['ok', 'unavailable']),
  /** Why TubeIQ was unavailable, or which topic and filters were used. */
  note: z4.string(),
  topicName: z4.string().nullable(),
  videos: z4.array(
    z4.object({
      videoId: z4.string(),
      title: z4.string(),
      channelId: z4.string(),
      channelTitle: z4.string(),
      viewCount: z4.number().int(),
      publishedAt: z4.string(),
      /** View counts of the channel's recent videos, copied from TubeIQ. */
      channelRecentViewCounts: z4.array(z4.number().int()),
    }),
  ),
});

const CRITERION_IDS = RUBRIC_V1.map((c) => c.id) as [string, ...string[]];

const scoreAnswer = z4.object({
  thumbnails: z4.array(
    z4.object({
      index: z4.number().int(),
      criteria: z4.array(z4.object({ id: z4.enum(CRITERION_IDS), score: z4.number().int() })),
    }),
  ),
});

const RUBRIC_TEXT = RUBRIC_V1.map((c) => `- ${c.id} (max ${c.max}): ${c.label}`).join('\n');

type Candidate = {
  videoId: string;
  title: string;
  channelTitle: string;
  viewCount: number;
  /** Views over the channel's median views, in 1/10000 units. */
  viewsMultipleBp: number;
  source: 'tubeiq' | 'own_channel';
};

type Prepared = { topicName: string | null; items: Array<Candidate & { thumbnail: Buffer; scoreTotal: number | null }> };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function shorten(title: string): string {
  const clean = title.replace(/\s+/g, ' ').trim();
  return clean.length <= MAX_LABEL ? clean : `${clean.slice(0, MAX_LABEL - 1).trimEnd()}…`;
}

/** Checks every number the answer gives and computes the metric in code; the model never does the maths. */
function toCandidates(answer: z4.infer<typeof tubeiqAnswer>, ownChannelId: string | null): Candidate[] {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const v of answer.videos) {
    if (!YOUTUBE_VIDEO_ID.test(v.videoId) || seen.has(v.videoId)) continue;
    const counts = v.channelRecentViewCounts.filter((n) => Number.isSafeInteger(n) && n >= 0).slice(0, 30);
    if (!Number.isSafeInteger(v.viewCount) || v.viewCount < 0 || counts.length < MIN_RECENT_COUNTS) continue;
    const typical = median(counts);
    if (typical <= 0) continue;
    seen.add(v.videoId);
    out.push({
      videoId: v.videoId,
      title: v.title.trim() || v.videoId,
      channelTitle: v.channelTitle.trim(),
      viewCount: v.viewCount,
      viewsMultipleBp: Math.min(2_000_000_000, Math.round((v.viewCount / typical) * 10000)),
      source: ownChannelId && v.channelId === ownChannelId ? 'own_channel' : 'tubeiq',
    });
  }
  return out.sort((a, b) => b.viewsMultipleBp - a.viewsMultipleBp);
}

/**
 * Real research agent (docs/02 §1): a Claude session with the TubeIQ tools picks videos in
 * the same niche that beat their channel's usual views, and copies the numbers. Code checks
 * the numbers, computes views ÷ the channel's median views, downloads each thumbnail from
 * YouTube, and has the vision model score the pictures on the same rubric as our designs.
 * TubeIQ has no CTR, so every benchmark's real result is the views multiple.
 */
export const researchAgent = defineAgent<Record<string, unknown>, { count: number; isPartial: boolean }, Prepared>({
  id: 'research',
  needsOption: false,
  inputSchema: z.object({}).passthrough(),
  outputSchema: z.object({ count: z.number().int(), isPartial: z.boolean() }),
  async prepare(_input, ctx) {
    const channel = await findChannel(ctx.tx, ctx.project.channelId);
    const ownChannelId = channel?.youtubeChannelId ?? null;
    const project = await describeProject(ctx);

    const answer = await getResearchProvider().generate({
      purpose: 'research.tubeiq',
      system: `${SYSTEM_BASE}\nYou are the research agent. You read YouTube data from TubeIQ with your TubeIQ tools and copy it exactly. You never estimate or invent a number, an id or a title.`,
      prompt: `${project}

Find benchmark videos for this thumbnail in TubeIQ:
1. Use list_topics to find the topic closest to the request and title, then list_videos (with topic_id or search) to find videos in the same niche published in the last 12 months.
2. Pick 6 to 8 videos that got clearly more views than their channel usually gets. Prefer different channels.
3. For each, list_videos with that channel_id and copy the view counts of the channel's most recent videos (up to 30) into channelRecentViewCounts.
${ownChannelId ? `4. Our channel's YouTube id is ${ownChannelId}. If TubeIQ has it, also include up to 3 of its best recent videos the same way.\n` : ''}
Copy videoId (the 11-character YouTube id), title, channelId, channelTitle, viewCount and publishedAt exactly as TubeIQ gives them. Leave out any video whose numbers you cannot read.
If you have no TubeIQ tools, or TubeIQ fails, answer status "unavailable" with the reason in note and no videos. Otherwise status "ok", topicName the TubeIQ topic you used (or null), and in note one line on how you chose.`,
      schema: tubeiqAnswer,
      effort: 'medium',
    });
    if (answer.status === 'unavailable') {
      throw new AgentFailure(
        `TubeIQ chưa trả dữ liệu (${answer.note.trim() || 'không rõ lý do'}). Phiên Claude Code trả lời ThumbDesk cần thấy TubeIQ: gõ /mcp trong phiên đó để kiểm tra. Thumbnail đối chiếu cũ được giữ nguyên.`,
      );
    }

    const candidates = toCandidates(answer, ownChannelId);
    const fetchThumbnail = getThumbnailFetcher();
    const fetched = await Promise.all(candidates.map(async (c) => ({ ...c, thumbnail: await fetchThumbnail(c.videoId) })));
    const withPictures = fetched.filter((c): c is Candidate & { thumbnail: Buffer } => c.thumbnail !== null).slice(0, MAX_BENCHMARKS);
    if (withPictures.length < MIN_BENCHMARKS) {
      throw new AgentFailure(
        `Chỉ lấy được ${withPictures.length} thumbnail có đủ số liệu từ TubeIQ (cần ít nhất ${MIN_BENCHMARKS}). Thumbnail đối chiếu cũ được giữ nguyên.`,
      );
    }

    // Pictures only, with no titles or numbers, so the score is not swayed by the views.
    const scores = await getTextProvider().generate({
      purpose: 'research.score',
      system: `${SYSTEM_BASE}\nYou are the research agent scoring published thumbnails with the same rubric the critic uses for our designs.`,
      images: withPictures.map((c, i) => ({ caption: `Thumbnail ${i}:`, mediaType: 'image/jpeg' as const, data: c.thumbnail })),
      prompt: `${project}\n\nScore each of the ${withPictures.length} thumbnails on every criterion of rubric v${RUBRIC_VERSION}, using whole numbers from 0 to the criterion's max:\n${RUBRIC_TEXT}\n\nFor "channel style", judge whether the thumbnail looks consistent and branded. Return one entry per thumbnail with its index and every criterion exactly once.`,
      schema: scoreAnswer,
      effort: 'medium',
    });

    const items = withPictures.map((c, i) => {
      const found = scores.thumbnails.find((t) => t.index === i);
      const parts = RUBRIC_V1.map((r) => {
        const score = found?.criteria.find((x) => x.id === r.id)?.score;
        return score === undefined ? null : Math.max(0, Math.min(r.max, score));
      });
      const isComplete = parts.every((p) => p !== null);
      return { ...c, scoreTotal: isComplete ? parts.reduce<number>((sum, p) => sum + (p ?? 0), 0) : null };
    });
    return { topicName: answer.topicName?.trim() || null, items };
  },
  async run(_input, ctx, prepared) {
    await softDeleteBenchmarks(ctx.tx, ctx.project.id);
    const rows = [];
    for (const item of prepared.items) {
      const file = await saveImage(ctx.tx, ctx.storage, item.thumbnail, 'system');
      rows.push({
        id: uuidv7(),
        projectId: ctx.project.id,
        source: item.source,
        label: shorten(item.title),
        thumbnailFileId: file.id,
        metricKind: 'views_multiple' as const,
        metricValueBp: item.viewsMultipleBp,
        scoreTotal: item.scoreTotal,
        rubricVersion: item.scoreTotal === null ? null : RUBRIC_VERSION,
        youtubeVideoId: item.videoId,
        channelTitle: item.channelTitle || null,
        viewCount: item.viewCount,
        isSimulated: false,
        updatedBy: 'system',
      });
    }
    await insertBenchmarks(ctx.tx, rows);
    const own = rows.filter((r) => r.source === 'own_channel').length;
    const topic = prepared.topicName ? ` (chủ đề ${prepared.topicName})` : '';
    return {
      resultNote: `Đã lấy ${rows.length} thumbnail từ TubeIQ${topic}${own > 0 ? `, ${own} của kênh bạn` : ''}`,
      output: { count: rows.length, isPartial: false },
      event: {
        summary: `Read ${rows.length} benchmarks from TubeIQ${prepared.topicName ? ` in topic "${prepared.topicName}"` : ''} and scored them on rubric v${RUBRIC_VERSION}`,
      },
    };
  },
});
