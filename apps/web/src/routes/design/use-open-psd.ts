import { LAYER_KINDS, type DocumentPatch, type LayerKind, type ProjectBundle, type SourceImage } from '@thumbdesk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { keys } from '@/data/keys';
import { useOrgFonts } from '@/data/use-org-fonts';
import { uploadSourceImage } from '@/data/use-source-images';
import { errorMessage } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import { psdPatch, zonesForPictures, type PsdLayout } from './psd-import';
import type { PsdReadPiece, PsdReadResponse } from './psd-read.worker';

/** Larger files take too much memory to open in a browser tab. */
const MAX_PSD_BYTES = 300 * 1024 * 1024;
/** The most layers one patch may add. */
const MAX_PSD_LAYERS = 200;

async function readInWorker(file: File): Promise<Extract<PsdReadResponse, { ok: true }>> {
  const buffer = await file.arrayBuffer();
  const worker = new Worker(new URL('./psd-read.worker.ts', import.meta.url), { type: 'module' });
  try {
    const result = await new Promise<PsdReadResponse>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<PsdReadResponse>) => resolve(e.data);
      worker.onerror = (e) => reject(new Error(e.message || 'PSD reader failed'));
      worker.postMessage(buffer, [buffer]);
    });
    if (!result.ok) throw new Error(`Không đọc được file PSD (${result.message}). Bạn lưu lại file bằng Photoshop với "Maximize compatibility" rồi thử lại.`);
    return result;
  } finally {
    worker.terminate();
  }
}

export type PsdProgress = { fileName: string; step: 'reading' | 'uploading'; done: number; total: number };

/**
 * Opens a PSD as layers: every pixel layer is stored as a new original (once, with its
 * sha256, like an upload), type layers become text layers, and all of them are added in one
 * edit, in the PSD's order. Nothing is added unless every picture was stored.
 */
export function useOpenPsd({ bundle, edit, onOpened }: { bundle: ProjectBundle; edit: (patch: DocumentPatch, summary: string) => void; onOpened: (layerIds: string[]) => void }) {
  const queryClient = useQueryClient();
  const orgFonts = useOrgFonts().data ?? [];
  const [progress, setProgress] = useState<PsdProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What was opened and what could not come over, until the user dismisses it. */
  const [report, setReport] = useState<string | null>(null);
  const projectId = bundle.project.id;

  const open = async (file: File) => {
    if (progress) return;
    setError(null);
    setReport(null);
    if (file.size > MAX_PSD_BYTES) {
      setError(`File PSD ${formatBytes(file.size)}, vượt giới hạn ${formatBytes(MAX_PSD_BYTES)}. Bạn gộp bớt layer hoặc giảm cỡ ảnh rồi mở lại.`);
      return;
    }
    const stem = file.name.replace(/\.psd$/i, '');
    try {
      setProgress({ fileName: file.name, step: 'reading', done: 0, total: 0 });
      const result = await readInWorker(file);
      if (result.pieces.length === 0) throw new Error('File PSD không có layer ảnh hay chữ nào dùng được.');
      if (result.pieces.length > MAX_PSD_LAYERS) throw new Error(`File PSD có ${result.pieces.length} layer, tối đa ${MAX_PSD_LAYERS}. Bạn gộp bớt layer rồi mở lại.`);
      const pictures = result.pieces.filter((p): p is Extract<PsdReadPiece, { kind: 'image' }> => p.kind === 'image');
      const room = Object.fromEntries(LAYER_KINDS.map((k) => [k, bundle.limits.maxImagesPerZone - bundle.sourceImages.filter((s) => s.layerKind === k).length])) as Record<LayerKind, number>;
      const layout: PsdLayout = { width: result.width, height: result.height, pieces: result.pieces.map((p) => (p.kind === 'image' ? { ...p, png: undefined } : p)) };
      const zones = zonesForPictures(layout, room);
      if (!zones) {
        const free = Object.values(room).reduce((a, b) => a + Math.max(0, b), 0);
        throw new Error(`File PSD có ${pictures.length} layer ảnh, dự án còn chỗ cho ${free} ảnh gốc. Bạn gộp bớt layer trong Photoshop, hoặc xoá ảnh không dùng ở Resources, rồi mở lại.`);
      }
      const tooBig = pictures.find((p) => p.png.byteLength > bundle.limits.maxImageBytes);
      if (tooBig) throw new Error(`Layer "${tooBig.name}" thành ảnh ${formatBytes(tooBig.png.byteLength)}, vượt giới hạn ${formatBytes(bundle.limits.maxImageBytes)}.`);
      const sources: SourceImage[] = [];
      for (const [i, picture] of pictures.entries()) {
        setProgress({ fileName: file.name, step: 'uploading', done: i, total: pictures.length });
        const name = `${stem} · ${picture.name}`.slice(0, 190) + '.png';
        const zone = zones[i];
        if (!zone) throw new Error('No zone for a PSD picture');
        try {
          sources.push(await uploadSourceImage(projectId, zone, new File([picture.png], name, { type: 'image/png' }), () => undefined));
        } catch (e) {
          throw new Error(`Dừng ở layer "${picture.name}": ${errorMessage(e)} ${sources.length > 0 ? `${sources.length} ảnh đã lưu vẫn ở Resources; chưa có layer nào được thêm.` : ''}`.trim());
        }
      }
      await queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
      const { ops, layerIds } = psdPatch(layout, sources, orgFonts);
      const texts = result.pieces.length - pictures.length;
      edit(ops, `Opened ${file.name} as ${result.pieces.length} layers (${pictures.length} pictures, ${texts} text)`.slice(0, 200));
      onOpened(layerIds);
      const lost = 'Hiệu ứng (trừ Stroke), chế độ hoà trộn và font ThumbDesk chưa có không giữ được; chữ dùng font gần nhất. Bạn so lại với file gốc.';
      const skipped = result.skipped;
      setReport(
        `Đã mở ${file.name}: ${pictures.length} layer ảnh, ${texts} layer chữ, đã chọn sẵn.${skipped.length > 0 ? ` Bỏ qua: ${skipped.slice(0, 6).join('; ')}${skipped.length > 6 ? `; và ${skipped.length - 6} phần khác` : ''}.` : ''} ${lost}`,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setProgress(null);
    }
  };

  return { open, progress, error, report, clearError: () => setError(null), clearReport: () => setReport(null) };
}
