import { ZipArchive } from 'archiver';
import { z } from 'zod';
import {
  AGENT_META,
  isPhotoEditLayer,
  ORIGINALS_OTHER_FOLDER,
  photoEditCounts,
  ORIGINALS_USED_FOLDER,
  OWNER_NAME,
  slugify,
  splitOriginals,
  youtubeWatchUrl,
  type AgentId,
  type Layer,
  type Manifest,
  type ManifestOriginal,
} from '@thumbdesk/shared';
import { sha256 } from '../../lib/hash.js';
import { AgentFailure, defineAgent } from '../agents/agent-types.js';
import { describeScoredOn } from '../standards/standards.service.js';
import { readFileBytes, saveFile } from '../files/files.service.js';
import { countHumanWork, listProjectEvents, verifyChain, type EventRow } from '../history/history.service.js';
import { findChannel, findIdeaReferences } from '../projects/projects.queries.js';
import { listUsers } from '../projects/projects.service.js';
import { findLatestFullEvaluationForVersion, isSimulatedEvaluation } from '../evaluations/evaluations.queries.js';
import { findOption } from '../design/design.queries.js';
import { findExport, updateExport } from './exports.queries.js';
import { artworkNotices } from './artwork-notices.js';
import { renderPdf } from './pdf.js';

const fmt = (d: Date) => d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

function actorName(e: EventRow, names: Map<string, string>): string {
  if (e.actorType === 'agent') {
    const agent = e.agentId ? AGENT_META[e.agentId].label : 'AI agent';
    return e.approvedBy ? `${agent}, approved by ${names.get(e.approvedBy) ?? 'a user'}` : agent;
  }
  return names.get(e.actorUserId ?? '') ?? 'User';
}

async function zip(folder: string, entries: Array<{ path: string; data: Buffer }>): Promise<Buffer> {
  const archive = new ZipArchive({ zlib: { level: 6 } });
  const chunks: Buffer[] = [];
  archive.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    archive.on('end', () => resolve(Buffer.concat(chunks)));
    archive.on('error', reject);
  });
  for (const e of entries) archive.append(e.data, { name: `${folder}/${e.path}`, date: new Date('2000-01-01T00:00:00Z') });
  await archive.finalize();
  return done;
}

/**
 * Copyright agent: writes the records (history JSON + PDF, ownership statement, reference
 * note), the manifest with a sha256 for every file, and the zip. All numbers come from
 * stored rows. Nothing made by an agent is labelled as made by a person.
 */
/**
 * What AI made in the approved design, for the ownership statement: pictures the Image agent
 * drew, pictures an AI edit changed (docs/12 #1, #11) and, of those, the ones whose face it
 * changed. Hidden layers count: they are in the PSD.
 */
export function aiWorkCounts(layers: readonly Layer[]): { aiPictures: number; aiEdited: number; aiFaces: number } {
  const aiPictures = layers.filter((l) => l.kind === 'image' && l.provenance.agentId === 'image' && l.provenance.origin === 'agent' && !isPhotoEditLayer(l)).length;
  const { edited, faces } = photoEditCounts(layers);
  return { aiPictures, aiEdited: edited, aiFaces: faces };
}

