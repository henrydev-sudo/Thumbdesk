import { ACCEPTED_IMAGE_TYPES, LAYER_KIND_LABELS, type DesignEvent, type DesignOption, type Layer, type LayerKind, type PasteLayersRequest, type ProjectBundle, type SourceImage } from '@thumbdesk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { keys } from '@/data/keys';
import { clipboardImages, uploadSourceImage } from '@/data/use-source-images';
import { api, errorMessage } from '@/lib/api';
import { formatBytes } from '@/lib/format';

/**
 * Copy and paste on the Design screen (docs/12 #6).
 *
 * Layers: Ctrl/Cmd+C keeps a note of the selected layers in this browser (localStorage), and
 * puts a marker on the system clipboard so a later copy of something else wins. Ctrl/Cmd+V of
 * that marker asks the server to paste the layers, from the same option, another option or
 * another project of the organisation; the server attaches the originals they show and keeps
 * who made each layer.
 *
 * Pictures: a picture pasted from the clipboard, or image files dropped on the canvas, are
 * stored as new originals (like on Resources) and placed as photo layers.
 */

const CLIPBOARD_KEY = 'thumbdesk.layerClipboard';
const MARKER = 'thumbdesk-layers:';

export type LayerClipboard = {
  v: 1;
  clipId: string;
  projectId: string;
  projectName: string;
  optionId: string;
  optionLabel: string;
  layerIds: string[];
  layerNames: string[];
  copiedAt: string;
};

