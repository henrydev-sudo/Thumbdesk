import {
  AGENT_META,
  CRITERION_LABEL_MAX,
  CUSTOM_CRITERION_PREFIX,
  FIX_AGENT_IDS,
  MAX_CRITERIA,
  MIN_CRITERIA,
  READY_MADE_CRITERIA,
  RUBRIC_TOTAL,
  criteriaProblem,
  findReadyMadeCriterion,
  isCustomCriterionId,
  pointsTo100,
  type FixAgentId,
  type RubricCriterion,
  type Standard,
} from '@thumbdesk/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Banner } from '@/components/ui/feedback';
import { Input } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { useSaveCriteria } from '@/data/use-standards';

type Draft = RubricCriterion;
type TextField = 'guidance' | 'high' | 'low';

const FIELDS: Array<{ key: TextField; label: string; maxLength: number; placeholder: string }> = [
  { key: 'guidance', label: 'What to look at', maxLength: 600, placeholder: 'Nhìn vào điều gì trên thumbnail' },
  { key: 'high', label: 'Full points when', maxLength: 400, placeholder: 'Thế nào thì được trọn điểm' },
  { key: 'low', label: 'Low points when', maxLength: 400, placeholder: 'Thế nào thì bị điểm thấp' },
];

const SELECT = 'h-7 rounded border border-border-strong bg-surface-2 px-2 text-xs';
/** Points a criterion written by the user starts with; the user then balances the list. */
const NEW_CRITERION_POINTS = 10;

const clean = (c: Draft): Draft => ({ ...c, label: c.label.trim(), guidance: c.guidance.trim(), high: c.high.trim(), low: c.low.trim() });
const isSameList = (a: Draft[], b: Draft[]) => JSON.stringify(a.map(clean)) === JSON.stringify(b.map(clean));

function newCustomId(taken: string[]): string {
  for (;;) {
    const id = `${CUSTOM_CRITERION_PREFIX}${Math.random().toString(36).slice(2, 12).padEnd(6, '0')}`;
    if (!taken.includes(id)) return id;
  }
}

/**
 * The topic's own list of criteria. Kinds of content differ, so the list is not fixed: the
 * user drops criteria that do not fit, adds ready-made ones, or writes new ones with a name,
 * points, the three lines of the standard and the agent that fixes a weak score. Saving adds
 * a version; scores made on the previous version show as out of date until scored again.
 */
