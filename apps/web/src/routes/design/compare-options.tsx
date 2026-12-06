import type { DesignDocument, DesignOption } from '@thumbdesk/shared';
import { X } from 'lucide-react';
import { useEffect } from 'react';
import { OptionsSideBySide } from '@/components/options-side-by-side';
import { Button } from '@/components/ui/button';
import { useEvaluations } from '@/data/use-evaluations';

/** The options of the strip, large and side by side, over the whole Design screen. Escape closes it. */
export function CompareOptions({
  projectId,
  options,
  selectedId,
  liveDocument,
  isSelectDisabled,
  onSelect,
  onClose,
}: {
  projectId: string;
  options: DesignOption[];
  selectedId: string | undefined;
  /** The open option as edited, so it matches the canvas. */
  liveDocument: DesignDocument;
  isSelectDisabled: boolean;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const evaluations = useEvaluations(projectId);
  useEffect(() => {
    // Caught before the editor sees it: while comparing, Delete or Escape must not act on the design behind.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') return;
      e.stopPropagation();
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#222222]" role="dialog" aria-modal="true" aria-label="Compare options">
      <div className="flex items-center justify-between gap-4 border-b border-border bg-surface px-6 py-3">
        <div>
          <h2 className="text-lg font-semibold">Compare options</h2>
          <p className="text-xs text-text-2">Các phương án cùng một cỡ, đặt cạnh nhau. Bạn chọn phương án muốn làm tiếp.</p>
        </div>
        <Button variant="ghost" onClick={onClose} aria-label="Close the comparison">
          <X className="h-4 w-4" aria-hidden />
          Close
        </Button>
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-6">
        <OptionsSideBySide
          options={options}
          documentOf={(o) => (o.id === selectedId ? liveDocument : o.document)}
          evaluations={evaluations.data}
          selectedId={selectedId}
          isSelectDisabled={isSelectDisabled}
          onSelect={(id) => {
            onSelect(id);
            onClose();
          }}
        />
      </div>
    </div>
  );
}
