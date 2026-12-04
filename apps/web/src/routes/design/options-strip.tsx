import type { DesignDocument, DesignOption } from '@thumbdesk/shared';
import { cn } from '@/lib/cn';
import { DocumentView } from '@/canvas/document-view';

export function OptionsStrip({
  options,
  selectedId,
  onSelect,
  liveDocument,
  phoneDocument,
  isDisabled,
}: {
  options: DesignOption[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  /** The selected option as edited, without an unkept AI preview. */
  liveDocument: DesignDocument;
  /** Exactly what the canvas shows, preview included. */
  phoneDocument: DesignDocument;
  isDisabled: boolean;
}) {
  return (
    <div className="flex shrink-0 items-end gap-6 border-t border-border bg-canvas-panel px-6 py-3">
      <div className="min-w-0">
        <p className="mb-2 text-xs text-text-2">AI options · click one to work on it</p>
        <div className="flex gap-3" role="radiogroup" aria-label="AI options">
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
                className={cn('rounded p-0.5 text-left', isSelected ? 'ring-2 ring-accent' : 'ring-1 ring-border hover:ring-border-strong', isDisabled && !isSelected && 'opacity-60')}
              >
                <DocumentView document={isSelected ? liveDocument : o.document} width={128} ariaLabel={`Option ${o.label}`} />
                <span className={cn('mt-1 block px-1 text-xs', isSelected ? 'text-accent' : 'text-text-2')}>Option {o.label}</span>
              </button>
            );
          })}
        </div>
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
