import { ACCEPTED_IMAGE_TYPES, LAYER_KIND_LABELS, LAYER_KINDS, type LayerKind, type ProjectBundle, type SourceImage } from '@thumbdesk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { FileImage, Film, Upload, X } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { LinkImport } from '@/components/link-import';
import { ChannelAssetPicker } from '@/components/channel-asset-picker';
import { VideoFramePicker } from '@/components/video-frame-picker';
import { Button } from '@/components/ui/button';
import { ProgressBar } from '@/components/ui/feedback';
import { keys } from '@/data/keys';
import { uploadSourceImage } from '@/data/use-source-images';
import { errorMessage, fileUrl } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';

const KIND_LABEL = LAYER_KIND_LABELS;

function PhotoButton({ source, isDisabled, onPick }: { source: SourceImage; isDisabled: boolean; onPick: (source: SourceImage) => void }) {
  const [isBroken, setIsBroken] = useState(false);
  return (
    <button
      type="button"
      disabled={isDisabled}
      onClick={() => onPick(source)}
      title={`Add ${source.originalFileName} to the design`}
      aria-label={`Add ${source.originalFileName} to the design`}
      className="group w-[84px] rounded border border-border-strong p-0.5 text-left hover:border-accent disabled:cursor-not-allowed disabled:opacity-50"
    >
      {isBroken ? (
        <span className="flex h-[52px] w-full items-center justify-center rounded-sm bg-surface-2 px-1 text-center text-[10px] text-danger">Không tải được ảnh</span>
      ) : (
        <img src={fileUrl(source.fileId)} alt="" loading="lazy" className="h-[52px] w-full rounded-sm bg-black object-contain" onError={() => setIsBroken(true)} />
      )}
      <span className="mt-0.5 block truncate px-0.5 text-[11px] text-text-2 group-hover:text-text">{source.originalFileName}</span>
    </button>
  );
}

/** A Photoshop document, by its name or its type; the reader checks the signature. */
export function isPsdFile(file: File): boolean {
  return /\.psd$/i.test(file.name) || file.type === 'image/vnd.adobe.photoshop';
}

type Pending = { key: string; name: string; progress: number; error: string | null };

/**
 * Adds pictures to the design. "Upload" and a dropped file store a new original in the
 * chosen zone (kept once, with its sha256, like on Resources) and place it at once; a PSD
 * opens as layers; a link is downloaded the same way. Below, the project's originals: picking
 * one places it as a new layer.
 */
