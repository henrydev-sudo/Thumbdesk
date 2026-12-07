import type { Brief, BriefState } from '@thumbdesk/shared';
import { StatusDot } from '@/components/ui/status';

/**
 * The brief the critic scores against, and whether it still matches the request. A brief
 * written for an older title or description is written again before the next score.
 */
export function BriefInUse({ brief, state, isUpdating }: { brief: Brief | null; state: BriefState; isUpdating: boolean }) {
  return (
    <section className="border-t border-border pt-3" aria-label="Brief in use">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium text-text-2">Brief in use</h2>
        {isUpdating ? (
          <StatusDot tone="accent" label="Updating…" isPulsing className="text-[11px] text-text-2" />
        ) : state === 'stale' ? (
          <StatusDot tone="warning" label="Out of date" className="text-[11px] text-text-2" />
        ) : state === 'current' ? (
          <StatusDot tone="success" label="Up to date" className="text-[11px] text-text-2" />
        ) : (
          <StatusDot tone="muted" label="No brief yet" className="text-[11px] text-text-2" />
        )}
      </div>
      {brief ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
          <dt className="text-text-3">Emotion</dt>
          <dd className="truncate">{brief.emotion}</dd>
          <dt className="text-text-3">Words</dt>
          <dd className="num">at most {brief.maxWords}</dd>
          <dt className="text-text-3">Main colour</dt>
          <dd className="truncate">{brief.mainColor}</dd>
          {brief.mustHave.length > 0 && (
            <>
              <dt className="text-text-3">Must have</dt>
              <dd className="line-clamp-3">{brief.mustHave.join(', ')}</dd>
            </>
          )}
        </dl>
      ) : (
        <p className="text-xs text-text-3">Chưa có brief. Critic chấm theo tiêu chí chung.</p>
      )}
      {state === 'stale' && !isUpdating && <p className="mt-1.5 text-[11px] text-text-3">Bạn đã đổi tiêu đề hoặc mô tả. Brief agent viết lại brief trước lần chấm tới.</p>}
    </section>
  );
}
