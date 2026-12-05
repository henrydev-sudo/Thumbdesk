import { LAYER_KINDS, type LayerKind, type SourceImage } from '@thumbdesk/shared';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/feedback';
import { fileUrl } from '@/lib/api';

const KIND_LABEL: Record<LayerKind, string> = { character: 'Character', background: 'Background', prop: 'Props' };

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

/**
 * Lists the project's original photos; picking one places it on the design as a new layer.
 * The list is the same data the Resources screen shows, so photos uploaded later are here too.
 */
export function PhotoPicker({
  sourceImages,
  isDisabled,
  onPick,
  onClose,
  onOpenResources,
}: {
  sourceImages: SourceImage[];
  isDisabled: boolean;
  onPick: (source: SourceImage) => void;
  onClose: () => void;
  onOpenResources: () => void;
}) {
  return (
    <section aria-label="Add a photo" className="scrollbar-thin absolute left-3 top-3 z-10 max-h-[calc(100%-24px)] w-[296px] overflow-y-auto rounded-card border border-border-strong bg-surface p-3 shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Add a photo</h2>
          <p className="text-xs text-text-2">Bấm một ảnh để đặt lên thiết kế thành layer mới. Ảnh gốc được giữ nguyên.</p>
        </div>
        <Button size="icon-sm" variant="ghost" aria-label="Close the photo list" onClick={onClose}>
          <X className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
      {sourceImages.length === 0 ? (
        <EmptyState
          className="mt-2"
          text="Dự án chưa có ảnh gốc nào. Bạn tải ảnh lên ở bước Resources."
          action={
            <Button size="sm" onClick={onOpenResources}>
              Go to Resources
            </Button>
          }
        />
      ) : (
        LAYER_KINDS.map((kind) => {
          const images = sourceImages.filter((s) => s.layerKind === kind);
          if (images.length === 0) return null;
          return (
            <div key={kind} className="mt-2">
              <h3 className="mb-1 text-[11px] font-medium text-text-3">{KIND_LABEL[kind]}</h3>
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
