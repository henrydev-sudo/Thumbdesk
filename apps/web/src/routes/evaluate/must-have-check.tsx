import type { Brief, Evaluation } from '@thumbdesk/shared';
import { StatusDot } from '@/components/ui/status';

/**
 * The brief's must-haves, each seen or not by the Critic on this design (docs/08 #11): a
 * score of 75 does not mean they are all there, so they show next to the score.
 */
export function MustHaveCheck({ brief, evaluation, isCurrent }: { brief: Brief | null; evaluation: Evaluation | null; isCurrent: boolean }) {
  const items = brief?.mustHave ?? [];
  if (items.length === 0) return null;
  const results = isCurrent ? evaluation?.mustHaves : null;
  const seen = results?.filter((m) => m.isShown).length ?? 0;
  return (
    <section className="border-t border-border pt-3" aria-label="Must-haves">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium text-text-2">Must-haves</h2>
        {results && <span className="num text-[11px] text-text-2">{`${seen}/${results.length} seen`}</span>}
      </div>
      {!results ? (
        <p className="text-[11px] text-text-2">
          {evaluation && isCurrent ? 'Lần chấm này chưa kiểm tra các điều brief yêu cầu. Bạn chấm lại để Critic kiểm tra.' : 'Critic kiểm tra từng điều brief yêu cầu khi chấm bản hiện tại.'}
        </p>
      ) : (
        <ul className="space-y-1">
          {results.map((m) => (
            <li key={m.item} className="text-xs" title={m.reason}>
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{m.item}</span>
                <StatusDot tone={m.isShown ? 'success' : 'danger'} label={m.isShown ? 'Seen' : 'Missing'} className="shrink-0 text-[11px] text-text-2" />
              </div>
              {!m.isShown && <p className="text-[11px] text-text-2">{m.reason}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
