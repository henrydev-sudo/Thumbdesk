import { ACCEPTED_IMAGE_TYPES, CUTOUT_NOTES, LAYER_KINDS, type LayerKind, type ProjectBundle, type SourceImage } from '@thumbdesk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Trash2, X } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { errorMessage, fileUrl } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatBytes, formatDateTime } from '@/lib/format';
import { keys } from '@/data/keys';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { ProgressBar } from '@/components/ui/feedback';
import { uploadSourceImage, useRemoveSourceImage } from './useResources';

const ZONE_LABEL: Record<LayerKind, string> = { character: 'Character', background: 'Background', prop: 'Props' };
const ZONE_HINT: Record<LayerKind, string> = {
  character: 'Người hoặc nhân vật chính',
  background: 'Bối cảnh phía sau',
  prop: 'Đồ vật, xe, dụng cụ',
};

type Pending = { key: string; name: string; progress: number; error: string | null };

function validate(file: File, maxBytes: number): string | null {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) return `Không nhận định dạng này. Chỉ nhận JPG, PNG, WebP.`;
  if (file.size > maxBytes) return `Ảnh ${formatBytes(file.size)}, vượt giới hạn ${formatBytes(maxBytes)}.`;
  return null;
}

function Zone({ kind, bundle, images, disabled }: { kind: LayerKind; bundle: ProjectBundle; images: SourceImage[]; disabled: boolean }) {
  const projectId = bundle.project.id;
  const { maxImageBytes, maxImagesPerZone } = bundle.limits;
  const [pending, setPending] = useState<Pending[]>([]);
  const [isOver, setIsOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const remove = useRemoveSourceImage(projectId);
  const uploading = pending.filter((p) => !p.error).length;
  const isFull = images.length + uploading >= maxImagesPerZone;

  const start = (file: File) => {
    const key = `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`;
    const invalid = validate(file, maxImageBytes);
    setPending((list) => [...list, { key, name: file.name, progress: 0, error: invalid }]);
    if (invalid) return;
    uploadSourceImage(projectId, kind, file, (progress) => setPending((list) => list.map((p) => (p.key === key ? { ...p, progress } : p))))
      .then(async () => {
        await queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
        setPending((list) => list.filter((p) => p.key !== key));
      })
      .catch((e: unknown) => setPending((list) => list.map((p) => (p.key === key ? { ...p, error: errorMessage(e) } : p))));
  };

  const addFiles = (files: FileList | File[]) => {
    const room = maxImagesPerZone - images.length - uploading;
    const list = [...files];
    list.slice(0, Math.max(0, room)).forEach(start);
    if (list.length > room) {
      setPending((l) => [...l, { key: `full-${Date.now()}`, name: `${list.length - Math.max(0, room)} ảnh`, progress: 0, error: `Vùng này tối đa ${maxImagesPerZone} ảnh.` }]);
    }
  };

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
          {images.map((img) => (
            <li key={img.id} className="group relative aspect-[4/3] overflow-hidden rounded bg-surface-2" title={`${img.originalFileName} · ${formatBytes(img.byteSize)} · ${img.width}×${img.height}\nsha256 ${img.sha256}\nTải lên ${formatDateTime(img.uploadedAt)}`}>
              <img src={fileUrl(img.fileId)} alt={img.originalFileName} className="h-full w-full object-cover" loading="lazy" />
              <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1.5 py-0.5 text-[11px]">{img.originalFileName}</span>
              {img.maskFileId && <span className="absolute left-1 top-1 rounded bg-black/70 px-1 text-[10px] text-text-2">{CUTOUT_NOTES[img.cutoutMethod ?? 'simulated']}</span>}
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
          ))}
          {pending.map((p) => (
            <li key={p.key} className={cn('relative flex aspect-[4/3] flex-col justify-end gap-1 rounded border p-1.5', p.error ? 'border-danger/60 bg-danger/10' : 'border-border bg-surface-2')}>
              <span className="truncate text-[11px]">{p.name}</span>
              {p.error ? (
                <>
                  <span className="line-clamp-3 text-[11px] text-danger">{p.error}</span>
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
      {remove.isError && <p className="mt-1 text-xs text-danger">{errorMessage(remove.error)}</p>}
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
  return (
    <Card>
      <CardHeader step={2} title="Source images, by layer" hint="Ảnh gốc được giữ nguyên để làm hồ sơ bản quyền. Cutout agent tự cắt nền và đặt mỗi ảnh thành một layer." />
      <div className="grid grid-cols-3 gap-2">
        {LAYER_KINDS.map((kind) => (
          <Zone key={kind} kind={kind} bundle={bundle} images={bundle.sourceImages.filter((s) => s.layerKind === kind)} disabled={disabled} />
        ))}
      </div>
    </Card>
  );
}
