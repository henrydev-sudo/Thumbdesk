import { DEFAULT_LEVELS, RUBRIC_TOTAL, type Standard, type StandardCriterion } from '@thumbdesk/shared';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Banner } from '@/components/ui/feedback';
import { Input } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { useSaveCriteria } from '@/data/use-standards';

type Draft = StandardCriterion & { label: string };
type TextField = 'guidance' | 'high' | 'low';

const FIELDS: Array<{ key: TextField; label: string; maxLength: number }> = [
  { key: 'guidance', label: 'What to look at', maxLength: 600 },
  { key: 'high', label: 'Full points when', maxLength: 400 },
  { key: 'low', label: 'Low points when', maxLength: 400 },
];

/**
 * The 8 criteria with this topic's max points and its standard in three parts: what to look
 * at, what earns the points and what loses them. Saving adds a version; scores made on the
 * previous version show as out of date until scored again.
 */
export function CriteriaEditor({ standard }: { standard: Standard }) {
  const initial: Draft[] = standard.criteria.map((c) => ({ id: c.id, label: c.label, max: c.max, guidance: c.guidance, high: c.high, low: c.low }));
  const [draft, setDraft] = useState<Draft[]>(initial);
  const save = useSaveCriteria(standard.id);
  const total = draft.reduce((sum, c) => sum + (Number.isFinite(c.max) ? c.max : 0), 0);
  const isDirty = draft.some((c, i) => c.max !== initial[i]?.max || FIELDS.some((f) => c[f.key].trim() !== initial[i]?.[f.key].trim()));
  const isValid = total === RUBRIC_TOTAL && draft.every((c) => Number.isInteger(c.max) && c.max >= 0);
  const missing = draft.filter((c) => !c.high.trim() || !c.low.trim()).length;
  const set = (i: number, changes: Partial<Draft>) => setDraft((list) => list.map((c, j) => (j === i ? { ...c, ...changes } : c)));
  const fillDefaults = () => setDraft((list) => list.map((c) => ({ ...c, high: c.high.trim() || DEFAULT_LEVELS[c.id].high, low: c.low.trim() || DEFAULT_LEVELS[c.id].low })));

  return (
    <Card>
      <header className="mb-3 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">Scoring criteria</h2>
          <p className="mt-0.5 text-xs text-text-2">
            Mỗi tiêu chí ghi rõ ba điều: xem gì, thế nào thì được trọn điểm, thế nào thì bị điểm thấp. Critic agent và Research agent chấm theo đúng các dòng này, và bước Evaluate hiện lại cho bạn. Tổng điểm tối đa phải là {RUBRIC_TOTAL}; ngưỡng duyệt vẫn là 75.
          </p>
        </div>
        {missing > 0 && (
          <Button size="sm" variant="outline" className="shrink-0" onClick={fillDefaults} disabled={save.isPending}>
            Fill empty lines with defaults
          </Button>
        )}
      </header>
      {missing > 0 && (
        <Banner tone="warning" className="mb-3">
          {missing} tiêu chí chưa ghi mức điểm cao và thấp, nên AI tự hiểu theo cách của nó. Bạn điền, hoặc bấm nút bên trên để lấy câu mẫu rồi sửa cho hợp chủ đề.
        </Banner>
      )}
      <ul className="divide-y divide-border">
        {draft.map((c, i) => (
          <li key={c.id} className="grid grid-cols-[13rem_1fr] gap-4 py-3">
            <div>
              <label htmlFor={`max-${c.id}`} className="text-sm font-medium">
                {c.label}
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <Input
                  id={`max-${c.id}`}
                  className="num h-7 w-16 px-2"
                  type="number"
                  min={0}
                  max={RUBRIC_TOTAL}
                  step={1}
                  value={Number.isFinite(c.max) ? c.max : ''}
                  onChange={(e) => set(i, { max: e.target.value === '' ? Number.NaN : Math.round(Number(e.target.value)) })}
                />
                <span className="text-xs text-text-3">max points</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {FIELDS.map((f) => (
                <label key={f.key} className="block">
                  <span className="mb-1 block text-xs text-text-3">{f.label}</span>
                  <textarea
                    rows={3}
                    maxLength={f.maxLength}
                    value={c[f.key]}
                    placeholder={f.key === 'guidance' ? undefined : DEFAULT_LEVELS[c.id][f.key]}
                    onChange={(e) => set(i, { [f.key]: e.target.value })}
                    className="w-full resize-y rounded border border-border-strong bg-surface-2 px-2 py-1.5 text-xs placeholder:text-text-3/60"
                  />
                </label>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {save.isError && (
        <Banner tone="danger" className="mt-3">
          {errorMessage(save.error)}
        </Banner>
      )}
      <footer className="mt-3 flex items-center gap-3">
        <StatusDot tone={total === RUBRIC_TOTAL ? 'success' : 'warning'} label={total === RUBRIC_TOTAL ? `Total ${total} of ${RUBRIC_TOTAL}` : `Total ${total} of ${RUBRIC_TOTAL} · must be ${RUBRIC_TOTAL}`} />
        <span className="flex-1 text-xs text-text-3">{isDirty ? 'Lưu tạo phiên bản mới. Điểm chấm theo phiên bản cũ sẽ cần chấm lại.' : `Đang dùng version ${standard.version}${standard.versionOrigin === 'agent' ? ' · AI · Research agent đề xuất, bạn đã duyệt' : ''}.`}</span>
        {isDirty && (
          <Button variant="ghost" size="sm" onClick={() => setDraft(initial)} disabled={save.isPending}>
            Undo changes
          </Button>
        )}
        <Button
          variant="primary"
          onClick={() => save.mutate(draft.map(({ id, max, guidance, high, low }) => ({ id, max, guidance: guidance.trim(), high: high.trim(), low: low.trim() })))}
          disabled={!isDirty || !isValid || save.isPending}
        >
          {save.isPending ? 'Saving…' : `Save as version ${standard.version + 1}`}
        </Button>
      </footer>
    </Card>
  );
}