export const copyrightAgent = defineAgent({
  id: 'copyright',
  needsOption: false,
  inputSchema: z.object({ exportId: z.string().uuid() }),
  outputSchema: z.object({ zipFileId: z.string(), bytes: z.number().int() }),
  async run(input, ctx) {
    const exportRow = await findExport(ctx.tx, input.exportId);
    if (!exportRow) throw new AgentFailure('Không tìm thấy lần xuất.');
    const project = ctx.project;
    const option = await findOption(ctx.tx, exportRow.optionId);
    if (!option || project.approvedDocumentVersion === null) throw new AgentFailure('Thiết kế chưa được duyệt.');
    const evaluation = await findLatestFullEvaluationForVersion(ctx.tx, option.id, project.approvedDocumentVersion);
    if (!evaluation) throw new AgentFailure('Thiếu điểm của bản đã duyệt.');
    // The ownership statement and the manifest print this score as a fact about the design.
    if (await isSimulatedEvaluation(ctx.tx, evaluation.id)) throw new AgentFailure('Điểm của bản đã duyệt là điểm giả lập nên không ghi vào hồ sơ. Bạn chấm lại bằng Critic agent thật rồi duyệt lại.');
    const scoredOn = await describeScoredOn(ctx.tx, evaluation.standardVersionId);
    const [events, users, channel, references] = await Promise.all([
      listProjectEvents(ctx.tx, project.id),
      listUsers(ctx.tx),
      findChannel(ctx.tx, project.channelId),
      findIdeaReferences(ctx.tx, project.id),
    ]);
    const chain = verifyChain(events);
    if (!chain.isValid) throw new AgentFailure(`Lịch sử bị sửa ở bước ${chain.brokenAtSeq}. Không xuất hồ sơ.`);
    const names = new Map(users.map((u) => [u.id, u.name]));
    const designer = names.get(project.createdBy) ?? 'Designer';
    const human = countHumanWork(events, ctx.sourceImages.length);
    const selected = new Set(exportRow.selectedFiles);
    const exportedAt = new Date();
    const slug = slugify(project.fileName);
    const headHash = events.at(-1)?.hash ?? '';
    const agentsUsed = [...new Set(events.filter((e) => e.actorType === 'agent').map((e) => e.agentId as AgentId))];
    // Pictures the Image agent drew are not the owner's photos; the statement says so.
    const approvedDocument = [...events].reverse().find((e) => e.optionId === option.id && e.documentVersion === project.approvedDocumentVersion)?.documentAfter ?? option.document;
    const { aiPictures, aiEdited, aiFaces } = aiWorkCounts(approvedDocument.layers);
    // docs/08 #19: the photos the approved design is built from, and the project's other photos.
    const photos = splitOriginals(approvedDocument, ctx.sourceImages);
    const photoByFile = new Map(ctx.sourceImages.map((s) => [s.fileId, s]));
    const originalsIn = (folder: string): ManifestOriginal[] =>
      exportRow.contents.flatMap((c) => {
        const photo = c.path.startsWith(`${folder}/`) ? photoByFile.get(c.fileId) : undefined;
        return photo ? [{ path: c.path, originalFileName: photo.originalFileName, sha256: photo.sha256, uploadedAt: photo.uploadedAt, ...(photo.originNote ? { origin: photo.originNote } : {}) }] : [];
      });

    const entries: Array<{ path: string; data: Buffer }> = [];
    for (const item of exportRow.contents) {
      entries.push({ path: item.path, data: (await readFileBytes(ctx.tx, ctx.storage, item.fileId)).data });
    }

    if (selected.has('history')) {
      const json = {
        project: slug,
        generatedAt: exportedAt.toISOString(),
        hashRule: 'hash = sha256(prevHash + canonicalJson(content)); content = {projectId, optionId, seq, actorType, actorUserId, agentId, action, summary, patch, documentAfter, approvedBy, documentVersion, createdAt}; canonicalJson sorts object keys; the first prevHash is 64 zeros',
        headHash,
        events: events.map((e) => ({
          seq: e.seq,
          createdAt: e.createdAt.toISOString(),
          actorType: e.actorType,
          actor: actorName(e, names),
          actorUserId: e.actorUserId,
          agentId: e.agentId,
          action: e.action,
          summary: e.summary,
          approvedBy: e.approvedBy,
          approvedByName: e.approvedBy ? (names.get(e.approvedBy) ?? null) : null,
          projectId: e.projectId,
          optionId: e.optionId,
          patch: e.patch,
          documentAfter: e.documentAfter,
          documentVersion: e.documentVersion,
          prevHash: e.prevHash,
          hash: e.hash,
        })),
      };
      entries.push({ path: 'edit-history.json', data: Buffer.from(JSON.stringify(json, null, 2)) });
      const pdf = await renderPdf({ title: `Edit history · ${project.fileName}`, subject: 'Edit history' }, (w) => {
        w.title(`Edit history · ${project.fileName}`);
        w.paragraph(`Lịch sử từng bước của thumbnail "${project.videoTitle || project.fileName}". Mỗi bước ghi ai làm (người hay AI agent), làm gì, lúc nào. Bước do AI làm luôn ghi là AI làm, kèm người đã duyệt.`);
        w.table(
          ['Mục', 'Số lượng', 'Cách đếm'],
          [
            ['Ảnh gốc do người tải lên', String(human.originalPhotos), 'Số ảnh gốc trong dự án'],
            ['Thao tác tay', String(human.manualEdits), 'Bước do người làm có thay đổi thiết kế (gồm hoàn tác, làm lại)'],
            ['Quyết định của người', String(human.decisions), 'Giữ hoặc bỏ đề xuất AI, chọn phương án, duyệt'],
            ['Bước AI làm', String(human.agentSteps), 'Bước do AI agent làm'],
          ],
          [170, 70, 259],
        );
        w.heading(`${events.length} bước`);
        w.table(
          ['#', 'Time (UTC)', 'Who', 'What'],
          events.map((e) => [String(e.seq), fmt(e.createdAt).replace(' UTC', ''), actorName(e, names), e.summary]),
          [28, 92, 130, 249],
        );
        w.muted(`Chuỗi hash: mỗi bước lưu hash của bước trước. Hash bước cuối: ${headHash}. Bản máy đọc: edit-history.json.`);
      });
      entries.push({ path: 'edit-history.pdf', data: pdf });
    }

    if (selected.has('ownership')) {
      const pdf = await renderPdf({ title: 'Ownership statement', subject: project.fileName }, (w) => {
        w.title('Ownership statement');
        w.keyValues([
          ['Owner', OWNER_NAME],
          ['Designer', `${designer}, with the AI team`],
          ['Project', project.fileName],
          ['Video', project.videoTitle || '—'],
          ['Channel', channel?.name ?? '—'],
          ['Created', fmt(project.createdAt)],
          ['Approved', project.approvedAt ? fmt(project.approvedAt) : '—'],
          ['Exported', fmt(exportedAt)],
          ['Score', `${evaluation.total} of 100 (${scoredOn})`],
        ]);
        w.heading('Tuyên bố');
        w.paragraph(`${OWNER_NAME} là chủ sở hữu thumbnail này. Thumbnail được dựng từ ${photos.used.length} ảnh gốc do người của ${OWNER_NAME} tải lên, qua ${human.manualEdits} thao tác tay và ${human.decisions} quyết định của người, cùng ${human.agentSteps} bước do AI agent làm theo yêu cầu và được người duyệt.`);
        // Where each original came from (docs/12): this project, an earlier project (same file), the channel's assets, a video frame.
        const photoRows = (list: typeof photos.used) => list.map((s) => [s.originalFileName, s.originNote ?? 'Tải lên dự án này', fmt(new Date(s.uploadedAt)), `${s.sha256.slice(0, 16)}…`]);
        if (photos.used.length > 0) {
          w.heading('Ảnh gốc dùng trong thiết kế');
          w.table(['Ảnh', 'Nguồn', 'Vào dự án lúc', 'sha256'], photoRows(photos.used), [130, 159, 100, 110]);
        }
        const fromEarlier = photos.used.filter((s) => s.copiedFromProjectId !== null).length;
        if (fromEarlier > 0) {
          w.paragraph(`${fromEarlier} ảnh gốc ở trên đến từ dự án trước của kênh: dự án này dùng lại đúng file đã lưu (cùng sha256), không tải lên lại.`);
        }
        if (photos.other.length > 0) {
          w.heading('Ảnh gốc khác của dự án');
          w.paragraph(`${photos.other.length} ảnh dưới đây được tải lên cho dự án nhưng không có trong bản đã duyệt.${selected.has('originals') ? ` Trong file zip, chúng nằm riêng ở ${ORIGINALS_OTHER_FOLDER}.` : ''}`);
          w.table(['Ảnh', 'Nguồn', 'Vào dự án lúc', 'sha256'], photoRows(photos.other), [130, 159, 100, 110]);
        }
        if (aiPictures > 0) {
          w.paragraph(`Thumbnail có ${aiPictures} ảnh do Image agent vẽ bằng mô hình tạo ảnh AI theo mô tả của người, được người duyệt. Các ảnh này không phải ảnh gốc do người tải lên; layer của chúng ghi "AI picture" và tên Image agent.`);
        }
        if (aiEdited > 0) {
          w.paragraph(`Thumbnail có ${aiEdited} ảnh được Image agent sửa bằng AI (mở rộng ảnh, xoá vật, làm nét hoặc sửa mặt người) theo yêu cầu của người, được người duyệt. Ảnh đã sửa là file mới; ảnh gốc vẫn giữ nguyên, có sha256 ở trên. Layer của chúng ghi "AI edit" hoặc "AI edited face" và tên Image agent.`);
        }
        if (aiFaces > 0) {
          w.heading('Cảnh báo: khuôn mặt đã bị AI sửa');
          w.paragraph(`${aiFaces} ảnh trong thumbnail có khuôn mặt người đã bị AI sửa (đổi biểu cảm hoặc ánh sáng). Khuôn mặt trong thumbnail không còn đúng như ảnh chụp gốc. Người duyệt đã đồng ý với thay đổi này.`);
        }
        for (const notice of artworkNotices(approvedDocument)) w.paragraph(notice);
        w.paragraph('Mỗi layer trong design.psd ghi nguồn gốc trong tên layer: ảnh gốc của người dùng, phần người làm, hoặc phần AI làm kèm người duyệt. Phần AI làm không bị ghi thành người làm.');
        w.heading('AI agents đã tham gia');
        w.paragraph(agentsUsed.map((a) => AGENT_META[a].label).join(', ') || '—');
        w.heading('Ghi chú kỹ thuật về file PSD');
        w.paragraph('Layer chữ trong design.psd được ghi kèm ảnh chữ đã vẽ sẵn. Khi mở bằng Photoshop, chương trình có thể hỏi cập nhật layer chữ; dù chọn gì, hình hiển thị vẫn khớp thumbnail. Font cần có trên máy để sửa chữ: Anton, Inter.');
        w.paragraph('Layer chỉnh màu do Photoshop tự tính lại khi mở, nên có thể khác rất nhẹ so với thumbnail.png. Ảnh tổng hợp gắn trong file PSD trùng với thumbnail.png.');
        w.muted('Chưa xác nhận YouTube chấp nhận loại bằng chứng nào trong từng loại khiếu nại (docs/04-psd-export.md mục 2).');
      });
      entries.push({ path: 'ownership-statement.pdf', data: pdf });
    }

    if (selected.has('reference')) {
      const pdf = await renderPdf({ title: 'Reference note', subject: project.fileName }, (w) => {
        w.title('Reference note');
        w.paragraph(`Các thumbnail mẫu dưới đây chỉ dùng để học ý tưởng. Idea agent đọc mẫu và ghi ý tưởng lại bằng chữ; các agent dựng thiết kế chỉ nhận phần chữ đó và ghi chú của người dùng. Không hình ảnh nào của mẫu được ghép vào thiết kế.`);
        w.table(
          ['#', 'Mẫu', 'Học điều gì', 'Thêm lúc'],
          references.map((r, i) => [
            String(i + 1),
            r.youtubeVideoId ? `${r.title ?? 'Video YouTube'}${r.channelTitle ? ` · ${r.channelTitle}` : ''} · ${youtubeWatchUrl(r.youtubeVideoId)}` : 'Ảnh người dùng tải lên',
            [r.learnNote, r.idea && !r.idea.isSimulated ? r.idea.takeaways.join(' ') : ''].filter(Boolean).join(' · ') || 'Chưa ghi',
            fmt(r.createdAt),
          ]),
          [24, 170, 205, 100],
        );
        if (references.length === 0) w.muted('Dự án không dùng thumbnail mẫu nào.');
        w.heading('Thumbnail đối chiếu');
        w.paragraph(`Ảnh tham chiếu của bộ tiêu chuẩn chủ đề chỉ dùng để so sánh điểm theo cùng bộ tiêu chí. Chúng không được đưa vào thiết kế.`);
      });
      entries.push({ path: 'reference-note.pdf', data: pdf });
    }

    const manifest: Manifest = {
      project: slug,
      owner: OWNER_NAME,
      designer,
      createdAt: project.createdAt.toISOString(),
      exportedAt: exportedAt.toISOString(),
      rubricVersion: evaluation.rubricVersion,
      score: evaluation.total,
      files: entries.map((e) => ({ path: e.path, sha256: sha256(e.data), bytes: e.data.byteLength })),
      historyHeadHash: headHash,
      ...(selected.has('originals') ? { originals: { usedInDesign: originalsIn(ORIGINALS_USED_FOLDER), otherProjectPhotos: originalsIn(ORIGINALS_OTHER_FOLDER) } } : {}),
      humanWork: human,
    };
    entries.push({ path: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2)) });

    const archive = await zip(slug, entries);
    const zipFile = await saveFile(ctx.tx, ctx.storage, archive, 'application/zip', 'system');
    await updateExport(ctx.tx, exportRow.id, { manifest, zipFileId: zipFile.id, zipFileName: `${slug}.zip`, status: 'active', updatedBy: 'system' });
    const totalBytes = manifest.files.reduce((s, f) => s + f.bytes, 0);
    return {
      resultNote: `Đã lập hồ sơ và đóng gói ${slug}.zip`,
      output: { zipFileId: zipFile.id, bytes: archive.byteLength },
      event: { summary: `Exported ${manifest.files.length + 1} files in ${slug}.zip (${(totalBytes / 1024 / 1024).toFixed(1)} MB, ${(archive.byteLength / 1024 / 1024).toFixed(1)} MB as zip), manifest.json included`, optionId: option.id },
    };
  },
});
