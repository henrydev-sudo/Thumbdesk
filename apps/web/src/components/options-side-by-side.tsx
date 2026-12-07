import { APPROVAL_THRESHOLD, isCriterionGood, type DesignDocument, type DesignOption, type Evaluation } from '@thumbdesk/shared';
import { useRef } from 'react';
import { DocumentView } from '@/canvas/document-view';
import type { OptionEvaluation } from '@/data/use-evaluations';
import { cn } from '@/lib/cn';
import { useElementWidth } from '@/lib/use-element-width';
import { Button } from './ui/button';
import { Dot, StatusDot } from './ui/status';

/** Space between two option columns. */
const GAP = 16;
/** At most this many columns before the row scrolls sideways. */
const MAX_COLUMNS = 3;
/** Width of the phone-size copy under each option, as on the home feed. */
const PHONE_WIDTH = 168;

function ScoreLine({ evaluation, isCurrent, isScoring }: { evaluation: Evaluation | null; isCurrent: boolean; isScoring: boolean }) {
  if (isScoring) return <StatusDot tone="accent" label="Scoring…" isPulsing />;
  if (!evaluation || !isCurrent) return <StatusDot tone="muted" label={evaluation ? 'Score out of date' : 'Not scored yet'} />;
  if (evaluation.isSimulated) return <StatusDot tone="warning" label={`${evaluation.total}/100 · ${evaluation.isDraft ? 'draft, ' : ''}simulated`} />;
  if (evaluation.isDraft) return <StatusDot tone="warning" label={`${evaluation.total}/100 · Draft score`} />;
  const isPass = evaluation.total >= APPROVAL_THRESHOLD;
  return <StatusDot tone={isPass ? 'success' : 'danger'} label={`${evaluation.total}/100 · ${isPass ? 'Pass' : `Below ${APPROVAL_THRESHOLD}`}`} />;
}

/**
 * Every listed option at the same large size, next to each other, with its phone-size copy
 * and score, so the user can pick one by eye. With `showCriteria`, a table below sets the
 * critic's points per criterion side by side.
 */