function readClipboard(): LayerClipboard | null {
  try {
    const raw = window.localStorage.getItem(CLIPBOARD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LayerClipboard>;
    if (parsed.v !== 1 || !parsed.clipId || !parsed.optionId || !Array.isArray(parsed.layerIds) || parsed.layerIds.length === 0) return null;
    return parsed as LayerClipboard;
  } catch {
    return null;
  }
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

/** Pasted and dropped pictures go to Graphic, kept as they are; a full zone passes to the next one. */
const PASTE_ZONES: LayerKind[] = ['graphic', 'prop', 'character', 'background'];

export function useDesignClipboard({
  bundle,
  optionId,
  optionLabel,
  selectedLayers,
  isEnabled,
  isEditorIdle,
  onPlace,
  onPasted,
}: {
  bundle: ProjectBundle;
  optionId: string | undefined;
  optionLabel: string | undefined;
  selectedLayers: Layer[];
  /** False while read-only or while another task (a PSD) is running. */
  isEnabled: boolean;
  /** The editor has no unsaved change, so the server's version is the one on screen. */
  isEditorIdle: boolean;
  /** A picture was stored; place it, at a point of the canvas when it was dropped. */
  onPlace: (source: SourceImage, point: { x: number; y: number } | null) => void;
  /** Layers were pasted; these are the new layers' ids. */
  onPasted: (layerIds: string[]) => void;
}) {
  const projectId = bundle.project.id;
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(0);
  const [isPasting, setIsPasting] = useState(false);
  const [message, setMessage] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const latest = useRef({ bundle, optionId, optionLabel, selectedLayers, isEnabled, isEditorIdle, onPlace, onPasted, uploading });
  latest.current = { bundle, optionId, optionLabel, selectedLayers, isEnabled, isEditorIdle, onPlace, onPasted, uploading };

  /** Stores the pictures as originals of this project and places each one. */
  const addImages = useCallback(
    (files: File[], point: { x: number; y: number } | null) => {
      const now = latest.current;
      const { maxImageBytes, maxImagesPerZone } = now.bundle.limits;
      const counts = new Map<LayerKind, number>(PASTE_ZONES.map((k) => [k, now.bundle.sourceImages.filter((s) => s.layerKind === k).length]));
      const problems: string[] = [];
      files.forEach((file, i) => {
        if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) return problems.push(`${file.name}: chỉ nhận JPG, PNG, WebP.`);
        if (file.size > maxImageBytes) return problems.push(`${file.name}: ảnh ${formatBytes(file.size)}, vượt giới hạn ${formatBytes(maxImageBytes)}.`);
        const zone = PASTE_ZONES.find((k) => (counts.get(k) ?? 0) < maxImagesPerZone);
        if (!zone) return problems.push(`${file.name}: các vùng ảnh của dự án đã đầy. Bạn xoá bớt ảnh ở Resources.`);
        counts.set(zone, (counts.get(zone) ?? 0) + 1);
        setUploading((n) => n + 1);
        // Several files dropped together land a little apart.
        const at = point ? { x: point.x + i * 24, y: point.y + i * 24 } : null;
        uploadSourceImage(projectId, zone, file, () => undefined)
          .then(async (source) => {
            await queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
            latest.current.onPlace(source, at);
            setMessage({ tone: 'info', text: `Đã lưu ${file.name} làm ảnh gốc ở vùng ${LAYER_KIND_LABELS[zone]} và đặt lên thiết kế.` });
          })
          .catch((e: unknown) => setMessage({ tone: 'danger', text: `${file.name}: ${errorMessage(e)}` }))
          .finally(() => setUploading((n) => n - 1));
      });
      if (problems.length > 0) setMessage({ tone: 'danger', text: problems.join(' ') });
    },
    [projectId, queryClient],
  );

  const pasteLayers = useCallback(
    async (clip: LayerClipboard) => {
      const now = latest.current;
      if (!now.optionId) return;
      if (!now.isEditorIdle) {
        setMessage({ tone: 'info', text: 'Thiết kế đang lưu. Bạn dán lại sau giây lát.' });
        return;
      }
      const option = queryClient.getQueryData<DesignOption>(keys.option(projectId, now.optionId));
      if (!option) return;
      setIsPasting(true);
      try {
        const body: PasteLayersRequest = { baseVersion: option.documentVersion, fromOptionId: clip.optionId, layerIds: clip.layerIds };
        const result = await api.post<{ option: DesignOption; event: DesignEvent }>(`/design-options/${now.optionId}/paste-layers`, body);
        await queryClient.invalidateQueries({ queryKey: keys.projectAll(projectId) });
        latest.current.onPasted(result.option.document.layers.slice(0, clip.layerIds.length).map((l) => l.id));
        setMessage(null);
      } catch (e) {
        setMessage({ tone: 'danger', text: errorMessage(e) });
      } finally {
        setIsPasting(false);
      }
    },
    [projectId, queryClient],
  );

  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      const now = latest.current;
      if (isTyping(e.target) || !now.optionId || now.selectedLayers.length === 0) return;
      // Text selected on the page is copied as text, as usual.
      if ((window.getSelection()?.toString() ?? '') !== '') return;
      const clip: LayerClipboard = {
        v: 1,
        clipId: crypto.randomUUID(),
        projectId: now.bundle.project.id,
        projectName: now.bundle.project.fileName,
        optionId: now.optionId,
        optionLabel: now.optionLabel ?? '',
        layerIds: now.selectedLayers.map((l) => l.id),
        layerNames: now.selectedLayers.map((l) => l.name),
        copiedAt: new Date().toISOString(),
      };
      window.localStorage.setItem(CLIPBOARD_KEY, JSON.stringify(clip));
      e.clipboardData?.setData('text/plain', `${MARKER}${clip.clipId}`);
      e.preventDefault();
      setMessage({ tone: 'info', text: `Đã copy ${clip.layerIds.length === 1 ? clip.layerNames[0] : `${clip.layerIds.length} layer`}. Bạn dán (Ctrl+V) vào phương án này, phương án khác hoặc dự án khác.` });
    };
    const onPaste = (e: ClipboardEvent) => {
      const now = latest.current;
      if (isTyping(e.target) || !now.isEnabled) return;
      const files = clipboardImages(e.clipboardData);
      if (files.length > 0) {
        e.preventDefault();
        addImages(files, null);
        return;
      }
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (!text.startsWith(MARKER)) return;
      e.preventDefault();
      const clip = readClipboard();
      if (!clip || `${MARKER}${clip.clipId}` !== text.trim()) {
        setMessage({ tone: 'danger', text: 'Không tìm thấy các layer đã copy trong trình duyệt này. Bạn copy lại rồi dán.' });
        return;
      }
      void pasteLayers(clip);
    };
    window.addEventListener('copy', onCopy);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('paste', onPaste);
    };
  }, [addImages, pasteLayers]);

  /** Image files dropped on the canvas, at that point (canvas units). */
  const dropFiles = useCallback(
    (files: File[], point: { x: number; y: number }) => {
      if (!latest.current.isEnabled) return;
      addImages(files, point);
    },
    [addImages],
  );

  return { dropFiles, uploading, isPasting, message, clearMessage: () => setMessage(null) };
}
