import type { DesignEvent, User } from '@thumbdesk/shared';
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { eventWho } from '@/components/provenance';
import { errorMessage } from '@/lib/api';
import { formatTime } from '@/lib/format';
import { Dot } from '@/components/ui/status';
import { ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { Button } from '@/components/ui/button';

/**
 * The edit history, newest first. With `limit`, it starts with that many steps and "Show
 * older" adds the same number again; the history itself is append-only and only read here.
 */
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
  const [shownCount, setShownCount] = useState(limit);
  if (isLoading) return <SkeletonRows rows={4} />;
  if (error) return <ErrorState message={errorMessage(error)} onRetry={onRetry} />;
  if (!events || events.length === 0) return <p className="text-xs text-text-2">Chưa có bước nào. Mọi thao tác của bạn và của AI sẽ hiện ở đây.</p>;
  const newestFirst = [...events].reverse().slice(0, shownCount);
  const olderCount = events.length - newestFirst.length;
  const list = (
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
  if (limit === undefined || olderCount === 0) return list;
  return (
    <div>
      {list}
      <p className="mt-2 text-[11px] text-text-3">
        Đang hiện {newestFirst.length} bước mới nhất, còn {olderCount} bước cũ hơn.
      </p>
      <Button size="sm" variant="outline" className="mt-1" onClick={() => setShownCount((n) => (n ?? limit) + limit)}>
        Show older · {Math.min(limit, olderCount)} more
      </Button>
    </div>
  );
}

const WIDTH_KEY = 'thumbdesk.historyWidth';
export const HISTORY_OPEN_KEY = 'thumbdesk.showHistory';
const MIN_WIDTH = 200;
const MAX_WIDTH = 520;
const DEFAULT_WIDTH = 260;

function clampWidth(width: number): number {
  return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
}

function savedWidth(): number {
  const saved = Number(window.localStorage.getItem(WIDTH_KEY));
  return Number.isFinite(saved) && saved > 0 ? clampWidth(saved) : DEFAULT_WIDTH;
}

/**
 * The edit history in its own column beside the canvas. It scrolls on its own, can be
 * widened or narrowed by dragging its left edge (or with the arrow keys on that edge), and
 * closed; the width is kept in this browser.
 */
export function HistoryPanel({
  events,
  isLoading,
  error,
  onRetry,
  meId,
  users,
  onClose,
}: {
  events: DesignEvent[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  meId: string;
  users: User[];
  onClose: () => void;
}) {
  const [width, setWidth] = useState(savedWidth);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  useEffect(() => window.localStorage.setItem(WIDTH_KEY, String(width)), [width]);

  const startDrag = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startX: e.clientX, startWidth: width };
  };
  const moveDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    // The handle is on the left edge, so moving left makes the column wider.
    setWidth(clampWidth(drag.current.startWidth + drag.current.startX - e.clientX));
  };
  const endDrag = () => {
    drag.current = null;
  };
  const resizeByKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 64 : 16;
    if (e.key === 'ArrowLeft') setWidth((w) => clampWidth(w + step));
    else if (e.key === 'ArrowRight') setWidth((w) => clampWidth(w - step));
    else if (e.key === 'Home') setWidth(MIN_WIDTH);
    else if (e.key === 'End') setWidth(MAX_WIDTH);
    else return;
    e.preventDefault();
  };

  return (
    <aside className="relative flex shrink-0 flex-col border-l border-border bg-surface" style={{ width }} aria-label="History">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize history"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        title="Kéo để đổi độ rộng khung History. Bấm đúp để về độ rộng mặc định."
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize outline-none hover:bg-accent/40 focus-visible:bg-accent/60"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
        onKeyDown={resizeByKey}
      />
      <header className="border-b border-border p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            History · <span className="num">{events?.length ?? 0}</span> steps
          </h2>
          <Button size="icon-sm" variant="ghost" aria-label="Close history" title="Đóng khung History. Bạn mở lại bằng nút History trên thanh công cụ." onClick={onClose}>
            <X className="h-3.5 w-3.5" aria-hidden />
          </Button>
        </div>
        <p className="text-xs text-text-2">Mọi bước được lưu lại và đi kèm file xuất để chứng minh quá trình thiết kế.</p>
      </header>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-3">
        <HistoryList events={events} isLoading={isLoading} error={error} onRetry={onRetry} meId={meId} users={users} limit={100} />
      </div>
    </aside>
  );
}
