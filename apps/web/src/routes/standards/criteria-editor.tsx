import { RUBRIC_TOTAL, type Standard, type StandardCriterion } from '@thumbdesk/shared';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Banner } from '@/components/ui/feedback';
import { Input } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { useSaveCriteria } from '@/data/use-standards';

type Draft = StandardCriterion & { label: string };

/**
 * The 8 criteria with this topic's max points and guidance. Saving adds a version; scores
 * made on the previous version show as out of date until scored again.
 */
export function CriteriaEditor({ standard }: { standard: Standard }) {
  const initial: Draft[] = standard.criteria.map((c) => ({ id: c.id, label: c.label, max: c.max, guidance: c.guidance }));
  const [draft, setDraft] = useState<Draft[]>(initial);
  const save = useSaveCriteria(standard.id);
  const total = draft.reduce((sum, c) => sum + (Number.isFinite(c.max) ? c.max : 0), 0);
  const isDirty = draft.some((c, i) => c.max !== initial[i]?.max || c.guidance.trim() !== initial[i]?.guidance.trim());
  const isValid = total === RUBRIC_TOTAL && draft.every((c) => Number.isInteger(c.max) && c.max >= 0);
  const set = (i: number, changes: Partial<Draft>) => setDraft((list) => list.map((c, j) => (j === i ? { ...c, ...changes } : c)));

  return (
    <Card>
      <header className="mb-3">
        <h2 className="text-lg font-semibold">Scoring criteria</h2>
        <p className="mt-0.5 text-xs text-text-2">
          Giữ 8 tiêu chí, đổi điểm tối đa và hướng dẫn chấm cho chủ đề này. Tổng phải là {RUBRIC_TOTAL}; ngưỡng duyệt vẫn là 75. Critic agent và Research agent đọc hướng dẫn khi chấm.
        </p>
      </header>
      <table className="w-full table-fixed text-left text-sm">
        <thead className="text-xs text-text-3">
          <tr>
            <th className="w-56 pb-1 font-normal">Criterion</th>
            <th className="w-20 pb-1 font-normal">Max</th>
            <th className="pb-1 font-normal">Guidance for this topic</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {draft.map((c, i) => (
            <tr key={c.id} className="align-top">
              <td className="py-2 pr-3">
                <label htmlFor={`max-${c.id}`}>{c.label}</label>
              </td>
              <td className="py-2 pr-3">
                <Input
                  id={`max-${c.id}`}
                  className="num h-7 px-2"
                  type="number"
                  min={0}
                  max={RUBRIC_TOTAL}
                  step={1}
                  value={Number.isFinite(c.max) ? c.max : ''}
                  onChange={(e) => set(i, { max: e.target.value === '' ? Number.NaN : Math.round(Number(e.target.value)) })}
                />
              </td>
              <td className="py-2">
                <textarea
                  aria-label={`Guidance for ${c.label}`}
                  rows={2}
                  maxLength={600}
                  value={c.guidance}
                  onChange={(e) => set(i, { guidance: e.target.value })}
                  className="w-full resize-y rounded border border-border-strong bg-surface-2 px-2 py-1.5 text-xs"
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {save.isError && (
        <Banner tone="danger" className="mt-3">
          {errorMessage(save.error)}
        </Banner>
      )}
      <footer className="mt-3 flex items-center gap-3">
        <StatusDot tone={total === RUBRIC_TOTAL ? 'success' : 'warning'} label={total === RUBRIC_TOTAL ? `Total ${total} of ${RUBRIC_TOTAL}` : `Total ${total} of ${RUBRIC_TOTAL} · must be ${RUBRIC_TOTAL}`} />
        <span className="flex-1 text-xs text-text-3">{isDirty ? 'Lưu tạo phiên bản mới. Điểm chấm theo phiên bản cũ sẽ cần chấm lại.' : `Đang dùng version ${standard.version}.`}</span>
        {isDirty && (
          <Button variant="ghost" size="sm" onClick={() => setDraft(initial)} disabled={save.isPending}>
            Undo changes
          </Button>
        )}
        <Button variant="primary" onClick={() => save.mutate(draft.map(({ id, max, guidance }) => ({ id, max, guidance: guidance.trim() })))} disabled={!isDirty || !isValid || save.isPending}>
          {save.isPending ? 'Saving…' : `Save as version ${standard.version + 1}`}
        </Button>
      </footer>
    </Card>
  );
}
