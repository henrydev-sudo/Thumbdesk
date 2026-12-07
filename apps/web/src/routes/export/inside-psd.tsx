import type { PsdOptions, PsdPlanEntry } from '@thumbdesk/shared';
import { EyeOff, Folder, Image as ImageIcon, SlidersHorizontal, Type } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/field';
import { Dot } from '@/components/ui/status';
import { TONE } from '@/components/provenance';

function EntryIcon({ entry }: { entry: PsdPlanEntry }) {
  const cls = 'h-3.5 w-3.5 shrink-0 text-text-3';
  const r = entry.render;
  if (r.type === 'group') return <Folder className={cls} aria-hidden />;
  if (r.type === 'adjustment') return <SlidersHorizontal className={cls} aria-hidden />;
  if (r.type === 'layer' && r.asText) return <Type className={cls} aria-hidden />;
  return <ImageIcon className={cls} aria-hidden />;
}

function Entry({ entry, depth }: { entry: PsdPlanEntry; depth: number }) {
  return (
    <li>
      <div className="flex gap-2 py-1.5" style={{ paddingLeft: depth * 16 }}>
        <EntryIcon entry={entry} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm">
            <span className="truncate">{entry.title}</span>
            {entry.isHidden && <EyeOff className="h-3 w-3 shrink-0 text-text-3" aria-label="Hidden layer" />}
          </p>
          <p className="text-xs text-text-2">{entry.note}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-text-2">
            <Dot tone={TONE[entry.tone]} className="h-1.5 w-1.5" />
            {entry.byLabel}
          </p>
        </div>
      </div>
      {entry.children.length > 0 && (
        <ul>
          {entry.children.map((c) => (
            <Entry key={c.key} entry={c} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function InsidePsd({ plan, options, onOptions, isDisabled }: { plan: PsdPlanEntry[]; options: PsdOptions; onOptions: (o: PsdOptions) => void; isDisabled: boolean }) {
  return (
    // Size containment: a long layer list scrolls inside the card instead of making the row taller
    // than the other two columns; the card still fills the row and never drops under 420 px.
    <Card className="flex min-h-[420px] flex-col [contain:size]">
      <h2 className="text-lg font-semibold">Inside the PSD</h2>
      <p className="mb-2 text-xs text-text-2">Mở bằng Photoshop sẽ thấy đúng các layer này, đúng tên, đúng thứ tự.</p>
      <ul className="scrollbar-thin min-h-0 flex-1 divide-y divide-border overflow-y-auto" aria-label="PSD layers, top to bottom">
        {plan.map((e) => (
          <Entry key={e.key} entry={e} depth={0} />
        ))}
      </ul>
      <div className="mt-3 space-y-2 border-t border-border pt-3">
        <h3 className="text-sm font-semibold">PSD options</h3>
        <Checkbox label="Original photos as hidden layers" checked={options.embedOriginals} disabled={isDisabled} onChange={(v) => onOptions({ ...options, embedOriginals: v })} />
        <Checkbox label="Keep text editable" checked={options.keepTextEditable} disabled={isDisabled} onChange={(v) => onOptions({ ...options, keepTextEditable: v })} />
        <Checkbox label="Keep masks" checked={options.keepMasks} disabled={isDisabled} onChange={(v) => onOptions({ ...options, keepMasks: v })} />
        <p className="text-xs text-text-2">Chấm xanh: ảnh gốc của bạn. Chấm trắng: bạn làm. Chấm hồng: AI làm, bạn duyệt. Nhãn này được ghi vào tên layer và vào lịch sử chỉnh sửa.</p>
      </div>
    </Card>
  );
}
