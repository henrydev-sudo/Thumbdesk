import { ACCEPTED_IMAGE_TYPES, CUTOUT_NOTES, LAYER_KIND_LABELS as ZONE_LABEL, LAYER_KINDS, lowResolutionNote, type LayerKind, type ProjectBundle, type SourceImage } from '@thumbdesk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Film, ImagePlus, Library, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { errorMessage, fileUrl } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatBytes, formatDateTime } from '@/lib/format';
import { keys } from '@/data/keys';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { ProgressBar } from '@/components/ui/feedback';
import { Dot } from '@/components/ui/status';
import { clipboardImages, linkFromText, uploadSourceImage, useAddImageFromLink } from '@/data/use-source-images';
import { LinkImport } from '@/components/link-import';
import { ChannelAssetPicker } from '@/components/channel-asset-picker';
import { VideoFramePicker } from '@/components/video-frame-picker';
import { useMoveSourceImage, useRemoveSourceImage } from './useResources';

const ZONE_HINT: Record<LayerKind, string> = {
  character: 'Người hoặc nhân vật chính',
  background: 'Bối cảnh phía sau',
  prop: 'Đồ vật, xe, dụng cụ',
  graphic: 'Logo, sticker, biểu tượng. Giữ nguyên, không cắt nền',
};

/** A picture pasted from the clipboard, on its way to the zone the pointer is over. */
type Pasted = { kind: LayerKind; files: File[]; stamp: number };

/** An upload on its way; `file` is kept when it failed on the server, so it can be tried again. */
type Pending = { key: string; name: string; progress: number; error: string | null; file?: File };

function validate(file: File, maxBytes: number): string | null {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) return `Không nhận định dạng này. Chỉ nhận JPG, PNG, WebP.`;
  if (file.size > maxBytes) return `Ảnh ${formatBytes(file.size)}, vượt giới hạn ${formatBytes(maxBytes)}.`;
  return null;
}

