import { applyPatch, type DesignDocument } from '@thumbdesk/shared';
import { Check, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DocumentView } from '@/canvas/document-view';
import { useDecide } from '@/data/use-agent-state';
import type { PendingProposal } from '@/data/pending-proposal';
import { Button } from './ui/button';

/** Space between the Before and the After picture. */
const PICTURE_GAP = 8;

/**
 * Before / After and Keep / Discard. An agent never changes the design without Keep.
 * The two pictures share the width of the card: `thumbWidth` is the most each one gets,
 * and they shrink together when the card is narrower (the AI team column on Design).
 */
export function ProposalCard({ projectId, pending, document: doc, version, thumbWidth = 150 }: { projectId: string; pending: PendingProposal; document: DesignDocument; version: number; thumbWidth?: number }) {
  const decide = useDecide(projectId);
  const pictures = useRef<HTMLDivElement>(null);
  const [fitWidth, setFitWidth] = useState(thumbWidth);
  useLayoutEffect(() => {
    const el = pictures.current;
    if (!el) return undefined;
    const measure = () => setFitWidth(Math.max(80, Math.min(thumbWidth, Math.floor((el.clientWidth - PICTURE_GAP) / 2))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [thumbWidth]);
  const after = useMemo(() => {
    if (!pending.proposal.patch) return null;
    try {
      return applyPatch(doc, pending.proposal.patch);
    } catch {
      return null;
    }
  }, [doc, pending]);
  const isStale = pending.proposal.baseVersion !== version;
  return (
    <div>
      <p className="text-sm font-medium">{pending.proposal.label}</p>
      <p className="mt-0.5 text-xs text-text-2">{pending.proposal.note}</p>
      <div ref={pictures} className="mt-2 flex" style={{ gap: PICTURE_GAP }}>
        <figure>
          <figcaption className="mb-1 text-[11px] text-text-2">Before</figcaption>
          <DocumentView document={doc} width={fitWidth} ariaLabel="Before the AI change" />
        </figure>
        <figure>
          <figcaption className="mb-1 text-[11px] text-accent">After</figcaption>
          <DocumentView document={after ?? doc} width={fitWidth} ariaLabel="After the AI change" />
        </figure>
      </div>
      {isStale && <p className="mt-2 text-xs text-warning">Thiết kế đã đổi sau khi agent đề xuất. Bạn bỏ đề xuất này rồi chạy lại agent.</p>}
      <div className="mt-3 flex max-w-[420px] gap-2">
        <Button size="md" variant="soft" className="flex-1" disabled={decide.isPending || isStale} onClick={() => decide.mutate({ kind: pending.kind, id: pending.id, decision: 'kept' })}>
          <Check className="h-4 w-4" aria-hidden />
          Keep
        </Button>
        <Button size="md" variant="outline" className="flex-1" disabled={decide.isPending} onClick={() => decide.mutate({ kind: pending.kind, id: pending.id, decision: 'discarded' })}>
          <X className="h-4 w-4" aria-hidden />
          Discard
        </Button>
      </div>
      {decide.isError ? <p className="mt-2 text-xs text-danger">{decide.error.message}</p> : <p className="mt-2 text-[11px] text-text-3">Giữ hay bỏ đều được ghi vào lịch sử.</p>}
    </div>
  );
}