export function CriteriaEditor({ standard }: { standard: Standard }) {
  const initial: Draft[] = standard.criteria.map((c) => ({ id: c.id, label: c.label, max: c.max, guidance: c.guidance, high: c.high, low: c.low, fixAgent: c.fixAgent }));
  const [draft, setDraft] = useState<Draft[]>(initial);
  const save = useSaveCriteria(standard.id);
  const total = draft.reduce((sum, c) => sum + (Number.isFinite(c.max) ? c.max : 0), 0);
  const isDirty = !isSameList(draft, initial);
  const problem = criteriaProblem(draft.map(clean));
  const missing = draft.filter((c) => !c.high.trim() || !c.low.trim());
  const canFill = missing.some((c) => findReadyMadeCriterion(c.id));
  const isFull = draft.length >= MAX_CRITERIA;
  const canRemove = draft.length > MIN_CRITERIA;
  const toAdd = READY_MADE_CRITERIA.filter((r) => !draft.some((c) => c.id === r.id));

  const set = (id: string, changes: Partial<Draft>) => setDraft((list) => list.map((c) => (c.id === id ? { ...c, ...changes } : c)));
  const remove = (id: string) => setDraft((list) => list.filter((c) => c.id !== id));
  const addReadyMade = (id: string) => {
    const ready = findReadyMadeCriterion(id);
    if (!ready) return;
    setDraft((list) => [...list, { id: ready.id, label: ready.label, max: ready.suggestedMax, guidance: ready.guidance, high: ready.high, low: ready.low, fixAgent: ready.fixAgent }]);
  };
  const addOwn = () =>
    setDraft((list) => [...list, { id: newCustomId(list.map((c) => c.id)), label: '', max: NEW_CRITERION_POINTS, guidance: '', high: '', low: '', fixAgent: null }]);
  const balance = () =>
    setDraft((list) => {
      const points = pointsTo100(list.map((c) => c.max));
      return list.map((c, i) => ({ ...c, max: points[i] ?? c.max }));
    });
  const fillDefaults = () =>
    setDraft((list) =>
      list.map((c) => {
        const ready = findReadyMadeCriterion(c.id);
        return ready ? { ...c, high: c.high.trim() || ready.high, low: c.low.trim() || ready.low } : c;
      }),
    );

  return (
    <Card>
      <header className="mb-3 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">
            Scoring criteria <span className="num text-sm font-normal text-text-3">{draft.length} criteria</span>
          </h2>
          <p className="mt-0.5 text-xs text-text-2">
            Mỗi loại nội dung cần cách chấm khác nhau, nên danh sách này là của riêng chủ đề: bạn bỏ tiêu chí không hợp, thêm tiêu chí có sẵn hoặc tự viết tiêu chí mới, từ {MIN_CRITERIA} đến {MAX_CRITERIA} tiêu chí. Mỗi tiêu chí ghi rõ ba điều: xem gì, thế nào
            thì được trọn điểm, thế nào thì bị điểm thấp. Critic agent và Research agent chấm theo đúng các dòng này. Tổng điểm tối đa phải là {RUBRIC_TOTAL}; ngưỡng duyệt vẫn là 75.
          </p>
        </div>
        {canFill && (
          <Button size="sm" variant="outline" className="shrink-0" onClick={fillDefaults} disabled={save.isPending}>
            Fill empty lines with defaults
          </Button>
        )}
      </header>
      {missing.length > 0 && (
        <Banner tone="warning" className="mb-3">
          {missing.length} tiêu chí chưa ghi mức điểm cao và thấp, nên AI tự hiểu theo cách của nó. {canFill ? 'Bạn điền, hoặc bấm nút bên trên để lấy câu mẫu rồi sửa cho hợp chủ đề.' : 'Bạn điền hai dòng đó cho tiêu chí tự viết.'}
        </Banner>
      )}
      <ul className="divide-y divide-border">
        {draft.map((c) => {
          const isOwn = isCustomCriterionId(c.id);
          const ready = findReadyMadeCriterion(c.id);
          return (
            <li key={c.id} className="grid grid-cols-[14rem_1fr] gap-4 py-3">
              <div>
                {isOwn ? (
                  <Input
                    aria-label="Criterion name"
                    className="h-7 px-2 text-sm font-medium"
                    maxLength={CRITERION_LABEL_MAX}
                    placeholder="Name of your criterion"
                    value={c.label}
                    onChange={(e) => set(c.id, { label: e.target.value })}
                  />
                ) : (
                  <label htmlFor={`max-${c.id}`} className="text-sm font-medium">
                    {c.label}
                  </label>
                )}
                <div className="mt-1.5 flex items-center gap-2">
                  <Input
                    id={`max-${c.id}`}
                    aria-label={isOwn ? `Max points of ${c.label || 'your criterion'}` : undefined}
                    className="num h-7 w-16 px-2"
                    type="number"
                    min={1}
                    max={RUBRIC_TOTAL}
                    step={1}
                    value={Number.isFinite(c.max) ? c.max : ''}
                    onChange={(e) => set(c.id, { max: e.target.value === '' ? Number.NaN : Math.round(Number(e.target.value)) })}
                  />
                  <span className="text-xs text-text-3">max points</span>
                </div>
                {isOwn ? (
                  <label className="mt-1.5 block text-xs text-text-3">
                    <span className="mb-1 block">Fix with AI goes to</span>
                    <select className={`${SELECT} w-full`} value={c.fixAgent ?? ''} onChange={(e) => set(c.id, { fixAgent: e.target.value === '' ? null : (e.target.value as FixAgentId) })}>
                      <option value="">No agent · you fix it by hand</option>
                      {FIX_AGENT_IDS.map((id) => (
                        <option key={id} value={id}>
                          {AGENT_META[id].label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="mt-1.5 text-xs text-text-3">{c.fixAgent ? `Fix with AI goes to ${AGENT_META[c.fixAgent].label}` : 'No agent fixes it · you fix it by hand'}</p>
                )}
                <div className="mt-1.5 flex items-center gap-2">
                  <StatusDot tone={isOwn ? 'accent' : 'neutral'} label={isOwn ? 'Your own' : ready?.isInRubricV1 ? 'Default set' : 'Ready-made'} className="text-[11px] text-text-3" />
                  <span className="flex-1" />
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-1.5 text-text-3 hover:text-danger"
                    aria-label={`Remove ${c.label || 'this criterion'}`}
                    title={canRemove ? 'Bỏ tiêu chí này khỏi chủ đề' : `Chủ đề cần ít nhất ${MIN_CRITERIA} tiêu chí`}
                    onClick={() => remove(c.id)}
                    disabled={!canRemove || save.isPending}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    Remove
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {FIELDS.map((f) => (
                  <label key={f.key} className="block">
                    <span className="mb-1 block text-xs text-text-3">{f.label}</span>
                    <textarea
                      rows={4}
                      maxLength={f.maxLength}
                      value={c[f.key]}
                      placeholder={(f.key === 'guidance' ? ready?.guidance : f.key === 'high' ? ready?.high : ready?.low) ?? f.placeholder}
                      onChange={(e) => set(c.id, { [f.key]: e.target.value })}
                      className="w-full resize-y rounded border border-border-strong bg-surface-2 px-2 py-1.5 text-xs placeholder:text-text-3/60"
                    />
                  </label>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <span className="text-sm font-medium">Add a criterion</span>
        <select
          aria-label="Add a ready-made criterion"
          className={`${SELECT} h-8 max-w-xs`}
          value=""
          disabled={isFull || toAdd.length === 0 || save.isPending}
          onChange={(e) => addReadyMade(e.target.value)}
        >
          <option value="">{toAdd.length === 0 ? 'All ready-made criteria are in use' : 'Ready-made criterion…'}</option>
          {toAdd.some((r) => !r.isInRubricV1) && (
            <optgroup label="For other kinds of content">
              {toAdd
                .filter((r) => !r.isInRubricV1)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
            </optgroup>
          )}
          {toAdd.some((r) => r.isInRubricV1) && (
            <optgroup label="Default set, removed from this topic">
              {toAdd
                .filter((r) => r.isInRubricV1)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
            </optgroup>
          )}
        </select>
        <Button size="sm" variant="outline" onClick={addOwn} disabled={isFull || save.isPending}>
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Write your own criterion
        </Button>
        <span className="text-xs text-text-3">{isFull ? `Đã đủ ${MAX_CRITERIA} tiêu chí. Bạn bỏ bớt một tiêu chí để thêm tiêu chí khác.` : 'Thêm xong, bạn chia lại điểm cho tổng bằng 100.'}</span>
      </div>
      {save.isError && (
        <Banner tone="danger" className="mt-3">
          {errorMessage(save.error)}
        </Banner>
      )}
      <footer className="mt-3 flex items-center gap-3">
        <StatusDot tone={total === RUBRIC_TOTAL ? 'success' : 'warning'} label={total === RUBRIC_TOTAL ? `Total ${total} of ${RUBRIC_TOTAL}` : `Total ${total} of ${RUBRIC_TOTAL} · must be ${RUBRIC_TOTAL}`} />
        {total !== RUBRIC_TOTAL && total > 0 && (
          <Button size="sm" variant="outline" onClick={balance} disabled={save.isPending} title="Giữ tỉ lệ giữa các tiêu chí và đưa tổng về 100">
            Balance to {RUBRIC_TOTAL}
          </Button>
        )}
        <span className={isDirty && problem && total === RUBRIC_TOTAL ? 'flex-1 text-xs text-warning' : 'flex-1 text-xs text-text-3'}>
          {isDirty
            ? problem && total === RUBRIC_TOTAL
              ? problem
              : 'Lưu tạo phiên bản mới. Điểm chấm theo phiên bản cũ sẽ cần chấm lại.'
            : `Đang dùng version ${standard.version}${standard.versionOrigin === 'agent' ? ' · AI · Research agent đề xuất, bạn đã duyệt' : ''}.`}
        </span>
        {isDirty && (
          <Button variant="ghost" size="sm" onClick={() => setDraft(initial)} disabled={save.isPending}>
            Undo changes
          </Button>
        )}
        <Button variant="primary" onClick={() => save.mutate(draft.map(clean))} disabled={!isDirty || problem !== null || save.isPending}>
          {save.isPending ? 'Saving…' : `Save as version ${standard.version + 1}`}
        </Button>
      </footer>
    </Card>
  );
}