export function PhotoPicker({
  bundle,
  isDisabled,
  onPick,
  onUploaded,
  onOpenPsd,
  onClose,
}: {
  bundle: ProjectBundle;
  isDisabled: boolean;
  onPick: (source: SourceImage) => void;
  /** A picture just stored from this panel; the panel stays open. */
  onUploaded: (source: SourceImage) => void;
  onOpenPsd: (file: File) => void;
  onClose: () => void;
}) {
  const projectId = bundle.project.id;
  const { maxImageBytes, maxImagesPerZone } = bundle.limits;
  const [kind, setKind] = useState<LayerKind>('character');
  const [pending, setPending] = useState<Pending[]>([]);
  const [isOver, setIsOver] = useState(false);
  const [isVideoOpen, setIsVideoOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const inZone = bundle.sourceImages.filter((s) => s.layerKind === kind).length;
  const uploading = pending.filter((p) => !p.error).length;

  const fail = (name: string, error: string) => setPending((list) => [...list, { key: `${name}-${Math.random().toString(36).slice(2)}`, name, progress: 0, error }]);

  const addFiles = (files: FileList | File[]) => {
    let room = maxImagesPerZone - inZone - uploading;
    for (const file of [...files]) {
      if (isPsdFile(file)) {
        onOpenPsd(file);
        continue;
      }
      if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
        fail(file.name, 'Không nhận định dạng này. Chỉ nhận JPG, PNG, WebP hoặc PSD.');
        continue;
      }
      if (file.size > maxImageBytes) {
        fail(file.name, `Ảnh ${formatBytes(file.size)}, vượt giới hạn ${formatBytes(maxImageBytes)}.`);
        continue;
      }
      if (room <= 0) {
        fail(file.name, `Vùng ${LAYER_KIND_LABELS[kind]} đã đủ ${maxImagesPerZone} ảnh. Bạn chọn vùng khác hoặc xoá bớt ảnh ở Resources.`);
        continue;
      }
      room -= 1;
      const key = `${file.name}-${Math.random().toString(36).slice(2)}`;
      setPending((list) => [...list, { key, name: file.name, progress: 0, error: null }]);
      uploadSourceImage(projectId, kind, file, (progress) => setPending((list) => list.map((p) => (p.key === key ? { ...p, progress } : p))))
        .then(async (source) => {
          await queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
          setPending((list) => list.filter((p) => p.key !== key));
          onUploaded(source);
        })
        .catch((e: unknown) => setPending((list) => list.map((p) => (p.key === key ? { ...p, error: errorMessage(e) } : p))));
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setIsOver(false);
    if (!isDisabled) addFiles(e.dataTransfer.files);
  };

  return (
    <section
      aria-label="Add image"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDisabled) setIsOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsOver(false);
      }}
      onDrop={onDrop}
      className={cn(
        'scrollbar-thin absolute left-3 top-3 z-10 max-h-[calc(100%-24px)] w-[316px] overflow-y-auto rounded-card border bg-surface p-3 shadow-lg',
        isOver ? 'border-accent' : 'border-border-strong',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Add image</h2>
          <p className="text-xs text-text-2">Tải ảnh từ máy, kéo thả, mở file PSD hoặc dán link. Ảnh mới được lưu làm ảnh gốc và đặt lên thiết kế thành layer mới.</p>
        </div>
        <Button size="icon-sm" variant="ghost" aria-label="Close the image panel" onClick={onClose}>
          <X className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>

      <div className="mt-2 rounded border border-dashed border-border-strong p-2">
        <div className="flex items-center gap-1.5">
          <label htmlFor="add-image-zone" className="text-[11px] text-text-3">
            Zone
          </label>
          <select
            id="add-image-zone"
            className="h-7 min-w-0 flex-1 rounded border border-border-strong bg-surface-2 px-1.5 text-xs"
            value={kind}
            disabled={isDisabled}
            onChange={(e) => setKind(e.target.value as LayerKind)}
          >
            {LAYER_KINDS.map((k) => (
              <option key={k} value={k}>
                {LAYER_KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <Button size="sm" variant="outline" disabled={isDisabled} onClick={() => input.current?.click()}>
            <Upload className="h-3.5 w-3.5" aria-hidden />
            Upload
          </Button>
        </div>
        <p className="mt-1 text-[11px] text-text-3">
          {isOver ? 'Thả file vào đây.' : `JPG, PNG, WebP tối đa ${formatBytes(maxImageBytes)}, hoặc PSD. Kéo thả file vào khung này cũng được.`}
        </p>
        {pending.length > 0 && (
          <ul className="mt-1.5 space-y-1" aria-live="polite">
            {pending.map((p) => (
              <li key={p.key} className="text-[11px]">
                <div className="flex items-center gap-1.5">
                  <FileImage className="h-3 w-3 shrink-0 text-text-3" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  {p.error && (
                    <button type="button" className="text-text-3 hover:text-text" aria-label={`Dismiss ${p.name}`} onClick={() => setPending((list) => list.filter((x) => x.key !== p.key))}>
                      <X className="h-3 w-3" aria-hidden />
                    </button>
                  )}
                </div>
                {p.error ? <p className="text-danger">{p.error}</p> : <ProgressBar value={p.progress} className="mt-0.5" />}
              </li>
            ))}
          </ul>
        )}
        <input
          ref={input}
          type="file"
          hidden
          multiple
          accept={[...ACCEPTED_IMAGE_TYPES, '.psd', 'image/vnd.adobe.photoshop'].join(',')}
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="mt-2">
          <LinkImport projectId={projectId} isDisabled={isDisabled} kind={kind} onAdded={onUploaded} idPrefix="design" />
        </div>
        <Button size="sm" variant="outline" className="mt-2" disabled={isDisabled} onClick={() => setIsVideoOpen(true)}>
          <Film className="h-3.5 w-3.5" aria-hidden />
          From a video file
        </Button>
      </div>
      {isVideoOpen && <VideoFramePicker projectId={projectId} maxImageBytes={maxImageBytes} defaultKind={kind} onUploaded={onUploaded} onClose={() => setIsVideoOpen(false)} />}

      <div className="mt-2">
        <h3 className="mb-1 text-[11px] font-medium text-text-3">From this channel</h3>
        <ChannelAssetPicker bundle={bundle} isDisabled={isDisabled} onAttached={onUploaded} />
      </div>

      {bundle.sourceImages.length === 0 ? (
        <p className="mt-2 text-xs text-text-3">Dự án chưa có ảnh gốc. Ảnh bạn thêm ở trên sẽ hiện ở đây.</p>
      ) : (
        LAYER_KINDS.map((k) => {
          const images = bundle.sourceImages.filter((s) => s.layerKind === k);
          if (images.length === 0) return null;
          return (
            <div key={k} className="mt-2">
              <h3 className="mb-1 text-[11px] font-medium text-text-3">{KIND_LABEL[k]}</h3>
              <div className="flex flex-wrap gap-1.5">
                {images.map((s) => (
                  <PhotoButton key={s.id} source={s} isDisabled={isDisabled} onPick={onPick} />
                ))}
              </div>
            </div>
          );
        })
      )}
    </section>
  );
}
