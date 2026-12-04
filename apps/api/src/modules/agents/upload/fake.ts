import { z } from 'zod';
import { uuidv7 } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agent-types.js';
import { findExport, insertChannelUpload } from '../../exports/exports.queries.js';

const inputSchema = z.object({ exportId: z.string().uuid() });

/**
 * Fake: records a SIMULATED upload. Nothing is sent to YouTube until phase 5
 * (thumbnails.set). The record and the UI both say "simulated".
 */
export const uploadAgent = defineAgent({
  id: 'upload',
  needsOption: false,
  inputSchema,
  outputSchema: z.object({ channelUploadId: z.string() }),
  async run(input, ctx) {
    const exportRow = await findExport(ctx.tx, input.exportId);
    if (!exportRow || exportRow.status !== 'active') throw new AgentFailure('Chưa có bản xuất xong để đăng.');
    if (!exportRow.selectedFiles.includes('jpg')) throw new AgentFailure('Bản xuất không có file JPG cho YouTube.');
    const row = await insertChannelUpload(ctx.tx, {
      id: uuidv7(),
      projectId: ctx.project.id,
      exportId: exportRow.id,
      youtubeVideoId: ctx.project.youtubeVideoId,
      status: 'active',
      isSimulated: true,
      updatedBy: ctx.userId,
    });
    return {
      resultNote: 'Đã giả lập đăng thumbnail. Chưa nối YouTube',
      output: { channelUploadId: row.id },
      event: { summary: `Simulated upload of thumbnail.jpg to "${ctx.project.videoTitle}" (YouTube not connected yet)` },
    };
  },
});