export function OptionsSideBySide({
  options,
  documentOf = (o) => o.document,
  evaluations,
  selectedId,
  onSelect,
  isSelectDisabled = false,
  onScore,
  scoringId = null,
  canScore = false,
  showCriteria = false,
}: {
  options: DesignOption[];
  /** The picture to show for an option: the open one can have edits not yet in `options`. */
  documentOf?: (option: DesignOption) => DesignDocument;
  evaluations: OptionEvaluation[] | undefined;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  isSelectDisabled?: boolean;
  onScore?: (id: string) => void;
  scoringId?: string | null;
  canScore?: boolean;
  showCriteria?: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  const rowWidth = useElementWidth(row, 900);
  const columns = Math.min(MAX_COLUMNS, Math.max(1, options.length));
  const columnWidth = Math.max(240, Math.floor((rowWidth - GAP * (columns - 1)) / columns));
  const resultOf = (id: string) => evaluations?.find((e) => e.optionId === id);
  const current = (id: string) => {
    const r = resultOf(id);
    return r?.isCurrent ? r.evaluation : null;
  };

  // Criteria in the order the first scored option lists them; others add theirs after.
  const criteria: Array<{ id: string; label: string }> = [];
  for (const o of options) for (const c of current(o.id)?.criteria ?? []) if (!criteria.some((x) => x.id === c.id)) criteria.push({ id: c.id, label: c.label });
  const scored = options.filter((o) => current(o.id));
  const best = (pick: (e: Evaluation) => number | undefined) => {
    const values = scored.map((o) => pick(current(o.id) as Evaluation)).filter((v): v is number => v !== undefined);
    return scored.length > 1 && values.length > 1 ? Math.max(...values) : null;
  };

  return (
    <div className="space-y-4">
      <div ref={row} className="scrollbar-thin flex overflow-x-auto pb-1" style={{ gap: GAP }} aria-label="Options side by side">
        {options.map((o) => {
          const isSelected = o.id === selectedId;
          const result = resultOf(o.id);
          return (
            <div key={o.id} className={cn('shrink-0 rounded-card border bg-surface p-3', isSelected ? 'border-accent' : 'border-border')} style={{ width: columnWidth }}>
              <div className="mb-2 flex h-8 items-center justify-between gap-2">
                <p className="text-sm font-medium">Option {o.label}</p>
                {isSelected ? (
                  <StatusDot tone="accent" label="Open" className="text-text-2" />
                ) : (
                  <Button size="sm" variant="outline" disabled={isSelectDisabled} onClick={() => onSelect(o.id)}>
                    Work on option {o.label}
                  </Button>
                )}
              </div>
              <div className="rounded bg-[#222222] p-1">
                <DocumentView document={documentOf(o)} width={columnWidth - 32} ariaLabel={`Option ${o.label}, large`} />
              </div>
              <div className="mt-3 flex items-end justify-between gap-3">
                <div className="space-y-2">
                  <ScoreLine evaluation={result?.evaluation ?? null} isCurrent={Boolean(result?.isCurrent)} isScoring={scoringId === o.id} />
                  {onScore && !current(o.id) && scoringId !== o.id && (
                    <Button size="sm" variant="ghost" disabled={!canScore} onClick={() => onScore(o.id)} aria-label={`Score option ${o.label}`}>
                      Score option {o.label}
                    </Button>
                  )}
                </div>
                <figure className="shrink-0">
                  <figcaption className="mb-1 text-[11px] text-text-3">Phone size</figcaption>
                  <div className="rounded-[10px] border border-border-strong bg-black p-1">
                    <DocumentView document={documentOf(o)} width={Math.min(PHONE_WIDTH, Math.floor(columnWidth / 2) - 16)} ariaLabel={`Option ${o.label}, phone size`} />
                  </div>
                </figure>
              </div>
            </div>
          );
        })}
      </div>

      {showCriteria && (
        <section className="rounded-card border border-border bg-surface p-4" aria-label="Scores side by side">
          <h2 className="text-sm font-medium">Scores side by side</h2>
          {criteria.length === 0 ? (
            <p className="mt-1 text-xs text-text-2">Chưa có phương án nào có điểm cho bản hiện tại. Bạn bấm Score ở từng phương án để so sánh.</p>
          ) : (
            <>
              <p className="mt-1 text-xs text-text-2">Điểm cao nhất mỗi dòng in đậm. Di chuột lên một ô để đọc lý do của Critic.</p>
              <div className="scrollbar-thin mt-3 overflow-x-auto">
                <table className="w-full min-w-[480px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-text-2">
                      <th className="py-2 pr-3 font-normal">Criterion</th>
                      {options.map((o) => (
                        <th key={o.id} className="px-3 py-2 text-right font-normal">
                          Option {o.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {criteria.map((c) => {
                      const top = best((e) => {
                        const r = e.criteria.find((x) => x.id === c.id);
                        return r && r.max > 0 ? r.score / r.max : undefined;
                      });
                      return (
                        <tr key={c.id} className="border-b border-border/60">
                          <td className="py-2 pr-3 text-text-2">{c.label}</td>
                          {options.map((o) => {
                            const r = current(o.id)?.criteria.find((x) => x.id === c.id);
                            if (!r) {
                              return (
                                <td key={o.id} className="px-3 py-2 text-right text-text-3">
                                  —
                                </td>
                              );
                            }
                            const isGood = isCriterionGood(r);
                            return (
                              <td key={o.id} className="px-3 py-2 text-right" title={r.reason}>
                                <span className="inline-flex items-center justify-end gap-1.5">
                                  <Dot tone={isGood ? 'success' : 'warning'} />
                                  <span className={cn('num', top !== null && r.max > 0 && r.score / r.max === top && 'font-semibold')}>
                                    {r.score}/{r.max}
                                  </span>
                                  <span className="w-8 text-left text-[11px] text-text-2">{isGood ? 'Good' : 'Weak'}</span>
                                </span>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                    {options.some((o) => (current(o.id)?.mustHaves?.length ?? 0) > 0) && (
                      <tr className="border-b border-border/60">
                        <td className="py-2 pr-3 text-text-2">Must-haves seen</td>
                        {options.map((o) => {
                          const list = current(o.id)?.mustHaves;
                          if (!list) {
                            return (
                              <td key={o.id} className="px-3 py-2 text-right text-text-3">
                                —
                              </td>
                            );
                          }
                          const missing = list.filter((m) => !m.isShown);
                          return (
                            <td key={o.id} className="px-3 py-2 text-right" title={missing.length > 0 ? `Thiếu: ${missing.map((m) => m.item).join(', ')}` : 'Đủ mọi điều brief yêu cầu'}>
                              <span className="inline-flex items-center justify-end gap-1.5">
                                <Dot tone={missing.length === 0 ? 'success' : 'danger'} />
                                <span className="num">
                                  {list.length - missing.length}/{list.length}
                                </span>
                                <span className="w-8 text-left text-[11px] text-text-2">{missing.length === 0 ? 'All' : 'Gap'}</span>
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    )}
                    <tr>
                      <td className="py-2 pr-3 font-medium">Total</td>
                      {options.map((o) => {
                        const e = current(o.id);
                        const top = best((x) => x.total);
                        return (
                          <td key={o.id} className="px-3 py-2 text-right">
                            {e ? (
                              <span className="inline-flex items-center justify-end gap-1.5">
                                <Dot tone={e.isSimulated ? 'warning' : e.total >= APPROVAL_THRESHOLD ? 'success' : 'danger'} />
                                <span className={cn('num', top === e.total && 'font-semibold')}>{e.total}/100</span>
                                <span className="text-[11px] text-text-2">{e.isSimulated ? 'Simulated' : e.total >= APPROVAL_THRESHOLD ? 'Pass' : `Below ${APPROVAL_THRESHOLD}`}</span>
                              </span>
                            ) : (
                              <span className="text-text-3">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
