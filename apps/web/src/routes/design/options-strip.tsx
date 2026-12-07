import type { DesignDocument, DesignOption } from '@thumbdesk/shared';
import { Columns3, Copy } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { DocumentView } from '@/canvas/document-view';

export function OptionsStrip({
  options,
  olderOptionCount,
  selectedId,
  onSelect,
  liveDocument,
  phoneDocument,
  isDisabled,
  onCompare,
  moreLikeThis,
}: {
  options: DesignOption[];
  /** Options made in earlier rounds that are stored but not listed. */
  olderOptionCount: number;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  /** The selected option as edited, without an unkept AI preview. */
  liveDocument: DesignDocument;
  /** Exactly what the canvas shows, preview included. */
  phoneDocument: DesignDocument;
  isDisabled: boolean;
  /** Opens the options large and side by side. */
  onCompare: () => void;
  /** "More like this": two variants of the open option, as new options. */
  moreLikeThis: { label: string; isDisabled: boolean; reason: string | null; onRun: () => void };
}) {
  // More than one round of options: smaller pictures, and the row scrolls sideways when it is full.
  const thumbWidth = options.length > 3 ? 104 : 128;
  return (
    <div className="flex shrink-0 items-end gap-6 border-t border-border bg-canvas-panel px-6 py-3">
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex items-center gap-3">
          <p className="text-xs text-text-2">AI options · click one to work on it</p>
          {options.length > 1 && (
            <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={onCompare}>
              <Columns3 className="h-3.5 w-3.5" aria-hidden />
              Compare {options.length} options large
            </Button>
          )}
          {selectedId && (
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={moreLikeThis.onRun}
              disabled={moreLikeThis.isDisabled}
              title={moreLikeThis.reason ?? 'Idea agent làm hai biến thể của phương án đang mở (khác chữ, bố cục hoặc màu) và thêm thành phương án mới. Phương án bạn đang làm giữ nguyên.'}
            >
              <Copy className="h-3.5 w-3.5" aria-hidden />
              {moreLikeThis.label}
            </Button>
          )}
          {moreLikeThis.reason && <span className="text-[11px] text-text-3">{moreLikeThis.reason}</span>}
        </div>
        <div className="scrollbar-thin flex gap-3 overflow-x-auto p-0.5" role="radiogroup" aria-label="AI options">
          {options.map((o) => {
            const isSelected = o.id === selectedId;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={isDisabled && !isSelected}
                onClick={() => onSelect(o.id)}
                className={cn('shrink-0 rounded p-0.5 text-left', isSelected ? 'ring-2 ring-accent' : 'ring-1 ring-border hover:ring-border-strong', isDisabled && !isSelected && 'opacity-60')}
              >
                <DocumentView document={isSelected ? liveDocument : o.document} width={thumbWidth} ariaLabel={`Option ${o.label}`} />
                <span className={cn('mt-1 block px-1 text-xs', isSelected ? 'text-accent' : 'text-text-2')}>Option {o.label}</span>
              </button>
            );
          })}
        </div>
        {olderOptionCount > 0 && (
          <p className="mt-1 text-[11px] text-text-3">
            Đang hiện các phương án mới nhất và phương án bạn đang làm. {olderOptionCount} phương án cũ hơn vẫn được lưu cùng lịch sử.
          </p>
        )}
      </div>
      <div className="ml-auto shrink-0">
        <p className="mb-2 text-xs text-text-2">Phone size, live</p>
        <div className="rounded-[14px] border border-border-strong bg-black p-1.5">
          <DocumentView document={phoneDocument} width={168} ariaLabel="Phone size preview" />
        </div>
      </div>
    </div>
  );
}
