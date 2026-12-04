import type { DesignEvent, User } from '@thumbdesk/shared';
import { eventWho } from '@/components/provenance';
import { errorMessage } from '@/lib/api';
import { formatTime } from '@/lib/format';
import { Dot } from '@/components/ui/status';
import { ErrorState, SkeletonRows } from '@/components/ui/feedback';

export function HistoryList({
  events,
  isLoading,
  error,
  onRetry,
  meId,
  users,
  limit,
}: {
  events: DesignEvent[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  meId: string;
  users: User[];
  limit?: number;
}) {
  if (isLoading) return <SkeletonRows rows={4} />;
  if (error) return <ErrorState message={errorMessage(error)} onRetry={onRetry} />;
  if (!events || events.length === 0) return <p className="text-xs text-text-2">Chưa có bước nào. Mọi thao tác của bạn và của AI sẽ hiện ở đây.</p>;
  const newestFirst = [...events].reverse().slice(0, limit);
  return (
    <ol className="space-y-1.5" aria-label="Edit history, newest first">
      {newestFirst.map((e) => (
        <li key={e.id} className="flex gap-2">
          <Dot tone={e.actorType === 'agent' ? 'accent' : 'neutral'} className="mt-1.5" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs" title={e.summary}>
              {e.summary}
            </p>
            <p className="flex justify-between gap-2 text-[11px] text-text-2">
              <span className="truncate">{eventWho(e, meId, users)}</span>
              <span className="font-mono text-text-3">{formatTime(e.createdAt)}</span>
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