function Zone({ kind, bundle, images, disabled, pasted, onHover }: { kind: LayerKind; bundle: ProjectBundle; images: SourceImage[]; disabled: boolean; pasted: Pasted | null; onHover: (kind: LayerKind | null) => void }) {
  const projectId = bundle.project.id;
  const { maxImageBytes, maxImagesPerZone } = bundle.limits;
  const [pending, setPending] = useState<Pending[]>([]);
  const [isOver, setIsOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const remove = useRemoveSourceImage(projectId);
  const move = useMoveSourceImage(projectId);
  const lowCount = images.filter((img) => lowResolutionNote(kind, img.width, img.height)).length;
  const uploading = pending.filter((p) => !p.error).length;
  const isFull = images.length + uploading >= maxImagesPerZone;

  const send = (file: File, key: string) => {
    uploadSourceImage(projectId, kind, file, (progress) => setPending((list) => list.map((p) => (p.key === key ? { ...p, progress } : p))))
      .then(async () => {
        await queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
        setPending((list) => list.filter((p) => p.key !== key));
      })
      .catch((e: unknown) => setPending((list) => list.map((p) => (p.key === key ? { ...p, error: errorMessage(e), file } : p))));
  };

  const start = (file: File) => {
    const key = `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`;
    const invalid = validate(file, maxImageBytes);
    setPending((list) => [...list, { key, name: file.name, progress: 0, error: invalid }]);
    if (!invalid) send(file, key);
  };

  /** Sends a failed upload again, in the same tile. */
  const retry = (p: Pending) => {
    if (!p.file) return;
    setPending((list) => list.map((x) => (x.key === p.key ? { ...x, error: null, progress: 0 } : x)));
    send(p.file, p.key);
  };

  const addFiles = (files: FileList | File[]) => {
    const room = maxImagesPerZone - images.length - uploading;
    const list = [...files];
    list.slice(0, Math.max(0, room)).forEach(start);
    if (list.length > room) {
      setPending((l) => [...l, { key: `full-${Date.now()}`, name: `${list.length - Math.max(0, room)} ảnh`, progress: 0, error: `Vùng này tối đa ${maxImagesPerZone} ảnh.` }]);
    }
  };

  const handledPaste = useRef(0);
  useEffect(() => {
    if (!pasted || pasted.kind !== kind || pasted.stamp === handledPaste.current) return;
    handledPaste.current = pasted.stamp;
    addFiles(pasted.files);
    // Only a new paste uploads; `addFiles` reads the counts of this render.
  }, [pasted]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setIsOver(false);
    if (!disabled) addFiles(e.dataTransfer.files);
  };

  const isEmpty = images.length === 0 && pending.length === 0;

  return (
    <div
      className={cn('flex min-w-0 flex-col rounded border bg-bg/40 p-2.5', isOver ? 'border-accent' : 'border-border')}
      onDragOver={(e) => {
        e.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={() => setIsOver(false)}
      onDrop={onDrop}
      onMouseEnter={() => onHover(kind)}
      onMouseLeave={() => onHover(null)}
    >
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">{ZONE_LABEL[kind]}</h3>
        <span className="num text-xs text-text-3">
          {images.length}/{maxImagesPerZone}
        </span>
      </div>
      {isEmpty ? (
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={disabled}
          className="flex flex-1 flex-col items-center justify-center gap-1.5 rounded border border-dashed border-border-strong px-2 py-5 text-center text-xs text-text-2 hover:border-accent hover:text-text"
        >
          <ImagePlus className="h-5 w-5" aria-hidden />
          <span>{ZONE_HINT[kind]}. Kéo ảnh vào đây hoặc bấm để chọn file.</span>
          <span className="text-text-3">JPG, PNG, WebP · tối đa {formatBytes(maxImageBytes)}</span>
        </button>
      ) : (
        <ul className="grid grid-cols-2 gap-1.5">
          {images.map((img) => {
            const low = lowResolutionNote(kind, img.width, img.height);
            return (
            <li key={img.id} className="group relative aspect-[4/3] overflow-hidden rounded bg-surface-2" title={`${img.originalFileName} · ${formatBytes(img.byteSize)} · ${img.width}×${img.height}\nsha256 ${img.sha256}\nTải lên ${formatDateTime(img.uploadedAt)}${low ? `\n${low}` : ''}`}>
              <img src={fileUrl(img.fileId)} alt={img.originalFileName} className={cn('h-full w-full', kind === 'graphic' ? 'object-contain p-1' : 'object-cover')} loading="lazy" />
              <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1.5 py-0.5 text-[11px]">{img.originalFileName}</span>
              {low ? (
                <span className="absolute left-1 top-1 flex items-center gap-1 rounded bg-black/75 px-1 text-[10px] text-warning">
                  <Dot tone="warning" />
                  Low resolution
                </span>
              ) : (
                img.maskFileId && kind !== 'background' && kind !== 'graphic' && <span className="absolute left-1 top-1 rounded bg-black/70 px-1 text-[10px] text-text-2">{CUTOUT_NOTES[img.cutoutMethod ?? 'simulated']}</span>
              )}
              <label className="absolute right-8 top-1 flex h-6 w-6 items-center justify-center rounded bg-black/70 text-text-2 opacity-0 hover:text-text focus-within:opacity-100 group-hover:opacity-100" title="Chuyển ảnh sang vùng khác">
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden />
                <select
                  aria-label={`Move ${img.originalFileName} to another zone`}
                  className="absolute inset-0 cursor-pointer opacity-0"
                  value=""
                  disabled={disabled || move.isPending}
                  onChange={(e) => e.target.value && move.mutate({ sourceImageId: img.id, layerKind: e.target.value as LayerKind })}
                >
                  <option value="">Move to…</option>
                  {LAYER_KINDS.filter((k) => k !== kind).map((k) => (
                    <option key={k} value={k}>
                      {ZONE_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                aria-label={`Remove ${img.originalFileName}`}
                className="absolute right-1 top-1 hidden h-6 w-6 items-center justify-center rounded bg-black/70 text-text-2 hover:text-danger group-hover:flex group-focus-within:flex"
                onClick={() => remove.mutate(img.id)}
                disabled={disabled || remove.isPending}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
            );
          })}
          {pending.map((p) => (
            <li key={p.key} className={cn('relative flex aspect-[4/3] flex-col justify-end gap-1 rounded border p-1.5', p.error ? 'border-danger/60 bg-danger/10' : 'border-border bg-surface-2')}>
              <span className="truncate text-[11px]">{p.name}</span>
              {p.error ? (
                <>
                  <span className="line-clamp-3 text-[11px] text-danger">{p.error}</span>
                  {p.file && (
                    <button type="button" className="self-start text-[11px] font-medium text-text underline-offset-2 hover:underline disabled:text-text-3" onClick={() => retry(p)} disabled={disabled || images.length >= maxImagesPerZone}>
                      Try again
                    </button>
                  )}
                  <button type="button" aria-label="Dismiss" className="absolute right-1 top-1 text-text-2 hover:text-text" onClick={() => setPending((l) => l.filter((x) => x.key !== p.key))}>
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </>
              ) : (
                <>
                  <span className="num text-[11px] text-text-2">{Math.round(p.progress * 100)}%</span>
                  <ProgressBar value={p.progress} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {!isEmpty && (
        <Button size="sm" variant="ghost" className="mt-2 self-start" onClick={() => input.current?.click()} disabled={disabled || isFull}>
          <ImagePlus className="h-3.5 w-3.5" aria-hidden />
          {isFull ? `${maxImagesPerZone} images added` : 'Add image'}
        </Button>
      )}
      {lowCount > 0 && (
        <p className="mt-1.5 flex items-start gap-1.5 text-[11px] text-text-2">
          <Dot tone="warning" className="mt-1" />
          <span>{lowCount} ảnh nhỏ hơn mức nên dùng, lên thumbnail dễ bị mờ. Bạn trỏ vào ảnh để xem cỡ, và thay ảnh lớn hơn nếu có.</span>
        </p>
      )}
      {remove.isError && <p className="mt-1 text-xs text-danger">{errorMessage(remove.error)}</p>}
      {move.isError && <p className="mt-1 text-xs text-danger">{errorMessage(move.error)}</p>}
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_IMAGE_TYPES.join(',')}
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) addFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

export function SourceImagesCard({ bundle, disabled }: { bundle: ProjectBundle; disabled: boolean }) {
  const hovered = useRef<LayerKind | null>(null);
  const [pasted, setPasted] = useState<Pasted | null>(null);
  const [extra, setExtra] = useState<'channel' | 'video' | null>(null);
  const pasteLink = useAddImageFromLink(bundle.project.id);
  const pasteLinkRef = useRef(pasteLink.mutate);
  pasteLinkRef.current = pasteLink.mutate;

  // A picture copied from a browser or a screenshot tool goes to the zone under the pointer.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const kind = hovered.current;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!kind || disabled || target?.closest('input, textarea, [contenteditable="true"]')) return;
      const files = clipboardImages(e.clipboardData);
      // A copied link to a picture is downloaded into the zone under the pointer.
      const url = files.length === 0 ? linkFromText(e.clipboardData?.getData('text/plain') ?? '') : null;
      if (url) {
        e.preventDefault();
        pasteLinkRef.current({ url, layerKind: kind });
        return;
      }
      if (files.length === 0) return;
      e.preventDefault();
      setPasted({ kind, files, stamp: Date.now() });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [disabled]);

  return (
    <Card>
      <CardHeader
        step={2}
        title="Source images, by layer"
        hint="Ảnh gốc được giữ nguyên để làm hồ sơ bản quyền. Cutout agent tự cắt nền ảnh Character và Props. Bạn kéo ảnh vào, hoặc trỏ chuột vào một vùng rồi dán ảnh hay link ảnh đã copy (Cmd+V)."
      />
      <div className="grid grid-cols-2 gap-2">
        {LAYER_KINDS.map((kind) => (
          <Zone
            key={kind}
            kind={kind}
            bundle={bundle}
            images={bundle.sourceImages.filter((s) => s.layerKind === kind)}
            disabled={disabled}
            pasted={pasted}
            onHover={(k) => {
              hovered.current = k;
            }}
          />
        ))}
      </div>
      {pasteLink.isPending && <p className="mt-2 text-xs text-text-2" aria-live="polite">Đang tải ảnh từ link…</p>}
      {pasteLink.isError && <p className="mt-2 text-xs text-danger" role="alert">{errorMessage(pasteLink.error)}</p>}
      <div className="mt-3">
        <LinkImport projectId={bundle.project.id} isDisabled={disabled} idPrefix="resources" />
      </div>
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant="outline" disabled={disabled} aria-expanded={extra === 'channel'} onClick={() => setExtra((now) => (now === 'channel' ? null : 'channel'))}>
          <Library className="h-3.5 w-3.5" aria-hidden />
          From this channel
        </Button>
        <Button size="sm" variant="outline" disabled={disabled} onClick={() => setExtra('video')}>
          <Film className="h-3.5 w-3.5" aria-hidden />
          From a video file
        </Button>
      </div>
      {extra === 'channel' && (
        <div className="mt-2 rounded border border-border bg-bg/40 p-2">
          <p className="mb-1.5 text-xs text-text-2">Ảnh dùng chung của kênh {bundle.channel.name}. Bạn bấm một ảnh để đưa vào dự án; ảnh dùng lại đúng file đã lưu, không tải lên lại.</p>
          <ChannelAssetPicker bundle={bundle} isDisabled={disabled} />
        </div>
      )}
      {extra === 'video' && <VideoFramePicker projectId={bundle.project.id} maxImageBytes={bundle.limits.maxImageBytes} defaultKind="background" onClose={() => setExtra(null)} />}
    </Card>
  );
}
