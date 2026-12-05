import { provenanceLabel, provenanceTone, type DesignDocument, type DocumentPatch, type Layer, type ProvenanceContext } from '@thumbdesk/shared';
import { Brush, ChevronDown, ChevronUp, Eye, EyeOff, Image as ImageIcon, Lock, LockOpen, Shapes, SlidersHorizontal, Type } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Dot } from '@/components/ui/status';
import { TONE } from '@/components/provenance';

function KindIcon({ layer }: { layer: Layer }) {
  const cls = 'h-3.5 w-3.5 shrink-0 text-text-3';
  if (layer.kind === 'text') return <Type className={cls} aria-hidden />;
  if (layer.kind === 'adjustment') return <SlidersHorizontal className={cls} aria-hidden />;
  if (layer.kind === 'shape') return <Shapes className={cls} aria-hidden />;
  if (layer.kind === 'paint') return <Brush className={cls} aria-hidden />;
  return <ImageIcon className={cls} aria-hidden />;
}

export function LayersPanel({
  document: doc,
  names,
  selectedIds,
  onSelect,
  onEdit,
  isReadOnly,
}: {
  document: DesignDocument;
  names: ProvenanceContext;
  selectedIds: string[];
  /** `isAdditive`: Shift, Ctrl or Cmd was held, so the layer joins or leaves the selection. */
  onSelect: (id: string, isAdditive: boolean) => void;
  onEdit: (patch: DocumentPatch, summary: string) => void;
  isReadOnly: boolean;
}) {
  const count = doc.layers.length;
  return (
    <ul className="space-y-0.5" aria-label="Layers">
      {doc.layers.map((layer, index) => {
        const isSelected = selectedIds.includes(layer.id);
        const tone = provenanceTone(layer.provenance);
        return (
          <li
            key={layer.id}
            className={cn('group flex items-center gap-1 rounded px-1 py-1', isSelected ? 'bg-accent-soft' : 'hover:bg-surface-2')}
          >
            <button
              type="button"
              aria-label={layer.isVisible ? `Hide ${layer.name}` : `Show ${layer.name}`}
              aria-pressed={!layer.isVisible}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-2 hover:text-text disabled:text-text-3"
              disabled={isReadOnly}
              onClick={() => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { isVisible: !layer.isVisible } }], `${layer.isVisible ? 'Hid' : 'Showed'} ${layer.name}`)}
            >
              {layer.isVisible ? <Eye className="h-3.5 w-3.5" aria-hidden /> : <EyeOff className="h-3.5 w-3.5" aria-hidden />}
            </button>
            <button type="button" className="min-w-0 flex-1 text-left" onClick={(e) => onSelect(layer.id, e.shiftKey || e.ctrlKey || e.metaKey)} aria-current={isSelected}>
              <span className={cn('flex items-center gap-1.5 text-sm', !layer.isVisible && 'text-text-3')}>
                <KindIcon layer={layer} />
                <span className="truncate">{layer.name}</span>
              </span>
              <span className="flex items-center gap-1.5 pl-5 text-[11px] text-text-2">
                <Dot tone={TONE[tone]} className="h-1.5 w-1.5" />
                <span className="truncate">{provenanceLabel(layer.provenance, names)}</span>
              </span>
            </button>
            <div className={cn('flex shrink-0 flex-col', !isSelected && 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100')}>
              <button
                type="button"
                aria-label={`Move ${layer.name} up`}
                className="flex h-3.5 w-5 items-center justify-center text-text-2 hover:text-text disabled:text-text-3"
                disabled={isReadOnly || index === 0}
                onClick={() => onEdit([{ op: 'reorderLayer', layerId: layer.id, toIndex: index - 1 }], `Moved ${layer.name} up`)}
              >
                <ChevronUp className="h-3 w-3" aria-hidden />
              </button>
              <button
                type="button"
                aria-label={`Move ${layer.name} down`}
                className="flex h-3.5 w-5 items-center justify-center text-text-2 hover:text-text disabled:text-text-3"
                disabled={isReadOnly || index === count - 1}
                onClick={() => onEdit([{ op: 'reorderLayer', layerId: layer.id, toIndex: index + 1 }], `Moved ${layer.name} down`)}
              >
                <ChevronDown className="h-3 w-3" aria-hidden />
              </button>
            </div>
            <button
              type="button"
              aria-label={layer.isLocked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
              aria-pressed={layer.isLocked}
              className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded hover:text-text disabled:text-text-3', layer.isLocked ? 'text-text-2' : 'text-text-3 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100', isSelected && 'opacity-100')}
              disabled={isReadOnly}
              onClick={() => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { isLocked: !layer.isLocked } }], `${layer.isLocked ? 'Unlocked' : 'Locked'} ${layer.name}`)}
            >
              {layer.isLocked ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <LockOpen className="h-3.5 w-3.5" aria-hidden />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
