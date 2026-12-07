import type { DesignEvent, User } from '@thumbdesk/shared';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { eventWho } from '@/components/provenance';

const PAGE = 6;

/** White bar: a person did it. Pink bar: an AI agent did it at the person's request. */
export function ExportHistory({ events, isLoading, error, onRetry, meId, users }: { events: DesignEvent[] | undefined; isLoading: boolean; error: unknown; onRetry: () => void; meId: string; users: User[] }) {
  const [shown, setShown] = useState(PAGE);
  if (isLoading) return <SkeletonRows rows={4} />;
  if (error) return <ErrorState message={errorMessage(error)} onRetry={onRetry} />;
  const list = [...(events ?? [])].reverse();
  if (list.length === 0) return <p className="text-xs text-text-2">Chưa có bước nào.</p>;
  return (
    <div>
      <ol className="space-y-1">
        {list.slice(0, shown).map((e) => (
          <li key={e.id} className="flex items-stretch gap-2.5">
            <span className={cn('w-1 shrink-0 rounded-full', e.actorType === 'agent' ? 'bg-accent' : 'bg-text')} aria-hidden />
            <span className="num w-12 shrink-0 pt-0.5 text-xs text-text-3">{formatTime(e.createdAt)}</span>
            <span className="min-w-0 flex-1 py-0.5">
              <span className="block truncate text-xs" title={e.summary}>
                {e.summary}
              </span>
              <span className="block truncate text-[11px] text-text-2">{eventWho(e, meId, users)}</span>
            </span>
          </li>
        ))}
      </ol>
      {list.length > PAGE && (
        <Button size="sm" variant="ghost" className="mt-1" onClick={() => setShown((n) => (n >= list.length ? PAGE : n + PAGE * 2))}>
          {shown >= list.length ? 'Show fewer' : `Show ${Math.min(PAGE * 2, list.length - shown)} more`}
        </Button>
      )}
    </div>
  );
}
