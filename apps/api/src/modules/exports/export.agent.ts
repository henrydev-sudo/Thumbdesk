import sharp from 'sharp';
import { z } from 'zod';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from '@thumbdesk/shared';
import { AgentFailure, defineAgent } from '../agents/agent-types.js';
import { readFileBytes, saveFile } from '../files/files.service.js';
import { findExport, updateExport } from './exports.queries.js';

const JPG_TARGET_BYTES = 2 * 1024 * 1024;

/** Builds the JPG under 2 MB, starting at high quality. */
export async function makeJpeg(png: Buffer): Promise<Buffer> {
  for (const quality of [92, 86, 80, 72, 64, 55]) {
    const jpg = await sharp(png).flatten({ background: '#000000' }).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (jpg.byteLength <= JPG_TARGET_BYTES) return jpg;
  }
  throw new AgentFailure('Không nén được JPG xuống dưới 2 MB.');
}

/** Gives every original a unique name inside originals/, keeping the uploaded name. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    if (n === 0) return name;
    const dot = name.lastIndexOf('.');
    return dot > 0 ? `${name.slice(0, dot)}-${n + 1}${name.slice(dot)}` : `${name}-${n + 1}`;
  });
}

/**
 * Export agent: checks the approved design and stages the image files for the zip.
 * The PSD and the composite come from the browser worker; JPG and PNG are made here.
 */
export const exportAgent = defineAgent({
  id: 'export',
  needsOption: false,
  inputSchema: z.object({ exportId: z.string().uuid() }),
  outputSchema: z.object({ fileCount: z.number().int() }),
  async run(input, ctx) {
    const exportRow = await findExport(ctx.tx, input.exportId);
    if (!exportRow) throw new AgentFailure('Không tìm thấy lần xuất.');
    const project = ctx.project;
    if (!project.approvedAt || project.approvedOptionId !== exportRow.optionId) {
      throw new AgentFailure('Thiết kế chưa được duyệt.');
    }
    const composite = await readFileBytes(ctx.tx, ctx.storage, exportRow.compositeFileId);
    const meta = await sharp(composite.data).metadata();
    if (meta.width !== CANVAS_WIDTH || meta.height !== CANVAS_HEIGHT) {
      throw new AgentFailure(`Ảnh xuất phải là ${CANVAS_WIDTH} × ${CANVAS_HEIGHT}.`);
    }
    const selected = new Set(exportRow.selectedFiles);
    const contents: Array<{ path: string; fileId: string }> = [];
    if (selected.has('jpg')) {
      const jpg = await makeJpeg(composite.data);
      const file = await saveFile(ctx.tx, ctx.storage, jpg, 'image/jpeg', 'system', { width: CANVAS_WIDTH, height: CANVAS_HEIGHT });
      contents.push({ path: 'thumbnail.jpg', fileId: file.id });
    }
    if (selected.has('png')) contents.push({ path: 'thumbnail.png', fileId: composite.row.id });
    if (selected.has('psd')) {
      if (!exportRow.psdFileId) throw new AgentFailure('Thiếu file PSD từ trình duyệt.');
      contents.push({ path: 'design.psd', fileId: exportRow.psdFileId });
    }
    if (selected.has('originals')) {
      const names = uniqueNames(ctx.sourceImages.map((s) => s.originalFileName));
      ctx.sourceImages.forEach((s, i) => contents.push({ path: `originals/${names[i] ?? s.originalFileName}`, fileId: s.fileId }));
    }
    await updateExport(ctx.tx, exportRow.id, { contents, updatedBy: 'system' });
    return {
      resultNote: `Đã dựng ${contents.length} file, kiểm tra ${CANVAS_WIDTH} × ${CANVAS_HEIGHT}`,
      output: { fileCount: contents.length },
    };
  },
});
